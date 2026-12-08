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
  product: string;
  litres: number;
  margin: number;
  amount: number;
  isSplit: boolean;
  quantityLabel: string;
}

interface FleetRow {
  id: string;
  date: number;
  truck: string;
  product: string;
  quantity: number;
  amount: number;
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

  // ---- Resolve the station from operations stations first, then customer stations.
  const station: StationView | undefined = useMemo(() => {
    const ops: StationInfo[] = opsStations || [];
    const cs: CustomerStation[] = customerStations || [];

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
  }, [opsStations, customerStations, stationId, stationName]);

  const customer = useMemo(
    () => customers.find(c => c.id === station?.customerId),
    [customers, station]
  );

  const siblingStations = useMemo(() => {
    if (!station) return [] as CustomerStation[];
    const sameCustomer = customerStations.filter(
      s => station.customerId && s.customerId === station.customerId
    );
    const list = sameCustomer.length > 0 ? sameCustomer : customerStations;
    return [...list].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [customerStations, station]);

  const marginPerLitre = station?.profitable !== false ? station?.margin || 0 : 0;

  // ---- Delivery rows billed to this station's customer.
  const allDeliveryRows: DeliveryRow[] = useMemo(() => {
    if (!station) return [];
    const out: DeliveryRow[] = [];
    const sameCustomerStations = customerStations.filter(
      s => station.customerId && s.customerId === station.customerId
    );
    const singleStation = sameCustomerStations.length === 1;

    const pushRow = (
      id: string,
      date: number,
      product: string,
      litres: number,
      amount: number,
      superLitres?: number,
      dieselLitres?: number
    ) => {
      const isSplit = hasSplitHalves(superLitres, dieselLitres);
      out.push({
        id,
        date,
        product: product || '—',
        litres,
        margin: litres * marginPerLitre,
        amount,
        isSplit,
        quantityLabel: isSplit ? splitLabel(superLitres, dieselLitres) : formatLitres(litres)
      });
    };

    for (const d of deliveries || []) {
      if (station.customerId && d.customerId !== station.customerId) continue;

      if (d.stationEntries && d.stationEntries.length > 0) {
        const matched = d.stationEntries.filter(
          e => (station.id && e.stationId === station.id) || stationNameMatches(e.stationName, station.name)
        );
        for (const e of matched) {
          pushRow(
            `${d.id}-${e.stationId || e.stationName}`,
            d.date,
            e.productType || d.productType,
            e.litres || 0,
            e.amount || 0,
            e.superLitres,
            e.dieselLitres
          );
        }
        continue;
      }

      const assigned =
        (station.id && d.stationId === station.id) ||
        stationNameMatches(d.stationName, station.name);

      // Older untagged deliveries of a single-station customer still belong here.
      const unassigned = !d.stationId && !(d.stationName || '').trim();
      if (!assigned && !(singleStation && unassigned)) continue;

      pushRow(
        d.id,
        d.date,
        d.productType,
        d.litres || 0,
        d.totalAmount || 0,
        d.superLitres,
        d.dieselLitres
      );
    }

    return out.sort((a, b) => b.date - a.date);
  }, [deliveries, station, customerStations, marginPerLitre]);

  // ---- Fleet fuelling recorded at this station.
  const allFleetRows: FleetRow[] = useMemo(() => {
    if (!station) return [];
    return (fleetExpenses || [])
      .filter(f => stationNameMatches(f.station, station.name))
      .map(f => ({
        id: f.id,
        date: f.date,
        truck: f.carRegistration || '—',
        product: (f.product || 'Fleet fuel').toString(),
        quantity: f.litres || 0,
        amount: f.amount || 0
      }))
      .sort((a, b) => b.date - a.date);
  }, [fleetExpenses, station]);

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
        r.product.toLowerCase().includes(term) ||
        format(r.date, 'dd-MMM-yyyy').toLowerCase().includes(term)
      );
    });
  }, [allFleetRows, search, productFilter, dateFrom, dateTo]);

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
      netPosition: totalMargin - fleetTotal
    };
  }, [filteredDeliveries, filteredFleet]);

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
      const headers = ['Date', 'Truck', 'Product', 'Quantity', 'Amount (KES)'];
      const rows = filteredFleet.map(f => [
        format(f.date, 'yyyy-MM-dd HH:mm'),
        f.truck,
        f.product,
        f.quantity.toFixed(2),
        f.amount.toFixed(2)
      ]);
      setExportData({ headers, rows, filename: `${stationLabel}-fleet-fuelling` });
    } else {
      const headers = ['Date', 'Product', 'Quantity', 'Margin (KES/L)', 'Profit (KES)', 'Amount (KES)'];
      const rows = filteredDeliveries.map(r => [
        format(r.date, 'yyyy-MM-dd HH:mm'),
        r.product,
        r.isSplit ? r.quantityLabel : r.litres.toFixed(2),
        marginPerLitre.toFixed(2),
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
      const netPosition = deliveryProfit - fleetSpend;
      const money = (v: number) =>
        `Ksh ${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      const currentY = await setupPdfHeader({
        doc,
        title: `STATION DELIVERIES & FLEET FUELLING REPORT - ${stationLabel}`,
        leftBoxLines: [
          'Loruk Energy Limited',
          `Station: ${stationLabel}`,
          `Customer: ${customerName}`,
          'P.O BOX 342'
        ].filter(Boolean),
        rightBoxLines: [
          { label: 'Deliveries Profit :', value: money(deliveryProfit) },
          { label: 'Fleet Fueling :', value: money(fleetSpend) },
          { label: 'Difference :', value: money(netPosition) }
        ]
      });

      // ---- Page 1: summary + chart (deliveries profit vs fleet spend per product).
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text('Summary', 14, currentY + 8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text(`Customer deliveries profit (margin): ${money(deliveryProfit)}`, 14, currentY + 13);
      doc.text(`Customer deliveries billed amount: ${money(deliveryAmount)}`, 14, currentY + 18);
      doc.text(`Fleet fuelling spend at this station: ${money(fleetSpend)}`, 14, currentY + 23);
      doc.text(`Net position (profit less fleet fuelling): ${money(netPosition)}`, 14, currentY + 28);

      const prodMap = new Map<string, { profit: number; spend: number }>();
      filteredDeliveries.forEach(r => {
        const p = r.product || '—';
        const e = prodMap.get(p) || { profit: 0, spend: 0 };
        e.profit += r.margin || 0;
        prodMap.set(p, e);
      });
      filteredFleet.forEach(f => {
        const p = f.product || '—';
        const e = prodMap.get(p) || { profit: 0, spend: 0 };
        e.spend += f.amount || 0;
        prodMap.set(p, e);
      });
      const prodNames = Array.from(prodMap.keys());
      const chartMax = Math.max(
        1,
        ...prodNames.map(p => Math.max(prodMap.get(p)!.profit, prodMap.get(p)!.spend))
      );
      const chartLeft = 14;
      const chartRight = 196;
      const chartTop = 46;
      const chartBottom = 100;
      const slot = (chartRight - chartLeft - 10) / Math.max(1, prodNames.length);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.text('Deliveries profit vs fleet fuelling', 14, chartTop - 4);
      prodNames.forEach((p, i) => {
        const e = prodMap.get(p)!;
        const x = chartLeft + i * slot;
        const h1 = (e.profit / chartMax) * (chartBottom - chartTop);
        const h2 = (e.spend / chartMax) * (chartBottom - chartTop);
        if (h1 > 0.1) {
          doc.setFillColor(52, 211, 153);
          doc.rect(x, chartBottom - h1, slot * 0.32, h1, 'F');
        }
        if (h2 > 0.1) {
          doc.setFillColor(129, 140, 248);
          doc.rect(x + slot * 0.34, chartBottom - h2, slot * 0.32, h2, 'F');
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.text(String(p).slice(0, 12), x, chartBottom + 4);
      });
      doc.setFontSize(7);
      doc.setTextColor(52, 211, 153);
      doc.text('■ Deliveries profit', chartLeft, chartBottom + 10);
      doc.setTextColor(129, 140, 248);
      doc.text('■ Fleet fuelling', chartLeft + 40, chartBottom + 10);

      // ---- Page 2: deliveries ledger.
      doc.addPage();
      doc.setTextColor(0, 0, 0);
      autoTable(doc, {
        startY: 20,
        theme: 'grid',
        head: [['Date', 'Product', 'Quantity', 'Margin (KES/L)', 'Profit (KES)', 'Amount (KES)']],
        body: filteredDeliveries.map(r => [
          format(r.date, 'yyyy-MM-dd HH:mm'),
          r.product,
          r.isSplit ? r.quantityLabel : r.litres.toFixed(2),
          marginPerLitre.toFixed(2),
          r.margin.toFixed(2),
          r.amount.toFixed(2)
        ]),
        foot: [
          ['', '', deliveryQty.toFixed(2), '', `Ksh ${deliveryProfit.toLocaleString()}`, `Ksh ${deliveryAmount.toLocaleString()}`]
        ],
        headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
        bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200], fontSize: 7 },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.1, lineColor: [200, 200, 200] },
        columnStyles: {
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right' },
          5: { halign: 'right' }
        }
      });

      // ---- Page 3: fleet fuelling.
      doc.addPage();
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text('Fleet Fuelling', 14, 20);
      doc.setFont('helvetica', 'normal');
      autoTable(doc, {
        startY: 26,
        theme: 'grid',
        head: [['Date', 'Truck', 'Product', 'Quantity', 'Amount (KES)']],
        body: filteredFleet.map(f => [
          format(f.date, 'yyyy-MM-dd HH:mm'),
          f.truck,
          f.product,
          f.quantity.toFixed(2),
          f.amount.toFixed(2)
        ]),
        foot: [['', '', '', fleetQty.toFixed(2), `Ksh ${fleetSpend.toLocaleString()}`]],
        headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
        bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200], fontSize: 7 },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.1, lineColor: [200, 200, 200] },
        columnStyles: {
          3: { halign: 'right' },
          4: { halign: 'right' }
        }
      });

      const finalY = (doc as any).lastAutoTable.finalY + 10;
      addPdfFooter(doc, finalY, stationLabel, 'P.O BOX 342');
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

  const rateLabel = marginPerLitre > 0 ? `${formatCurrency(marginPerLitre)}/L` : '—';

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
                {station.location && (
                  <span className="inline-flex items-center gap-1 text-xs text-theme-text-muted font-medium">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    {station.location}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                    station.profitable
                      ? 'bg-violet-500/10 text-violet-300 border-violet-500/25'
                      : 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                  }`}
                >
                  <Percent className="w-2.5 h-2.5" />
                  {station.profitable ? `${formatCurrency(station.margin || 0)}/L margin` : 'Profit off'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-theme-text tracking-tight mt-1 truncate">
                {station.name}
              </h1>
              <p className="text-[11px] text-theme-text-muted font-medium">
                {station.tradingAs || 'T/A Loruk Energy Ltd'}
                {station.poBox ? ` • ${station.poBox}` : ''}
                {customer ? ` • ${customer.name}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            {siblingStations.length > 1 && onNavigateToStation && (
              <div className="flex items-center gap-2 bg-theme-panel border border-theme-border rounded-xl px-3 py-2">
                <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <select
                  value={station.id || ''}
                  onChange={e => {
                    const sel = siblingStations.find(s => s.id === e.target.value);
                    if (sel) onNavigateToStation(sel.id!, sel.name);
                  }}
                  className="bg-transparent text-xs font-bold text-theme-text focus:outline-none cursor-pointer pr-2 max-w-[180px]"
                  title="Switch station"
                >
                  {siblingStations.map(s => (
                    <option key={s.id} value={s.id} className="bg-[#09090B] text-theme-text">
                      {s.name}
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
                <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Margin</p>
                <Percent className="w-4 h-4 text-violet-400" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-violet-300">{rateLabel}</div>
              <p className="text-[10px] text-theme-text-muted">per litre</p>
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
                  <th className="modern-th">Date</th>
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right" title="Litres, or PMS/AGO thousands for split deliveries (e.g. 7/3)">Quantity</th>
                  <th className="modern-th text-right">Margin (KES/L)</th>
                  <th className="modern-th text-right">Profit (KES)</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {filteredDeliveries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No deliveries for this filter
                    </td>
                  </tr>
                ) : (
                  filteredDeliveries.map(r => (
                    <tr key={r.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {format(r.date, 'dd-MMM-yyyy')}
                      </td>
                      <td className="modern-td">
                        <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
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
                        {marginPerLitre.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
                    <td colSpan={2} className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted">
                      Summary
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-emerald-300">
                      {totals.totalLitres.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">
                      {marginPerLitre.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
                  <th className="modern-th">Date</th>
                  <th className="modern-th">Truck</th>
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right">Quantity</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {filteredFleet.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No fleet fuelling for this filter
                    </td>
                  </tr>
                ) : (
                  filteredFleet.map(f => (
                    <tr key={f.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {format(f.date, 'dd-MMM-yyyy')}
                      </td>
                      <td className="modern-td text-theme-text">{f.truck}</td>
                      <td className="modern-td">
                        <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-violet-500/10 text-violet-300 border border-violet-500/25">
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
                    <td colSpan={3} className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted">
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
