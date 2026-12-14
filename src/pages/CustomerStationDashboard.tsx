import React, { useMemo, useState } from 'react';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import { useCustomerStations, useCustomers, useDeliveries, useFleetExpenses, usePayments, useCustomerInvoices } from '../lib/db';
import { CustomerStation, Delivery, CustomerInvoice, Payment } from '../types';
import { formatCurrency, formatLitres, formatReportDate } from '../lib/utils';
import { formatProductLabel } from '../lib/productCatalog';
import { stationNameMatches } from '../lib/stationSeed';
import { isFleetFuelExpense } from '../lib/fleetLedger';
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
  ExternalLink,
  Percent,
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

interface FleetFuelRow {
  id: string;
  date: number;
  stationName: string;
  truck: string;
  product: string;
  quantity: number;
  amount: number;
}

interface PaymentRow {
  id: string;
  date: number;
  amount: number;
  stationName: string;
  invoiceNumbers: string;
}

interface StatementRow {
  id: string;
  date: number;
  stationName: string;
  details: string;
  quantity: number;
  debit: number;
  credit: number;
  balance: number;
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

/** Product labels use the business wording (PMS/AGO) and never expose "Split". */
const productLabel = (product?: string) => formatProductLabel(product);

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
  const { expenses: fleetExpenses = [] } = useFleetExpenses();
  const { payments = [] } = usePayments();
  const { invoices = [] } = useCustomerInvoices();
  const [search, setSearch] = useState('');
  const [showChart, setShowChart] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState<{ headers: string[]; rows: any[][]; filename: string } | null>(null);
  const [ledgerView, setLedgerView] = useState<'deliveries' | 'statement' | 'payments' | 'fleet'>('deliveries');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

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
            product: productLabel(e.productType || d.productType),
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
        product: productLabel(d.productType),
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
    const inRange = (ts?: number) => {
      const t = ts || 0;
      const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;
      const toTs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : Infinity;
      return t >= fromTs && t <= toTs;
    };
    if (!search.trim()) {
      return rows.filter(r => inRange(r.date));
    }
    const term = search.trim().toLowerCase();
    return rows.filter(
      r =>
        r.product.toLowerCase().includes(term) ||
        r.description.toLowerCase().includes(term) ||
        formatReportDate(r.date).toLowerCase().includes(term)
    );
  }, [rows, search, dateFrom, dateTo]);

  // Fleet fuelling at this station (truck fuel spend) — for the second ledger.
  const fleetRows = useMemo(() => {
    const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;
    const toTs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : Infinity;
    return (fleetExpenses || [])
      .filter(f => stationNameMatches(f.station, station?.name || ''))
      .filter(f => isFleetFuelExpense(f))
      .filter(f => (f.date || 0) >= fromTs && (f.date || 0) <= toTs)
      .sort((a, b) => (b.date || 0) - (a.date || 0))
      .map(f => ({
        id: f.id,
        date: f.date,
        stationName: station?.name || '—',
        truck: f.carRegistration || '—',
        product: productLabel(f.product || 'Diesel'),
        quantity: f.litres || 0,
        amount: f.amount || 0,
      }));
  }, [fleetExpenses, dateFrom, dateTo]);

  const customerAliases = useMemo(() => {
    const aliases = new Set<string>();
    if (customer?.id) aliases.add(customer.id);
    if (customer?.customerId) aliases.add(customer.customerId);
    if (station?.customerId) aliases.add(station.customerId);
    return aliases;
  }, [customer, station]);

  // Invoices belonging to this station. A single-station customer has all
  // invoices attributed to that station; multi-station customers are matched
  // by invoice station, or by the delivery station when the invoice is older.
  const stationInvoices = useMemo(() => {
    if (!station) return [];
    const singleStationCustomer = customerStations.length <= 1;
    const deliveryById = new Map(deliveries.map(d => [d.id, d] as const));
    return invoices.filter(inv => {
      if (!customerAliases.has(inv.customerId)) return false;
      if (singleStationCustomer) return true;
      if (inv.stationId && station.id && inv.stationId === station.id) return true;
      if (stationNameMatches(inv.stationName, station.name)) return true;
      const delivery = inv.deliveryId ? deliveryById.get(inv.deliveryId) : undefined;
      if (!delivery) return false;
      if (delivery.stationId && station.id && delivery.stationId === station.id) return true;
      if (stationNameMatches(delivery.stationName, station.name)) return true;
      if (delivery.stationEntries?.length === 1) {
        return stationNameMatches(delivery.stationEntries[0].stationName, station.name);
      }
      return false;
    });
  }, [invoices, deliveries, customerStations, customerAliases, station]);

  // Payments are customer-level. FIFO allocation tells us how much of each
  // payment settled this station's invoices.
  const paymentRows: PaymentRow[] = useMemo(() => {
    if (!station) return [];
    const singleStationCustomer = customerStations.length <= 1;
    const scopeInvoiceIds = new Set(stationInvoices.map(inv => inv.id).filter(Boolean) as string[]);
    return payments
      .filter(p => customerAliases.has(p.customerId))
      .map(p => {
        let amount = p.amount || 0;
        let invoiceNumbers = '';
        const allocations = p.allocations || [];
        if (singleStationCustomer) {
          invoiceNumbers = allocations.map(a => a.invoiceNumber).join(', ');
        } else {
          const parts = allocations.filter(a => scopeInvoiceIds.has(a.invoiceId));
          amount = parts.reduce((sum, a) => sum + (a.amount || 0), 0);
          invoiceNumbers = parts.map(a => a.invoiceNumber).join(', ');
        }
        return {
          id: p.id,
          date: p.date,
          amount,
          stationName: station.name,
          invoiceNumbers
        };
      })
      .filter(p => p.amount > 0.005)
      .sort((a, b) => b.date - a.date);
  }, [payments, stationInvoices, customerAliases, customerStations, station]);

  const filteredPayments = useMemo(() => {
    const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;
    const toTs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : Infinity;
    const term = search.trim().toLowerCase();
    return paymentRows.filter(p => {
      if ((p.date || 0) < fromTs || (p.date || 0) > toTs) return false;
      if (!term) return true;
      return (
        (p.invoiceNumbers || '').toLowerCase().includes(term) ||
        formatReportDate(p.date).toLowerCase().includes(term)
      );
    });
  }, [paymentRows, dateFrom, dateTo, search]);

  const paymentsTotal = filteredPayments.reduce((sum, p) => sum + p.amount, 0);

  const accountBalance = useMemo(() => {
    if (!station) return 0;
    const singleStationCustomer = customerStations.length <= 1;
    const opening = customer?.openingBalance
      ? customer.openingBalanceType === 'advance'
        ? -customer.openingBalance
        : customer.openingBalance
      : 0;
    const allCustomerPayments = payments
      .filter(p => customerAliases.has(p.customerId))
      .reduce((sum, p) => sum + (p.amount || 0), 0);
    const allStationDeliveries = rows.reduce((sum, r) => sum + r.amount, 0);
    if (singleStationCustomer) {
      return opening + allStationDeliveries - allCustomerPayments;
    }
    if (stationInvoices.length > 0) {
      return stationInvoices.reduce((sum, inv) => sum + (inv.balance || 0), 0);
    }
    const allocated = paymentRows.reduce((sum, p) => sum + p.amount, 0);
    return allStationDeliveries - allocated;
  }, [station, customerStations, customer, payments, customerAliases, rows, stationInvoices, paymentRows]);

  // Statement opening balance for the selected period, then a running balance
  // that combines deliveries (debit) and payments (credit).
  const statementOpening = useMemo(() => {
    if (!station) return 0;
    const singleStationCustomer = customerStations.length <= 1;
    if (!singleStationCustomer) return 0;
    const opening = customer?.openingBalance
      ? customer.openingBalanceType === 'advance'
        ? -customer.openingBalance
        : customer.openingBalance
      : 0;
    const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;
    const deliveriesBefore = rows
      .filter(r => (r.date || 0) < fromTs)
      .reduce((sum, r) => sum + r.amount, 0);
    const paymentsBefore = payments
      .filter(p => customerAliases.has(p.customerId))
      .filter(p => (p.date || 0) < fromTs)
      .reduce((sum, p) => sum + (p.amount || 0), 0);
    return opening + deliveriesBefore - paymentsBefore;
  }, [station, customerStations, customer, rows, payments, customerAliases, dateFrom]);

  const statementRows = useMemo<StatementRow[]>(() => {
    if (!station) return [];
    const events = [
      ...filteredRows.map(r => ({
        id: `delivery-${r.id}`,
        date: r.date,
        stationName: station.name,
        details: r.product,
        quantity: r.litres,
        debit: r.amount,
        credit: 0,
        sortOrder: 0
      })),
      ...filteredPayments.map(p => ({
        id: `payment-${p.id}`,
        date: p.date,
        stationName: station.name,
        details: p.invoiceNumbers ? `Payment · Inv ${p.invoiceNumbers}` : 'Payment received',
        quantity: 0,
        debit: 0,
        credit: p.amount,
        sortOrder: 1
      }))
    ].sort((a, b) => a.date - b.date || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

    let balance = statementOpening;
    const running: StatementRow[] = events.map(event => {
      balance += event.debit - event.credit;
      return {
        id: event.id,
        date: event.date,
        stationName: event.stationName,
        details: event.details,
        quantity: event.quantity,
        debit: event.debit,
        credit: event.credit,
        balance
      };
    });

    if (Math.abs(statementOpening) > 0.005) {
      running.unshift({
        id: 'opening',
        date: 0,
        stationName: station.name,
        details: 'Opening balance',
        quantity: 0,
        debit: 0,
        credit: 0,
        balance: statementOpening
      });
    }
    return running;
  }, [filteredRows, filteredPayments, statementOpening, station]);

  const statementClosingBalance =
    statementRows.length > 0 ? statementRows[statementRows.length - 1].balance : statementOpening;

  const totals = useMemo(() => {
    const totalLitres = filteredRows.reduce((s, r) => s + r.litres, 0);
    const totalAmount = filteredRows.reduce((s, r) => s + r.amount, 0);
    const totalMargin = filteredRows.reduce((s, r) => s + (r.margin || 0), 0);
    const avgRate = totalLitres > 0 ? totalAmount / totalLitres : 0;
    const profitable = station?.profitable !== false;
    const profit = profitable ? totalLitres * (station?.profitMargin || 0) : 0;
    const fleetTotal = fleetRows.reduce((s, f) => s + (f.amount || 0), 0);
    const fleetLitres = fleetRows.reduce((s, f) => s + (f.quantity || 0), 0);
    return { totalLitres, totalAmount, avgRate, profit, totalMargin, count: filteredRows.length, fleetTotal, fleetLitres, fleetCount: fleetRows.length };
  }, [filteredRows, fleetRows, station]);

  // Daily series for the chart (quantity bars + amount line).
  const chartData = useMemo(() => {
    const byDay = new Map<string, { key: string; label: string; litres: number; amount: number; ts: number }>();
    for (const r of filteredRows) {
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
  }, [filteredRows]);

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

      const deliveryProfit = filteredRows.reduce((s, r) => s + (r.margin || 0), 0);
      const deliveryAmount = filteredRows.reduce((s, r) => s + r.amount, 0);
      const deliveryQty = filteredRows.reduce((s, r) => s + r.litres, 0);
      const fleetSpend = fleetRows.reduce((s, f) => s + (f.amount || 0), 0);
      const fleetQty = fleetRows.reduce((s, f) => s + (f.quantity || 0), 0);
      const netPosition = deliveryProfit - fleetSpend;
      const showStationColumn = customerStations.length > 1;
      const fmtMoney = (value: number) =>
        `Ksh ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const fmtQty = (value: number) =>
        `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;
      const whiteOilLitres = fleetRows
        .filter(f => isWhiteOilProduct(f.product))
        .reduce((sum, f) => sum + (f.quantity || 0), 0);
      const otherLitres = Math.max(0, fleetQty - whiteOilLitres);

      const currentY = await setupPdfHeader({
        doc,
        title: `STATION STATEMENT — ${stationLabel}`,
        leftBoxLines: [
          'Loruk Energy Limited',
          `Station: ${stationLabel}`,
          `Customer: ${customerName}`,
          ...(dateFrom || dateTo ? [`Period: ${dateFrom || 'start'} to ${dateTo || 'today'}`] : []),
          'P.O BOX 342'
        ].filter(Boolean),
        rightBoxLines: [
          { label: 'Closing Balance :', value: fmtMoney(statementClosingBalance) },
          { label: 'Payments Received :', value: fmtMoney(paymentsTotal) }
        ]
      });

      // ---- Page 1: a calm, well-arranged summary (no chart).
      const panelTop = currentY + 16;
      const panelWidth = 89;
      const panelHeight = 38;
      const panelGap = 4;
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
      drawRow(panelXs[0], panelYs[0], panelYs[0] + 36, 'Total profit', fmtMoney(deliveryProfit));

      drawPanelShell(panelXs[1], panelYs[0], 'Fleet Fuelling', [67, 56, 202], [245, 243, 255]);
      drawRow(panelXs[1], panelYs[0], panelYs[0] + 18, 'White oils (litres)', fmtQty(whiteOilLitres));
      drawRow(panelXs[1], panelYs[0], panelYs[0] + 27, 'Other products (litres)', fmtQty(otherLitres));
      drawRow(panelXs[1], panelYs[0], panelYs[0] + 36, 'Total amount', fmtMoney(fleetSpend));

      drawPanelShell(panelXs[0], panelYs[1], 'Payments & Balance', [15, 118, 110], [240, 253, 250]);
      drawRow(panelXs[0], panelYs[1], panelYs[1] + 18, 'Payments received (period)', fmtMoney(paymentsTotal));
      drawRow(panelXs[0], panelYs[1], panelYs[1] + 27, 'Closing balance', fmtMoney(statementClosingBalance));
      drawRow(
        panelXs[0],
        panelYs[1],
        panelYs[1] + 36,
        'Delivery / payment records',
        `${filteredRows.length} / ${filteredPayments.length}`
      );

      drawPanelShell(panelXs[1], panelYs[1], 'Profit Payable to Trucks', [180, 83, 9], [255, 250, 240]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      if (netPosition >= 0) {
        doc.setTextColor(180, 83, 9);
      } else {
        doc.setTextColor(190, 30, 45);
      }
      doc.text(fmtMoney(netPosition), panelXs[1] + panelWidth / 2, panelYs[1] + 20, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.3);
      doc.setTextColor(110, 110, 115);
      doc.text('Delivery profit minus fleet consumption', panelXs[1] + panelWidth / 2, panelYs[1] + 26, {
        align: 'center'
      });
      doc.setDrawColor(235, 225, 210);
      doc.line(panelXs[1] + 6, panelYs[1] + 30, panelXs[1] + panelWidth - 6, panelYs[1] + 30);
      drawRow(panelXs[1], panelYs[1], panelYs[1] + 36, 'Delivery profit / Less fleet', fmtMoney(deliveryProfit));

      // ---- Page 2: complete customer statement (deliveries + payments).
      doc.addPage();
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text('CUSTOMER STATEMENT', 14, 18);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(110, 110, 110);
      doc.text('Deliveries are debits, payments are credits, and the balance runs in the final column.', 14, 23);

      const statementHead = [
        'Date',
        ...(showStationColumn ? ['Station'] : []),
        'Details',
        'Quantity (L)',
        'Debit (KES)',
        'Credit (KES)',
        'Balance (KES)'
      ];
      const statementBody = statementRows.map(row => [
        row.date ? formatReportDate(row.date) : 'Opening',
        ...(showStationColumn ? [row.stationName] : []),
        row.details,
        row.quantity > 0 ? row.quantity.toFixed(2) : '',
        row.debit > 0 ? row.debit.toFixed(2) : '',
        row.credit > 0 ? row.credit.toFixed(2) : '',
        row.balance.toFixed(2)
      ]);

      if (statementBody.length === 0) {
        doc.setFontSize(9);
        doc.setTextColor(0, 0, 0);
        doc.text('No deliveries or payments match the current filters.', 14, 32);
      } else {
        autoTable(doc, {
          startY: 28,
          theme: 'grid',
          head: [statementHead],
          body: statementBody,
          headStyles: {
            fillColor: [245, 245, 245],
            textColor: [0, 0, 0],
            fontStyle: 'bold',
            lineWidth: 0.1,
            lineColor: [200, 200, 200],
            fontSize: 6.8
          },
          bodyStyles: {
            textColor: [0, 0, 0],
            lineWidth: 0.1,
            lineColor: [200, 200, 200],
            fontSize: 6.8,
            cellPadding: 1.2
          },
          columnStyles: {
            [showStationColumn ? 4 : 3]: { halign: 'right' },
            [showStationColumn ? 5 : 4]: { halign: 'right' },
            [showStationColumn ? 6 : 5]: { halign: 'right' },
            [showStationColumn ? 7 : 6]: { halign: 'right' }
          }
        });
      }

      // ---- Fleet fuelling detail (internal cost, separate from the statement).
      if (fleetRows.length > 0) {
        doc.addPage();
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(0, 0, 0);
        doc.text('FLEET FUELLING', 14, 18);
        doc.setFont('helvetica', 'normal');
        autoTable(doc, {
          startY: 23,
          theme: 'grid',
          head: [[
            'Date',
            ...(showStationColumn ? ['Station'] : []),
            'Truck',
            'Product',
            'Quantity (L)',
            'Rate (KES/L)',
            'Amount (KES)'
          ]],
          body: fleetRows.map(f => [
            formatReportDate(f.date),
            ...(showStationColumn ? [f.stationName] : []),
            f.truck,
            f.product,
            f.quantity.toFixed(2),
            f.quantity > 0 ? (f.amount / f.quantity).toFixed(2) : '',
            f.amount.toFixed(2)
          ]),
          headStyles: {
            fillColor: [245, 245, 245],
            textColor: [0, 0, 0],
            fontStyle: 'bold',
            lineWidth: 0.1,
            lineColor: [200, 200, 200],
            fontSize: 6.8
          },
          bodyStyles: {
            textColor: [0, 0, 0],
            lineWidth: 0.1,
            lineColor: [200, 200, 200],
            fontSize: 6.8,
            cellPadding: 1.2
          },
          columnStyles: {
            [showStationColumn ? 4 : 3]: { halign: 'right' },
            [showStationColumn ? 5 : 4]: { halign: 'right' },
            [showStationColumn ? 6 : 5]: { halign: 'right' }
          }
        });
      }

      // ---- Report totals once at the bottom, never repeated per page.
      let totalsY = (doc as any).lastAutoTable?.finalY
        ? (doc as any).lastAutoTable.finalY + 12
        : 32;
      if (totalsY > 245) {
        doc.addPage();
        totalsY = 20;
      }
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text('REPORT TOTALS', 14, totalsY - 4);
      doc.setFont('helvetica', 'normal');
      autoTable(doc, {
        startY: totalsY,
        theme: 'grid',
        head: [[
          'Deliveries (L)',
          'Deliveries Value',
          'Delivery Profit',
          'Fleet (L)',
          'Fleet Amount',
          'Payments',
          'Closing Balance',
          'Profit Payable'
        ]],
        body: [[
          deliveryQty.toFixed(2),
          deliveryAmount.toFixed(2),
          deliveryProfit.toFixed(2),
          fleetQty.toFixed(2),
          fleetSpend.toFixed(2),
          paymentsTotal.toFixed(2),
          statementClosingBalance.toFixed(2),
          netPosition.toFixed(2)
        ]],
        headStyles: {
          fillColor: [245, 245, 245],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          lineWidth: 0.1,
          lineColor: [200, 200, 200],
          fontSize: 6.2
        },
        bodyStyles: {
          textColor: [0, 0, 0],
          lineWidth: 0.1,
          lineColor: [200, 200, 200],
          fontSize: 7.2,
          fontStyle: 'bold',
          cellPadding: 1.2
        },
        columnStyles: {
          0: { halign: 'right' },
          1: { halign: 'right' },
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right' },
          5: { halign: 'right' },
          6: { halign: 'right' },
          7: { halign: 'right' }
        }
      });
      const finalY2 = (doc as any).lastAutoTable.finalY + 10;
      addPdfFooter(doc, finalY2, stationLabel, 'P.O BOX 342');
      doc.save(`${filename}.pdf`);
    }
  };

  const openExportDialog = () => {
    const stationLabel = (station?.name || 'station').replace(/\s+/g, '-').toLowerCase();
    let header: string[] = [];
    let lines: any[][] = [];
    let filename = `${stationLabel}-deliveries`;

    if (ledgerView === 'payments') {
      header = ['Date', 'Invoice(s) Settled', 'Amount (KES)'];
      lines = filteredPayments.map(p => [
        formatReportDate(p.date),
        p.invoiceNumbers || 'Customer account',
        p.amount.toFixed(2)
      ]);
      filename = `${stationLabel}-payments`;
    } else if (ledgerView === 'statement') {
      header = ['Date', 'Details', 'Quantity (L)', 'Debit (KES)', 'Credit (KES)', 'Balance (KES)'];
      lines = statementRows.map(r => [
        r.date ? formatReportDate(r.date) : 'Opening',
        r.details,
        r.quantity > 0 ? r.quantity.toFixed(2) : '',
        r.debit > 0 ? r.debit.toFixed(2) : '',
        r.credit > 0 ? r.credit.toFixed(2) : '',
        r.balance.toFixed(2)
      ]);
      filename = `${stationLabel}-statement`;
    } else if (ledgerView === 'fleet') {
      header = ['Date', 'Truck', 'Product', 'Quantity (Litres)', 'Rate (KES/L)', 'Amount (KES)'];
      lines = fleetRows.map(f => [
        formatReportDate(f.date),
        f.truck,
        f.product,
        f.quantity.toFixed(2),
        f.quantity > 0 ? (f.amount / f.quantity).toFixed(2) : '',
        f.amount.toFixed(2)
      ]);
      filename = `${stationLabel}-fleet-fuelling`;
    } else {
      header = ['Date', 'Description', 'Product', 'Quantity', 'Rate (KES/L)', 'Amount (KES)'];
      lines = filteredRows.map(r => [
        formatReportDate(r.date),
        r.description,
        r.product,
        r.isSplit ? r.quantityLabel : r.litres.toFixed(2),
        r.litres > 0 ? (r.amount / r.litres).toFixed(2) : '',
        r.amount.toFixed(2)
      ]);
      filename = `${stationLabel}-deliveries`;
    }

    setExportData({ headers: header, rows: lines, filename });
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
                    ? 'Profit tracked'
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

      {/* Account summary — the same money picture in every ledger view */}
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
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Delivery Profit</p>
            <TrendingUp className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-amber-300">{formatCurrency(totals.profit)}</div>
          <p className="text-[10px] text-theme-text-muted">
            Profit payable {formatCurrency(totals.profit - totals.fleetTotal)}
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 border border-sky-500/30 bg-sky-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Payments</p>
            <Coins className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-sky-300">{formatCurrency(paymentsTotal)}</div>
          <p className="text-[10px] text-theme-text-muted">
            {filteredPayments.length} payment{filteredPayments.length === 1 ? '' : 's'} received
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 border border-teal-500/30 bg-teal-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Closing Balance</p>
            <Scale className="w-4 h-4 text-teal-400" />
          </div>
          <div className={`mt-2 text-2xl font-black font-mono ${statementClosingBalance >= 0 ? 'text-teal-300' : 'text-red-400'}`}>
            {formatCurrency(statementClosingBalance)}
          </div>
          <p className="text-[10px] text-theme-text-muted">
            Fleet {formatCurrency(totals.fleetTotal)}
          </p>
        </div>
      </div>

      {/* Chart */}
      <div className="glass-panel border border-theme-border rounded-xl p-5 shadow-sm">
        <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-black text-theme-text tracking-tight">Deliveries Trend</h3>
            <p className="text-[10px] text-theme-text-muted">Bars: quantity | Line: billed amount</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-theme-text-muted bg-white/[0.03] border border-theme-border px-2.5 py-1 rounded-lg">
              Avg Rate: {rateLabel}/L
            </span>
            <button
              type="button"
              onClick={() => setShowChart(value => !value)}
              aria-expanded={showChart}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
            >
              {showChart ? 'Hide graph' : 'Show graph'}
            </button>
          </div>
        </div>
        {showChart && (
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
                    : 'Deliveries Ledger'}
            </h3>
            <p className="text-[10px] text-theme-text-muted">
              {ledgerView === 'fleet'
                ? `${fleetRows.length} fleet record${fleetRows.length === 1 ? '' : 's'}`
                : ledgerView === 'payments'
                  ? `${filteredPayments.length} payment${filteredPayments.length === 1 ? '' : 's'} received from the customer`
                  : ledgerView === 'statement'
                    ? `${statementRows.length} ledger line${statementRows.length === 1 ? '' : 's'} · deliveries + payments`
                    : `${filteredRows.length} delivery record${filteredRows.length === 1 ? '' : 's'} · date · product · quantity · amount`}
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2">
              <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="px-3 py-2 bg-white/[0.03] border border-theme-border rounded-lg text-xs text-theme-text focus:outline-none focus:ring-1 focus:ring-emerald-500" title="From date" />
              <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="px-3 py-2 bg-white/[0.03] border border-theme-border rounded-lg text-xs text-theme-text focus:outline-none focus:ring-1 focus:ring-emerald-500" title="To date" />
            </div>
            <div className="flex items-center gap-1 bg-white/[0.03] border border-theme-border rounded-xl p-1">
              <button
                type="button"
                onClick={() => setLedgerView('deliveries')}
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
                onClick={() => setLedgerView('statement')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  ledgerView === 'statement'
                    ? 'bg-teal-500/15 text-teal-300'
                    : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                Statement
              </button>
              <button
                type="button"
                onClick={() => setLedgerView('payments')}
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
                onClick={() => setLedgerView('fleet')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  ledgerView === 'fleet'
                    ? 'bg-violet-500/15 text-violet-300'
                    : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                Fleet
              </button>
            </div>
            <div className="relative w-full sm:w-64">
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
                  <th className="modern-th">Description</th>
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right" title="Litres, or PMS/AGO thousands for combined deliveries (e.g. 7/3)">Quantity</th>
                  <th className="modern-th text-right">Rate (KES/L)</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No deliveries yet
                    </td>
                  </tr>
                ) : (
                  filteredRows.map(r => (
                    <tr key={r.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {formatReportDate(r.date)}
                      </td>
                      <td className="modern-td text-theme-text">{r.description}</td>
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
                      Summary
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-emerald-300">
                      {filteredRows.reduce((s, r) => s + r.litres, 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3" />
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-indigo-300">
                      {filteredRows.reduce((s, r) => s + r.amount, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
                  <th className="modern-th">Details</th>
                  <th className="modern-th text-right">Qty (L)</th>
                  <th className="modern-th text-right">Debit (KES)</th>
                  <th className="modern-th text-right">Credit (KES)</th>
                  <th className="modern-th text-right">Balance (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {statementRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No deliveries or payments for this filter
                    </td>
                  </tr>
                ) : (
                  statementRows.map(row => (
                    <tr
                      key={row.id}
                      className={`transition-colors ${
                        row.id === 'opening' ? 'bg-white/[0.02]' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {row.date ? formatReportDate(row.date) : 'Opening'}
                      </td>
                      <td className={`modern-td text-xs ${row.credit > 0 ? 'text-teal-300' : 'text-theme-text'}`}>
                        {row.details}
                      </td>
                      <td className="modern-td text-right font-mono text-theme-text">
                        {row.quantity > 0 ? row.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'}
                      </td>
                      <td className="modern-td text-right font-mono text-indigo-300">
                        {row.debit > 0 ? row.debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
                      </td>
                      <td className="modern-td text-right font-mono text-teal-300">
                        {row.credit > 0 ? row.credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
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
                    <td colSpan={2} className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted">
                      Closing
                    </td>
                    <td className="px-4 sm:px-6 py-3" />
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-indigo-300">
                      {filteredRows.reduce((s, r) => s + r.amount, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-teal-300">
                      {paymentsTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className={`px-4 sm:px-6 py-3 text-right font-mono font-bold ${statementClosingBalance >= 0 ? 'text-teal-300' : 'text-red-400'}`}>
                      {statementClosingBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
                  <th className="modern-th">Invoice(s) Settled</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No payments for this filter
                    </td>
                  </tr>
                ) : (
                  filteredPayments.map(p => (
                    <tr key={p.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {formatReportDate(p.date)}
                      </td>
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
                    <td colSpan={2} className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted">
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
                  <th className="modern-th">Truck</th>
                  <th className="modern-th">Product</th>
                  <th className="modern-th text-right">Quantity</th>
                  <th className="modern-th text-right">Rate (KES/L)</th>
                  <th className="modern-th text-right">Amount (KES)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm font-medium">
                {fleetRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-theme-text-muted text-sm">
                      No fleet fuelling yet
                    </td>
                  </tr>
                ) : (
                  fleetRows.map(f => (
                    <tr key={f.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {formatReportDate(f.date)}
                      </td>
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
                        {f.quantity > 0
                          ? (f.amount / f.quantity).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                          : '—'}
                      </td>
                      <td className="modern-td text-right font-mono font-bold text-violet-300">
                        {f.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {fleetRows.length > 0 && (
                <tfoot className="border-t-2 border-theme-border bg-white/[0.02]">
                  <tr>
                    <td colSpan={3} className="px-4 sm:px-6 py-3 text-[10px] font-mono uppercase tracking-wider text-theme-text-muted">
                      Fleet
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right font-mono font-bold text-violet-300">
                      {totals.fleetLitres.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 sm:px-6 py-3" />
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
