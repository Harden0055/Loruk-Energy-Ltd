import React, { useMemo, useState } from 'react';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import { useDeliveries, useFleetExpenses, useCustomerStations, useCustomers } from '../lib/db';
import { useStations } from '../lib/operationsDb';
import { CustomerStation, Delivery, StationInfo } from '../types';
import { formatCurrency, formatLitres } from '../lib/utils';
import { stationKey, stationNameMatches } from '../lib/stationSeed';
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
  Gauge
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
  amount: number;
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
  profitPayable: number;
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

/** White oils are the machine fuels (diesel, premium/super, PMS/AGO, kerosene). */
const isWhiteOilProduct = (product?: string) => {
  const value = (product || '').toLowerCase();
  return ['diesel', 'premium', 'super', 'petrol', 'pms', 'ago', 'kerosene'].some(token =>
    value.includes(token)
  );
};

/**
 * Product badge styling. Diesel is green, premium/super is violet, and every
 * other product gets a stable colour of its own.
 */
const PRODUCT_BADGE_STYLES: Record<string, string> = {
  diesel: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  premium: 'bg-violet-500/10 text-violet-300 border-violet-500/25',
  'super (premium)': 'bg-violet-500/10 text-violet-300 border-violet-500/25',
  super: 'bg-violet-500/10 text-violet-300 border-violet-500/25',
  'super/diesel': 'bg-teal-500/10 text-teal-300 border-teal-500/25',
  lubricants: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  lpg: 'bg-sky-500/10 text-sky-300 border-sky-500/25',
  'engine oil': 'bg-orange-500/10 text-orange-300 border-orange-500/25',
  'brake fluid': 'bg-rose-500/10 text-rose-300 border-rose-500/25',
  greasing: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25',
  kerosene: 'bg-yellow-500/10 text-yellow-300 border-yellow-500/25'
};

const PRODUCT_FALLBACK_STYLES = [
  'bg-fuchsia-500/10 text-fuchsia-300 border-fuchsia-500/25',
  'bg-blue-500/10 text-blue-300 border-blue-500/25',
  'bg-lime-500/10 text-lime-300 border-lime-500/25',
  'bg-pink-500/10 text-pink-300 border-pink-500/25',
  'bg-indigo-500/10 text-indigo-300 border-indigo-500/25',
  'bg-red-500/10 text-red-300 border-red-500/25',
  'bg-teal-500/10 text-teal-300 border-teal-500/25'
];

