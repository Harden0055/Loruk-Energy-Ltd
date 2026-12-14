import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import {
  useDeliveries,
  useFleetExpenses,
  useCustomerStations,
  useCustomers,
  usePayments,
  useCustomerInvoices,
  useAdjustments
} from '../lib/db';
import { useStations } from '../lib/operationsDb';
import { Adjustment, CustomerStation, Delivery, CustomerInvoice, Payment, StationInfo } from '../types';
import { formatCurrency, formatLitres, formatReportDate } from '../lib/utils';
import { formatProductLabel } from '../lib/productCatalog';
import { stationKey, stationNameMatches } from '../lib/stationSeed';
import { backfillFleetCreditMemos, customerFleetMode, isFleetFuelExpense } from '../lib/fleetLedger';
import { useAuth } from '../lib/auth';
import { isWhiteOilProduct, productBadgeClass } from '../lib/productStyles';
import { format } from 'date-fns';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { setupPdfHeader, addPdfFooter } from '../lib/pdfTemplate';
import {
  ArrowLeft,
  Building2,
  MapPin,
  Truck,
  Fuel,
  Coins,
  TrendingUp,
  Download,
  Search,
  Percent,
  Gauge,
  Scale
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';

interface StationDashboardProps {
  stationId?: string | null;
  stationName?: string | null;
  onNavigateToStation?: (id: string, name: string) => void;
  onBack?: () => void;
  onNavigateToPage?: (page: string) => void;
}

/** Unified view of an operations station or a customer station. */
interface StationView {
  id?: string;
  name: string;
  code?: string;
  location?: string;
  status?: string;
  margin: number;
  profitable: boolean;
  customerId?: string;
  tradingAs?: string;
  poBox?: string;
}

interface DeliveryRow {
  id: string;
  date: number;
  stationName: string;
  product: string;
  litres: number;
  marginPerLitre: number;
  margin: number;
  amount: number;
  isSplit: boolean;
  quantityLabel: string;
}

interface FleetRow {
  id: string;
  date: number;
  stationName: string;
  truck: string;
  product: string;
  quantity: number;
  rate: number;
  amount: number;
}

interface PaymentRow {
  id: string;
  date: number;
  amount: number;
  stationName: string;
  invoiceNumbers: string;
}

interface LedgerRow {
  id: string;
  kind: 'opening' | 'delivery' | 'fleet' | 'payment' | 'adjustment';
  date: number;
  stationName: string;
  product: string;
  quantity: number;
  quantityLabel?: string;
  margin: number;
  value: number;
  fleet: number;
  payment: number;
  adjustment: number;
  balance: number;
}

interface StationSummaryRow {
  key: string;
  stationName: string;
  deliveriesQty: number;
  deliveriesValue: number;
  deliveriesProfit: number;
  fleetWhiteOilLitres: number;
  fleetOtherLitres: number;
  fleetAmount: number;
  payments: number;
  adjustments: number;
  closingBalance: number;
  profitPayable: number;
  synthetic?: boolean;
}

interface StationOption {
  value: string;
  label: string;
  view?: StationView;
  combined?: boolean;
}

/** Sentinel station id that asks the dashboard to aggregate every station of a customer. */
const COMBINED_PREFIX = 'combined:';

/** Normalise either a customer station record or an operations station into one view model. */
function buildStationView(opsRec?: StationInfo, csRec?: CustomerStation): StationView | undefined {
  if (opsRec) {
    return {
      id: opsRec.id || opsRec.stationId || csRec?.id,
      name: opsRec.name,
      code: opsRec.code,
      location: opsRec.location,
      status: opsRec.status,
      margin: opsRec.margin || csRec?.profitMargin || 0,
      profitable: opsRec.profitable !== false && csRec?.profitable !== false,
      customerId: opsRec.customerId || csRec?.customerId,
      tradingAs: opsRec.tradingAs || 'T/A Loruk Energy Ltd',
      poBox: opsRec.poBox || 'P.O BOX 342'
    };
  }
  if (csRec) {
    return {
      id: csRec.id,
      name: csRec.name,
      code: 'STATION',
      location: csRec.location,
      status: 'active',
      margin: csRec.profitMargin || 0,
      profitable: csRec.profitable !== false,
      customerId: csRec.customerId,
      tradingAs: 'T/A Loruk Energy Ltd',
      poBox: 'P.O BOX 342'
    };
  }
  return undefined;
}

const toThousands = (v?: number) => {
  const n = Number(v) || 0;
  if (n <= 0) return 0;
  return n >= 1000 ? n / 1000 : n;
};

const splitLabel = (superLitres?: number, dieselLitres?: number) =>
  `${toThousands(superLitres)}/${toThousands(dieselLitres)}`;

const hasSplitHalves = (superLitres?: number, dieselLitres?: number) =>
  (Number(superLitres) || 0) > 0 || (Number(dieselLitres) || 0) > 0;

/** Product labels use the business wording (PMS/AGO) and never expose "Split". */
const productLabel = (product?: string) => formatProductLabel(product);

const dateLabel = (ts?: number) => (ts ? formatReportDate(ts) : '-');

/** Adjustment amount signed for the ledger: debit increases, credit decreases. */
const adjustmentSigned = (a: Adjustment) =>
  a.type === 'credit' ? -(a.amount || 0) : a.amount || 0;

const filterInputClass =
  'px-3 py-2 bg-white/[0.03] border border-theme-border rounded-lg text-xs text-theme-text focus:outline-none focus:ring-1 focus:ring-emerald-500';

export default function StationDashboard({
  stationId,
  stationName,
  onNavigateToStation,
  onBack
}: StationDashboardProps) {
  const { stations: opsStations = [], loading: opsLoading } = useStations();
  const { stations: customerStations = [], loading: customerStationsLoading } = useCustomerStations();
  const { customers = [] } = useCustomers();
  const { deliveries = [], loading: deliveriesLoading } = useDeliveries();
  const { expenses: fleetExpenses = [] } = useFleetExpenses();
  const { payments = [] } = usePayments();
  const { invoices = [] } = useCustomerInvoices();
  const { adjustments = [] } = useAdjustments();

  const [ledgerView, setLedgerView] = useState<'deliveries' | 'statement' | 'payments' | 'fleet'>('statement');
  const [showTrend, setShowTrend] = useState(false);
  const [search, setSearch] = useState('');
  const [productFilter, setProductFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState<{
    headers: string[];
    rows: any[][];
    filename: string;
  } | null>(null);

  const combinedCustomerId = useMemo(
    () =>
      stationId && stationId.startsWith(COMBINED_PREFIX)
        ? stationId.slice(COMBINED_PREFIX.length) || null
        : null,
    [stationId]
  );
  const isCombined = !!combinedCustomerId;

  // ---- Resolve the station from operations stations first, then customer stations.
  const station: StationView | undefined = useMemo(() => {
    const ops: StationInfo[] = opsStations || [];
    const cs: CustomerStation[] = customerStations || [];

    // Combined scope: a virtual "all stations" station for the customer.
    if (isCombined && combinedCustomerId) {
      const cust = customers.find(c => c.id === combinedCustomerId);
      return {
        id: `${COMBINED_PREFIX}${combinedCustomerId}`,
        name: cust ? `All ${cust.name} Stations` : 'All Stations',
        code: 'ALL',
        location: '',
        status: 'active',
        margin: 0,
        profitable: true,
        customerId: combinedCustomerId,
        tradingAs: 'T/A Loruk Energy Ltd',
        poBox: 'P.O BOX 342'
      };
    }

    let foundOps: StationInfo | undefined;
    let foundCs: CustomerStation | undefined;

    if (stationId) {
      foundOps = ops.find(s => s.id === stationId || s.stationId === stationId);
      foundCs = cs.find(s => s.id === stationId);
    }
    if (!foundOps && !foundCs && stationName) {
      foundOps = ops.find(
        s =>
          stationKey(s.name) === stationKey(stationName) ||
          (s.code && s.code.trim().toLowerCase() === stationName.trim().toLowerCase())
      );
      foundCs = cs.find(s => stationKey(s.name) === stationKey(stationName));
    }
    // A station may exist in only one of the collections — bridge them by name
    // (and customer) so margin, code and status stay in sync.
    if (foundOps && !foundCs) {
      foundCs =
        cs.find(s => stationKey(s.name) === stationKey(foundOps!.name)) ||
        cs.find(s => foundOps!.customerId && s.customerId === foundOps!.customerId);
    }
    if (foundCs && !foundOps) {
      foundOps = ops.find(s => stationKey(s.name) === stationKey(foundCs!.name));
    }

    if (foundOps) {
      return {
        id: foundOps.id || foundOps.stationId || foundCs?.id,
        name: foundOps.name,
        code: foundOps.code,
        location: foundOps.location,
        status: foundOps.status,
        margin: foundOps.margin || foundCs?.profitMargin || 0,
        profitable: foundOps.profitable !== false && foundCs?.profitable !== false,
        customerId: foundOps.customerId || foundCs?.customerId,
        tradingAs: foundOps.tradingAs,
        poBox: foundOps.poBox
      };
    }

    if (foundCs) {
      const matchingOps = foundOps || ops.find(s => stationKey(s.name) === stationKey(foundCs!.name));
      return {
        id: foundCs.id,
        name: foundCs.name,
        code: matchingOps?.code || 'STATION',
        location: foundCs.location,
        status: matchingOps?.status || 'active',
        margin: foundCs.profitMargin || matchingOps?.margin || 0,
        profitable: foundCs.profitable !== false && matchingOps?.profitable !== false,
        customerId: foundCs.customerId,
        tradingAs: matchingOps?.tradingAs || 'T/A Loruk Energy Ltd',
        poBox: matchingOps?.poBox || 'P.O BOX 342'
      };
    }

    if (!stationName && !stationId && ops.length > 0) {
      const first = ops[0];
      return {
        id: first.id,
        name: first.name,
        code: first.code,
        location: first.location,
        status: first.status,
        margin: first.margin || 0,
        profitable: first.profitable !== false,
        customerId: first.customerId,
        tradingAs: first.tradingAs,
        poBox: first.poBox
      };
    }

    return {
      id: stationId || undefined,
      name: stationName || 'Station',
      code: 'STATION',
      location: '',
      status: 'active',
      margin: 0,
      profitable: true,
      tradingAs: 'T/A Loruk Energy Ltd',
      poBox: 'P.O BOX 342'
    };
  }, [opsStations, customerStations, customers, stationId, stationName, isCombined, combinedCustomerId]);

  const customer = useMemo(() => {
    if (isCombined) {
      return combinedCustomerId ? customers.find(c => c.id === combinedCustomerId) : undefined;
    }
    return customers.find(c => c.id === station?.customerId);
  }, [customers, station, isCombined, combinedCustomerId]);

  // Reconcile fleet credits once per session so the balance shown here matches
  // the customer statement: credits that are not backed by fuelling logged from
  // 15 Dec 2026 onward are removed, and new entries stay credited.
  const { user } = useAuth();
  const fleetSyncKeys = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!customer || !user) return;
    if (customerFleetMode(customer) !== 'ledger') return;
    const key = `v3|${customer.id}`;
    const storageKey = `fleet_memo_sync_${key}`;
    if (fleetSyncKeys.current.has(key) || sessionStorage.getItem(storageKey)) return;
    fleetSyncKeys.current.add(key);
    backfillFleetCreditMemos(user.email || 'System', undefined, undefined, { customerId: customer.id })
      .then(() => sessionStorage.setItem(storageKey, '1'))
      .catch(error => console.warn('Fleet memo sync failed', error));
  }, [customer, user]);

  // ---- Every station belonging to the active customer. In single-station mode
  // this is just the resolved station; in combined mode it is every sibling.
  const scopeStations = useMemo<StationView[]>(() => {
    const ops: StationInfo[] = opsStations || [];
    const cs: CustomerStation[] = customerStations || [];

    if (isCombined && combinedCustomerId) {
      const views: StationView[] = [];
      const seen = new Set<string>();
      const push = (view?: StationView) => {
        if (!view) return;
        const key = stationKey(view.name);
        if (!key || seen.has(key)) return;
        seen.add(key);
        views.push(view);
      };

      const customerCs = cs.filter(s => s.customerId === combinedCustomerId);
      for (const s of customerCs) {
        const matchingOps =
          ops.find(o => o.id === s.id) ||
          ops.find(o => stationKey(o.name) === stationKey(s.name));
        push(buildStationView(matchingOps, s));
      }
      for (const o of ops) {
        if (
          o.customerId === combinedCustomerId ||
          customerCs.some(s => stationKey(s.name) === stationKey(o.name))
        ) {
          push(buildStationView(o));
        }
      }
      return views.sort((a, b) => a.name.localeCompare(b.name));
    }

    return station ? [station] : [];
  }, [isCombined, combinedCustomerId, customerStations, opsStations, station]);

  // ---- Dropdown options: every station of the customer plus an "All stations"
  // entry that aggregates them. This also bridges customer stations and
  // operations stations that only exist in one of the collections.
  const stationOptions = useMemo<StationOption[]>(() => {
    if (!station) return [];
    const customerId = station.customerId || combinedCustomerId || undefined;
    const ops: StationInfo[] = opsStations || [];
    const cs: CustomerStation[] = customerStations || [];
    const views: StationView[] = [];
    const seen = new Set<string>();
    const push = (view?: StationView) => {
      if (!view) return;
      const key = stationKey(view.name);
      if (!key || seen.has(key)) return;
      seen.add(key);
      views.push(view);
    };

    if (customerId) {
      for (const s of cs.filter(s => s.customerId === customerId)) {
        push(
          buildStationView(
            ops.find(o => o.id === s.id) ||
              ops.find(o => stationKey(o.name) === stationKey(s.name)),
            s
          )
        );
      }
      for (const o of ops) {
        if (
          o.customerId === customerId ||
          cs.some(s => s.customerId === customerId && stationKey(s.name) === stationKey(o.name))
        ) {
          push(buildStationView(o));
        }
      }
    }
    // Fall back to the current station when there is no customer link. Never add
    // the synthetic combined station as an individual option.
    if (!isCombined || views.length === 0) push(station);
    views.sort((a, b) => a.name.localeCompare(b.name));

    const options: StationOption[] = [];
    if (views.length > 1) {
      options.push({
        value: `${COMBINED_PREFIX}${customerId}`,
        label: `All stations (${views.length})`,
        combined: true
      });
    }
    for (const view of views) {
      options.push({
        value: view.id || view.name,
        label: view.name,
        view
      });
    }
    return options;
  }, [station, customerStations, opsStations, combinedCustomerId, isCombined]);

  const marginPerLitre = station?.profitable !== false ? station?.margin || 0 : 0;

  // ---- Delivery rows billed to this station (or every station in combined mode).
  const allDeliveryRows: DeliveryRow[] = useMemo(() => {
    if (!station) return [];
    const out: DeliveryRow[] = [];
    const singleStation = scopeStations.length === 1;
    const fallbackMargin = singleStation ? marginPerLitre : customer?.profitMargin ?? 0;

    const findScopeStation = (id?: string, name?: string): StationView | undefined => {
      const key = stationKey(name);
      return scopeStations.find(
        v =>
          (!!id && !!v.id && v.id === id) ||
          (!!name && stationNameMatches(name, v.name)) ||
          (!!key && stationKey(v.name) === key)
      );
    };

    const pushRow = (
      id: string,
      date: number,
      product: string,
      litres: number,
      amount: number,
      view: StationView | undefined,
      superLitres?: number,
      dieselLitres?: number
    ) => {
      const isSplit = hasSplitHalves(superLitres, dieselLitres);
      const rate = view
        ? view.profitable !== false
          ? view.margin || 0
          : 0
        : fallbackMargin;
      out.push({
        id,
        date,
        stationName: view?.name || (isCombined ? 'Unassigned' : station.name),
        product: productLabel(product),
        litres,
        marginPerLitre: rate,
        margin: litres * rate,
        amount,
        isSplit,
        quantityLabel: isSplit ? splitLabel(superLitres, dieselLitres) : formatLitres(litres)
      });
    };

    for (const d of deliveries || []) {
      if (station.customerId && d.customerId !== station.customerId) continue;

      if (d.stationEntries && d.stationEntries.length > 0) {
        for (const e of d.stationEntries) {
          const view = findScopeStation(e.stationId, e.stationName);
          if (!view) continue;
          pushRow(
            `${d.id}-${e.stationId || e.stationName}`,
            d.date,
            e.productType || d.productType,
            e.litres || 0,
            e.amount || 0,
            view,
            e.superLitres,
            e.dieselLitres
          );
        }
        continue;
      }

      const view = findScopeStation(d.stationId, d.stationName);
      const unassigned = !d.stationId && !(d.stationName || '').trim();

      // Older untagged deliveries of a single-station customer still belong here.
      // In combined mode they are shown as unassigned rather than dropped.
      if (!view && !(singleStation && unassigned) && !(isCombined && unassigned)) continue;

      pushRow(
        d.id,
        d.date,
        d.productType,
        d.litres || 0,
        d.totalAmount || 0,
        view,
        d.superLitres,
        d.dieselLitres
      );
    }

    return out.sort((a, b) => b.date - a.date);
  }, [deliveries, station, customerStations, marginPerLitre, scopeStations, isCombined, customer]);

  // ---- Fleet fuelling recorded at this station (or every station in combined mode).
  const allFleetRows: FleetRow[] = useMemo(() => {
    if (!station) return [];
    const matchView = (name?: string) => scopeStations.find(v => stationNameMatches(name, v.name));
    return (fleetExpenses || [])
      .filter(f => !!matchView(f.station))
      .filter(f => isFleetFuelExpense(f))
      .map(f => ({
        id: f.id,
        date: f.date,
        stationName: matchView(f.station)?.name || f.station || '—',
        truck: f.carRegistration || '—',
        product: productLabel(f.product || 'Diesel'),
        quantity: f.litres || 0,
        rate:
          Number(f.rate) > 0
            ? Number(f.rate)
            : Number(f.litres) > 0
              ? (Number(f.amount) || 0) / Number(f.litres)
              : 0,
        amount: f.amount || 0
      }))
      .sort((a, b) => b.date - a.date);
  }, [fleetExpenses, station, scopeStations]);

  const inRange = (ts?: number) => {
    const t = ts || 0;
    const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;
    const toTs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : Infinity;
    return t >= fromTs && t <= toTs;
  };

  const filteredDeliveries = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allDeliveryRows.filter(r => {
      if (!inRange(r.date)) return false;
      if (productFilter !== 'all' && r.product !== productFilter) return false;
      if (!term) return true;
      return (
        r.product.toLowerCase().includes(term) ||
        r.stationName.toLowerCase().includes(term) ||
        formatReportDate(r.date).toLowerCase().includes(term)
      );
    });
  }, [allDeliveryRows, search, productFilter, dateFrom, dateTo]);

  const filteredFleet = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allFleetRows.filter(r => {
      if (!inRange(r.date)) return false;
      if (productFilter !== 'all' && r.product !== productFilter) return false;
      if (!term) return true;
      return (
        r.truck.toLowerCase().includes(term) ||
        r.stationName.toLowerCase().includes(term) ||
        r.product.toLowerCase().includes(term) ||
        formatReportDate(r.date).toLowerCase().includes(term)
      );
    });
  }, [allFleetRows, search, productFilter, dateFrom, dateTo]);

  const periodStart = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;

  // The account figures (totals, closing balance, report) follow the date
  // range only. Search and product filters narrow the ledgers, not the money.
  const periodDeliveries = useMemo(() => allDeliveryRows.filter(r => inRange(r.date)), [allDeliveryRows, dateFrom, dateTo]);
  const periodFleet = useMemo(() => allFleetRows.filter(f => inRange(f.date)), [allFleetRows, dateFrom, dateTo]);

  const customerAliases = useMemo(() => {
    const aliases = new Set<string>();
    if (customer?.id) aliases.add(customer.id);
    if (customer?.customerId) aliases.add(customer.customerId);
    if (station?.customerId) aliases.add(station.customerId);
    if (combinedCustomerId) aliases.add(combinedCustomerId);
    return aliases;
  }, [customer, station, combinedCustomerId]);

  const deliveryById = useMemo(() => {
    const map = new Map<string, Delivery>();
    deliveries.forEach(d => map.set(d.id, d));
    return map;
  }, [deliveries]);

  const invoiceById = useMemo(() => {
    const map = new Map<string, CustomerInvoice>();
    invoices.forEach(inv => {
      if (inv.id) map.set(inv.id, inv);
    });
    return map;
  }, [invoices]);

  const customerInvoices = useMemo(
    () => invoices.filter(inv => customerAliases.has(inv.customerId)),
    [invoices, customerAliases]
  );

  const isSingleStationScope = scopeStations.length <= 1;

  const stationNameByKey = useMemo(() => {
    const map = new Map<string, string>();
    scopeStations.forEach(v => map.set(stationKey(v.name), v.name));
    return map;
  }, [scopeStations]);

  /** Which station an invoice belongs to (invoice station, else its delivery). */
  const invoiceStationKey = (inv?: CustomerInvoice): string => {
    if (!inv) return '';
    if (inv.stationId) {
      const match = scopeStations.find(v => v.id === inv.stationId);
      if (match) return stationKey(match.name);
    }
    if (inv.stationName) {
      const match = scopeStations.find(v => stationNameMatches(inv.stationName, v.name));
      return stationKey(match?.name || inv.stationName);
    }
    const delivery = inv.deliveryId ? deliveryById.get(inv.deliveryId) : undefined;
    if (delivery) {
      if (delivery.stationId) {
        const match = scopeStations.find(v => v.id === delivery.stationId);
        if (match) return stationKey(match.name);
      }
      if (delivery.stationName) {
        const match = scopeStations.find(v => stationNameMatches(delivery.stationName, v.name));
        return stationKey(match?.name || delivery.stationName);
      }
    }
    if (isSingleStationScope && station) return stationKey(station.name);
    return '';
  };

  // Invoices that belong to this station's slice of the customer account.
  const scopeInvoices = useMemo(() => {
    if (!station) return [];
    if (isCombined || isSingleStationScope) return customerInvoices;
    return customerInvoices.filter(inv => {
      if (inv.stationId && station.id && inv.stationId === station.id) return true;
      if (inv.stationName && stationNameMatches(inv.stationName, station.name)) return true;
      const delivery = inv.deliveryId ? deliveryById.get(inv.deliveryId) : undefined;
      if (!delivery) return false;
      if (delivery.stationId && station.id && delivery.stationId === station.id) return true;
      if (stationNameMatches(delivery.stationName, station.name)) return true;
      if (delivery.stationEntries?.length === 1) {
        return stationNameMatches(delivery.stationEntries[0].stationName, station.name);
      }
      return false;
    });
  }, [customerInvoices, station, isCombined, isSingleStationScope, deliveryById]);

  // Payments are customer-level. FIFO allocations tell us how much of each
  // payment settled this station's invoices for a multi-station customer.
  const allPaymentRows: PaymentRow[] = useMemo(() => {
    if (!station) return [];
    const scopeInvoiceIds = new Set(scopeInvoices.map(inv => inv.id).filter(Boolean) as string[]);
    return payments
      .filter(p => customerAliases.has(p.customerId))
      .map(p => {
        const fullAmount = p.amount || 0;
        const allocations = p.allocations || [];
        let amount = fullAmount;
        let stationName = isCombined ? 'Customer account' : station.name;
        let invoiceNumbers = allocations.map(a => a.invoiceNumber).join(', ');

        if (!isCombined && !isSingleStationScope) {
          const parts = allocations.filter(a => scopeInvoiceIds.has(a.invoiceId));
          amount = parts.reduce((sum, a) => sum + (a.amount || 0), 0);
          invoiceNumbers = parts.map(a => a.invoiceNumber).join(', ');
        } else if (isCombined && allocations.length > 0) {
          const names = new Set<string>();
          allocations.forEach(a => {
            const key = invoiceStationKey(invoiceById.get(a.invoiceId));
            names.add(stationNameByKey.get(key) || 'Unassigned');
          });
          stationName = names.size > 0 ? Array.from(names).join(' • ') : 'Customer account';
        }

        return {
          id: p.id,
          date: p.date,
          amount,
          stationName,
          invoiceNumbers
        };
      })
      .filter(p => p.amount > 0.005)
      .sort((a, b) => b.date - a.date);
  }, [payments, station, customerAliases, scopeInvoices, isCombined, isSingleStationScope, invoiceById, stationNameByKey]);

  const periodPayments = useMemo(
    () => allPaymentRows.filter(p => inRange(p.date)),
    [allPaymentRows, dateFrom, dateTo]
  );

  const periodPaymentRecords = useMemo(
    () => payments.filter(p => customerAliases.has(p.customerId) && inRange(p.date)),
    [payments, customerAliases, dateFrom, dateTo]
  );

  const filteredPayments = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allPaymentRows.filter(p => {
      if (!inRange(p.date)) return false;
      if (!term) return true;
      return (
        (p.invoiceNumbers || '').toLowerCase().includes(term) ||
        (p.stationName || '').toLowerCase().includes(term) ||
        dateLabel(p.date).toLowerCase().includes(term)
      );
    });
  }, [allPaymentRows, search, dateFrom, dateTo]);

  const paymentsTotal = periodPayments.reduce((sum, p) => sum + p.amount, 0);

  const customerOpening = customer?.openingBalance
    ? customer.openingBalanceType === 'advance'
      ? -customer.openingBalance
      : customer.openingBalance
    : 0;

  // Adjustments are recorded on the customer profile (not per station), so they
  // belong to the whole account. Only surface them when the report covers the
  // whole customer (combined view or a single-station customer) so they are not
  // counted once for every station of a multi-station customer.
  const customerAdjustments = useMemo<Adjustment[]>(
    () =>
      isCombined || isSingleStationScope
        ? adjustments.filter(a => customerAliases.has(a.customerId))
        : [],
    [adjustments, customerAliases, isCombined, isSingleStationScope]
  );

  const periodAdjustments = useMemo(
    () => customerAdjustments.filter(a => inRange(a.date)),
    [customerAdjustments, dateFrom, dateTo]
  );

  const adjustmentsTotal = periodAdjustments.reduce((sum, a) => sum + adjustmentSigned(a), 0);

  const openingInRange = (ts?: number) => (ts || 0) < periodStart;

  // Opening balance for the period: customer opening for the whole account,
  // or the station's own running balance for a multi-station customer.
  const statementOpening = useMemo(() => {
    const opening = isCombined || isSingleStationScope ? customerOpening : 0;
    const deliveriesBefore = allDeliveryRows
      .filter(r => openingInRange(r.date))
      .reduce((sum, r) => sum + r.amount, 0);
    const paymentsBefore = allPaymentRows
      .filter(p => openingInRange(p.date))
      .reduce((sum, p) => sum + p.amount, 0);
    const adjustmentsBefore = customerAdjustments
      .filter(a => openingInRange(a.date))
      .reduce((sum, a) => sum + adjustmentSigned(a), 0);
    return opening + deliveriesBefore - paymentsBefore + adjustmentsBefore;
  }, [
    isCombined,
    isSingleStationScope,
    customerOpening,
    periodStart,
    allDeliveryRows,
    allPaymentRows,
    customerAdjustments
  ]);

  // One chronological ledger: deliveries, fleet fuelling, payments and
  // adjustments share the same columns, with a running closing balance.
  const statementRows = useMemo<LedgerRow[]>(() => {
    if (!station) return [];
    const events = [
      ...periodDeliveries.map(r => ({
        kind: 'delivery' as const,
        id: `delivery-${r.id}`,
        date: r.date,
        stationName: r.stationName,
        product: r.product,
        quantity: r.litres,
        quantityLabel: r.isSplit ? r.quantityLabel : undefined,
        margin: r.margin,
        value: r.amount,
        fleet: 0,
        payment: 0,
        adjustment: 0,
        sortOrder: 0
      })),
      ...periodFleet.map(f => ({
        kind: 'fleet' as const,
        id: `fleet-${f.id}`,
        date: f.date,
        stationName: f.stationName,
        product: f.product,
        quantity: f.quantity,
        quantityLabel: undefined,
        margin: 0,
        value: 0,
        fleet: f.amount,
        payment: 0,
        adjustment: 0,
        sortOrder: 1
      })),
      ...periodPayments.map(p => ({
        kind: 'payment' as const,
        id: `payment-${p.id}`,
        date: p.date,
        stationName: p.stationName,
        product: p.invoiceNumbers ? `Payment · Inv ${p.invoiceNumbers}` : 'Payment received',
        quantity: 0,
        quantityLabel: undefined,
        margin: 0,
        value: 0,
        fleet: 0,
        payment: p.amount,
        adjustment: 0,
        sortOrder: 2
      })),
      ...periodAdjustments.map(a => ({
        kind: 'adjustment' as const,
        id: `adjustment-${a.id}`,
        date: a.date,
        stationName: isCombined ? 'Customer account' : station.name,
        product: a.description || (a.type === 'debit' ? 'Adjustment (debit)' : 'Adjustment (credit)'),
        quantity: 0,
        quantityLabel: undefined,
        margin: 0,
        value: 0,
        fleet: 0,
        payment: 0,
        adjustment: adjustmentSigned(a),
        sortOrder: 3
      }))
    ].sort((a, b) => a.date - b.date || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

    let balance = statementOpening;
    const running: LedgerRow[] = events.map(event => {
      // Fleet fuelling is an internal cost and does not change the customer's
      // account balance; deliveries, payments and adjustments do.
      balance += event.value + event.adjustment - event.payment;
      return {
        id: event.id,
        kind: event.kind,
        date: event.date,
        stationName: event.stationName,
        product: event.product,
        quantity: event.quantity,
        quantityLabel: event.quantityLabel,
        margin: event.margin,
        value: event.value,
        fleet: event.fleet,
        payment: event.payment,
        adjustment: event.adjustment,
        balance
      };
    });

    if (Math.abs(statementOpening) > 0.005) {
      running.unshift({
        id: 'opening',
        kind: 'opening',
        date: 0,
        stationName: isCombined ? 'All stations' : station.name,
        product: 'Opening balance',
        quantity: 0,
        quantityLabel: undefined,
        margin: 0,
        value: 0,
        fleet: 0,
        payment: 0,
        adjustment: 0,
        balance: statementOpening
      });
    }
    return running;
  }, [
    station,
    periodDeliveries,
    periodFleet,
    periodPayments,
    periodAdjustments,
    statementOpening,
    isCombined
  ]);

  const closingBalance =
    statementRows.length > 0 ? statementRows[statementRows.length - 1].balance : statementOpening;

  // ---- Per-station summary for combined customer reports.
  const stationSummaries = useMemo<StationSummaryRow[]>(() => {
    if (!isCombined) return [];

    const map = new Map<string, StationSummaryRow>();
    const ensure = (key: string, name: string) => {
      const safeKey = key || stationKey(name) || name || 'unassigned';
      let row = map.get(safeKey);
      if (!row) {
        row = {
          key: safeKey,
          stationName: name || 'Unassigned',
          deliveriesQty: 0,
          deliveriesValue: 0,
          deliveriesProfit: 0,
          fleetWhiteOilLitres: 0,
          fleetOtherLitres: 0,
          fleetAmount: 0,
          payments: 0,
          adjustments: 0,
          closingBalance: 0,
          profitPayable: 0
        };
        map.set(safeKey, row);
      }
      return row;
    };

    // Seed every station of the customer so stations with no activity still appear.
    scopeStations.forEach(view => ensure(stationKey(view.name), view.name));

    periodDeliveries.forEach(r => {
      const row = ensure(stationKey(r.stationName), r.stationName);
      row.deliveriesQty += r.litres;
      row.deliveriesValue += r.amount;
      row.deliveriesProfit += r.margin;
    });

    periodFleet.forEach(f => {
      const row = ensure(stationKey(f.stationName), f.stationName);
      if (isWhiteOilProduct(f.product)) {
        row.fleetWhiteOilLitres += f.quantity;
      } else {
        row.fleetOtherLitres += f.quantity;
      }
      row.fleetAmount += f.amount;
    });

    // Split customer payments back to the station invoices they settled.
    periodPaymentRecords.forEach(p => {
      (p.allocations || []).forEach(allocation => {
        const inv = invoiceById.get(allocation.invoiceId);
        const key = invoiceStationKey(inv) || 'unassigned';
        const name = stationNameByKey.get(key) || inv?.stationName || 'Unassigned';
        const row = ensure(key, name);
        row.payments += allocation.amount || 0;
      });
    });

    const rows = Array.from(map.values()).map(row => ({
      ...row,
      closingBalance: row.deliveriesValue - row.payments + row.adjustments,
      profitPayable: row.deliveriesProfit - row.fleetAmount
    }));

    const allocated = rows.reduce((sum, row) => sum + row.payments, 0);
    const unallocated = paymentsTotal - allocated;

    if (Math.abs(statementOpening) > 0.005) {
      rows.push({
        key: 'opening',
        stationName: 'Opening balance',
        deliveriesQty: 0,
        deliveriesValue: 0,
        deliveriesProfit: 0,
        fleetWhiteOilLitres: 0,
        fleetOtherLitres: 0,
        fleetAmount: 0,
        payments: 0,
        adjustments: 0,
        closingBalance: statementOpening,
        profitPayable: 0,
        synthetic: true
      });
    }

    if (Math.abs(adjustmentsTotal) > 0.005) {
      rows.push({
        key: 'adjustments',
        stationName: 'Adjustments (net)',
        deliveriesQty: 0,
        deliveriesValue: 0,
        deliveriesProfit: 0,
        fleetWhiteOilLitres: 0,
        fleetOtherLitres: 0,
        fleetAmount: 0,
        payments: 0,
        adjustments: adjustmentsTotal,
        closingBalance: adjustmentsTotal,
        profitPayable: 0,
        synthetic: true
      });
    }

    if (Math.abs(unallocated) > 0.005) {
      rows.push({
        key: 'unallocated',
        stationName: 'Unallocated payments',
        deliveriesQty: 0,
        deliveriesValue: 0,
        deliveriesProfit: 0,
        fleetWhiteOilLitres: 0,
        fleetOtherLitres: 0,
        fleetAmount: 0,
        payments: unallocated,
        adjustments: 0,
        closingBalance: -unallocated,
        profitPayable: 0,
        synthetic: true
      });
    }

    return rows.sort((a, b) => {
      if (!!a.synthetic !== !!b.synthetic) return a.synthetic ? 1 : -1;
      return a.stationName.localeCompare(b.stationName);
    });
  }, [
    isCombined,
    scopeStations,
    periodDeliveries,
    periodFleet,
    periodPaymentRecords,
    invoiceById,
    stationNameByKey,
    paymentsTotal,
    adjustmentsTotal,
    statementOpening
  ]);

  const stationSummaryTotals = useMemo(
    () =>
      stationSummaries.reduce(
        (sum, row) => ({
          deliveriesQty: sum.deliveriesQty + row.deliveriesQty,
          deliveriesValue: sum.deliveriesValue + row.deliveriesValue,
          deliveriesProfit: sum.deliveriesProfit + row.deliveriesProfit,
          fleetWhiteOilLitres: sum.fleetWhiteOilLitres + row.fleetWhiteOilLitres,
          fleetOtherLitres: sum.fleetOtherLitres + row.fleetOtherLitres,
          fleetAmount: sum.fleetAmount + row.fleetAmount,
          payments: sum.payments + row.payments,
          adjustments: sum.adjustments + row.adjustments,
          closingBalance: sum.closingBalance + row.closingBalance,
          profitPayable: sum.profitPayable + row.profitPayable
        }),
        {
          deliveriesQty: 0,
          deliveriesValue: 0,
          deliveriesProfit: 0,
          fleetWhiteOilLitres: 0,
          fleetOtherLitres: 0,
          fleetAmount: 0,
          payments: 0,
          adjustments: 0,
          closingBalance: 0,
          profitPayable: 0
        }
      ),
    [stationSummaries]
  );

  const productOptions = useMemo(() => {
    const set = new Set<string>();
    (ledgerView === 'fleet' ? allFleetRows : allDeliveryRows).forEach(r => {
      if (r.product) set.add(r.product);
    });
    return Array.from(set).sort();
  }, [ledgerView, allDeliveryRows, allFleetRows]);

  const totals = useMemo(() => {
    const totalLitres = periodDeliveries.reduce((s, r) => s + r.litres, 0);
    const totalAmount = periodDeliveries.reduce((s, r) => s + r.amount, 0);
    const totalMargin = periodDeliveries.reduce((s, r) => s + r.margin, 0);
    const fleetTotal = periodFleet.reduce((s, f) => s + f.amount, 0);
    const fleetLitres = periodFleet.reduce((s, f) => s + f.quantity, 0);
    return {
      totalLitres,
      totalAmount,
      totalMargin,
      count: periodDeliveries.length,
      fleetTotal,
      fleetLitres,
      fleetCount: periodFleet.length,
      netPosition: totalMargin - fleetTotal,
      effectiveMargin: totalLitres > 0 ? totalMargin / totalLitres : marginPerLitre,
      closingBalance,
      paymentsTotal,
      adjustmentsTotal,
      profitPayable: totalMargin - fleetTotal
    };
  }, [periodDeliveries, periodFleet, marginPerLitre, closingBalance, paymentsTotal, adjustmentsTotal]);

  const chartData = useMemo(() => {
    const byDay = new Map<string, { label: string; quantity: number; amount: number; ts: number }>();
    const source =
      ledgerView === 'fleet'
        ? filteredFleet.map(r => ({ date: r.date, quantity: r.quantity, amount: r.amount }))
        : filteredDeliveries.map(r => ({ date: r.date, quantity: r.litres, amount: r.amount }));

    for (const r of source) {
      if (!r.date) continue;
      const dt = new Date(r.date);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      let entry = byDay.get(key);
      if (!entry) {
        entry = { label: format(dt, 'dd MMM'), quantity: 0, amount: 0, ts: dt.getTime() };
        byDay.set(key, entry);
      }
      entry.quantity += r.quantity;
      entry.amount += r.amount;
    }
    return Array.from(byDay.values()).sort((a, b) => a.ts - b.ts);
  }, [ledgerView, filteredDeliveries, filteredFleet]);

  const isFleet = ledgerView === 'fleet';

  const openExportDialog = () => {
    const stationLabel = (isCombined
      ? `all-${customer?.name || 'stations'}`
      : station?.name || 'station'
    )
      .replace(/\s+/g, '-')
      .toLowerCase();

    let headers: string[] = [];
    let rows: any[][] = [];
    let filename = `${stationLabel}-statement`;

    if (ledgerView === 'payments') {
      headers = ['Date', ...(isCombined ? ['Station'] : []), 'Invoice(s)', 'Amount (KES)'];
      rows = filteredPayments.map(p => [
        dateLabel(p.date),
        ...(isCombined ? [p.stationName] : []),
        p.invoiceNumbers || '—',
        p.amount.toFixed(2)
      ]);
      filename = `${stationLabel}-payments`;
    } else if (ledgerView === 'statement') {
      headers = [
        'Date',
        ...(isCombined ? ['Station'] : []),
        'Product',
        'Quantity',
        'Margin (KES)',
        'Value (KES)',
        'Fleet Fuelling (KES)',
        'Payment (KES)',
        'Adjustment (KES)',
        'Closing Balance (KES)'
      ];
      rows = statementRows.map(r => [
        r.date ? dateLabel(r.date) : 'Opening',
        ...(isCombined ? [r.stationName] : []),
        r.product,
        r.quantity > 0 ? r.quantityLabel || r.quantity.toFixed(2) : '',
        r.margin ? r.margin.toFixed(2) : '',
        r.value ? r.value.toFixed(2) : '',
        r.fleet ? r.fleet.toFixed(2) : '',
        r.payment ? r.payment.toFixed(2) : '',
        r.adjustment ? r.adjustment.toFixed(2) : '',
        r.balance.toFixed(2)
      ]);
      filename = `${stationLabel}-statement`;
    } else if (ledgerView === 'fleet') {
      headers = [
        'Date',
        ...(isCombined ? ['Station'] : []),
        'Truck',
        'Product',
        'Quantity (Litres)',
        'Rate (KES/L)',
        'Amount (KES)'
      ];
      rows = filteredFleet.map(f => [
        dateLabel(f.date),
        ...(isCombined ? [f.stationName] : []),
        f.truck,
        f.product,
        f.quantity.toFixed(2),
        f.rate > 0 ? f.rate.toFixed(2) : '',
        f.amount.toFixed(2)
      ]);
      filename = `${stationLabel}-fleet-fuelling`;
    } else {
      headers = [
        'Date',
        ...(isCombined ? ['Station'] : []),
        'Product',
        'Quantity (Litres)',
        'Rate (KES/L)',
        'Margin (KES)',
        'Amount (KES)'
      ];
      rows = filteredDeliveries.map(r => [
        dateLabel(r.date),
        ...(isCombined ? [r.stationName] : []),
        r.product,
        r.isSplit ? r.quantityLabel : r.litres.toFixed(2),
        r.litres > 0 ? (r.amount / r.litres).toFixed(2) : '',
        r.margin.toFixed(2),
        r.amount.toFixed(2)
      ]);
      filename = `${stationLabel}-deliveries`;
    }

    setExportData({ headers, rows, filename });
    setExportDialogOpen(true);
  };

  const handleExport = async (exportFormat: 'pdf' | 'xls' | 'csv') => {
    if (!exportData) return;
    const { headers, rows, filename } = exportData;

    if (exportFormat === 'csv') {
      const csv = [headers, ...rows]
        .map(cols => cols.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${filename}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } else if (exportFormat === 'xls') {
      const tableHtml = `
        <html>
          <head><meta charset="utf-8"></head>
          <body>
            <table border="1">
              <thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
              <tbody>
                ${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}
              </tbody>
            </table>
          </body>
        </html>
      `;
      const blob = new Blob([tableHtml], { type: 'application/vnd.ms-excel' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${filename}.xls`;
      link.click();
      URL.revokeObjectURL(url);
    } else if (exportFormat === 'pdf') {
      const stationLabel = isCombined
        ? `All ${customer?.name || 'Stations'}`
        : station?.name || 'Station';
      const customerName = customer?.name || 'Customer';
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

      const deliveryProfit = totals.totalMargin;
      const deliveryAmount = totals.totalAmount;
      const deliveryQty = totals.totalLitres;
      const fleetSpend = totals.fleetTotal;
      const fleetQty = totals.fleetLitres;
      const profitPayable = deliveryProfit - fleetSpend;
      const payments = paymentsTotal;
      const closing = closingBalance;
      const showStationColumn = isCombined;

      const fmtMoney = (value: number) =>
        `KES ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const fmtQty = (value: number) =>
        `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;
      const fmtNum = (value: number) =>
        value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      const whiteOilLitres = periodFleet
        .filter(f => isWhiteOilProduct(f.product))
        .reduce((sum, f) => sum + f.quantity, 0);
      const otherLitres = Math.max(0, fleetQty - whiteOilLitres);

      const currentY = await setupPdfHeader({
        doc,
        title: 'CUSTOMER STATEMENT',
        leftBoxLines: [
          'Loruk Energy Limited',
          isCombined ? `Scope: All ${scopeStations.length} stations` : `Station: ${stationLabel}`,
          `Customer: ${customerName}`,
          dateFrom || dateTo
            ? `Period: ${dateFrom || 'start'} to ${dateTo || 'today'}`
            : 'Period: All records',
          'P.O BOX 342'
        ].filter(Boolean),
        rightBoxLines: [
          { label: 'Payments :', value: fmtMoney(payments) },
          { label: 'Closing Balance :', value: fmtMoney(closing) }
        ]
      });

      const headStyles = {
        fillColor: [245, 245, 245] as [number, number, number],
        textColor: [0, 0, 0] as [number, number, number],
        fontStyle: 'bold' as const,
        lineWidth: 0.1,
        lineColor: [200, 200, 200] as [number, number, number]
      };
      const bodyStyles = {
        textColor: [0, 0, 0] as [number, number, number],
        lineWidth: 0.1,
        lineColor: [200, 200, 200] as [number, number, number],
        fontSize: 6.5,
        cellPadding: 1.2
      };
      const tableMargin = { left: 14, right: 14 };
      const sectionTitle = (label: string, y: number) => {
        doc.setTextColor(0, 0, 0);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.text(label.toUpperCase(), 14, y);
        doc.setFont('helvetica', 'normal');
        return y + 4;
      };

      // ---- Page 1: calm summary panels (no chart).
      const panelGap = 4;
      const panelWidth = (210 - 14 * 2 - panelGap) / 2;
      const panelHeight = 38;
      const panelTop = currentY + 12;
      const panelXs = [14, 14 + panelWidth + panelGap];
      const panelYs = [panelTop, panelTop + panelHeight + panelGap];

      const drawPanelShell = (
        x: number,
        y: number,
        title: string,
        accent: [number, number, number],
        fill: [number, number, number]
      ) => {
        doc.setFillColor(...fill);
        doc.setDrawColor(224, 224, 228);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, y, panelWidth, panelHeight, 2, 2, 'FD');

        doc.setFillColor(...accent);
        doc.roundedRect(x, y, panelWidth, 9, 2, 2, 'F');
        doc.setFillColor(...fill);
        doc.rect(x, y + 6, panelWidth, 3, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);
        doc.text(title.toUpperCase(), x + 4, y + 6);
      };

      const drawRow = (x: number, y: number, rowY: number, label: string, value: string) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(90, 90, 95);
        doc.text(label, x + 4, rowY);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(30, 35, 40);
        doc.text(value, x + panelWidth - 4, rowY, { align: 'right' });
      };

      drawPanelShell(panelXs[0], panelYs[0], 'Deliveries', [16, 122, 87], [240, 253, 247]);
      drawRow(panelXs[0], panelYs[0], panelYs[0] + 18, 'Total quantity delivered', fmtQty(deliveryQty));
      drawRow(panelXs[0], panelYs[0], panelYs[0] + 27, 'Total value', fmtMoney(deliveryAmount));
      drawRow(panelXs[0], panelYs[0], panelYs[0] + 36, 'Total margin', fmtMoney(deliveryProfit));

      drawPanelShell(panelXs[1], panelYs[0], 'Fleet Fuelling', [67, 56, 202], [245, 243, 255]);
      drawRow(panelXs[1], panelYs[0], panelYs[0] + 18, 'White oils (litres)', fmtQty(whiteOilLitres));
      drawRow(panelXs[1], panelYs[0], panelYs[0] + 27, 'Other products (litres)', fmtQty(otherLitres));
      drawRow(panelXs[1], panelYs[0], panelYs[0] + 36, 'Total amount (VAT incl.)', fmtMoney(fleetSpend));

      drawPanelShell(panelXs[0], panelYs[1], 'Payments & Balance', [15, 118, 110], [240, 253, 250]);
      drawRow(panelXs[0], panelYs[1], panelYs[1] + 18, 'Total payments received', fmtMoney(payments));
      drawRow(panelXs[0], panelYs[1], panelYs[1] + 27, 'Adjustments (net)', fmtMoney(adjustmentsTotal));
      drawRow(panelXs[0], panelYs[1], panelYs[1] + 36, 'Closing balance', fmtMoney(closing));

      drawPanelShell(panelXs[1], panelYs[1], 'Margin Payable to Trucks', [180, 83, 9], [255, 250, 240]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(profitPayable >= 0 ? 180 : 190, profitPayable >= 0 ? 83 : 30, profitPayable >= 0 ? 9 : 45);
      doc.text(fmtMoney(profitPayable), panelXs[1] + panelWidth / 2, panelYs[1] + 19, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.3);
      doc.setTextColor(110, 110, 115);
      doc.text('Delivery margin minus fleet consumption', panelXs[1] + panelWidth / 2, panelYs[1] + 26, {
        align: 'center'
      });
      doc.setDrawColor(235, 225, 210);
      doc.line(panelXs[1] + 6, panelYs[1] + 30, panelXs[1] + panelWidth - 6, panelYs[1] + 30);
      drawRow(
        panelXs[1],
        panelYs[1],
        panelYs[1] + 36,
        'Delivery margin / Less fleet',
        `${fmtNum(deliveryProfit)} / ${fmtNum(fleetSpend)}`
      );

      const noteY = panelYs[1] + panelHeight + 10;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(95, 95, 100);
      doc.text(
        isCombined
          ? `Prepared for ${customerName}. One ledger combines ${scopeStations.length} stations — deliveries, fleet fuelling, payments, adjustments and the running closing balance.`
          : `Prepared for ${customerName}. Deliveries, fleet fuelling, payments and adjustments share one ledger; the balance runs in the final column.`,
        14,
        noteY,
        { maxWidth: 182 }
      );

      // ---- Station summary (combined customers) on page 2.
      let cursor = noteY + 10;
      if (isCombined && stationSummaries.length > 0) {
        doc.addPage();
        cursor = sectionTitle('STATION SUMMARY', 18);
        doc.setFontSize(7);
        doc.setTextColor(95, 95, 100);
        doc.text('Deliveries, fleet consumption, payments, adjustments and closing balance for every station.', 14, cursor);
        cursor += 4;

        const summaryBody = stationSummaries.map(row => [
          row.stationName,
          fmtNum(row.deliveriesQty),
          fmtNum(row.deliveriesValue),
          fmtNum(row.deliveriesProfit),
          fmtNum(row.fleetAmount),
          fmtNum(row.payments),
          fmtNum(row.adjustments),
          fmtNum(row.closingBalance),
          fmtNum(row.profitPayable)
        ]);
        summaryBody.push([
          'Total',
          fmtNum(stationSummaryTotals.deliveriesQty),
          fmtNum(stationSummaryTotals.deliveriesValue),
          fmtNum(stationSummaryTotals.deliveriesProfit),
          fmtNum(stationSummaryTotals.fleetAmount),
          fmtNum(stationSummaryTotals.payments),
          fmtNum(stationSummaryTotals.adjustments),
          fmtNum(stationSummaryTotals.closingBalance),
          fmtNum(stationSummaryTotals.profitPayable)
        ]);

        autoTable(doc, {
          startY: cursor,
          theme: 'grid',
          margin: tableMargin,
          head: [[
            'Station',
            'Deliveries (L)',
            'Value (KES)',
            'Margin (KES)',
            'Fleet (KES)',
            'Payments (KES)',
            'Adjustments (KES)',
            'Balance (KES)',
            'Payable (KES)'
          ]],
          body: summaryBody,
          headStyles: { ...headStyles, fontSize: 5.4 },
          bodyStyles: { ...bodyStyles, fontSize: 5.6 },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
            6: { halign: 'right' },
            7: { halign: 'right' },
            8: { halign: 'right' }
          },
          didParseCell: data => {
            if (data.section === 'body' && data.row.index === summaryBody.length - 1) {
              data.cell.styles.fontStyle = 'bold';
              data.cell.styles.fillColor = [245, 245, 245];
            }
          }
        });

        cursor = (doc as any).lastAutoTable.finalY + 8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(0, 0, 0);
        doc.text(`Closing balance carried forward: ${fmtMoney(closing)}`, 14, cursor);
        cursor += 10;
      }

      // ---- Unified ledger: deliveries, fleet fuelling, payments and adjustments.
      // Keep it flowing from the summary on page 1 (no forced page break), so the
      // report reads as one document; autoTable repeats the header when it wraps.
      if (cursor > 240) {
        doc.addPage();
        cursor = 18;
      }

      cursor = sectionTitle('CUSTOMER LEDGER', cursor);
      doc.setFontSize(7);
      doc.setTextColor(95, 95, 100);
      doc.text(
        'Deliveries, fleet fuelling, payments and adjustments in one table; the closing balance runs in the final column.',
        14,
        cursor
      );
      cursor += 4;

      const ledgerHead = [
        'Date',
        ...(showStationColumn ? ['Station'] : []),
        'Product',
        'Qty (L)',
        'Margin (KES)',
        'Value (KES)',
        'Fleet Fuelling (KES)',
        'Payment (KES)',
        'Adjustment (KES)',
        'Closing (KES)'
      ];
      const ledgerBody = statementRows.map(row => [
        row.date ? dateLabel(row.date) : 'Opening',
        ...(showStationColumn ? [row.stationName] : []),
        row.product,
        row.quantity > 0 ? row.quantityLabel || fmtNum(row.quantity) : '',
        row.margin ? fmtNum(row.margin) : '',
        row.value ? fmtNum(row.value) : '',
        row.fleet ? fmtNum(row.fleet) : '',
        row.payment ? fmtNum(row.payment) : '',
        row.adjustment ? `${row.adjustment > 0 ? '+' : ''}${fmtNum(row.adjustment)}` : '',
        fmtNum(row.balance)
      ]);

      if (ledgerBody.length === 0) {
        doc.setFontSize(9);
        doc.setTextColor(0, 0, 0);
        doc.text('No ledger records match the current filters.', 14, cursor + 6);
        cursor += 12;
      } else {
        const ledgerColumnStyles: any = showStationColumn
          ? {
              0: { cellWidth: 17 },
              1: { cellWidth: 21 },
              2: { cellWidth: 24 },
              3: { cellWidth: 12, halign: 'right' },
              4: { cellWidth: 14, halign: 'right' },
              5: { cellWidth: 19, halign: 'right' },
              6: { cellWidth: 19, halign: 'right' },
              7: { cellWidth: 16, halign: 'right' },
              8: { cellWidth: 16, halign: 'right' },
              9: { cellWidth: 18, halign: 'right' }
            }
          : {
              0: { cellWidth: 19 },
              1: { cellWidth: 31 },
              2: { cellWidth: 13, halign: 'right' },
              3: { cellWidth: 16, halign: 'right' },
              4: { cellWidth: 21, halign: 'right' },
              5: { cellWidth: 21, halign: 'right' },
              6: { cellWidth: 18, halign: 'right' },
              7: { cellWidth: 18, halign: 'right' },
              8: { cellWidth: 21, halign: 'right' }
            };

        autoTable(doc, {
          startY: cursor,
          theme: 'grid',
          margin: tableMargin,
          head: [ledgerHead],
          body: ledgerBody,
          headStyles: { ...headStyles, fontSize: 5.8 },
          bodyStyles: { ...bodyStyles, fontSize: 6 },
          columnStyles: ledgerColumnStyles
        });
        cursor = (doc as any).lastAutoTable.finalY + 7;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(0, 0, 0);
      doc.text(`Total payments: ${fmtMoney(payments)}`, 14, cursor);
      doc.text(`Adjustments (net): ${fmtMoney(adjustmentsTotal)}`, 82, cursor);
      doc.text(`Closing balance: ${fmtMoney(closing)}`, 148, cursor);
      cursor += 8;

      // ---- One totals block at the bottom, never repeated per page.
      if (cursor > 232) {
        doc.addPage();
        cursor = 18;
      }
      cursor = sectionTitle('REPORT TOTALS', cursor);
      autoTable(doc, {
        startY: cursor,
        theme: 'grid',
        margin: tableMargin,
        head: [[
          'Deliveries (L)',
          'Deliveries Value',
          'Delivery Margin',
          'Fleet (L)',
          'Fleet Amount',
          'Payments',
          'Adjustments',
          'Closing Balance',
          'Margin Payable'
        ]],
        body: [[
          fmtNum(deliveryQty),
          fmtNum(deliveryAmount),
          fmtNum(deliveryProfit),
          fmtNum(fleetQty),
          fmtNum(fleetSpend),
          fmtNum(payments),
          fmtNum(adjustmentsTotal),
          fmtNum(closing),
          fmtNum(profitPayable)
        ]],
        headStyles: { ...headStyles, fontSize: 5.4 },
        bodyStyles: { ...bodyStyles, fontSize: 7.5, fontStyle: 'bold' },
        columnStyles: {
          0: { halign: 'right' },
          1: { halign: 'right' },
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right' },
          5: { halign: 'right' },
          6: { halign: 'right' },
          7: { halign: 'right' },
          8: { halign: 'right' }
        }
      });
      cursor = (doc as any).lastAutoTable.finalY + 10;

      addPdfFooter(doc, cursor, stationLabel, 'P.O BOX 342');
      doc.save(`${filename}.pdf`);
    }
  };

  if ((stationsLoadingGuard(opsLoading, customerStationsLoading)) || deliveriesLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-500" />
      </div>
    );
  }

  if (!station) {
    return (
      <div className="glass-panel border border-theme-border rounded-2xl p-10 text-center space-y-4">
        <Building2 className="w-14 h-14 text-emerald-400 mx-auto" />
        <h2 className="text-xl font-black text-theme-text">Station not found</h2>
        {onBack && (
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-lg text-sm font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
        )}
      </div>
    );
  }

  const rateLabel = totals.totalLitres > 0 ? `${formatCurrency(totals.totalAmount / totals.totalLitres)}/L` : '—';
  const fmt2 = (value: number) =>
    value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="glass-panel border border-theme-border rounded-2xl p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            {onBack && (
              <button
                onClick={onBack}
                className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-theme-text-muted hover:text-white border border-theme-border transition-all cursor-pointer shrink-0"
                title="Back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Gauge className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-[10px] uppercase tracking-widest bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded-md font-bold border border-emerald-500/25">
                  {station.code || 'STATION'}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border bg-emerald-500/10 text-emerald-400 border-emerald-500/25">
                  ● {station.status === 'inactive' ? 'INACTIVE' : 'OPERATING'}
                </span>
                {isCombined ? (
                  <span className="inline-flex items-center gap-1 text-xs text-theme-text-muted font-medium">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    {scopeStations.length} stations
                  </span>
                ) : (
                  station.location && (
                    <span className="inline-flex items-center gap-1 text-xs text-theme-text-muted font-medium">
                      <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                      {station.location}
                    </span>
                  )
                )}
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                    station.profitable
                      ? 'bg-violet-500/10 text-violet-300 border-violet-500/25'
                      : 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                  }`}
                >
                  {isCombined ? <Building2 className="w-2.5 h-2.5" /> : <Percent className="w-2.5 h-2.5" />}
                  {isCombined
                    ? 'Combined view'
                    : station.profitable
                      ? 'Margin tracked'
                      : 'Margin off'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-theme-text tracking-tight mt-1 truncate">
                {station.name}
              </h1>
              <p className="text-[11px] text-theme-text-muted font-medium">
                {station.tradingAs || 'T/A Loruk Energy Ltd'}
                {station.poBox ? ` • ${station.poBox}` : ''}
                {customer ? ` • ${customer.name}` : ''}
                {isCombined ? ` • ${scopeStations.length} stations combined` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            {stationOptions.length > 1 && onNavigateToStation && (
              <div className="flex items-center gap-2 bg-theme-panel border border-theme-border rounded-xl px-3 py-2">
                <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <select
                  value={isCombined ? `${COMBINED_PREFIX}${combinedCustomerId}` : station.id || station.name}
                  onChange={e => {
                    const value = e.target.value;
                    if (value.startsWith(COMBINED_PREFIX)) {
                      onNavigateToStation(
                        value,
                        customer?.name ? `All ${customer.name} stations` : 'All stations'
                      );
                      return;
                    }
                    const opt = stationOptions.find(o => o.value === value);
                    if (opt?.view) onNavigateToStation(opt.value, opt.view.name);
                  }}
                  className="bg-transparent text-xs font-bold text-theme-text focus:outline-none cursor-pointer pr-2 max-w-[190px]"
                  title="Switch station or view all stations"
                >
                  {stationOptions.map(o => (
                    <option key={o.value} value={o.value} className="bg-[#09090B] text-theme-text">
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              onClick={openExportDialog}
              className="px-3.5 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
          </div>
        </div>
      </div>

      {/* Account summary — the money picture for the selected period */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-xl p-4 border border-emerald-500/30 bg-emerald-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Delivered</p>
            <Fuel className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-emerald-400">
            {formatLitres(totals.totalLitres)} <span className="text-xs">L</span>
          </div>
          <p className="text-[10px] text-theme-text-muted">
            {totals.count} deliveries • {formatCurrency(totals.totalAmount)}
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 border border-amber-500/30 bg-amber-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Delivery Margin</p>
            <TrendingUp className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-amber-300">{formatCurrency(totals.totalMargin)}</div>
          <p className="text-[10px] text-theme-text-muted">
            Margin payable {formatCurrency(totals.profitPayable)}
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 border border-violet-500/30 bg-violet-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Fleet Fuelling</p>
            <Truck className="w-4 h-4 text-violet-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-violet-300">{formatCurrency(totals.fleetTotal)}</div>
          <p className="text-[10px] text-theme-text-muted">
            {formatLitres(totals.fleetLitres)} L • {totals.fleetCount} fills
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 border border-teal-500/30 bg-teal-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Closing Balance</p>
            <Scale className="w-4 h-4 text-teal-400" />
          </div>
          <div className={`mt-2 text-2xl font-black font-mono ${closingBalance >= 0 ? 'text-teal-300' : 'text-red-400'}`}>
            {formatCurrency(closingBalance)}
          </div>
          <p className="text-[10px] text-theme-text-muted">
            Payments {formatCurrency(paymentsTotal)}
          </p>
        </div>
      </div>

      {/* Per-station summary — combined customer view */}
      {isCombined && (
        <div className="table-colored glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-theme-border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h3 className="text-sm font-black text-theme-text tracking-tight">Station Summary</h3>
              <p className="text-[10px] text-theme-text-muted">
                Deliveries, fleet consumption, payments, adjustments and closing balance across {scopeStations.length} stations
              </p>
            </div>
            <span className="text-[10px] font-bold text-violet-300 bg-violet-500/10 border border-violet-500/25 px-2.5 py-1 rounded-lg">
              Combined · {customer?.name || 'All stations'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="modern-table">
              <thead>
                <tr className="modern-tr">
                  <th className="modern-th">Station</th>
                  <th className="modern-th text-right">Deliveries (L)</th>
                  <th className="modern-th text-right">Value (KES)</th>
                  <th className="modern-th text-right">Margin (KES)</th>
                  <th className="modern-th text-right">Fleet (KES)</th>
                  <th className="modern-th text-right">Payments (KES)</th>
                  <th className="modern-th text-right">Adjustments (KES)</th>
                  <th className="modern-th text-right">Balance (KES)</th>
                  <th className="modern-th text-right">Payable (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {stationSummaries.map(row => (
                  <tr
                    key={row.key}
                    className={`transition-colors ${row.synthetic ? 'bg-white/[0.015]' : 'hover:bg-white/[0.03]'}`}
                  >
                    <td className={`modern-td whitespace-nowrap ${row.synthetic ? 'italic text-theme-text-muted' : 'font-semibold text-theme-text'}`}>
                      {row.stationName}
                    </td>
                    <td className="modern-td text-right font-mono text-emerald-300">{fmt2(row.deliveriesQty)}</td>
                    <td className="modern-td text-right font-mono text-indigo-300">{fmt2(row.deliveriesValue)}</td>
                    <td className="modern-td text-right font-mono font-bold text-amber-300">{fmt2(row.deliveriesProfit)}</td>
                    <td className="modern-td text-right font-mono text-violet-300">{fmt2(row.fleetAmount)}</td>
                    <td className="modern-td text-right font-mono text-teal-300">{fmt2(row.payments)}</td>
                    <td className={`modern-td text-right font-mono ${row.adjustments >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>{fmt2(row.adjustments)}</td>
                    <td className={`modern-td text-right font-mono font-bold ${row.closingBalance >= 0 ? 'text-teal-300' : 'text-red-400'}`}>
                      {fmt2(row.closingBalance)}
                    </td>
                    <td className={`modern-td text-right font-mono font-bold ${row.profitPayable >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                      {fmt2(row.profitPayable)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-theme-border bg-white/[0.02]">
                <tr>
                  <td className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted">
                    Total
                  </td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-emerald-300">{fmt2(stationSummaryTotals.deliveriesQty)}</td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-indigo-300">{fmt2(stationSummaryTotals.deliveriesValue)}</td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-amber-300">{fmt2(stationSummaryTotals.deliveriesProfit)}</td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">{fmt2(stationSummaryTotals.fleetAmount)}</td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-teal-300">{fmt2(stationSummaryTotals.payments)}</td>
                  <td className={`px-4 sm:px-6 py-3 text-right font-mono font-bold ${stationSummaryTotals.adjustments >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>{fmt2(stationSummaryTotals.adjustments)}</td>
                  <td className={`px-4 sm:px-6 py-3 text-right font-mono font-bold ${stationSummaryTotals.closingBalance >= 0 ? 'text-teal-300' : 'text-red-400'}`}>
                    {fmt2(stationSummaryTotals.closingBalance)}
                  </td>
                  <td className={`px-4 sm:px-6 py-3 text-right font-mono font-bold ${stationSummaryTotals.profitPayable >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                    {fmt2(stationSummaryTotals.profitPayable)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Trend chart */}
      <div className="glass-panel border border-theme-border rounded-xl p-5 shadow-sm">
        <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-black text-theme-text tracking-tight">Trend</h3>
            <p className="text-[10px] text-theme-text-muted">Bars: quantity | Line: amount</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-theme-text-muted bg-white/[0.03] border border-theme-border px-2.5 py-1 rounded-lg">
              {isFleet ? 'Fleet fuelling' : 'Customer deliveries'}
            </span>
            <button
              type="button"
              onClick={() => setShowTrend(value => !value)}
              aria-expanded={showTrend}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
            >
              {showTrend ? 'Hide graph' : 'Show graph'}
            </button>
          </div>
        </div>
        {showTrend && (
        <div className="h-60 w-full">
          {chartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-theme-text-muted bg-white/[0.02] rounded-xl border border-dashed border-theme-border">
              Nothing recorded for this filter
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
              <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.07)" />
                <XAxis dataKey="label" fontSize={11} stroke="#94A3B8" tickLine={false} minTickGap={20} />
                <YAxis
                  yAxisId="qty"
                  fontSize={11}
                  stroke={isFleet ? '#A78BFA' : '#34D399'}
                  tickLine={false}
                  tickFormatter={v => `${Math.round(v)}L`}
                />
                <YAxis
                  yAxisId="amount"
                  orientation="right"
                  fontSize={11}
                  stroke={isFleet ? '#818CF8' : '#818CF8'}
                  tickLine={false}
                  tickFormatter={v => `K${Math.round(v / 1000)}k`}
                />
                <Tooltip
                  formatter={(value: any, name: any) =>
                    name === 'Amount'
                      ? [formatCurrency(Number(value)), 'Amount']
                      : [`${Number(value).toLocaleString()} L`, 'Quantity']
                  }
                  contentStyle={{
                    backgroundColor: 'rgba(15, 23, 42, 0.95)',
                    borderColor: isFleet ? 'rgba(139, 92, 246, 0.35)' : 'rgba(52, 211, 153, 0.3)',
                    borderRadius: '12px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                    fontWeight: 'bold'
                  }}
                />
                <Legend verticalAlign="top" height={22} iconType="circle" iconSize={9} wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }} />
                <Bar
                  yAxisId="qty"
                  dataKey="quantity"
                  name="Quantity"
                  fill={isFleet ? '#8B5CF6' : '#34D399'}
                  fillOpacity={0.55}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={36}
                />
                <Line
                  yAxisId="amount"
                  type="monotone"
                  dataKey="amount"
                  name="Amount"
                  stroke={isFleet ? '#818CF8' : '#6366F1'}
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  activeDot={{ r: 5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
        )}
      </div>

      {/* Ledger */}
      <div className="table-colored glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-theme-border flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
          <div>
            <h3 className="text-sm font-black text-theme-text tracking-tight">
              {ledgerView === 'fleet'
                ? 'Fleet Fuelling'
                : ledgerView === 'payments'
                  ? 'Customer Payments'
                  : ledgerView === 'statement'
                    ? 'Customer Statement'
                    : 'Deliveries'}
            </h3>
            <p className="text-[10px] text-theme-text-muted">
              {ledgerView === 'fleet'
                ? `${filteredFleet.length} fleet record${filteredFleet.length === 1 ? '' : 's'}`
                : ledgerView === 'payments'
                  ? `${filteredPayments.length} payment${filteredPayments.length === 1 ? '' : 's'}`
                  : ledgerView === 'statement'
                    ? `${statementRows.length} ledger line${statementRows.length === 1 ? '' : 's'} - deliveries + fleet + payments + adjustments`
                    : `${filteredDeliveries.length} delivery record${filteredDeliveries.length === 1 ? '' : 's'}`}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 bg-white/[0.03] border border-theme-border rounded-xl p-1">
              <button
                type="button"
                onClick={() => {
                  setLedgerView('deliveries');
                  setProductFilter('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  ledgerView === 'deliveries'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                Deliveries
              </button>
              <button
                type="button"
                onClick={() => {
                  setLedgerView('statement');
                  setProductFilter('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  ledgerView === 'statement'
                    ? 'bg-teal-500/15 text-teal-300'
                    : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                Customer Statement
              </button>
              <button
                type="button"
                onClick={() => {
                  setLedgerView('payments');
                  setProductFilter('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  ledgerView === 'payments'
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                Payments
              </button>
              <button
                type="button"
                onClick={() => {
                  setLedgerView('fleet');
                  setProductFilter('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  ledgerView === 'fleet'
                    ? 'bg-violet-500/15 text-violet-300'
                    : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                Fleet
              </button>
            </div>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className={filterInputClass} title="From date" />
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className={filterInputClass} title="To date" />
            {ledgerView !== 'payments' && ledgerView !== 'statement' && (
              <select
                value={productFilter}
                onChange={e => setProductFilter(e.target.value)}
                className={`${filterInputClass} cursor-pointer pr-2`}
                title="Product filter"
              >
                <option value="all" className="bg-[#09090B] text-theme-text">All products</option>
                {productOptions.map(p => (
                  <option key={p} value={p} className="bg-[#09090B] text-theme-text">{p}</option>
                ))}
              </select>
            )}
            <div className="relative w-full sm:w-56">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-text-muted" />
              <input
                type="text"
                placeholder="Filter..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-white/[0.03] border border-theme-border rounded-lg text-xs text-theme-text focus:outline-none focus:ring-1 focus:ring-emerald-500 placeholder:text-theme-text-muted"
              />
            </div>
          </div>
        </div>

        {ledgerView === 'deliveries' && (
          <div className="overflow-x-auto">
            <table className="modern-table">
              <thead>
                <tr className="modern-tr">
                  <th className="modern-th">Date</th>
                  {isCombined && <th className="modern-th">Station</th>}
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right" title="Litres, or PMS/AGO thousands for combined deliveries (e.g. 7/3)">
                    Quantity (Litres)
                  </th>
                  <th className="modern-th text-right">Rate (KES/L)</th>
                  <th className="modern-th text-right">Margin (KES)</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {filteredDeliveries.length === 0 ? (
                  <tr>
                    <td colSpan={isCombined ? 7 : 6} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No deliveries for this filter
                    </td>
                  </tr>
                ) : (
                  filteredDeliveries.map(r => (
                    <tr key={r.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {dateLabel(r.date)}
                      </td>
                      {isCombined && (
                        <td className="modern-td text-xs text-theme-text whitespace-nowrap">{r.stationName}</td>
                      )}
                      <td className="modern-td">
                        <span className={`px-2 py-0.5 rounded-md text-xs font-bold border ${productBadgeClass(r.product)}`}>
                          {r.product}
                        </span>
                      </td>
                      <td className="modern-td text-right font-mono text-theme-text">
                        <span title={r.isSplit ? `${r.quantityLabel} (${formatLitres(r.litres)} L total)` : undefined}>
                          {r.quantityLabel}
                        </span>
                        {r.isSplit && (
                          <span className="block text-[10px] font-normal text-theme-text-muted">
                            {formatLitres(r.litres)} L total
                          </span>
                        )}
                      </td>
                      <td className="modern-td text-right font-mono text-theme-text-muted">
                        {r.litres > 0
                          ? (r.amount / r.litres).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                          : '—'}
                      </td>
                      <td className="modern-td text-right font-mono font-bold text-amber-300">
                        {r.margin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="modern-td text-right font-mono font-bold text-indigo-300">
                        {r.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredDeliveries.length > 0 && (
                <tfoot className="border-t-2 border-theme-border bg-white/[0.02]">
                  <tr>
                    <td
                      colSpan={isCombined ? 3 : 2}
                      className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted"
                    >
                      Summary
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-emerald-300">
                      {filteredDeliveries.reduce((s, r) => s + r.litres, 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3" />
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-amber-300">
                      {filteredDeliveries.reduce((s, r) => s + r.margin, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-indigo-300">
                      {filteredDeliveries.reduce((s, r) => s + r.amount, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {ledgerView === 'statement' && (
          <div className="overflow-x-auto">
            <table className="modern-table">
              <thead>
                <tr className="modern-tr">
                  <th className="modern-th">Date</th>
                  {isCombined && <th className="modern-th">Station</th>}
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right">Qty (L)</th>
                  <th className="modern-th text-right">Margin (KES)</th>
                  <th className="modern-th text-right">Value (KES)</th>
                  <th className="modern-th text-right">Fleet Fuelling (KES)</th>
                  <th className="modern-th text-right">Payment (KES)</th>
                  <th className="modern-th text-right">Adjustment (KES)</th>
                  <th className="modern-th text-right">Closing (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {statementRows.length === 0 ? (
                  <tr>
                    <td colSpan={isCombined ? 10 : 9} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No deliveries, fleet fuelling, payments or adjustments for this filter
                    </td>
                  </tr>
                ) : (
                  statementRows.map(row => (
                    <tr
                      key={row.id}
                      className={`transition-colors ${
                        row.kind === 'opening' ? 'bg-white/[0.02]' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {row.date ? dateLabel(row.date) : 'Opening'}
                      </td>
                      {isCombined && (
                        <td className="modern-td text-xs text-theme-text whitespace-nowrap">{row.stationName}</td>
                      )}
                      <td className="modern-td text-xs text-theme-text">{row.product}</td>
                      <td className="modern-td text-right font-mono text-theme-text">
                        {row.quantity > 0 ? row.quantityLabel || row.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'}
                      </td>
                      <td className="modern-td text-right font-mono text-amber-300">
                        {row.margin ? row.margin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
                      </td>
                      <td className="modern-td text-right font-mono text-indigo-300">
                        {row.value ? row.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
                      </td>
                      <td className="modern-td text-right font-mono text-violet-300">
                        {row.fleet ? row.fleet.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
                      </td>
                      <td className="modern-td text-right font-mono text-teal-300">
                        {row.payment ? row.payment.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
                      </td>
                      <td className={`modern-td text-right font-mono ${row.adjustment > 0 ? 'text-emerald-300' : row.adjustment < 0 ? 'text-red-400' : 'text-theme-text'}`}>
                        {row.adjustment
                          ? `${row.adjustment > 0 ? '+' : ''}${row.adjustment.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : '—'}
                      </td>
                      <td className={`modern-td text-right font-mono font-bold ${row.balance >= 0 ? 'text-teal-300' : 'text-red-400'}`}>
                        {row.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {statementRows.length > 0 && (
                <tfoot className="border-t-2 border-theme-border bg-white/[0.02]">
                  <tr>
                    <td
                      colSpan={isCombined ? 3 : 2}
                      className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted"
                    >
                      Totals
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-emerald-300">
                      {periodDeliveries.reduce((s, r) => s + r.litres, 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-amber-300">
                      {totals.totalMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-indigo-300">
                      {totals.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">
                      {totals.fleetTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-teal-300">
                      {paymentsTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className={`px-4 sm:px-6 py-3 text-right font-mono font-bold ${adjustmentsTotal >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                      {adjustmentsTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className={`px-4 sm:px-6 py-3 text-right font-mono font-bold ${closingBalance >= 0 ? 'text-teal-300' : 'text-red-400'}`}>
                      {closingBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {ledgerView === 'payments' && (
          <div className="overflow-x-auto">
            <table className="modern-table">
              <thead>
                <tr className="modern-tr">
                  <th className="modern-th">Date</th>
                  {isCombined && <th className="modern-th">Allocated To</th>}
                  <th className="modern-th">Invoice(s) Settled</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={isCombined ? 4 : 3} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No payments for this filter
                    </td>
                  </tr>
                ) : (
                  filteredPayments.map(p => (
                    <tr key={p.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {dateLabel(p.date)}
                      </td>
                      {isCombined && (
                        <td className="modern-td text-xs text-theme-text">{p.stationName}</td>
                      )}
                      <td className="modern-td text-xs text-theme-text-muted">
                        {p.invoiceNumbers || 'Customer account'}
                      </td>
                      <td className="modern-td text-right font-mono font-bold text-teal-300">
                        {p.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredPayments.length > 0 && (
                <tfoot className="border-t-2 border-theme-border bg-white/[0.02]">
                  <tr>
                    <td
                      colSpan={isCombined ? 3 : 2}
                      className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted"
                    >
                      Payments
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-teal-300">
                      {filteredPayments.reduce((s, p) => s + p.amount, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {ledgerView === 'fleet' && (
          <div className="overflow-x-auto">
            <table className="modern-table">
              <thead>
                <tr className="modern-tr">
                  <th className="modern-th">Date</th>
                  {isCombined && <th className="modern-th">Station</th>}
                  <th className="modern-th">Truck</th>
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right">Quantity (Litres)</th>
                  <th className="modern-th text-right">Rate (KES/L)</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {filteredFleet.length === 0 ? (
                  <tr>
                    <td colSpan={isCombined ? 7 : 6} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No fleet fuelling for this filter
                    </td>
                  </tr>
                ) : (
                  filteredFleet.map(f => (
                    <tr key={f.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {dateLabel(f.date)}
                      </td>
                      {isCombined && (
                        <td className="modern-td text-xs text-theme-text whitespace-nowrap">{f.stationName}</td>
                      )}
                      <td className="modern-td text-theme-text">{f.truck}</td>
                      <td className="modern-td">
                        <span className={`px-2 py-0.5 rounded-md text-xs font-bold border ${productBadgeClass(f.product)}`}>
                          {f.product}
                        </span>
                      </td>
                      <td className="modern-td text-right font-mono text-theme-text">
                        {f.quantity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="modern-td text-right font-mono text-theme-text-muted">
                        {f.rate > 0
                          ? f.rate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                          : '—'}
                      </td>
                      <td className="modern-td text-right font-mono font-bold text-violet-300">
                        {f.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredFleet.length > 0 && (
                <tfoot className="border-t-2 border-theme-border bg-white/[0.02]">
                  <tr>
                    <td
                      colSpan={isCombined ? 4 : 3}
                      className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted"
                    >
                      Summary
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">
                      {filteredFleet.reduce((s, f) => s + f.quantity, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3" />
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">
                      {filteredFleet.reduce((s, f) => s + f.amount, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      {exportDialogOpen && (
        <ExportFormatDialog
          isOpen={exportDialogOpen}
          onClose={() => setExportDialogOpen(false)}
          title="Export Report"
          filename={exportData?.filename || 'station-report'}
          onExport={handleExport}
        />
      )}
    </div>
  );
}

/** Loading gate: operations stations and customer stations load in parallel. */
function stationsLoadingGuard(opsLoading: boolean, customerStationsLoading: boolean) {
  return opsLoading || customerStationsLoading;
}
