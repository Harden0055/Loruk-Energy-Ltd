import React, { useMemo, useState } from 'react';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import { useCustomerStations, useCustomers, useDeliveries } from '../lib/db';
import { CustomerStation, Delivery } from '../types';
import { formatCurrency, formatLitres } from '../lib/utils';
import { stationNameMatches } from '../lib/stationSeed';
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
  ExternalLink,
  Percent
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

interface CustomerStationDashboardProps {
  stationId?: string | null;
  stationName?: string | null;
  onBack?: () => void;
  onNavigateToStation?: (id: string, name: string) => void;
  onNavigateToCustomer?: (id: string) => void;
}

interface StationDeliveryRow {
  id: string;
  date: number;
  description: string;
  product: string;
  litres: number;
  rate: number;
  /** Profit margin earned on this delivery = litres × station profit margin (KES). */
  margin: number;
  amount: number;
  /** True when this row is a Super/Diesel split with usable PMS/AGO halves. */
  isSplit: boolean;
  /** PMS/AGO as thousands, e.g. 7/3 (7,000 L Super + 3,000 L Diesel). */
  quantityLabel: string;
}

/** Convert stored split litres to the thousands figure used in the delivery
 *  forms ("7/3"). Current records store actual litres (7000), older records
 *  store the thousands figure directly (7) — normalise both. */
const toThousands = (v?: number) => {
  const n = Number(v) || 0;
  if (n <= 0) return 0;
  return n >= 1000 ? n / 1000 : n;
};

const splitLabel = (superLitres?: number, dieselLitres?: number) =>
  `${toThousands(superLitres)}/${toThousands(dieselLitres)}`;

const hasSplitHalves = (superLitres?: number, dieselLitres?: number) =>
  (Number(superLitres) || 0) > 0 || (Number(dieselLitres) || 0) > 0;

const isUnassigned = (d: Delivery) => {
  const name = (d.stationName || '').trim().toLowerCase();
  return !d.stationId && (!name || name === '-' || name === 'station' || name === 'n/a');
};

