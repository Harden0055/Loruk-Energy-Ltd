import React, { useState, useEffect, useMemo } from 'react';
import { useCustomers, createCustomer, deleteCustomer, updateCustomer, createAdjustment, useDeliveries, usePayments, useAdjustments, recalculateCustomerBalance, useCustomerStations, createCustomerStation, updateCustomerStation, deleteCustomerStation } from '../lib/db';
import { formatCurrency, parseDateToTimestamp, formatReportDate } from '../lib/utils';
import { Search, Plus, Trash2, Pencil, AlertTriangle, X, ArrowUpDown, Eye, Truck, Download, RefreshCw, Check, MapPin, Users, Fuel, Coins, TrendingUp, Scale, FileText, MoreVertical, ChevronDown, ChevronUp } from 'lucide-react';
import { Customer, CustomerStation } from '../types';
import { stationNameMatches } from '../lib/stationSeed';
import { backfillFleetCreditMemos, customerFleetMode } from '../lib/fleetLedger';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { setupPdfHeader, addPdfFooter } from '../lib/pdfTemplate';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import {
  ResponsiveContainer,
  LineChart,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  Brush
} from 'recharts';
import { useAuth } from '../lib/auth';
import { format } from 'date-fns';

// Custom tooltip for the combined fuel-rate chart: rates per product plus the
// histogram values (litres delivered, payments received) for the day.
const CombinedRateTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0].payload;
  const fmtKES = (v: number) => `KES ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <div style={{ backgroundColor: 'rgba(0,0,0,0.95)', border: '1px solid rgba(99,102,241,0.4)', borderRadius: '12px', boxShadow: '0 10px 25px -5px rgba(0,0,0,0.8)', color: '#F8FAFC', fontSize: '11px', fontWeight: 'bold', padding: '8px 12px', zIndex: 100 }}>
      <div style={{ marginBottom: 4, color: '#94A3B8' }}>{label}</div>
      {p.AGO != null && <div style={{ color: '#34D399' }}>AGO Rate : {fmtKES(p.AGO)} /L</div>}
      {p.PMS != null && <div style={{ color: '#A5B4FC' }}>PMS Rate : {fmtKES(p.PMS)} /L</div>}
      {p.litres > 0 && <div style={{ color: '#34D399', marginTop: 2 }}>Delivered : {Number(p.litres).toLocaleString('en-US', { maximumFractionDigits: 2 })} L</div>}
    </div>
  );
};

interface CustomersProps {
  onViewCustomer?: (id: string) => void;
  onNavigate?: (page: string) => void;
  onNavigateToCustomerStation?: (id: string, name: string) => void;
  initialAction?: string;
  initialFilter?: string;
}

export default function Customers({ onViewCustomer, onNavigate, onNavigateToCustomerStation, initialAction, initialFilter }: CustomersProps = {}) {
  const { customers, loading: customersLoading } = useCustomers();
  const { deliveries, loading: deliveriesLoading } = useDeliveries();
  const { payments, loading: paymentsLoading } = usePayments();
  const { adjustments, loading: adjustmentsLoading } = useAdjustments();
  const { stations: allCustomerStations } = useCustomerStations();
  const loading = customersLoading || deliveriesLoading || paymentsLoading || adjustmentsLoading;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'credit_risk'>(initialFilter === 'debtors' ? 'credit_risk' : 'all');
  const [isAdding, setIsAdding] = useState(initialAction === 'add');
  // Optional From/To date range applied to the KPI panel, litres/purchases/profit
  // columns and the combined PDF report (balances stay cumulative)
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState<{ headers: string[]; rows: string[][]; filename: string } | null>(null);
  // Index of the day currently hovered on the combined rate chart (for the full-date readout)
  const [hoveredRateIdx, setHoveredRateIdx] = useState<number | null>(null);
  // Graph above the table is collapsed by default; the button expands it.
  const [showRateChart, setShowRateChart] = useState(false);
  const rangeStart = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
  const rangeEnd = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;

  useEffect(() => {
    if (initialAction === 'add') {
      setIsAdding(true);
    }
  }, [initialAction]);

  useEffect(() => {
    if (initialFilter === 'debtors') {
      setStatusFilter('credit_risk');
    }
  }, [initialFilter]);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  // Customer ids whose "Stations Delivered" cell is expanded to show every station
  const [expandedStationRows, setExpandedStationRows] = useState<Set<string>>(new Set());
  const [deletingCustomer, setDeletingCustomer] = useState<Customer | null>(null);
  const [adjustingCustomer, setAdjustingCustomer] = useState<Customer | null>(null);
  const [actionsMenuFor, setActionsMenuFor] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const getCustomerBalance = (c: Customer) => {
    let bal = c.openingBalance 
      ? (c.openingBalanceType === 'advance' ? -c.openingBalance : c.openingBalance) 
      : 0;
    
    // Add all deliveries
    const cDeliveries = deliveries.filter(d => d.customerId === c.id);
    cDeliveries.forEach(d => { bal += (d.totalAmount || 0); });
    
    // Subtract all payments
    const cPayments = payments.filter(p => p.customerId === c.id);
    cPayments.forEach(p => { bal -= (p.amount || 0); });
    
    // Adjust for adjustments
    const cAdjustments = adjustments.filter(a => a.customerId === c.id);
    cAdjustments.forEach(a => {
      bal += (a.type === 'debit' ? (a.amount || 0) : -(a.amount || 0));
    });
    
    return bal;
  };

  const filtered = customers.filter(c => 
    (c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.customerId.toLowerCase().includes(search.toLowerCase())) &&
    (statusFilter === 'all' || c.status === statusFilter)
  ).sort((a, b) => {
    const idA = (a.customerId || '').toUpperCase().trim();
    const idB = (b.customerId || '').toUpperCase().trim();
    if (idA === 'CUST-001') return -1;
    if (idB === 'CUST-001') return 1;
    return idA.localeCompare(idB, undefined, { numeric: true, sensitivity: 'base' });
  });

  // Combined KPI across ALL customers: outstanding, deliveries (KES + litres),
  // received, and internal profit (retroactive station/customer margin rule).
  const allCustomersKpi = useMemo(() => {
    const stationsByCustomer = new Map<string, CustomerStation[]>();
    for (const s of allCustomerStations) {
      const arr = stationsByCustomer.get(s.customerId) || [];
      arr.push(s);
      stationsByCustomer.set(s.customerId, arr);
    }
    const inRange = (ts?: number) => ts != null && (rangeStart == null || ts >= rangeStart) && (rangeEnd == null || ts <= rangeEnd);
    let litres = 0, sales = 0, received = 0, profit = 0, outstanding = 0, riskCount = 0;
    const profitByCustomer = new Map<string, number>();
    const litresByCustomer = new Map<string, number>();
    const purchasesByCustomer = new Map<string, number>();
    const stationSummaryByCustomer = new Map<string, Array<{ key: string; name: string; litres: number; amount: number }>>();
    for (const c of customers) {
      outstanding += getCustomerBalance(c);
      profitByCustomer.set(c.id, 0);
      litresByCustomer.set(c.id, 0);
      purchasesByCustomer.set(c.id, 0);
      if (c.status === 'credit_risk') riskCount++;
    }
    // Resolve the station a delivery/entry belongs to. Never guess between
    // several stations: only an exact id/name match (or a customer's single
    // station) counts.
    const resolveStation = (custId: string, stationId?: string, stationName?: string) => {
      const sts = stationsByCustomer.get(custId) || [];
      return sts.find(s => s.id === stationId) ||
        sts.find(s => stationNameMatches(s.name, stationName)) ||
        (sts.length === 1 ? sts[0] : undefined);
    };
    const marginForStation = (custId: string, station: CustomerStation | undefined) =>
      station ? (station.profitMargin || 0) : (customers.find(c => c.id === custId)?.profitMargin ?? 0);
    // A legacy record may carry the literal word "Station" — never display it
    // as if it were a real filling station.
    const displayStationName = (name?: string) => {
      const n = (name || '').trim();
      return !n || ['station', '-', 'n/a'].includes(n.toLowerCase()) ? 'Unassigned' : n;
    };
    const addStationTotals = (
      custId: string,
      station: CustomerStation | undefined,
      fallbackName: string,
      entryLitres: number,
      entryAmount: number
    ) => {
      let sm = stationSummaryByCustomer.get(custId);
      if (!sm) { sm = []; stationSummaryByCustomer.set(custId, sm); }
      const key = station?.id || `name:${fallbackName.trim().toLowerCase() || 'unassigned'}`;
      const name = station?.name || fallbackName || 'Unassigned';
      const existing = sm.find(x => x.key === key);
      if (existing) {
        existing.litres += entryLitres;
        existing.amount += entryAmount;
      } else {
        sm.push({ key, name, litres: entryLitres, amount: entryAmount });
      }
    };
    const addProfit = (custId: string, litresValue: number, station: CustomerStation | undefined) => {
      const deliveryProfit = litresValue * marginForStation(custId, station);
      profit += deliveryProfit;
      profitByCustomer.set(custId, (profitByCustomer.get(custId) || 0) + deliveryProfit);
    };

    for (const d of deliveries) {
      if (!inRange(d.date)) continue;
      litres += d.litres || 0;
      sales += d.totalAmount || 0;
      litresByCustomer.set(d.customerId, (litresByCustomer.get(d.customerId) || 0) + (d.litres || 0));
      purchasesByCustomer.set(d.customerId, (purchasesByCustomer.get(d.customerId) || 0) + (d.totalAmount || 0));

      const entries = d.stationEntries || [];
      if (entries.length > 0) {
        // Multi-station delivery: attribute each entry to its own station. The
        // totals are never spread across the customer's other stations.
        let allocatedLitres = 0;
        let allocatedAmount = 0;
        for (const entry of entries) {
          const station = resolveStation(d.customerId, entry.stationId, entry.stationName);
          const entryLitres = entry.litres || 0;
          const entryAmount = entry.amount != null
            ? entry.amount
            : (d.litres > 0 ? (d.totalAmount || 0) * (entryLitres / d.litres) : 0);
          allocatedLitres += entryLitres;
          allocatedAmount += entryAmount;
          addStationTotals(d.customerId, station, displayStationName(entry.stationName), entryLitres, entryAmount);
          addProfit(d.customerId, entryLitres, station);
        }
        // If the entry breakdown does not cover the whole delivery, keep the
        // remainder on the delivery's primary station — never divide it.
        const residualLitres = (d.litres || 0) - allocatedLitres;
        if (residualLitres > 0.0001) {
          const station = resolveStation(d.customerId, d.stationId, d.stationName);
          const residualAmount = (d.totalAmount || 0) - allocatedAmount;
          addStationTotals(d.customerId, station, displayStationName(d.stationName), residualLitres, residualAmount > 0 ? residualAmount : 0);
          addProfit(d.customerId, residualLitres, station);
        }
      } else {
        // Single-station delivery: the whole delivery belongs to the station
        // that was recorded, with a single-station customer absorbing legacy
        // untagged records.
        const station = resolveStation(d.customerId, d.stationId, d.stationName);
        addStationTotals(d.customerId, station, displayStationName(d.stationName), d.litres || 0, d.totalAmount || 0);
        addProfit(d.customerId, d.litres || 0, station);
      }
    }
    // Show the biggest station first; unassigned buckets (if any) stay visible
    // so they can be corrected from the delivery edit form.
    for (const sm of stationSummaryByCustomer.values()) {
      sm.sort((a, b) => b.litres - a.litres);
    }
    for (const p of payments) {
      if (!inRange(p.date)) continue;
      received += p.amount || 0;
    }
    return { litres, sales, received, profit, outstanding, riskCount, count: customers.length, profitByCustomer, litresByCustomer, purchasesByCustomer, stationSummaryByCustomer };
  }, [customers, deliveries, payments, adjustments, allCustomerStations, rangeStart, rangeEnd]);

  // Stations grouped by customer, for the per-row margin listing
  const stationsByCustomerMap = useMemo(() => {
    const m = new Map<string, CustomerStation[]>();
    for (const s of allCustomerStations) {
      const arr = m.get(s.customerId) || [];
      arr.push(s);
      m.set(s.customerId, arr);
    }
    return m;
  }, [allCustomerStations]);

  // Delivery litres exist under two storage conventions: current records store
  // split halves ×1000, older records stored raw litres. Detect per record:
  // whichever reading yields a plausible fuel rate (KES 10–5,000 / litre) wins.
  const plausibleLitres = (stored: number, amount: number, preferThousand: boolean): number => {
    if (!(stored > 0)) return 0;
    const asThousand = amount / (stored / 1000);
    const asRaw = amount / stored;
    const ok = (r: number) => r >= 10 && r <= 10000;
    if (ok(asThousand)) return stored / 1000;
    if (ok(asRaw)) return stored;
    return preferThousand ? stored / 1000 : stored;
  };

  // Combined daily fuel rate across ALL customers: total delivery debit (KES) ÷ litres
  // delivered that day, per product. Same rules as the customer-profile KPI:
  // AGO = Diesel, PMS = Super/Petrol, splits feed both lines, LPG/lubricants excluded.
  const combinedRateData = useMemo(() => {
    interface DayPoint { key: string; label: string; sortKey: string; agoAmount: number; agoLitres: number; pmsAmount: number; pmsLitres: number; }
    const byDay = new Map<string, DayPoint>();
    for (const d of deliveries) {
      const hasSplit = !!(d.superLitres || d.dieselLitres);
      if (!d.date || (!(d.litres > 0) && !hasSplit)) continue;
      const pt = String(d.productType || '');
      const low = pt.toLowerCase();
      if (low.includes('lpg') || low.includes('lubricant')) continue;
      const dt = new Date(d.date);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      let entry = byDay.get(key);
      if (!entry) {
        entry = {
          key,
          label: `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`,
          sortKey: key,
          agoAmount: 0, agoLitres: 0, pmsAmount: 0, pmsLitres: 0
        };
        byDay.set(key, entry);
      }
      if (pt === 'Super/Diesel Split') {
        // Split litres are stored ×1000 in current records, raw in older ones
        entry.agoLitres += plausibleLitres(d.dieselLitres || 0, d.dieselAmount || 0, true);
        entry.agoAmount += d.dieselAmount || 0;
        entry.pmsLitres += plausibleLitres(d.superLitres || 0, d.superAmount || 0, true);
        entry.pmsAmount += d.superAmount || 0;
      } else if (low.includes('diesel')) {
        entry.agoLitres += plausibleLitres(d.litres || 0, d.totalAmount || 0, false);
        entry.agoAmount += d.totalAmount || 0;
      } else if (low.includes('super')) {
        entry.pmsLitres += plausibleLitres(d.litres || 0, d.totalAmount || 0, false);
        entry.pmsAmount += d.totalAmount || 0;
      }
    }
    return Array.from(byDay.values())
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      // Only days where a fuel was actually delivered with a real debit count;
      // deliveries with litres but no amount (or unmatched products) are skipped
      .filter(e => (e.agoLitres > 0 && e.agoAmount > 0) || (e.pmsLitres > 0 && e.pmsAmount > 0))
      .map(e => ({
        key: e.key,
        label: e.label,
        fullDate: format(new Date(`${e.key}T00:00:00`), 'EEE, dd MMM yyyy'),
        AGO: e.agoLitres > 0 && e.agoAmount > 0 ? Number((e.agoAmount / e.agoLitres).toFixed(2)) : null,
        PMS: e.pmsLitres > 0 && e.pmsAmount > 0 ? Number((e.pmsAmount / e.pmsLitres).toFixed(2)) : null,
        litres: e.agoLitres + e.pmsLitres
      }));
  }, [deliveries]);

  // Two-band layout for the combined rate chart on a single hidden display axis
  // (domain [0, 300] → bottom edge to top edge):
  //   • top band    — AGO/PMS rate lines (their own axis is scaled to only use it)
  //   • bottom band — green litres-delivered bars, one per delivery day.
  // Days without a delivery are absent from the axis entirely (empty).
  const combinedHistogramData = useMemo(() => {
    const maxLitres = Math.max(0, ...combinedRateData.map(r => r.litres || 0));
    return combinedRateData.map(r => ({
      ...r,
      litresNorm: maxLitres > 0 ? (r.litres / maxLitres) * 100 : 0
    }));
  }, [combinedRateData]);

  // Rate axis domain: stretches the AGO/PMS lines into the top band only, so
  // they never overlap the histogram bands at the bottom of the grid.
  const rateAxisDomain = useMemo(() => {
    const rates = combinedRateData.flatMap(r => [r.AGO, r.PMS]).filter((v): v is number => v != null);
    if (rates.length === 0) return ['auto', 'auto'] as [number | string, number | string];
    const min = Math.min(...rates);
    const max = Math.max(...rates);
    const span = max - min || Math.abs(max) * 0.5 || 100;
    return [min - 1.5 * span, max] as [number, number];
  }, [combinedRateData]);

  // Rate of change: latest combined rate vs the previous delivery of that product
  const rateChange = useMemo(() => {
    const series = (key: 'AGO' | 'PMS') =>
      combinedRateData.map(r => r[key]).filter((v): v is number => v != null);
    const agoVals = series('AGO');
    const pmsVals = series('PMS');
    return {
      agoLatest: agoVals.length ? agoVals[agoVals.length - 1] : null,
      agoChange: agoVals.length >= 2 ? Number((agoVals[agoVals.length - 1] - agoVals[agoVals.length - 2]).toFixed(2)) : null,
      pmsLatest: pmsVals.length ? pmsVals[pmsVals.length - 1] : null,
      pmsChange: pmsVals.length >= 2 ? Number((pmsVals[pmsVals.length - 1] - pmsVals[pmsVals.length - 2]).toFixed(2)) : null
    };
  }, [combinedRateData]);

  // Automated background self-healing balance synchronization
  useEffect(() => {
    if (loading || customers.length === 0) return;

    const syncStaleBalances = async () => {
      for (const c of customers) {
        const computed = Math.round(getCustomerBalance(c) * 100) / 100;
        const stored = Math.round((c.balance || 0) * 100) / 100;
        if (stored !== computed) {
          console.log(`Self-healing balance for ${c.name}: Stored=${c.balance}, Computed=${computed}`);
          try {
            await updateCustomer(c.id, { balance: computed });
          } catch (e) {
            console.error(`Failed to self-heal balance for ${c.name}`, e);
          }
        }
      }
    };

    syncStaleBalances();
  }, [customers, deliveries, payments, adjustments, loading]);

  const confirmDelete = async () => {
    console.log('confirmDelete called for customer:', deletingCustomer?.name);
    if (!deletingCustomer) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteCustomer(deletingCustomer.id);
      console.log('Customer deleted successfully');
      setDeletingCustomer(null);
    } catch (err) {
      console.error('Error deleting customer:', err);
      setDeleteError('Failed to delete customer. Please try again.');
    } finally {
      setIsDeleting(false);
      console.log('confirmDelete finished');
    }
  };

  const openExportDialog = () => {
    const headers = ['ID', 'Name', 'Credit Limit', 'Opening Balance', 'Profit Margin', 'Profit Made', 'Total Litres', 'Stations', 'Balance', 'Status'];
    const rows = filtered.map(c => [
      c.customerId,
      c.name,
      String(c.creditLimit),
      String(c.openingBalance),
      String(c.profitMargin || 0),
      String(allCustomersKpi.profitByCustomer.get(c.id) || 0),
      String(allCustomersKpi.litresByCustomer.get(c.id) || 0),
      (stationsByCustomerMap.get(c.id) || []).map(s => `${s.name} (K${s.profitMargin || 0}/L)`).join('; '),
      String(getCustomerBalance(c)),
      c.status
    ]);
    setExportData({ headers, rows, filename: `customers-${format(new Date(), 'yyyy-MM-dd')}` });
    setExportDialogOpen(true);
  };

  const handleExport = async (format: 'pdf' | 'xls' | 'csv') => {
    if (!exportData) return;
    const { headers, rows, filename } = exportData;

    if (format === 'pdf') {
      await handleExportAllCustomersPdf();
      return;
    }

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
      return;
    }

    // XLS via HTML table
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
  };

  // Combined all-customers PDF report, laid out like the debits/credits statement:
  // header boxes, a debits vs credits table (one row per customer), summary, stamp+footer.
  const handleExportAllCustomersPdf = async () => {
    try {
      const inRange = (ts?: number) => ts != null && (rangeStart == null || ts >= rangeStart) && (rangeEnd == null || ts <= rangeEnd);
      const fmt = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      const debits = new Map<string, number>();
      const credits = new Map<string, number>();
      let totalDebits = 0, totalCredits = 0;
      for (const c of customers) { debits.set(c.id, 0); credits.set(c.id, 0); }
      for (const d of deliveries) {
        if (!inRange(d.date)) continue;
        debits.set(d.customerId, (debits.get(d.customerId) || 0) + (d.totalAmount || 0));
        totalDebits += d.totalAmount || 0;
      }
      for (const p of payments) {
        if (!inRange(p.date)) continue;
        credits.set(p.customerId, (credits.get(p.customerId) || 0) + (p.amount || 0));
        totalCredits += p.amount || 0;
      }
      for (const a of adjustments) {
        if (!inRange(a.date)) continue;
        if (a.type === 'debit') {
          debits.set(a.customerId, (debits.get(a.customerId) || 0) + (a.amount || 0));
          totalDebits += a.amount || 0;
        } else {
          credits.set(a.customerId, (credits.get(a.customerId) || 0) + (a.amount || 0));
          totalCredits += a.amount || 0;
        }
      }

      const doc = new jsPDF();
      const currentY = await setupPdfHeader({
        doc,
        title: 'ALL CUSTOMERS SUMMARY',
        leftBoxLines: [
          'Loruk Energy Limited',
          'T/A Sales & Distributor',
          'P.O BOX 342',
          `Period: ${rangeStart ? formatReportDate(rangeStart) : 'Beginning'} - ${rangeEnd ? formatReportDate(rangeEnd) : 'Latest'}`,
          `Customers: ${customers.length}`
        ],
        rightBoxLines: [
          { label: 'Total Debits :', value: `KES ${fmt(totalDebits)}` },
          { label: 'Total Credits :', value: `KES ${fmt(totalCredits)}` },
          { label: 'Total Litres :', value: `${allCustomersKpi.litres.toLocaleString('en-US')} L` },
          { label: 'Profit (Internal) :', value: `KES ${fmt(allCustomersKpi.profit)}` }
        ]
      });

      const tableHeaders = [['ID', 'Customer', 'Debit (KES)', 'Credit (KES)', 'Closing Bal (KES)', 'Litres', 'Profit (KES)']];
      const tableRows = customers.map(c => {
        const bal = getCustomerBalance(c);
        return [
          c.customerId,
          c.name,
          fmt(debits.get(c.id) || 0),
          fmt(credits.get(c.id) || 0),
          fmt(bal),
          (allCustomersKpi.litresByCustomer.get(c.id) || 0).toLocaleString('en-US'),
          fmt(allCustomersKpi.profitByCustomer.get(c.id) || 0)
        ];
      });

      autoTable(doc, {
        head: tableHeaders,
        body: tableRows,
        startY: currentY,
        theme: 'grid',
        headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
        bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200] },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
        styles: { fontSize: 8 },
        columnStyles: {
          2: { halign: 'right', fontStyle: 'bold' },
          3: { halign: 'right', fontStyle: 'bold' },
          4: { halign: 'right', fontStyle: 'bold' },
          5: { halign: 'right' },
          6: { halign: 'right' }
        },
        didParseCell: function (data) {
          if (data.section === 'body') {
            if (data.column.index === 2) {
              data.cell.styles.textColor = [99, 102, 241];   // Debits — indigo
              data.cell.styles.fillColor = [238, 242, 255];  // Indigo 50
            }
            if (data.column.index === 3) {
              data.cell.styles.textColor = [5, 150, 105];    // Credits — emerald
              data.cell.styles.fillColor = [236, 253, 244];  // Emerald 50
            }
            const c = customers[data.row.index];
            if (data.column.index === 4 && c) {
              const bal = getCustomerBalance(c);
              data.cell.styles.textColor = bal > 0 ? [99, 102, 241] : bal < 0 ? [5, 150, 105] : [0, 0, 0];
            }
          }
        }
      });

      // Summary strip: combined closing balance
      let summaryY = (doc as any).lastAutoTable.finalY + 10;
      if (summaryY + 20 > 270) {
        doc.addPage();
        summaryY = 20;
      }
      doc.setDrawColor(200, 200, 200);
      doc.setLineWidth(0.1);
      doc.rect(14, summaryY, 182, 14, 'S');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(30, 41, 59);
      const combinedBalance = customers.reduce((s, c) => s + getCustomerBalance(c), 0);
      doc.text(`Combined Closing Balance (KES) :   ${fmt(combinedBalance)}`, 192, summaryY + 9, { align: 'right' });

      addPdfFooter(doc, summaryY + 14 + 10);

      doc.save(`AllCustomers_Report_${format(new Date(), 'yyyyMMdd')}.pdf`);
    } catch (err) {
      console.error(err);
      alert('Could not generate the all-customers report: ' + err);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="relative max-w-sm w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 dark:text-sky-400" />
          <input 
            type="text" 
            placeholder="Search by ID or name..." 
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-transparent border border-theme-border dark:border-theme-border rounded-lg text-base text-gray-950 dark:text-sky-100 focus:outline-none focus:ring-2 focus:ring-sky-500 transition-colors placeholder:text-gray-400"
          />
        </div>
        <div className="w-full sm:w-48">
          <select 
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="w-full px-4 py-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-base text-emerald-400 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-colors cursor-pointer dropdown-green"
          >
            <option value="all" className="bg-[#08080C] text-gray-100">All Statuses</option>
            <option value="active" className="bg-[#08080C] text-emerald-400">Active</option>
            <option value="credit_risk" className="bg-[#08080C] text-indigo-300">Credit Risk</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <div>
            <label className="block text-[10px] font-bold text-theme-text-muted uppercase tracking-wider mb-1">From</label>
            <input
              type="date"
              value={fromDate}
              onChange={e => setFromDate(e.target.value)}
              className="px-3 py-2 bg-transparent border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors cursor-pointer"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-theme-text-muted uppercase tracking-wider mb-1">To</label>
            <input
              type="date"
              value={toDate}
              onChange={e => setToDate(e.target.value)}
              className="px-3 py-2 bg-transparent border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors cursor-pointer"
            />
          </div>
          {(fromDate || toDate) && (
            <button
              onClick={() => { setFromDate(''); setToDate(''); }}
              className="self-end px-3 py-2 text-xs font-bold text-theme-text-muted hover:text-white border border-theme-border hover:border-theme-border rounded-lg transition-colors cursor-pointer"
              title="Clear date filter"
            >
              Clear
            </button>
          )}
        </div>
        <button 
          onClick={openExportDialog}
          className="px-5 py-2.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-lg text-base font-semibold flex items-center gap-2 transition-colors cursor-pointer hover:border-emerald-400"
          title="Export customers report"
        >
          <Download className="w-5 h-5" />
          Export
        </button>
        <button 
          onClick={() => setIsAdding(true)}
          className="px-5 py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 hover:border-emerald-400 hover:shadow-[0_0_15px_rgba(0,230,118,0.2)] rounded-lg text-base font-semibold flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Plus className="w-5 h-5" />
          Add Customer
        </button>
      </div>

      {isAdding && (
        <AddCustomerModal 
          customers={customers} 
          onClose={() => setIsAdding(false)} 
        />
      )}

      {editingCustomer && (
        <EditCustomerModal 
          customer={editingCustomer} 
          customers={customers} 
          onClose={() => setEditingCustomer(null)} 
        />
      )}

      {deletingCustomer && (
        <DeleteConfirmModal 
          customer={deletingCustomer}
          isDeleting={isDeleting}
          error={deleteError}
          onConfirm={confirmDelete}
          onClose={() => {
            setDeletingCustomer(null);
            setDeleteError(null);
          }}
        />
      )}

      {adjustingCustomer && (
        <AdjustBalanceModal 
          customer={adjustingCustomer}
          onClose={() => setAdjustingCustomer(null)}
        />
      )}

      {/* Combined KPI across all customers */}
      <div className="glass-panel border border-theme-border rounded-xl p-4 shadow-sm transition-colors">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-black text-theme-text tracking-tight">All Customers Combined</h3>
            <p className="text-[11px] text-theme-text-muted">Portfolio-wide totals across every customer on the books</p>
          </div>
          <div className="flex items-center gap-1.5 bg-indigo-500/10 border border-indigo-500/25 px-2.5 py-1 rounded-lg shadow-sm">
            <Users className="w-3.5 h-3.5 text-indigo-400" />
            <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">{allCustomersKpi.count} Customers</span>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white/[0.02] border border-theme-border rounded-lg p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <Scale className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-[10px] font-bold text-theme-text-muted uppercase tracking-wider">Outstanding Balance</span>
            </div>
            <div className="text-lg font-black text-indigo-300">Ksh {allCustomersKpi.outstanding.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div className="text-[10px] text-theme-text-muted mt-0.5">{allCustomersKpi.riskCount} credit risk customer{allCustomersKpi.riskCount === 1 ? '' : 's'}</div>
          </div>
          <div className="bg-white/[0.02] border border-theme-border rounded-lg p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <Fuel className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-[10px] font-bold text-theme-text-muted uppercase tracking-wider">Total Deliveries</span>
            </div>
            <div className="text-lg font-black text-theme-text">Ksh {allCustomersKpi.sales.toLocaleString('en-US')}</div>
            <div className="text-[10px] text-theme-text-muted mt-0.5">{allCustomersKpi.litres.toLocaleString('en-US')} L dispensed</div>
          </div>
          <div className="bg-white/[0.02] border border-theme-border rounded-lg p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <Coins className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-[10px] font-bold text-theme-text-muted uppercase tracking-wider">Total Received</span>
            </div>
            <div className="text-lg font-black text-emerald-300">Ksh {allCustomersKpi.received.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div className="text-[10px] text-theme-text-muted mt-0.5">Settled via till &amp; bank</div>
          </div>
          <div className="bg-white/[0.02] border border-theme-border rounded-lg p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-[10px] font-bold text-theme-text-muted uppercase tracking-wider">Profit Generated</span>
            </div>
            <div className="text-lg font-black text-emerald-300">Ksh {allCustomersKpi.profit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div className="text-[10px] text-theme-text-muted mt-0.5">Litres × station margin — internal only</div>
          </div>
        </div>
      </div>

      {/* Combined fuel rate of change across all customers */}
      <div className="glass-panel border border-theme-border rounded-xl p-4 shadow-sm transition-colors">
        <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-black text-theme-text tracking-tight">Combined Fuel Rate — All Customers</h3>
            <p className="text-[11px] text-theme-text-muted">Daily delivery debit ÷ litres across every customer, per product</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-lg shadow-sm">
              <span className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider">AGO</span>
              <span className="text-[11px] font-black text-theme-text">
                {rateChange.agoLatest != null ? `K${rateChange.agoLatest.toFixed(2)}/L` : '—'}
              </span>
              {rateChange.agoChange != null && (
                <span className={`text-[10px] font-bold ${rateChange.agoChange > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                  {rateChange.agoChange > 0 ? '▲' : '▼'} K{Math.abs(rateChange.agoChange).toFixed(2)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 bg-indigo-500/10 border border-indigo-500/25 px-2.5 py-1 rounded-lg shadow-sm">
              <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">PMS</span>
              <span className="text-[11px] font-black text-theme-text">
                {rateChange.pmsLatest != null ? `K${rateChange.pmsLatest.toFixed(2)}/L` : '—'}
              </span>
              {rateChange.pmsChange != null && (
                <span className={`text-[10px] font-bold ${rateChange.pmsChange > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                  {rateChange.pmsChange > 0 ? '▲' : '▼'} K{Math.abs(rateChange.pmsChange).toFixed(2)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowRateChart(v => !v)}
              aria-expanded={showRateChart}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white/[0.04] hover:bg-white/[0.08] border border-theme-border text-theme-text transition-colors cursor-pointer"
              title={showRateChart ? 'Collapse graph' : 'Expand graph'}
            >
              {showRateChart ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {showRateChart ? 'Hide graph' : 'Show graph'}
            </button>
          </div>
        </div>

        {showRateChart && (
          <>
        <div className="h-80 w-full relative overflow-hidden">
          {combinedRateData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-theme-text-muted bg-white/[0.02] rounded-xl border border-dashed border-theme-border">
              No fuel deliveries recorded yet
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
              <ComposedChart
                data={combinedHistogramData}
                margin={{ top: 22, right: 10, left: 0, bottom: 0 }}
                onMouseMove={(s: any) => setHoveredRateIdx(s?.activeTooltipIndex ?? null)}
                onMouseLeave={() => setHoveredRateIdx(null)}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.07)" />
                <XAxis dataKey="label" fontSize={11} stroke="#94A3B8" tickLine={false} minTickGap={40} />
                <YAxis yAxisId="rate" fontSize={11} stroke="#94A3B8" tickFormatter={(v) => `K${Math.round(v)}`} tickLine={false} domain={rateAxisDomain} />
                {/* Hidden display axis for the two-band layout: litres occupy
                    the bottom third, rate lines stay in the upper region */}
                <YAxis yAxisId="vol" hide domain={[0, 300]} />
                <Tooltip
                  content={<CombinedRateTooltip />}
                  cursor={{ fill: 'rgba(99, 102, 241, 0.06)' }}
                />
                <Legend verticalAlign="top" height={24} iconType="circle" iconSize={9} wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }} />
                <Brush
                  dataKey="label"
                  height={26}
                  travellerWidth={9}
                  stroke="#6366F1"
                  fill="rgba(99, 102, 241, 0.06)"
                  startIndex={combinedRateData.length > 56 ? combinedRateData.length - 56 : 0}
                  tickFormatter={() => ''}
                />
                <Bar yAxisId="vol" dataKey="litresNorm" name="Delivered (L)" fill="#34D399" fillOpacity={0.45} radius={[2, 2, 0, 0]} maxBarSize={10} />
                <Line
                  yAxisId="rate"
                  type="monotone"
                  dataKey="AGO"
                  stroke="#34D399"
                  strokeWidth={2}
                  strokeOpacity={0.95}
                  dot={{ r: combinedRateData.length > 90 ? 2 : 3 }}
                  activeDot={{ r: 5 }}
                />
                <Line
                  yAxisId="rate"
                  type="monotone"
                  dataKey="PMS"
                  stroke="#6366F1"
                  strokeWidth={2}
                  strokeOpacity={0.95}
                  dot={{ r: combinedRateData.length > 90 ? 2 : 3 }}
                  activeDot={{ r: 5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
        {/* Full-date readout for the hovered day, pinned under the x-axis */}
        <div className="h-4 mt-0.5 text-center text-[10px] font-bold tracking-wide text-theme-text-muted">
          {hoveredRateIdx != null && combinedHistogramData[hoveredRateIdx]
            ? combinedHistogramData[hoveredRateIdx].fullDate
            : ''}
        </div>
          </>
        )}
        {!showRateChart && (
          <p className="text-[11px] text-theme-text-muted py-3 text-center border border-dashed border-theme-border rounded-xl">
            Graph collapsed — expand to view the daily AGO / PMS fuel rate trend.
          </p>
        )}
      </div>

      <div className="table-colored glass-panel border border-theme-border rounded-lg overflow-hidden shadow-sm transition-colors">
        <div className="overflow-x-auto">
          <table className="modern-table">
            <thead className="glass-panel border-b border-theme-border transition-colors">
              <tr className="modern-tr">
                <th className="modern-th">ID</th>
                <th className="modern-th">Name</th>
                <th className="modern-th">Limit</th>
                <th className="modern-th">Opening Bal</th>
                <th className="modern-th">Closing Balance</th>
                <th className="modern-th">Total Purchases</th>
                <th className="modern-th">Total Litres</th>
                <th className="modern-th min-w-[240px]">Stations Delivered</th>
                <th className="modern-th">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-blue-900">
              {loading ? (
                <tr className="modern-tr">
                  <td colSpan={9} className="px-6 py-12 text-center text-gray-500 dark:text-gray-400 text-base">
                    Loading customers...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr className="modern-tr">
                  <td colSpan={9} className="px-6 py-12 text-center text-gray-500 dark:text-gray-400 text-base">
                    No customers found.
                  </td>
                </tr>
              ) : filtered.map(c => (
                <tr key={c.id} className="hover:bg-white/5 dark:hover:bg-sky-950/20 transition-colors">
                  <td className="modern-td">{c.customerId}</td>
                  <td className="modern-td">
                    {onViewCustomer ? (
                      <button 
                        onClick={() => onViewCustomer(c.id)}
                        className="hover:underline text-[#4338CA] hover:text-indigo-300 font-bold cursor-pointer text-left focus:outline-none"
                      >
                        {c.name}
                      </button>
                    ) : (
                      c.name
                    )}
                  </td>
                  <td className="modern-td">{formatCurrency(c.creditLimit)}</td>
                  <td className="modern-td">
                    <span className={c.openingBalanceType === 'advance' ? '!text-[#059669] font-bold' : (c.openingBalance || 0) > 0 ? '!text-[#4338CA] font-semibold' : 'text-gray-400'}>
                      {c.openingBalanceType === 'advance' ? '-' : ''}{formatCurrency(c.openingBalance || 0)}
                    </span>
                    {c.openingBalanceType === 'advance' && (
                      <span className="block text-[10px] uppercase tracking-wider font-extrabold text-[#059669] mt-0.5">Advance</span>
                    )}
                  </td>
                  {(() => {
                    const dynamicBalance = getCustomerBalance(c);
                    return (
                      <td className={`px-6 py-4 text-base font-mono font-bold text-right ${
                        dynamicBalance > 0 
                          ? '!text-[#4338CA]' 
                          : dynamicBalance < 0 
                            ? '!text-[#059669] font-bold' 
                            : '!text-gray-300'
                      }`}>
                        {formatCurrency(dynamicBalance)}
                        {dynamicBalance < 0 && (
                          <span className="block text-[10px] uppercase tracking-wider font-extrabold !text-[#059669] mt-0.5">Advance Balance</span>
                        )}
                      </td>
                    );
                  })()}
                  <td className="modern-td text-slate-200 font-mono">{formatCurrency(allCustomersKpi.purchasesByCustomer.get(c.id) || 0)}</td>
                  <td className="modern-td font-mono text-slate-200">
                    {(() => {
                      const l = allCustomersKpi.litresByCustomer.get(c.id) || 0;
                      return l > 0 ? `${l.toLocaleString('en-US')} L` : <span className="text-gray-400">—</span>;
                    })()}
                  </td>
                  <td className="modern-td min-w-[240px]">
                    {(() => {
                      const summary = [...(allCustomersKpi.stationSummaryByCustomer.get(c.id) || [])].sort((a, b) => b.litres - a.litres);
                      if (summary.length === 0) return <span className="text-gray-400">—</span>;
                      // Collapsed by default: show the top few stations, expand for the rest
                      const isExpanded = expandedStationRows.has(c.id);
                      const VISIBLE_COUNT = 3;
                      const visible = isExpanded ? summary : summary.slice(0, VISIBLE_COUNT);
                      const hiddenCount = summary.length - VISIBLE_COUNT;
                      return (
                        <div className="space-y-1">
                          {visible.map(st => {
                            const isUnassigned = st.key.startsWith('name:');
                            const isLinkable = !isUnassigned && !!onNavigateToCustomerStation;
                            return (
                              <div key={st.key} className="text-sm leading-snug font-semibold whitespace-nowrap">
                                {isLinkable ? (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToCustomerStation!(st.key, st.name)}
                                    className="!text-emerald-400 hover:text-emerald-300 hover:underline font-semibold cursor-pointer focus:outline-none"
                                    title={`Open ${st.name} dashboard`}
                                  >
                                    {st.name}
                                  </button>
                                ) : isUnassigned ? (
                                  <span className="!text-amber-400" title="This delivery has no linked station yet — edit it from the Deliveries page to assign one">
                                    {st.name}
                                  </span>
                                ) : (
                                  <span className="!text-emerald-400">{st.name}</span>
                                )}
                                <span className="text-theme-text-muted"> · </span>
                                <span className="font-mono text-theme-text">{st.litres.toLocaleString('en-US', { maximumFractionDigits: 2 })} L</span>
                              </div>
                            );
                          })}
                          {summary.length > VISIBLE_COUNT && (
                            <button
                              type="button"
                              onClick={() => setExpandedStationRows(prev => {
                                const next = new Set(prev);
                                if (next.has(c.id)) next.delete(c.id); else next.add(c.id);
                                return next;
                              })}
                              className="text-[10px] font-bold text-[#818CF8] hover:text-indigo-300 flex items-center gap-0.5 cursor-pointer mt-0.5"
                            >
                              {isExpanded ? (
                                <>Show less <ChevronUp className="w-3 h-3" /></>
                              ) : (
                                <>+{hiddenCount} more station{hiddenCount === 1 ? '' : 's'} <ChevronDown className="w-3 h-3" /></>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="modern-td">
                    <div className="relative inline-block">
                      <button
                        onClick={() => setActionsMenuFor(actionsMenuFor === c.id ? null : c.id)}
                        className="p-2 text-gray-400 hover:text-[#4338CA] hover:bg-[#4338CA]/15 transition-colors rounded-md cursor-pointer"
                        title="Actions"
                        id={`btn-actions-${c.id}`}
                      >
                        <MoreVertical className="w-5 h-5" />
                      </button>
                      {actionsMenuFor === c.id && (
                        <div className="absolute right-0 top-full mt-1 w-56 z-50 bg-[#0B0B10] border border-theme-border rounded-xl shadow-2xl py-1.5">
                          {onViewCustomer && (
                            <button
                              onClick={() => { onViewCustomer(c.id); setActionsMenuFor(null); }}
                              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-theme-text-muted hover:text-[#4338CA] hover:bg-white/5 transition-colors cursor-pointer text-left"
                            >
                              <Eye className="w-4 h-4" /> View Dashboard
                            </button>
                          )}
                          <button
                            onClick={() => { setAdjustingCustomer(c); setActionsMenuFor(null); }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-theme-text-muted hover:text-[#4338CA] hover:bg-white/5 transition-colors cursor-pointer text-left"
                          >
                            <ArrowUpDown className="w-4 h-4" /> Credit / Debit Adjustment
                          </button>
                          <button
                            onClick={async () => {
                              setActionsMenuFor(null);
                              if (confirm(`Recalculate and fix balance for ${c.name}?`)) {
                                await recalculateCustomerBalance(
                                  c.id,
                                  deliveries.filter(d => d.customerId === c.id),
                                  payments.filter(p => p.customerId === c.id),
                                  adjustments.filter(a => a.customerId === c.id),
                                  c.openingBalance || 0,
                                  c.openingBalanceType || 'arrears'
                                );
                                alert('Balance recalculated for ' + c.name);
                              }
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-theme-text-muted hover:text-indigo-400 hover:bg-white/5 transition-colors cursor-pointer text-left"
                          >
                            <RefreshCw className="w-4 h-4" /> Recalculate & Fix Balance
                          </button>
                          <button
                            onClick={() => { setEditingCustomer(c); setActionsMenuFor(null); }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-theme-text-muted hover:text-sky-400 hover:bg-white/5 transition-colors cursor-pointer text-left"
                          >
                            <Pencil className="w-4 h-4" /> Edit Customer
                          </button>
                          <button
                            onClick={() => { setDeletingCustomer(c); setActionsMenuFor(null); }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-theme-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer text-left"
                          >
                            <Trash2 className="w-4 h-4" /> Delete Customer
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {exportDialogOpen && (
        <ExportFormatDialog
          isOpen={exportDialogOpen}
          onClose={() => setExportDialogOpen(false)}
          title="Export Customers Report"
          filename={exportData?.filename || 'customers'}
          onExport={handleExport}
        />
      )}
    </div>
  );
}

interface ModalProps {
  onClose: () => void;
  customers: Customer[];
}

function AddCustomerModal({ onClose, customers }: ModalProps) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    customerId: '',
    name: '',
    creditLimit: '',
    openingBalance: '',
    openingBalanceType: 'arrears',
    profitMargin: '',
    fleetLedger: true,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filling stations queued while creating the customer. They are persisted
  // right after the customer document is created (so we have its id).
  const [pendingStations, setPendingStations] = useState<Array<{ name: string; location: string; margin: string }>>([]);
  const [stName, setStName] = useState('');
  const [stLocation, setStLocation] = useState('');
  const [stMargin, setStMargin] = useState('');

  const addPendingStation = () => {
    const trimmed = stName.trim();
    if (!trimmed) return;
    if (pendingStations.some(s => s.name.toLowerCase() === trimmed.toLowerCase())) return;
    setPendingStations(prev => [...prev, { name: trimmed, location: stLocation.trim(), margin: stMargin }]);
    setStName('');
    setStLocation('');
    setStMargin('');
  };

  const removePendingStation = (name: string) => {
    setPendingStations(prev => prev.filter(s => s.name !== name));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedId = form.customerId.trim();
    const trimmedName = form.name.trim();

    if (!trimmedId || !trimmedName) {
      setError('Please fill in all required fields.');
      return;
    }

    // Uniqueness validation
    const idExists = customers.some(
      c => c.customerId.toLowerCase().trim() === trimmedId.toLowerCase()
    );

    if (idExists) {
      setError(`Customer ID "${trimmedId}" is already taken. Please enter a unique ID.`);
      return;
    }

    // Every customer must have at least one filling station so deliveries are
    // never saved against a blank station.
    if (pendingStations.length === 0) {
      setError('Add at least one filling station for this customer.');
      return;
    }

    setLoading(true);
    try {
      const opBal = Number(form.openingBalance) || 0;
      const initialBalance = form.openingBalanceType === 'advance' ? -opBal : opBal;
      const createdRef: any = await createCustomer({ 
        customerId: trimmedId,
        name: trimmedName, 
        creditLimit: Number(form.creditLimit) || 0,
        balance: initialBalance, 
        totalPurchases: 0, 
        status: 'active',
        openingBalance: opBal,
        openingBalanceType: form.openingBalanceType as 'arrears' | 'advance',
        profitMargin: Number(form.profitMargin) || 0,
        fleetFuellingMode: form.fleetLedger ? 'ledger' : 'deliveries',
        updatedBy: user?.email || 'system',
        actionType: 'create'
      });

      // Persist any stations queued in this form against the new customer id.
      const newCustomerId: string | undefined = createdRef?.id;
      if (newCustomerId && pendingStations.length > 0) {
        for (const st of pendingStations) {
          try {
            await createCustomerStation({
              customerId: newCustomerId,
              name: st.name,
              location: st.location,
              profitMargin: Number(st.margin) || 0,
              profitable: true
            });
          } catch (stationErr) {
            console.error('Failed to save station while creating customer', st, stationErr);
          }
        }
      }
      onClose();
    } catch (err) {
      console.error(err);
      setError('Failed to add customer. Please check your data and try again.');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/45  flex items-center justify-center p-4 z-50">
      <div className="bg-[#0E0E12] rounded-xl shadow-2xl border border-theme-border w-full max-w-md overflow-hidden transition-colors">
        <form onSubmit={handleSubmit}>
          <div className="px-6 py-5 border-b border-theme-border flex justify-between items-center bg-sky-500/5 dark:bg-sky-500/5">
            <h3 className="text-xl font-bold text-sky-300">Add New Customer</h3>
            <button 
              type="button" 
              onClick={onClose}
              className="text-sky-400 hover:text-sky-300 p-1 rounded-md transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-6 space-y-4">
            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 rounded-lg flex gap-2 items-start text-red-700 dark:text-red-400 text-sm font-medium">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Customer ID *</label>
              <input 
                type="text" 
                required
                value={form.customerId}
                onChange={e => setForm({...form, customerId: e.target.value})}
                className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                placeholder="E.g. CUST-001"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Customer Name *</label>
              <input 
                type="text" 
                required
                value={form.name}
                onChange={e => setForm({...form, name: e.target.value})}
                className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                placeholder="E.g. Acme Logistics"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-sky-300 mb-1.5">Credit Limit (KES) *</label>
                <input 
                  type="number" 
                  step="0.01"
                  required
                  value={form.creditLimit}
                  onChange={e => setForm({...form, creditLimit: e.target.value})}
                  className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-sky-300 mb-1.5">Opening Balance *</label>
                <input 
                  type="number" 
                  step="0.01"
                  required
                  value={form.openingBalance}
                  onChange={e => setForm({...form, openingBalance: e.target.value})}
                  className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                  placeholder="0.00"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Opening Balance Type *</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setForm({...form, openingBalanceType: 'arrears'})}
                  className={`px-3 py-2.5 border rounded-lg text-sm font-semibold text-center transition-colors shadow-sm cursor-pointer ${
                    form.openingBalanceType === 'arrears'
                      ? 'bg-sky-500/10 border-sky-500/30 text-sky-300 font-bold'
                      : 'border-theme-border dark:border-theme-border text-sky-400 dark:text-sky-300 hover:bg-sky-500/5 glass-panel'
                  }`}
                >
                  Arrears (Debit)
                </button>
                <button
                  type="button"
                  onClick={() => setForm({...form, openingBalanceType: 'advance'})}
                  className={`px-3 py-2.5 border rounded-lg text-sm font-semibold text-center transition-colors shadow-sm cursor-pointer ${
                    form.openingBalanceType === 'advance'
                      ? 'bg-emerald-50 dark:bg-emerald-900/40 border-emerald-500 text-emerald-600 dark:text-emerald-400 font-bold'
                      : 'border-theme-border dark:border-theme-border text-sky-400 dark:text-sky-300 hover:bg-sky-500/5 glass-panel'
                  }`}
                >
                  Advance (Credit)
                </button>
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Profit Margin (KES per Litre)</label>
              <input
                type="number"
                step="0.01"
                value={form.profitMargin}
                onChange={e => setForm({...form, profitMargin: e.target.value})}
                className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                placeholder="e.g. 15"
              />
              <p className="text-xs text-gray-500 mt-1">Applied to all of this customer's deliveries (dated back): litres × margin.</p>
            </div>

            <label className="flex items-start gap-3 rounded-lg border border-theme-border bg-sky-500/[0.03] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.fleetLedger}
                onChange={e => setForm({ ...form, fleetLedger: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-theme-border text-sky-500 focus:ring-sky-500 cursor-pointer"
              />
              <span>
                <span className="block text-sm font-semibold text-sky-200">Settle fleet fuelling in this customer's debits &amp; credits</span>
                <span className="block text-[11px] text-gray-500 mt-0.5">
                  Checked: truck fuelling entered from now on at this customer's station automatically posts a credit memo to their statement. Historic fuelling is left untouched. Uncheck for Gel - Kapenguria and Gel - Bungoma, where fleet fuelling is merged with deliveries and subtracted from delivery profit instead.
                </span>
              </span>
            </label>

            {/* Filling Stations (queued until the customer is saved) */}
            <div className="border border-theme-border rounded-lg p-3 space-y-2.5 bg-sky-500/[0.02]">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-sky-300 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4" /> Filling Stations
                </label>
                <span className="text-[10px] text-gray-500 font-bold">{pendingStations.length} station{pendingStations.length === 1 ? '' : 's'}</span>
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Add the filling stations that belong to this customer. They appear in the delivery form, and each station gets its own delivery ledger.
              </p>
              {pendingStations.length > 0 && (
                <div className="space-y-1.5">
                  {pendingStations.map(st => (
                    <div key={st.name} className="bg-sky-500/[0.04] border border-theme-border rounded-lg px-2 py-1.5 flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sky-100 text-sm font-semibold truncate">{st.name}</div>
                        <div className="text-sky-200/70 text-[10px] truncate">
                          {st.location || 'No location'} · Margin KES {(Number(st.margin) || 0).toLocaleString()}/L
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removePendingStation(st.name)}
                        className="p-1.5 text-red-400 hover:bg-red-500/15 rounded-md transition-colors cursor-pointer shrink-0"
                        title="Remove station"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={stName}
                  onChange={e => setStName(e.target.value)}
                  placeholder="Station name e.g. Pako Filling Station"
                  className="flex-1 min-w-0 px-2.5 py-2 glass-panel border border-theme-border rounded-lg text-theme-text text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
                <button
                  type="button"
                  onClick={addPendingStation}
                  className="p-2 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 rounded-lg transition-colors cursor-pointer shrink-0"
                  title="Add station to the list"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={stLocation}
                  onChange={e => setStLocation(e.target.value)}
                  placeholder="Location e.g. Kitale"
                  className="flex-1 min-w-0 px-2.5 py-2 glass-panel border border-theme-border rounded-lg text-theme-text text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
                <input
                  type="number"
                  step="0.01"
                  value={stMargin}
                  onChange={e => setStMargin(e.target.value)}
                  placeholder="Margin KES/L"
                  className="w-28 px-2.5 py-2 glass-panel border border-theme-border rounded-lg text-theme-text text-sm font-mono shadow-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
              </div>
            </div>
          </div>
          <div className="px-6 py-4 bg-sky-500/5 dark:bg-sky-500/5 border-t border-theme-border flex justify-end gap-3">
            <button 
              type="button" 
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 font-semibold text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button 
              type="submit" 
              disabled={loading}
              className="px-4 py-2 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 hover:shadow-[0_0_15px_rgba(56,189,248,0.15)] rounded-lg text-sm font-semibold transition-colors cursor-pointer"
            >
              {loading ? 'Adding...' : 'Add Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface EditProps {
  customer: Customer;
  customers: Customer[];
  onClose: () => void;
}

function EditCustomerModal({ customer, customers, onClose }: EditProps) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    customerId: customer.customerId || '',
    name: customer.name || '',
    creditLimit: customer.creditLimit?.toString() || '0',
    openingBalance: customer.openingBalance?.toString() || '0',
    openingBalanceType: customer.openingBalanceType || 'arrears',
    status: customer.status || 'active',
    profitMargin: customer.profitMargin?.toString() || '0',
    fleetLedger: customerFleetMode(customer) === 'ledger',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Per-customer filling stations (each with its own profit margin)
  const { stations: allStations } = useCustomerStations();
  const stations = allStations
    .filter(s => s.customerId === customer.id)
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const [newStationName, setNewStationName] = useState('');
  const [newStationLocation, setNewStationLocation] = useState('');
  const [newStationMargin, setNewStationMargin] = useState('');
  const [stationError, setStationError] = useState<string | null>(null);
  const [stationBusy, setStationBusy] = useState(false);

  const handleAddStation = async () => {
    const trimmed = newStationName.trim();
    if (!trimmed) {
      setStationError('Station name is required.');
      return;
    }
    if (stations.some(s => (s.name || '').trim().toLowerCase() === trimmed.toLowerCase())) {
      setStationError(`Station "${trimmed}" already exists for this customer.`);
      return;
    }
    setStationBusy(true);
    setStationError(null);
    try {
      await createCustomerStation({
        customerId: customer.id,
        name: trimmed,
        location: newStationLocation.trim(),
        profitMargin: Number(newStationMargin) || 0,
        profitable: true,
      });
      setNewStationName('');
      setNewStationLocation('');
      setNewStationMargin('');
    } catch (err) {
      console.error(err);
      setStationError('Failed to add station. Please try again.');
    } finally {
      setStationBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedId = form.customerId.trim();
    const trimmedName = form.name.trim();

    if (!trimmedId || !trimmedName) {
      setError('Please fill in all required fields.');
      return;
    }

    // Uniqueness validation against other customers
    const idExists = customers.some(
      c => c.id !== customer.id && c.customerId.toLowerCase().trim() === trimmedId.toLowerCase()
    );

    if (idExists) {
      setError(`Customer ID "${trimmedId}" is already registered to another customer.`);
      return;
    }

    setLoading(true);
    try {
      const originalOpeningBalance = customer.openingBalance || 0;
      const originalType = customer.openingBalanceType || 'arrears';
      const originalBalanceEffect = originalType === 'advance' ? -originalOpeningBalance : originalOpeningBalance;

      const newOpeningBalance = Number(form.openingBalance) || 0;
      const newType = form.openingBalanceType || 'arrears';
      const newBalanceEffect = newType === 'advance' ? -newOpeningBalance : newOpeningBalance;

      const balanceDiff = newBalanceEffect - originalBalanceEffect;

      await updateCustomer(customer.id, {
        customerId: trimmedId,
        name: trimmedName,
        creditLimit: Number(form.creditLimit) || 0,
        status: form.status as 'active' | 'credit_risk',
        openingBalance: newOpeningBalance,
        openingBalanceType: newType as 'arrears' | 'advance',
        profitMargin: Number(form.profitMargin) || 0,
        fleetFuellingMode: form.fleetLedger ? 'ledger' : 'deliveries',
      }, {
         balance: balanceDiff,
      });

      // Apply the debits/credits vs merged-with-deliveries choice to the
      // customer's existing fleet fuelling right away.
      try {
        await backfillFleetCreditMemos(
          user?.email || 'System',
          undefined,
          undefined,
          { customerId: customer.id }
        );
      } catch (syncError) {
        console.warn('Could not sync fleet credit memos after customer update', syncError);
      }
      onClose();
    } catch (err) {
      console.error(err);
      setError('Failed to update customer. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/45  flex items-center justify-center p-4 z-50">
      <div className="bg-[#0E0E12] rounded-xl shadow-2xl border border-theme-border w-full max-w-md overflow-hidden transition-colors">
        <form onSubmit={handleSubmit}>
          <div className="px-6 py-5 border-b border-theme-border flex justify-between items-center bg-sky-500/5 dark:bg-sky-500/5">
            <h3 className="text-xl font-bold text-sky-300">Edit Customer Information</h3>
            <button 
              type="button" 
              onClick={onClose}
              className="text-sky-400 hover:text-sky-300 p-1 rounded-md transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-6 space-y-4">
            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 rounded-lg flex gap-2 items-start text-red-700 dark:text-red-400 text-sm font-medium">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Customer ID *</label>
              <input 
                type="text" 
                required
                value={form.customerId}
                onChange={e => setForm({...form, customerId: e.target.value})}
                className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                placeholder="E.g. CUST-001"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Customer Name *</label>
              <input 
                type="text" 
                required
                value={form.name}
                onChange={e => setForm({...form, name: e.target.value})}
                className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                placeholder="E.g. Acme Logistics"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-sky-300 mb-1.5">Credit Limit (KES) *</label>
                <input 
                  type="number" 
                  step="0.01"
                  required
                  value={form.creditLimit}
                  onChange={e => setForm({...form, creditLimit: e.target.value})}
                  className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-sky-300 mb-1.5">Opening Balance *</label>
                <input 
                  type="number" 
                  step="0.01"
                  required
                  value={form.openingBalance}
                  onChange={e => setForm({...form, openingBalance: e.target.value})}
                  className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                  placeholder="0.00"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Opening Balance Type *</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setForm({...form, openingBalanceType: 'arrears'})}
                  className={`px-3 py-2.5 border rounded-lg text-sm font-semibold text-center transition-colors shadow-sm cursor-pointer ${
                    form.openingBalanceType === 'arrears'
                      ? 'bg-sky-500/10 border-sky-500/30 text-sky-300 font-bold'
                      : 'border-theme-border dark:border-theme-border text-sky-400 dark:text-sky-300 hover:bg-sky-500/5 glass-panel'
                  }`}
                >
                  Arrears (Debit)
                </button>
                <button
                  type="button"
                  onClick={() => setForm({...form, openingBalanceType: 'advance'})}
                  className={`px-3 py-2.5 border rounded-lg text-sm font-semibold text-center transition-colors shadow-sm cursor-pointer ${
                    form.openingBalanceType === 'advance'
                      ? 'bg-emerald-50 dark:bg-emerald-900/40 border-emerald-500 text-emerald-600 dark:text-emerald-400 font-bold'
                      : 'border-theme-border dark:border-theme-border text-sky-400 dark:text-sky-300 hover:bg-sky-500/5 glass-panel'
                  }`}
                >
                  Advance (Credit)
                </button>
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Profit Margin (KES per Litre)</label>
              <input
                type="number"
                step="0.01"
                value={form.profitMargin}
                onChange={e => setForm({...form, profitMargin: e.target.value})}
                className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:border-theme-border focus:ring-1 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base shadow-sm"
                placeholder="e.g. 15"
              />
              <p className="text-xs text-gray-500 mt-1">Applied to all of this customer's deliveries (dated back): litres × margin.</p>
            </div>
            <label className="flex items-start gap-3 rounded-lg border border-theme-border bg-sky-500/[0.03] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.fleetLedger}
                onChange={e => setForm({ ...form, fleetLedger: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-theme-border text-sky-500 focus:ring-sky-500 cursor-pointer"
              />
              <span>
                <span className="block text-sm font-semibold text-sky-200">Settle fleet fuelling in this customer's debits &amp; credits</span>
                <span className="block text-[11px] text-gray-500 mt-0.5">
                  Checked: truck fuelling entered from now on at this customer's station automatically posts a credit memo to their statement. Historic fuelling is left untouched. Uncheck for Gel - Kapenguria and Gel - Bungoma, where fleet fuelling is merged with deliveries and subtracted from delivery profit instead.
                </span>
              </span>
            </label>
            <div>
              <label className="block text-sm font-semibold text-sky-300 mb-1.5">Status *</label>
              <select 
                value={form.status}
                onChange={e => setForm({...form, status: e.target.value as 'active' | 'credit_risk'})}
                className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 text-theme-text dark:text-sky-100 text-base font-semibold cursor-pointer shadow-sm"
              >
                <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="active">Active</option>
                <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="credit_risk">Credit Risk</option>
              </select>
            </div>

            {/* Filling Stations manager */}
            <div className="border border-theme-border dark:border-theme-border rounded-lg p-3 space-y-2.5 bg-sky-500/[0.02]">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-sky-300 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4" /> Filling Stations
                </label>
                <span className="text-[10px] text-gray-500 font-bold">{stations.length} station{stations.length === 1 ? '' : 's'}</span>
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Add one or more stations for this customer, each with its own profit margin (KES per litre). Stations appear in the delivery form's station dropdown; profit is calculated in the background as litres × margin.
              </p>
              {stationError && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 rounded-lg px-2.5 py-1.5">{stationError}</div>
              )}
              {stations.length > 0 && (
                <div className="space-y-1.5">
                  {stations.map(st => (
                    <StationRow key={st.id} station={st} />
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newStationName}
                  onChange={e => setNewStationName(e.target.value)}
                  placeholder="Station name e.g. Pako Filling Station"
                  className="flex-1 min-w-0 px-2.5 py-2 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-theme-text dark:text-sky-100 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
                <button
                  type="button"
                  onClick={handleAddStation}
                  disabled={stationBusy}
                  className="p-2 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 rounded-lg transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                  title="Add station"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newStationLocation}
                  onChange={e => setNewStationLocation(e.target.value)}
                  placeholder="Location e.g. Kitale"
                  className="flex-1 min-w-0 px-2.5 py-2 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-theme-text dark:text-sky-100 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
                <input
                  type="number"
                  step="0.01"
                  value={newStationMargin}
                  onChange={e => setNewStationMargin(e.target.value)}
                  placeholder="Profit margin KES/L"
                  className="w-32 px-2.5 py-2 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-theme-text dark:text-sky-100 text-sm font-mono shadow-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
              </div>
            </div>
          </div>
          <div className="px-6 py-4 bg-sky-500/5 dark:bg-sky-500/5 border-t border-theme-border flex justify-end gap-3">
            <button 
              type="button" 
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 font-semibold text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button 
              type="submit" 
              disabled={loading}
              className="px-5 py-2 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 hover:shadow-[0_0_15px_rgba(56,189,248,0.15)] rounded-lg text-sm font-semibold transition-colors cursor-pointer"
            >
              {loading ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface StationRowProps {
  station: CustomerStation;
}

/** Editable row for one filling station of a customer (name, location, profit margin; save & delete). */
function StationRow({ station }: StationRowProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(station.name || '');
  const [location, setLocation] = useState(station.location || '');
  const [margin, setMargin] = useState(station.profitMargin != null ? String(station.profitMargin) : '');
  const [profitable, setProfitable] = useState(station.profitable ?? true);
  const [busy, setBusy] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);

  const dirty =
    name.trim() !== (station.name || '') ||
    location.trim() !== (station.location || '') ||
    Number(margin) !== (station.profitMargin || 0) ||
    profitable !== (station.profitable ?? true);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setRowError('Station name is required.');
      return;
    }
    setBusy(true);
    setRowError(null);
    try {
      await updateCustomerStation(station.id, {
        name: trimmed,
        location: location.trim(),
        profitMargin: Number(margin) || 0,
        profitable,
      });
    } catch (err) {
      console.error(err);
      setRowError('Failed to save station.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Remove station "${station.name}" from this customer?`)) return;
    setBusy(true);
    try {
      await deleteCustomerStation(station.id);
    } catch (err) {
      console.error(err);
      setRowError('Failed to delete station.');
      setBusy(false);
    }
  };

  // Collapsed by default: the row shows the station summary with a Pencil icon;
  // clicking the icon expands the inline editor (name, location, margin, save & delete).
  if (!editing) {
    return (
      <div className="bg-sky-500/[0.04] border border-theme-border dark:border-theme-border rounded-lg px-2 py-1.5 flex items-center gap-2">
        <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="text-sky-100 text-sm font-semibold truncate">{station.name || 'Unnamed station'}</div>
          <div className="text-sky-200/70 text-[10px] truncate">
            {station.location?.trim() ? station.location : 'No location'} · Margin KES {(station.profitMargin || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}/L · {station.profitable ?? true ? 'Profit on' : 'Profit off'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="p-1.5 text-sky-400 hover:bg-sky-500/15 rounded-md transition-colors cursor-pointer shrink-0"
          title="Edit station"
        >
          <Pencil className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="bg-sky-500/[0.04] border border-sky-500/30 rounded-lg px-2 py-1.5 space-y-1.5">
        <div className="flex items-center gap-2">
          <Pencil className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            className="flex-1 min-w-0 px-1.5 py-1 bg-transparent border-b border-transparent focus:border-sky-500 text-sky-100 text-sm font-semibold focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSave}
            disabled={busy || !dirty}
            className={`p-1.5 rounded-md transition-colors cursor-pointer shrink-0 ${
              dirty
                ? 'text-emerald-400 hover:bg-emerald-500/15'
                : 'text-gray-600 cursor-default'
            } disabled:opacity-40`}
            title={dirty ? 'Save station changes' : 'Saved'}
          >
            <Check className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={busy}
            className="p-1.5 text-gray-500 hover:text-red-500 hover:bg-red-500/10 rounded-md transition-colors cursor-pointer shrink-0 disabled:opacity-40"
            title="Delete station"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="p-1.5 text-gray-500 hover:text-sky-300 hover:bg-sky-500/10 rounded-md transition-colors cursor-pointer shrink-0"
            title="Close editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-2 pl-6">
          <input
            type="text"
            value={location}
            onChange={e => setLocation(e.target.value)}
            placeholder="Location e.g. Kitale"
            className="flex-1 min-w-0 px-1.5 py-1 bg-transparent border-b border-transparent focus:border-sky-500 text-sky-200 text-xs focus:outline-none"
          />
          <input
            type="number"
            step="0.01"
            value={margin}
            onChange={e => setMargin(e.target.value)}
            title="Profit margin (KES per litre)"
            className="w-24 px-1.5 py-1 bg-transparent border-b border-transparent focus:border-sky-500 text-sky-100 text-sm font-mono text-right focus:outline-none"
          />
          <div className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={profitable}
              onChange={e => setProfitable(e.target.checked)}
              className="w-3 h-3 bg-transparent border border-white/20 rounded cursor-pointer hover:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
            />
            <span className="text-gray-400/70 truncate">
              {profitable ? 'Profit: litres × margin' : 'Profit off'}
            </span>
          </div>
        </div>
      </div>
      {rowError && <p className="text-[11px] text-red-500 pl-2">{rowError}</p>}
    </div>
  );
}

interface DeleteProps {
  customer: Customer;
  isDeleting: boolean;
  error: string | null;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

function DeleteConfirmModal({ customer, isDeleting, error, onConfirm, onClose }: DeleteProps) {
  return (
    <div className="fixed inset-0 bg-black/60  flex items-center justify-center p-4 z-50">
      <div className="glass-panel rounded-xl shadow-2xl border border-theme-border w-full max-w-md overflow-hidden">
        <div className="p-6">
          <div className="flex items-center gap-3.5 text-red-600 dark:text-red-500 mb-4 bg-red-50 dark:bg-red-950/20 p-4 rounded-xl border border-red-100 dark:border-red-900/50">
            <AlertTriangle className="w-8 h-8 shrink-0 text-red-600 dark:text-red-400" />
            <div>
              <h3 className="text-lg font-bold text-gray-950 dark:text-blue-50">Confirm Deletion</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">This cannot be undone</p>
            </div>
          </div>
          
          <div className="space-y-3">
            <p className="text-base text-gray-700 dark:text-gray-300 font-normal leading-relaxed">
              Are you sure you want to permanently delete customer <span className="font-bold text-gray-950 dark:text-blue-50">"{customer.name}"</span>?
            </p>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              All references, transactions, and balance history for Customer ID <strong className="font-mono">{customer.customerId}</strong> will look for a parent reference or be orphaned.
            </p>

            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 text-red-700 rounded-lg text-sm font-semibold">
                {error}
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 glass-panel border-t border-theme-border flex justify-end gap-3">
          <button 
            type="button" 
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2 border border-theme-border rounded-lg text-sm font-semibold text-gray-700 dark:text-gray-300 glass-panel hover:bg-white/5 dark:hover:bg-blue-900 transition-colors"
          >
            Cancel
          </button>
          <button 
            type="button" 
            onClick={async () => await onConfirm()}
            disabled={isDeleting}
            className="px-4 py-2 bg-red-600 hover:bg-red-600 disabled:opacity-50 text-white rounded-lg text-sm font-semibold transition-colors flex items-center gap-1.5"
            style={{ backgroundColor: '#dc2626' }}
          >
            {isDeleting ? 'Deleting...' : 'Delete Customer'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface AdjustBalanceProps {
  customer: Customer;
  onClose: () => void;
}

function AdjustBalanceModal({ customer, onClose }: AdjustBalanceProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [type, setType] = useState<'credit' | 'debit'>('credit');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amountVal = parseFloat(amount);
    if (isNaN(amountVal) || amountVal <= 0) {
      setError('Please enter a valid positive amount.');
      return;
    }
    if (!description.trim()) {
      setError('Please enter a brief explanation/description for this adjustment.');
      return;
    }

    setLoading(true);
    try {
      // 1. Create adjustment document
      await createAdjustment({
        customerId: customer.id,
        date: parseDateToTimestamp(date),
        type,
        amount: amountVal,
        description: description.trim(),
        createdBy: user?.uid || 'unknown'
      }, user?.email || 'system');

      // 2. Adjust customer balance
      // debit = increases customer outstanding balance (debit balance / customer owes more)
      // credit = reduces customer outstanding balance (credit balance / customer owes less)
      const balanceChange = type === 'debit' ? amountVal : -amountVal;
      const totalPurchasesChange = type === 'debit' ? amountVal : 0;

      await updateCustomer(customer.id, {}, { 
        balance: balanceChange, 
        totalPurchases: totalPurchasesChange 
      });

      onClose();
    } catch (err) {
      console.error(err);
      setError('An error occurred while saving the adjustment. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60  flex items-center justify-center p-4 z-50 animate-fade-in" id="adjust-balance-modal">
      <div className="bg-[#0E0E12] rounded-xl shadow-2xl border border-theme-border w-full max-w-sm overflow-hidden transform transition-all duration-300">
        <div className="px-6 py-4 border-b border-theme-border bg-[#000000] flex justify-between items-center">
          <div>
            <h3 className="text-lg font-bold text-white">Adjust Customer Balance</h3>
            <p className="text-xs text-theme-text-muted font-medium pb-1">Customer: {customer.name} ({customer.customerId})</p>
          </div>
          <button 
            type="button" 
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 text-red-700 rounded-lg text-sm font-semibold flex gap-2 shadow-sm">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-white mb-1.5">Current Balance</label>
            <div className={`px-4 py-2 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base font-mono font-bold shadow-sm ${
              customer.balance > 0 ? 'text-[#4338CA]' : customer.balance < 0 ? 'text-emerald-400' : 'text-gray-300'
            }`}>
              {formatCurrency(customer.balance)}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-white mb-1.5">Adjustment Type</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setType('credit')}
                className={`py-2 px-4 rounded-lg border text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'credit'
                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-400'
                    : 'border-white/10 text-gray-400 bg-white/[0.03] hover:text-white'
                }`}
              >
                Credit (-)
              </button>
              <button
                type="button"
                onClick={() => setType('debit')}
                className={`py-2 px-4 rounded-lg border text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'debit'
                    ? 'border-[#6366F1] bg-[#6366F1]/20 text-[#6366F1]'
                    : 'border-white/10 text-gray-400 bg-white/[0.03] hover:text-white'
                }`}
              >
                Debit (+)
              </button>
            </div>
            <p className="mt-1 text-xs text-theme-text-muted italic">
              {type === 'credit' 
                ? 'Credits deduct from outstanding balance (e.g., discounts, waivers, payment adjustments).' 
                : 'Debits add to outstanding balance (e.g., surcharges, handling fees).'}
            </p>
          </div>

          <div>
            <label className="block text-sm font-semibold text-white mb-1.5">Adjustment Date *</label>
            <input
              type="date"
              required
              className="w-full px-4 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-base text-white focus:outline-none focus:border-emerald-500 transition-colors shadow-sm"
              value={date}
              onChange={e => setDate(e.target.value)}
            />
          </div>

          <div>
            <label className={`block text-sm font-semibold mb-1.5 transition-colors ${type === 'credit' ? 'text-emerald-400' : 'text-[#6366F1]'}`}>
              Adjustment Amount (KES) * {type === 'credit' ? '(Credit - Deduct)' : '(Debit - Add)'}
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              className={`w-full px-4 py-2.5 bg-[#000000] rounded-lg text-base font-mono font-bold outline-none transition-all border ${
                type === 'credit'
                  ? 'text-emerald-400 border-emerald-500/50 focus:border-emerald-400 focus:ring-1 focus:ring-emerald-500/50'
                  : 'text-[#6366F1] border-[#6366F1]/50 focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/50'
              }`}
              placeholder="0.00"
              value={amount}
              onChange={e => setAmount(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-white mb-1.5">Reason / Description</label>
            <textarea
              required
              rows={3}
              className="w-full px-4 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-base text-white focus:outline-none focus:border-emerald-500 transition-colors placeholder:text-gray-500 resize-none shadow-sm"
              placeholder="E.g., Special weekend delivery fee waiver..."
              value={description}
              onChange={e => setDescription(e.target.value)}
            />
          </div>

          <div className="pt-2 flex justify-end gap-3 border-t border-theme-border">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className={`px-5 py-2 rounded-lg text-sm font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-md ${
                type === 'credit'
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-black'
                  : 'bg-[#4338CA] hover:bg-[#4338CA]/90 text-white'
              }`}
            >
              {loading ? 'Processing...' : 'Save Adjustment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