const productBadgeClass = (product?: string) => {
  const key = (product || '').trim().toLowerCase();
  if (!key || key === '—') return 'bg-white/[0.05] text-theme-text-muted border-theme-border';

  const direct = PRODUCT_BADGE_STYLES[key];
  if (direct) return direct;
  if (key.includes('diesel')) return PRODUCT_BADGE_STYLES.diesel;
  if (key.includes('premium') || key.includes('super')) return PRODUCT_BADGE_STYLES.premium;
  if (key.includes('lubric')) return PRODUCT_BADGE_STYLES.lubricants;
  if (key.includes('engine')) return PRODUCT_BADGE_STYLES['engine oil'];
  if (key.includes('brake')) return PRODUCT_BADGE_STYLES['brake fluid'];
  if (key.includes('greas')) return PRODUCT_BADGE_STYLES.greasing;
  if (key.includes('lpg')) return PRODUCT_BADGE_STYLES.lpg;
  if (key.includes('kerosene')) return PRODUCT_BADGE_STYLES.kerosene;

  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return PRODUCT_FALLBACK_STYLES[hash % PRODUCT_FALLBACK_STYLES.length];
};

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

  const [ledgerView, setLedgerView] = useState<'deliveries' | 'fleet'>('deliveries');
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
        product: product || '—',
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
      .map(f => ({
        id: f.id,
        date: f.date,
        stationName: matchView(f.station)?.name || f.station || '—',
        truck: f.carRegistration || '—',
        product: (f.product || '—').toString(),
        quantity: f.litres || 0,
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
        format(r.date, 'dd-MMM-yyyy').toLowerCase().includes(term)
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
        format(r.date, 'dd-MMM-yyyy').toLowerCase().includes(term)
      );
    });
  }, [allFleetRows, search, productFilter, dateFrom, dateTo]);

  // ---- Per-station summary for combined customer reports.
  const stationSummaries = useMemo<StationSummaryRow[]>(() => {
    if (!isCombined) return [];

    const map = new Map<string, StationSummaryRow>();
    const ensure = (name: string) => {
      const key = stationKey(name) || name || 'unassigned';
      let row = map.get(key);
      if (!row) {
        row = {
          key,
          stationName: name || 'Unassigned',
          deliveriesQty: 0,
          deliveriesValue: 0,
          deliveriesProfit: 0,
          fleetWhiteOilLitres: 0,
          fleetOtherLitres: 0,
          fleetAmount: 0,
          profitPayable: 0
        };
        map.set(key, row);
      }
      return row;
    };

    // Seed every station of the customer so stations with no activity still appear.
    scopeStations.forEach(view => ensure(view.name));

    filteredDeliveries.forEach(r => {
      const row = ensure(r.stationName);
      row.deliveriesQty += r.litres;
      row.deliveriesValue += r.amount;
      row.deliveriesProfit += r.margin;
    });

    filteredFleet.forEach(f => {
      const row = ensure(f.stationName);
      if (isWhiteOilProduct(f.product)) {
        row.fleetWhiteOilLitres += f.quantity;
      } else {
        row.fleetOtherLitres += f.quantity;
      }
      row.fleetAmount += f.amount;
    });

    return Array.from(map.values())
      .map(row => ({ ...row, profitPayable: row.deliveriesProfit - row.fleetAmount }))
      .sort((a, b) => a.stationName.localeCompare(b.stationName));
  }, [isCombined, scopeStations, filteredDeliveries, filteredFleet]);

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
          profitPayable: sum.profitPayable + row.profitPayable
        }),
        {
          deliveriesQty: 0,
          deliveriesValue: 0,
          deliveriesProfit: 0,
          fleetWhiteOilLitres: 0,
          fleetOtherLitres: 0,
          fleetAmount: 0,
          profitPayable: 0
        }
      ),
    [stationSummaries]
  );

  const productOptions = useMemo(() => {
    const set = new Set<string>();
    (ledgerView === 'deliveries' ? allDeliveryRows : allFleetRows).forEach(r => {
      if (r.product) set.add(r.product);
    });
    return Array.from(set).sort();
  }, [ledgerView, allDeliveryRows, allFleetRows]);

  const totals = useMemo(() => {
    const totalLitres = filteredDeliveries.reduce((s, r) => s + r.litres, 0);
    const totalAmount = filteredDeliveries.reduce((s, r) => s + r.amount, 0);
    const totalMargin = filteredDeliveries.reduce((s, r) => s + r.margin, 0);
    const fleetTotal = filteredFleet.reduce((s, f) => s + f.amount, 0);
    const fleetLitres = filteredFleet.reduce((s, f) => s + f.quantity, 0);
    return {
      totalLitres,
      totalAmount,
      totalMargin,
      count: filteredDeliveries.length,
      fleetTotal,
      fleetLitres,
      fleetCount: filteredFleet.length,
      netPosition: totalMargin - fleetTotal,
      effectiveMargin: totalLitres > 0 ? totalMargin / totalLitres : marginPerLitre
    };
  }, [filteredDeliveries, filteredFleet, marginPerLitre]);

  const chartData = useMemo(() => {
    const byDay = new Map<string, { label: string; quantity: number; amount: number; ts: number }>();
    const source =
      ledgerView === 'deliveries'
        ? filteredDeliveries.map(r => ({ date: r.date, quantity: r.litres, amount: r.amount }))
        : filteredFleet.map(r => ({ date: r.date, quantity: r.quantity, amount: r.amount }));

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
    const stationLabel = (station?.name || 'station').replace(/\s+/g, '-');
    if (isFleet) {
      const headers = [
        'Date & Time',
        ...(isCombined ? ['Station'] : []),
        'Truck / Vehicle',
        'Product',
        'Quantity (Litres)',
        'Amount (KES)'
      ];
      const rows = filteredFleet.map(f => [
        format(f.date, 'yyyy-MM-dd HH:mm'),
        ...(isCombined ? [f.stationName] : []),
        f.truck,
        f.product,
        f.quantity.toFixed(2),
        f.amount.toFixed(2)
      ]);
      setExportData({ headers, rows, filename: `${stationLabel}-fleet-fuelling` });
    } else {
      const headers = [
        'Date & Time',
        ...(isCombined ? ['Station'] : []),
        'Product',
        'Quantity (Litres)',
        'Margin (KES/L)',
        'Profit (KES)',
        'Amount (KES)'
      ];
      const rows = filteredDeliveries.map(r => [
        format(r.date, 'yyyy-MM-dd HH:mm'),
        ...(isCombined ? [r.stationName] : []),
        r.product,
        r.isSplit ? r.quantityLabel : r.litres.toFixed(2),
        r.marginPerLitre.toFixed(2),
        r.margin.toFixed(2),
        r.amount.toFixed(2)
      ]);
      setExportData({ headers, rows, filename: `${stationLabel}-deliveries` });
    }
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
      const stationLabel = station?.name || 'Station';
      const customerName = customer?.name || 'Customer';
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

      const deliveryProfit = filteredDeliveries.reduce((s, r) => s + r.margin, 0);
      const deliveryAmount = filteredDeliveries.reduce((s, r) => s + r.amount, 0);
      const deliveryQty = filteredDeliveries.reduce((s, r) => s + r.litres, 0);
      const fleetSpend = filteredFleet.reduce((s, f) => s + f.amount, 0);
      const fleetQty = filteredFleet.reduce((s, f) => s + f.quantity, 0);

      // Page 1 is a graphical overview placed below the header boxes. The
      // detailed delivery and fleet ledgers follow on the next pages.
      const currentY = await setupPdfHeader({
        doc,
        title: 'DELIVERIES & FLEET FUELLING',
        leftBoxLines: [
          'Loruk Energy Limited',
          isCombined ? `Scope: All ${scopeStations.length} stations` : `Station: ${stationLabel}`,
          `Customer: ${customerName}`,
          ...(dateFrom || dateTo
            ? [`Period: ${dateFrom || 'start'} to ${dateTo || 'today'}`]
            : []),
          'P.O BOX 342'
        ],
        rightBoxLines: []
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
        fontSize: 6.8,
        cellPadding: 1.2
      };
      const footStyles = {
        fillColor: [245, 245, 245] as [number, number, number],
        textColor: [0, 0, 0] as [number, number, number],
        fontStyle: 'bold' as const,
        lineWidth: 0.1,
        lineColor: [200, 200, 200] as [number, number, number],
        fontSize: 6.8
      };
      const tableMargin = { left: 14, right: 14 };
      const sectionTitle = (label: string, y: number) => {
        doc.setTextColor(0, 0, 0);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.text(label.toUpperCase(), 14, y);
        doc.setFont('helvetica', 'normal');
        return y + 3;
      };

      let cursor = currentY + 8;

      // ---- Page 1: deliveries and fleet fuelling totals.
      const whiteOilFleetLitres = filteredFleet
        .filter(f => isWhiteOilProduct(f.product))
        .reduce((sum, f) => sum + f.quantity, 0);
      const otherFleetLitres = Math.max(0, fleetQty - whiteOilFleetLitres);
      const profitPayable = deliveryProfit - fleetSpend;

      const fmtMoney = (value: number) =>
        `KES ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const fmtQty = (value: number) =>
        `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;
      const fmtNum = (value: number) =>
        value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      if (filteredDeliveries.length > 0 || filteredFleet.length > 0) {
        const summaryTitleY = currentY + 12;
        doc.setTextColor(0, 0, 0);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text('Deliveries and Fleet Fuelling', 14, summaryTitleY);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(90, 90, 90);
        doc.text('Totals for the current report filters.', 14, summaryTitleY + 4);

        const panelTop = summaryTitleY + 12;
        const panelHeight = 56;
        const panelWidth = 58;
        const panelGap = 3;
        const panelXs = [14, 14 + panelWidth + panelGap, 14 + 2 * (panelWidth + panelGap)];

        const drawPanelShell = (
          x: number,
          title: string,
          accent: [number, number, number],
          fill: [number, number, number]
        ) => {
          doc.setFillColor(...fill);
          doc.setDrawColor(224, 224, 228);
          doc.setLineWidth(0.3);
          doc.roundedRect(x, panelTop, panelWidth, panelHeight, 2, 2, 'FD');

          doc.setFillColor(...accent);
          doc.roundedRect(x, panelTop, panelWidth, 9, 2, 2, 'F');
          doc.setFillColor(...fill);
          doc.rect(x, panelTop + 6, panelWidth, 3, 'F');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(255, 255, 255);
          doc.text(title.toUpperCase(), x + 4, panelTop + 6);
        };

        const drawRow = (x: number, y: number, label: string, value: string, highlight = false) => {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.3);
          doc.setTextColor(90, 90, 95);
          doc.text(label, x + 4, y);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.5);
          if (highlight) {
            doc.setTextColor(180, 83, 9);
          } else {
            doc.setTextColor(30, 35, 40);
          }
          doc.text(value, x + panelWidth - 4, y, { align: 'right' });
        };

        // Deliveries totals.
        drawPanelShell(panelXs[0], 'Deliveries', [16, 122, 87], [240, 253, 247]);
        drawRow(panelXs[0], panelTop + 20, 'Total quantity delivered', fmtQty(deliveryQty));
        drawRow(panelXs[0], panelTop + 32, 'Total value', fmtMoney(deliveryAmount));
        drawRow(panelXs[0], panelTop + 44, 'Total profit', fmtMoney(deliveryProfit));

        // Fleet fuelling totals.
        drawPanelShell(panelXs[1], 'Fleet Fuelling', [67, 56, 202], [245, 243, 255]);
        drawRow(panelXs[1], panelTop + 20, 'White oils (litres)', fmtQty(whiteOilFleetLitres));
        drawRow(panelXs[1], panelTop + 32, 'Other products (litres)', fmtQty(otherFleetLitres));
        drawRow(panelXs[1], panelTop + 44, 'Total amount', fmtMoney(fleetSpend));

        // Profit payable to trucks.
        drawPanelShell(panelXs[2], 'Profit Payable to Trucks', [180, 83, 9], [255, 250, 240]);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        if (profitPayable >= 0) {
          doc.setTextColor(180, 83, 9);
        } else {
          doc.setTextColor(190, 30, 45);
        }
        doc.text(fmtMoney(profitPayable), panelXs[2] + panelWidth / 2, panelTop + 22, {
          align: 'center'
        });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.3);
        doc.setTextColor(110, 110, 115);
        doc.text('Total delivery profit minus fleet consumption', panelXs[2] + panelWidth / 2, panelTop + 27, {
          align: 'center'
        });
        doc.setDrawColor(235, 225, 210);
        doc.line(panelXs[2] + 4, panelTop + 31, panelXs[2] + panelWidth - 4, panelTop + 31);
        drawRow(panelXs[2], panelTop + 39, 'Delivery profit', fmtMoney(deliveryProfit));
        drawRow(panelXs[2], panelTop + 48, 'Less fleet amount', fmtMoney(fleetSpend));

        cursor = panelTop + panelHeight + 10;
      } else {
        doc.setFontSize(10);
        doc.setTextColor(0, 0, 0);
        doc.text('No records match the current filters.', 14, cursor);
        cursor += 10;
      }

      // Combined customer report: one summary block per station.
      if (isCombined && stationSummaries.length > 0) {
        cursor = sectionTitle('Station Summary', cursor);

        const summaryBodyStyles = { ...bodyStyles, fontSize: 6.2, cellPadding: 1 };
        const summaryHeadStyles = { ...headStyles, fontSize: 6.2 };
        const summaryFootStyles = { ...footStyles, fontSize: 6.2 };

        autoTable(doc, {
          startY: cursor,
          theme: 'grid',
          margin: tableMargin,
          head: [
            [
              'Station',
              'Deliveries (L)',
              'Deliveries Value (KES)',
              'Delivery Profit (KES)',
              'Fleet White Oils (L)',
              'Fleet Other (L)',
              'Fleet Amount (KES)',
              'Profit Payable (KES)'
            ]
          ],
          body: stationSummaries.map(row => [
            row.stationName,
            fmtNum(row.deliveriesQty),
            fmtNum(row.deliveriesValue),
            fmtNum(row.deliveriesProfit),
            fmtNum(row.fleetWhiteOilLitres),
            fmtNum(row.fleetOtherLitres),
            fmtNum(row.fleetAmount),
            fmtNum(row.profitPayable)
          ]),
          foot: [
            [
              'Total',
              fmtNum(stationSummaryTotals.deliveriesQty),
              fmtNum(stationSummaryTotals.deliveriesValue),
              fmtNum(stationSummaryTotals.deliveriesProfit),
              fmtNum(stationSummaryTotals.fleetWhiteOilLitres),
              fmtNum(stationSummaryTotals.fleetOtherLitres),
              fmtNum(stationSummaryTotals.fleetAmount),
              fmtNum(stationSummaryTotals.profitPayable)
            ]
          ],
          headStyles: summaryHeadStyles,
          bodyStyles: summaryBodyStyles,
          footStyles: summaryFootStyles,
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
            6: { halign: 'right' },
            7: { halign: 'right' }
          }
        });

        cursor = (doc as any).lastAutoTable.finalY + 10;

        // Detailed ledgers start on a fresh page after the station summary.
        doc.addPage();
        cursor = 20;
      }

      if (filteredDeliveries.length > 0) {
        if (cursor > 250) {
          doc.addPage();
          cursor = 20;
        }
        cursor = sectionTitle('Customer Deliveries', cursor);
        const head = [
          'Date & Time',
          ...(isCombined ? ['Station'] : []),
          'Product',
          'Quantity (Litres)',
          'Margin (KES/L)',
          'Profit (KES)',
          'Amount (KES)'
        ];
        const foot = isCombined
          ? [['', '', '', deliveryQty.toFixed(2), '', deliveryProfit.toFixed(2), deliveryAmount.toFixed(2)]]
          : [['', '', deliveryQty.toFixed(2), '', deliveryProfit.toFixed(2), deliveryAmount.toFixed(2)]];

        autoTable(doc, {
          startY: cursor,
          theme: 'grid',
          margin: tableMargin,
          head: [head],
          body: filteredDeliveries.map(r => [
            format(r.date, 'dd-MMM-yyyy HH:mm'),
            ...(isCombined ? [r.stationName] : []),
            r.product,
            r.isSplit ? r.quantityLabel : r.litres.toFixed(2),
            r.marginPerLitre.toFixed(2),
            r.margin.toFixed(2),
            r.amount.toFixed(2)
          ]),
          foot,
          headStyles,
          bodyStyles,
          footStyles,
          columnStyles: isCombined
            ? {
                3: { halign: 'right' },
                4: { halign: 'right' },
                5: { halign: 'right' },
                6: { halign: 'right' }
              }
            : {
                2: { halign: 'right' },
                3: { halign: 'right' },
                4: { halign: 'right' },
                5: { halign: 'right' }
              }
        });
        cursor = (doc as any).lastAutoTable.finalY + 10;
      }

      if (filteredFleet.length > 0) {
        if (cursor > 250) {
          doc.addPage();
          cursor = 20;
        }
        cursor = sectionTitle('Fleet Fuelling', cursor);
        const head = [
          'Date & Time',
          ...(isCombined ? ['Station'] : []),
          'Truck / Vehicle',
          'Product',
          'Quantity (Litres)',
          'Amount (KES)'
        ];
        const foot = isCombined
          ? [['', '', '', '', fleetQty.toFixed(2), fleetSpend.toFixed(2)]]
          : [['', '', '', fleetQty.toFixed(2), fleetSpend.toFixed(2)]];

        autoTable(doc, {
          startY: cursor,
          theme: 'grid',
          margin: tableMargin,
          head: [head],
          body: filteredFleet.map(f => [
            format(f.date, 'dd-MMM-yyyy HH:mm'),
            ...(isCombined ? [f.stationName] : []),
            f.truck,
            f.product,
            f.quantity.toFixed(2),
            f.amount.toFixed(2)
          ]),
          foot,
          headStyles,
          bodyStyles,
          footStyles,
          columnStyles: isCombined
            ? {
                4: { halign: 'right' },
                5: { halign: 'right' }
              }
            : {
                3: { halign: 'right' },
                4: { halign: 'right' }
              }
        });
        cursor = (doc as any).lastAutoTable.finalY + 10;
      }

      if (filteredDeliveries.length === 0 && filteredFleet.length === 0) {
        doc.setFontSize(10);
        doc.setTextColor(0, 0, 0);
        doc.text('No records match the current filters.', 14, cursor);
        cursor += 10;
      }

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

  const rateLabel = totals.effectiveMargin > 0 ? `${formatCurrency(totals.effectiveMargin)}/L` : '—';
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
                      ? `${formatCurrency(station.margin || 0)}/L margin`
                      : 'Profit off'}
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

      {/* KPI strip — reflects the ledger below */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {!isFleet ? (
          <>
            <div className="glass-panel rounded-xl p-4 border border-emerald-500/30 bg-emerald-500/[0.03]">
              <div className="flex justify-between items-start">
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Value</p>
                <Coins className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-emerald-400">{formatCurrency(totals.totalAmount)}</div>
              <p className="text-[10px] text-theme-text-muted">{totals.count} deliveries</p>
            </div>
            <div className="glass-panel rounded-xl p-4 border border-emerald-500/30 bg-emerald-500/[0.03]">
              <div className="flex justify-between items-start">
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Quantity</p>
                <Fuel className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-emerald-400">
                {formatLitres(totals.totalLitres)} <span className="text-xs">L</span>
              </div>
              <p className="text-[10px] text-theme-text-muted">litres billed</p>
            </div>
            <div className="glass-panel rounded-xl p-4 border border-violet-500/30 bg-violet-500/[0.03]">
              <div className="flex justify-between items-start">
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">
                  {isCombined ? 'Avg. Margin' : 'Margin'}
                </p>
                <Percent className="w-4 h-4 text-violet-400" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-violet-300">{rateLabel}</div>
              <p className="text-[10px] text-theme-text-muted">{isCombined ? 'blended per litre' : 'per litre'}</p>
            </div>
            <div className="glass-panel rounded-xl p-4 border border-amber-500/30 bg-amber-500/[0.03]">
              <div className="flex justify-between items-start">
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Profit</p>
                <TrendingUp className="w-4 h-4 text-amber-400" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-amber-300">{formatCurrency(totals.totalMargin)}</div>
              <p className="text-[10px] text-theme-text-muted">litres × margin</p>
            </div>
          </>
        ) : (
          <>
            <div className="glass-panel rounded-xl p-4 border border-violet-500/30 bg-violet-500/[0.03]">
              <div className="flex justify-between items-start">
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Fills</p>
                <Truck className="w-4 h-4 text-violet-400" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-violet-400">{totals.fleetCount}</div>
              <p className="text-[10px] text-theme-text-muted">fleet fills</p>
            </div>
            <div className="glass-panel rounded-xl p-4 border border-violet-500/30 bg-violet-500/[0.03]">
              <div className="flex justify-between items-start">
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Quantity</p>
                <Fuel className="w-4 h-4 text-violet-400" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-violet-400">
                {formatLitres(totals.fleetLitres)} <span className="text-xs">L</span>
              </div>
              <p className="text-[10px] text-theme-text-muted">litres fuelling</p>
            </div>
            <div className="glass-panel rounded-xl p-4 border border-violet-500/30 bg-violet-500/[0.03]">
              <div className="flex justify-between items-start">
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Spend</p>
                <Coins className="w-4 h-4 text-violet-400" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-violet-300">{formatCurrency(totals.fleetTotal)}</div>
              <p className="text-[10px] text-theme-text-muted">fleet cost</p>
            </div>
            <div className="glass-panel rounded-xl p-4 border border-amber-500/30 bg-amber-500/[0.03]">
              <div className="flex justify-between items-start">
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Net Position</p>
                <TrendingUp className="w-4 h-4 text-amber-400" />
              </div>
              <div className={`mt-2 text-2xl font-black font-mono ${totals.netPosition >= 0 ? 'text-amber-300' : 'text-red-400'}`}>
                {formatCurrency(totals.netPosition)}
              </div>
              <p className="text-[10px] text-theme-text-muted">profit − fleet spend</p>
            </div>
          </>
        )}
      </div>

      {/* Per-station summary — combined customer view */}
      {isCombined && (
        <div className="glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-theme-border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h3 className="text-sm font-black text-theme-text tracking-tight">Station Summary</h3>
              <p className="text-[10px] text-theme-text-muted">
                Deliveries and fleet consumption for each of the {stationSummaries.length} stations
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
                  <th className="modern-th text-right">Deliveries Value (KES)</th>
                  <th className="modern-th text-right">Delivery Profit (KES)</th>
                  <th className="modern-th text-right">Fleet White Oils (L)</th>
                  <th className="modern-th text-right">Fleet Other (L)</th>
                  <th className="modern-th text-right">Fleet Amount (KES)</th>
                  <th className="modern-th text-right">Profit Payable (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {stationSummaries.map(row => (
                  <tr key={row.key} className="hover:bg-white/[0.03] transition-colors">
                    <td className="modern-td font-semibold text-theme-text whitespace-nowrap">
                      {row.stationName}
                    </td>
                    <td className="modern-td text-right font-mono text-emerald-300">{fmt2(row.deliveriesQty)}</td>
                    <td className="modern-td text-right font-mono text-indigo-300">{fmt2(row.deliveriesValue)}</td>
                    <td className="modern-td text-right font-mono font-bold text-amber-300">{fmt2(row.deliveriesProfit)}</td>
                    <td className="modern-td text-right font-mono text-violet-300">{fmt2(row.fleetWhiteOilLitres)}</td>
                    <td className="modern-td text-right font-mono text-cyan-300">{fmt2(row.fleetOtherLitres)}</td>
                    <td className="modern-td text-right font-mono text-violet-300">{fmt2(row.fleetAmount)}</td>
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
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">{fmt2(stationSummaryTotals.fleetWhiteOilLitres)}</td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-cyan-300">{fmt2(stationSummaryTotals.fleetOtherLitres)}</td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">{fmt2(stationSummaryTotals.fleetAmount)}</td>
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
          <span className="text-[10px] font-bold text-theme-text-muted bg-white/[0.03] border border-theme-border px-2.5 py-1 rounded-lg">
            {isFleet ? 'Fleet fuelling' : 'Customer deliveries'}
          </span>
        </div>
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
      </div>

      {/* Ledger */}
      <div className="glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-theme-border flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
          <div>
            <h3 className="text-sm font-black text-theme-text tracking-tight">
              {isFleet ? 'Fleet Fuelling' : 'Deliveries'}
            </h3>
            <p className="text-[10px] text-theme-text-muted">
              {isFleet ? filteredFleet.length : filteredDeliveries.length} record
              {(isFleet ? filteredFleet.length : filteredDeliveries.length) !== 1 ? 's' : ''}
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
                  !isFleet ? 'bg-emerald-500/15 text-emerald-300' : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                Customer Deliveries
              </button>
              <button
                type="button"
                onClick={() => {
                  setLedgerView('fleet');
                  setProductFilter('all');
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  isFleet ? 'bg-violet-500/15 text-violet-300' : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                Fleet Fuelling
              </button>
            </div>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className={filterInputClass} title="From date" />
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className={filterInputClass} title="To date" />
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

        {!isFleet ? (
          <div className="overflow-x-auto">
            <table className="modern-table">
              <thead>
                <tr className="modern-tr">
                  <th className="modern-th">Date &amp; Time</th>
                  {isCombined && <th className="modern-th">Station</th>}
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right" title="Litres, or PMS/AGO thousands for split deliveries (e.g. 7/3)">
                    Quantity (Litres)
                  </th>
                  <th className="modern-th text-right">Margin (KES/L)</th>
                  <th className="modern-th text-right">Profit (KES)</th>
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
                        {format(r.date, 'dd-MMM-yyyy HH:mm')}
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
                      <td className="modern-td text-right font-mono text-violet-300">
                        {r.marginPerLitre.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
                      {totals.totalLitres.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">
                      {totals.effectiveMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-amber-300">
                      {totals.totalMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-indigo-300">
                      {totals.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="modern-table">
              <thead>
                <tr className="modern-tr">
                  <th className="modern-th">Date &amp; Time</th>
                  {isCombined && <th className="modern-th">Station</th>}
                  <th className="modern-th">Truck / Vehicle</th>
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right">Quantity (Litres)</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {filteredFleet.length === 0 ? (
                  <tr>
                    <td colSpan={isCombined ? 6 : 5} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No fleet fuelling for this filter
                    </td>
                  </tr>
                ) : (
                  filteredFleet.map(f => (
                    <tr key={f.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {format(f.date, 'dd-MMM-yyyy HH:mm')}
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
                      {totals.fleetLitres.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">
                      {totals.fleetTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