export default function CustomerStationDashboard({
  stationId,
  stationName,
  onBack,
  onNavigateToStation,
  onNavigateToCustomer
}: CustomerStationDashboardProps) {
  const { stations, loading: stationsLoading } = useCustomerStations();
  const { customers } = useCustomers();
  const { deliveries, loading: deliveriesLoading } = useDeliveries();
  const [search, setSearch] = useState('');
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState<{ headers: string[]; rows: any[][]; filename: string } | null>(null);

  const station: CustomerStation | undefined = useMemo(() => {
    if (stationId) {
      const byId = stations.find(s => s.id === stationId);
      if (byId) return byId;
    }
    if (stationName) {
      const exact = stations.find(s => stationNameMatches(s.name, stationName));
      if (exact) return exact;
    }
    return undefined;
  }, [stations, stationId, stationName]);

  const customer = useMemo(
    () => customers.find(c => c.id === station?.customerId),
    [customers, station]
  );

  const customerStations = useMemo(
    () => (station ? stations.filter(s => s.customerId === station.customerId) : []),
    [stations, station]
  );

  // Profit margin (KES per litre) this customer earns on this station's fuel
  // while the station contributes to profit. Zero when the station is off-profit.
  const marginPerLitre = station?.profitable !== false ? (station?.profitMargin || 0) : 0;

  // Build the station's delivery ledger. Handles three storage shapes:
  // 1. multi-station deliveries (stationEntries breakdown),
  // 2. single deliveries already tagged with this station,
  // 3. older untagged deliveries belonging to a single-station customer.
  const rows: StationDeliveryRow[] = useMemo(() => {
    if (!station) return [];
    const singleStation = customerStations.length === 1;
    const out: StationDeliveryRow[] = [];

    for (const d of deliveries) {
      if (d.customerId !== station.customerId) continue;

      if (d.stationEntries && d.stationEntries.length > 0) {
        const matched = d.stationEntries.filter(
          e => e.stationId === station.id || stationNameMatches(e.stationName, station.name)
        );
        for (const e of matched) {
          const litres = e.litres || 0;
          const amount = e.amount || 0;
          const isSplit = hasSplitHalves(e.superLitres, e.dieselLitres);
          out.push({
            id: `${d.id}-${e.stationId || e.stationName}`,
            date: d.date,
            description: 'Delivery',
            product: e.productType || d.productType || '—',
            litres,
            rate: e.rate != null && e.rate > 0 ? e.rate : litres > 0 ? amount / litres : 0,
            margin: litres * marginPerLitre,
            amount,
            isSplit,
            quantityLabel: isSplit
              ? splitLabel(e.superLitres, e.dieselLitres)
              : formatLitres(litres)
          });
        }
        continue;
      }

      const assigned = d.stationId === station.id || stationNameMatches(d.stationName, station.name);
      if (!assigned && !(singleStation && isUnassigned(d))) continue;

      const litres = d.litres || 0;
      const amount = d.totalAmount || 0;
      const isSplit = hasSplitHalves(d.superLitres, d.dieselLitres);
      out.push({
        id: d.id,
        date: d.date,
        description: 'Delivery',
        product: d.productType || '—',
        litres,
        rate: litres > 0 ? amount / litres : 0,
        margin: litres * marginPerLitre,
        amount,
        isSplit,
        quantityLabel: isSplit
          ? splitLabel(d.superLitres, d.dieselLitres)
          : formatLitres(litres)
      });
    }

    return out.sort((a, b) => b.date - a.date);
  }, [deliveries, station, customerStations]);

  const filteredRows = useMemo(() => {
    if (!search.trim()) return rows;
    const term = search.trim().toLowerCase();
    return rows.filter(
      r =>
        r.product.toLowerCase().includes(term) ||
        r.description.toLowerCase().includes(term) ||
        format(r.date, 'dd-MMM-yyyy').toLowerCase().includes(term)
    );
  }, [rows, search]);

  const totals = useMemo(() => {
    const totalLitres = rows.reduce((s, r) => s + r.litres, 0);
    const totalAmount = rows.reduce((s, r) => s + r.amount, 0);
    const totalMargin = rows.reduce((s, r) => s + (r.margin || 0), 0);
    const avgRate = totalLitres > 0 ? totalAmount / totalLitres : 0;
    const profitable = station?.profitable !== false;
    const profit = profitable ? totalLitres * (station?.profitMargin || 0) : 0;
    return { totalLitres, totalAmount, avgRate, profit, totalMargin, count: rows.length };
  }, [rows, station]);

  // Daily series for the chart (quantity bars + amount line).
  const chartData = useMemo(() => {
    const byDay = new Map<string, { key: string; label: string; litres: number; amount: number; ts: number }>();
    for (const r of rows) {
      if (!r.date) continue;
      const dt = new Date(r.date);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      let entry = byDay.get(key);
      if (!entry) {
        entry = { key, label: format(dt, 'dd MMM'), litres: 0, amount: 0, ts: dt.getTime() };
        byDay.set(key, entry);
      }
      entry.litres += r.litres;
      entry.amount += r.amount;
    }
    return Array.from(byDay.values()).sort((a, b) => a.ts - b.ts);
  }, [rows]);

  const handleExport = async (format: 'pdf' | 'xls' | 'csv') => {
    if (!exportData) return;
    const { headers, rows, filename } = exportData;

    if (format === 'csv') {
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
    } else if (format === 'xls') {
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
    } else if (format === 'pdf') {
      const stationLabel = station?.name || 'Station';
      const doc = new jsPDF();

      const totalAmount = exportData.rows.reduce((acc, r) => acc + (parseFloat(String(r[5]).replace(/[^0-9.]/g, '')) || 0), 0);
      const totalMargin = exportData.rows.reduce((acc, r) => acc + (parseFloat(String(r[4]).replace(/[^0-9.]/g, '')) || 0), 0);
      const totalQty = exportData.rows.reduce((acc, r) => acc + (parseFloat(String(r[3]).replace(/[^0-9.]/g, '')) || 0), 0);

      const currentY = await setupPdfHeader({
        doc,
        title: `STATION STATEMENT - ${stationLabel}`,
        leftBoxLines: [
          'Loruk Energy Limited',
          `Station: ${stationLabel}`,
          customer?.name ? `Customer: ${customer.name}` : '',
          'P.O BOX 342'
        ].filter(Boolean),
        rightBoxLines: [
          { label: 'Total Quantity :', value: `${totalQty.toFixed(2)} L` },
          { label: 'Total Margin :', value: `Ksh ${totalMargin.toLocaleString()}` },
          { label: 'Total Amount :', value: `Ksh ${totalAmount.toLocaleString()}` },
          { label: 'Records :', value: `${exportData.rows.length}` }
        ]
      });

      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text('Deliveries Ledger:', 14, currentY);
      doc.setFont("helvetica", "normal");

      autoTable(doc, {
        startY: currentY + 6,
        theme: 'grid',
        head: [headers],
        body: rows,
        foot: [['', '', '', totalQty.toFixed(2), `Ksh ${totalMargin.toLocaleString()}`, `Ksh ${totalAmount.toLocaleString()}`]],
        headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
        bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200], fontSize: 7 },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.1, lineColor: [200, 200, 200] },
        columnStyles: {
          3: { halign: 'right' },
          4: { halign: 'right' },
          5: { halign: 'right' }
        }
      });

      const finalY = (doc as any).lastAutoTable.finalY + 10;
      addPdfFooter(doc, finalY, stationLabel, 'P.O BOX 342');
      doc.save(`${filename}.pdf`);
    }
  };

  const openExportDialog = () => {
    const header = ['Date', 'Description', 'Product', 'Quantity', 'Margin (KES)', 'Amount (KES)'];
    const lines = filteredRows.map(r => [
      format(r.date, 'yyyy-MM-dd HH:mm'),
      r.description,
      r.product,
      r.isSplit ? r.quantityLabel : r.litres.toFixed(2),
      r.margin.toFixed(2),
      r.amount.toFixed(2)
    ]);
    const stationLabel = (station?.name || 'station').replace(/\s+/g, '-');
    setExportData({ headers: header, rows: lines, filename: `${stationLabel}-deliveries` });
    setExportDialogOpen(true);
  };

  if (stationsLoading || deliveriesLoading) {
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
        <h2 className="text-xl font-black text-theme-text">
          {stationName || 'Station'} not found
        </h2>
        <p className="text-sm text-theme-text-muted max-w-md mx-auto">
          This station has not been created for any customer yet. Add it from the customer's
          edit form, or open All Customer Stations to manage the database.
        </p>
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

  const rateLabel = formatCurrency(totals.avgRate);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="glass-panel border border-theme-border rounded-2xl p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            {onBack && (
              <button
                onClick={onBack}
                className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-theme-text-muted hover:text-white border border-theme-border transition-all cursor-pointer"
                title="Back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-[10px] uppercase tracking-widest bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded-md font-bold border border-emerald-500/25">
                  STATION
                </span>
                {station.location && (
                  <span className="inline-flex items-center gap-1 text-xs text-theme-text-muted font-medium">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    {station.location}
                  </span>
                )}
                <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                  station.profitable !== false
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                    : 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                }`}>
                  <Percent className="w-2.5 h-2.5" />
                  {station.profitable !== false
                    ? `Margin ${formatCurrency(station.profitMargin || 0)}/L`
                    : 'Profit off'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-theme-text tracking-tight mt-1">
                {station.name}
              </h1>
              {customer && (
                <p className="text-xs text-theme-text-muted font-medium">
                  Customer:{' '}
                  {onNavigateToCustomer ? (
                    <button
                      onClick={() => onNavigateToCustomer(customer.id)}
                      className="text-emerald-400 hover:text-emerald-300 hover:underline font-semibold inline-flex items-center gap-1"
                    >
                      {customer.name}
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  ) : (
                    <span className="font-semibold text-theme-text">{customer.name}</span>
                  )}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {customerStations.length > 1 && onNavigateToStation && (
              <div className="flex items-center gap-2 bg-theme-panel border border-theme-border rounded-xl px-3 py-2">
                <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <select
                  value={station.id}
                  onChange={e => {
                    const sel = customerStations.find(s => s.id === e.target.value);
                    if (sel) onNavigateToStation(sel.id, sel.name);
                  }}
                  className="bg-transparent text-xs font-bold text-theme-text focus:outline-none cursor-pointer pr-2"
                  title="Switch station"
                >
                  {customerStations
                    .slice()
                    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                    .map(s => (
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

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-xl p-4 border border-emerald-500/30 bg-emerald-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Deliveries</p>
            <Truck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-emerald-400">{totals.count}</div>
          <p className="text-[10px] text-theme-text-muted mt-1">records for this station</p>
        </div>
        <div className="glass-panel rounded-xl p-4 border border-sky-500/30 bg-sky-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Total Quantity</p>
            <Fuel className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-sky-400">
            {formatLitres(totals.totalLitres)} <span className="text-xs">L</span>
          </div>
          <p className="text-[10px] text-theme-text-muted mt-1">litres delivered</p>
        </div>
        <div className="glass-panel rounded-xl p-4 border border-indigo-500/30 bg-indigo-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Total Amount</p>
            <Coins className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-indigo-300">{formatCurrency(totals.totalAmount)}</div>
          <p className="text-[10px] text-theme-text-muted mt-1">billed value</p>
        </div>
        <div className="glass-panel rounded-xl p-4 border border-amber-500/30 bg-amber-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">
              {station.profitable !== false ? 'Profit' : 'Avg Rate'}
            </p>
            <TrendingUp className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-amber-300">
            {station.profitable !== false ? formatCurrency(totals.profit) : rateLabel}
          </div>
          <p className="text-[10px] text-theme-text-muted mt-1">
            {station.profitable !== false ? 'litres × station margin' : 'weighted average'}
          </p>
        </div>
      </div>

      {/* Chart */}
      <div className="glass-panel border border-theme-border rounded-xl p-5 shadow-sm">
        <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-black text-theme-text tracking-tight">Deliveries Trend</h3>
            <p className="text-[11px] text-theme-text-muted">Quantity delivered (bars) and billed amount (line) per day</p>
          </div>
          <span className="text-[10px] font-bold text-theme-text-muted bg-white/[0.03] border border-theme-border px-2.5 py-1 rounded-lg">
            Avg Rate: {rateLabel}/L
          </span>
        </div>
        <div className="h-72 w-full">
          {chartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-theme-text-muted bg-white/[0.02] rounded-xl border border-dashed border-theme-border">
              No deliveries recorded for this station yet
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
              <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.07)" />
                <XAxis dataKey="label" fontSize={11} stroke="#94A3B8" tickLine={false} minTickGap={20} />
                <YAxis
                  yAxisId="litres"
                  fontSize={11}
                  stroke="#34D399"
                  tickLine={false}
                  tickFormatter={v => `${Math.round(v)}L`}
                />
                <YAxis
                  yAxisId="amount"
                  orientation="right"
                  fontSize={11}
                  stroke="#818CF8"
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
                    borderColor: 'rgba(52, 211, 153, 0.3)',
                    borderRadius: '12px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                    fontWeight: 'bold'
                  }}
                />
                <Legend verticalAlign="top" height={24} iconType="circle" iconSize={9} wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }} />
                <Bar yAxisId="litres" dataKey="litres" name="Quantity" fill="#34D399" fillOpacity={0.55} radius={[3, 3, 0, 0]} maxBarSize={38} />
                <Line yAxisId="amount" type="monotone" dataKey="amount" name="Amount" stroke="#818CF8" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Delivery ledger table */}
      <div className="glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-theme-border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h3 className="text-sm font-black text-theme-text tracking-tight">Station Delivery Ledger</h3>
            <p className="text-[11px] text-theme-text-muted">
              Date · Description · Product · Quantity · Margin · Amount — {filteredRows.length} record{filteredRows.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-text-muted" />
            <input
              type="text"
              placeholder="Search product or date..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-white/[0.03] border border-theme-border rounded-lg text-xs text-theme-text focus:outline-none focus:ring-1 focus:ring-emerald-500 placeholder:text-theme-text-muted"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="modern-table">
            <thead>
              <tr className="modern-tr">
                <th className="modern-th">Date</th>
                <th className="modern-th">Description</th>
                <th className="modern-th">Product</th>
                <th className="modern-th text-right" title="Litres, or PMS/AGO thousands for split deliveries (e.g. 7/3)">Quantity</th>
                <th className="modern-th text-right">Margin (KES)</th>
                <th className="modern-th text-right">Amount (KES)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-theme-border text-sm font-medium">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-theme-text-muted text-sm">
                    No deliveries recorded for {station.name} yet.
                  </td>
                </tr>
              ) : (
                filteredRows.map(r => (
                  <tr key={r.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                      {format(r.date, 'dd-MMM-yyyy')}
                    </td>
                    <td className="modern-td text-theme-text">{r.description}</td>
                    <td className="modern-td">
                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
                        {r.product}
                      </span>
                    </td>
                    <td className="modern-td text-right font-mono text-theme-text">
                      <span
                        title={
                          r.isSplit
                            ? `${r.quantityLabel} (${formatLitres(r.litres)} L total)`
                            : undefined
                        }
                      >
                        {r.quantityLabel}
                      </span>
                      {r.isSplit && (
                        <span className="block text-[10px] font-normal text-theme-text-muted">
                          {formatLitres(r.litres)} L total
                        </span>
                      )}
                    </td>
                    <td className="modern-td text-right font-mono font-bold text-emerald-300">
                      {r.margin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="modern-td text-right font-mono font-bold text-indigo-300">
                      {r.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot className="border-t-2 border-theme-border bg-white/[0.02]">
                <tr>
                  <td colSpan={3} className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted">
                    Totals
                  </td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-emerald-300">
                    {filteredRows.reduce((s, r) => s + r.litres, 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-emerald-300">
                    {totals.totalMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-indigo-300">
                    {filteredRows.reduce((s, r) => s + r.amount, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {exportDialogOpen && (
        <ExportFormatDialog
          isOpen={exportDialogOpen}
          onClose={() => setExportDialogOpen(false)}
          title="Export Station Report"
          filename={exportData?.filename || 'station-report'}
          onExport={handleExport}
        />
      )}
    </div>
  );
}
