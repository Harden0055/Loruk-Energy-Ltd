import React, { useState, useMemo } from 'react';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import { 
  useStations, 
  useDailyPumpReadings, 
  useDailyExpenses, 
  useLpgSales, 
  useLpgPurchases, 
  useCashPositions, 
  useDailyInvoices, 
  useLpgInventory, 
  useDailyReports, 
  useFuelRates,
  useOpeningStocks
} from '../lib/operationsDb';
import { useDeliveries, useFleetExpenses, useCustomerStations } from '../lib/db';
import { stationKey } from '../lib/stationSeed';
import { formatCurrency, formatLitres } from '../lib/utils';
import { format } from 'date-fns';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { setupPdfHeader, addPdfFooter } from '../lib/pdfTemplate';
import {
  Droplets,
  Building2, 
  MapPin, 
  Fuel, 
  Flame, 
  DollarSign, 
  TrendingUp, 
  ReceiptText, 
  Truck, 
  Wallet, 
  Search, 
  Download, 
  Printer, 
  ArrowUpDown, 
  CheckCircle2, 
  ShieldAlert, 
  Activity, 
  Filter, 
  ChevronDown, 
  ChevronUp,
  Layers, 
  FileText, 
  BarChart3, 
  PieChart as PieIcon, 
  Percent, 
  Gauge, 
  ArrowLeft,
  RefreshCw,
  ExternalLink,
  Plus,
  Clock,
  CarFront,
  Box
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  BarChart, 
  Bar, 
  PieChart, 
  Pie, 
  Cell, 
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

const PIE_COLORS = ['#38BDF8', '#3B82F6', '#F97316', '#10B981', '#6366F1', '#4F46E5', '#EAB308'];

export default function StationDashboard({
  stationId,
  stationName,
  onNavigateToStation,
  onBack,
  onNavigateToPage
}: StationDashboardProps) {
  const { stations, loading: stationsLoading } = useStations();
  const { readings: pumpReadings = [] } = useDailyPumpReadings();
  const { expenses = [] } = useDailyExpenses();
  const { sales: lpgSales = [] } = useLpgSales();
  const { purchases: lpgPurchases = [] } = useLpgPurchases();
  const { positions: cashPositions = [] } = useCashPositions();
  const { invoices = [] } = useDailyInvoices();
  const { inventory: lpgInventory = [] } = useLpgInventory();
  const { reports: dailyReports = [] } = useDailyReports();
  const { rates: fuelRates = [] } = useFuelRates();
  const { openingStocks = [] } = useOpeningStocks();
  const { deliveries = [] } = useDeliveries();
  const { expenses: fleetExpenses = [] } = useFleetExpenses();
  const { stations: customerStations = [] } = useCustomerStations();

  // Main-app data sources (legacy FuelSuite collection merges removed)
  const mergedPumpReadings = pumpReadings;
  const mergedExpenses = expenses;
  const mergedLpgSales = lpgSales;
  const mergedLpgPurchases = lpgPurchases;
  const mergedInvoices = invoices as any[];
  const mergedCashPositions = cashPositions;

  // Active Station determination
  const currentStation = useMemo(() => {
    if (stationId) {
      const found = stations.find(s => s.id === stationId);
      if (found) return found;
    }
    if (stationName) {
      const trimmed = stationName.trim().toLowerCase();
      const found = stations.find(s => 
        s.name.toLowerCase() === trimmed || 
        s.name.toLowerCase().includes(trimmed) || 
        trimmed.includes(s.name.toLowerCase()) ||
        (s.code && s.code.toLowerCase() === trimmed) ||
        // Alias-aware match after code/name exact checks
        stationKey(s.name) === stationKey(stationName)
      );
      if (found) return found;
    }
    if (stationName) {
      const cs = customerStations.find(
        s => (stationId && s.id === stationId) || stationKey(s.name) === stationKey(stationName)
      );
      if (cs) {
        return {
          id: cs.id,
          name: cs.name,
          code: '',
          location: cs.location || '',
          status: 'active',
          margin: cs.profitMargin || 0,
          customerId: cs.customerId,
          createdAt: cs.createdAt || 0
        } as any;
      }
    }
    return stations[0] || {
      id: 'default-1',
      name: stationName || 'Ndalu Station',
      code: 'ST-001',
      location: 'Ndalu',
      status: 'active',
      tradingAs: 'T/A Loruk Energy Ltd',
      poBox: 'P.O BOX 342',
      margin: 0
    };
  }, [stations, customerStations, stationId, stationName]);

  const activeName = currentStation.name;

  // Flexible station matcher helper
  const matchesStation = (itemStation: string | undefined | null) => {
    if (!itemStation) return false;
    const s = itemStation.trim().toLowerCase();
    const cur = activeName.trim().toLowerCase();
    const curCode = (currentStation.code || '').trim().toLowerCase();
    const curId = currentStation.id?.trim().toLowerCase();

    // Direct match
    if (s === cur) return true;
    if (curId && s === curId) return true;
    if (curCode && s === curCode) return true;
    
    // Legacy mapping strictly tied to specific known legacy short names
    const isCurNdalu = cur === 'ndalu' || cur === 'loruk ndalu filling station';
    const isCurJunction = cur === 'junction' || cur === 'loruk junction filling station';

    const isItemNdalu = s === 'ndalu' || s === 'loruk ndalu filling station';
    const isItemJunction = s === 'junction' || s === 'loruk junction filling station';

    if (isCurNdalu && isItemNdalu) return true;
    if (isCurJunction && isItemJunction) return true;

    // Alias-aware comparison (BSS ↔ Bendera, T/A prefixes, etc.)
    return stationKey(itemStation) === stationKey(activeName);
  };

  // State Filters
  const [activeTab, setActiveTab] = useState<'overview' | 'deliveries' | 'expenses' | 'timeline'>('overview');
  const [viewMode, setViewMode] = useState<'delivery' | 'consumption'>('delivery');
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState<{ headers: string[]; rows: any[][]; filename: string } | null>(null);
  const [dateRange, setDateRange] = useState<'all' | '7d' | '30d' | 'this_month'>('all');
  const [chartCollapsed, setChartCollapsed] = useState(false);
  const [timelineSearch, setTimelineSearch] = useState('');
  const [timelineFilter, setTimelineFilter] = useState<'all' | 'fuel' | 'lpg' | 'expense' | 'invoice' | 'delivery'>('all');

  // Filter by date
  const isWithinDateRange = (timestampOrDateStr: number | string | undefined) => {
    if (!timestampOrDateStr) return true;
    if (dateRange === 'all') return true;

    const time = typeof timestampOrDateStr === 'string' 
      ? new Date(timestampOrDateStr).getTime() 
      : timestampOrDateStr;

    if (isNaN(time)) return true;

    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;

    if (dateRange === '7d') return now - time <= 7 * oneDay;
    if (dateRange === '30d') return now - time <= 30 * oneDay;
    if (dateRange === 'this_month') {
      const curDate = new Date(now);
      const targetDate = new Date(time);
      return curDate.getFullYear() === targetDate.getFullYear() && curDate.getMonth() === targetDate.getMonth();
    }
    return true;
  };

  // 1. Filtered Pump Readings for this station
  const stationPumpReadings = useMemo(() => {
    return (mergedPumpReadings || [])
      .filter(r => matchesStation(r.station))
      .filter(r => isWithinDateRange(r.date))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
  }, [mergedPumpReadings, activeName, dateRange]);

  // 2. Filtered Expenses for this station
  const stationExpenses = useMemo(() => {
    return (mergedExpenses || [])
      .filter(e => matchesStation(e.station))
      .filter(e => isWithinDateRange(e.date))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
  }, [mergedExpenses, activeName, dateRange]);

  // 3. Filtered LPG Sales & Purchases
  const stationLpgSales = useMemo(() => {
    return (mergedLpgSales || [])
      .filter(l => matchesStation(l.station))
      .filter(l => isWithinDateRange(l.date))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
  }, [mergedLpgSales, activeName, dateRange]);

  const stationLpgPurchases = useMemo(() => {
    return (mergedLpgPurchases || [])
      .filter(l => matchesStation(l.station))
      .filter(l => isWithinDateRange(l.date))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
  }, [mergedLpgPurchases, activeName, dateRange]);

  // 4. Filtered Invoices
  const stationInvoices = useMemo(() => {
    return (mergedInvoices || [])
      .filter(inv => matchesStation(inv.station))
      .filter(inv => isWithinDateRange(inv.invoiceDate || inv.createdAt))
      .sort((a, b) => ((b.invoiceDate || b.createdAt) || 0) - ((a.invoiceDate || a.createdAt) || 0));
  }, [mergedInvoices, activeName, dateRange]);

  // 5. Filtered Cash Positions
  const stationCashPositions = useMemo(() => {
    return (mergedCashPositions || [])
      .filter(c => matchesStation(c.station))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
  }, [mergedCashPositions, activeName]);

  // 6. Filtered Fleet Fueling at this station
  const stationFleetExpenses = useMemo(() => {
    return (fleetExpenses || [])
      .filter(f => matchesStation(f.station))
      .filter(f => isWithinDateRange(f.date))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
  }, [fleetExpenses, activeName, dateRange]);

  // 7. Deliveries received by THIS station
  const stationDeliveries = useMemo(() => {
    return (deliveries || [])
      .filter(d => {
        const idMatch = !!currentStation.id && d.stationId === currentStation.id;
        const entryMatch = (d.stationEntries || []).some(
          e => (!!currentStation.id && e.stationId === currentStation.id) || stationKey(e.stationName) === stationKey(activeName)
        );
        return idMatch || matchesStation(d.stationName) || entryMatch;
      })
      .filter(d => isWithinDateRange(d.date))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
  }, [deliveries, dateRange, activeName, currentStation.id]);

  // --- Aggregate Metrics ---
  const fuelMetrics = useMemo(() => {
    let superLitres = 0;
    let superRevenue = 0;
    let dieselLitres = 0;
    let dieselRevenue = 0;
    let otherLitres = 0;
    let otherRevenue = 0;

    stationDeliveries.forEach(d => {
      const soldLitres = d.litres || 0;
      const rev = d.totalAmount || 0;
      const prod = (d.productType || '').toLowerCase();

      if (prod.includes('super') || prod.includes('pms') || prod.includes('petrol')) {
        superLitres += soldLitres;
        superRevenue += rev;
      } else if (prod.includes('diesel') || prod.includes('ago')) {
        dieselLitres += soldLitres;
        dieselRevenue += rev;
      } else {
        otherLitres += soldLitres;
        otherRevenue += rev;
      }
    });

    const totalLitres = superLitres + dieselLitres + otherLitres;
    const totalFuelRev = superRevenue + dieselRevenue + otherRevenue;

    return {
      superLitres,
      superRevenue,
      dieselLitres,
      dieselRevenue,
      otherLitres,
      otherRevenue,
      totalLitres,
      totalFuelRev
    };
  }, [stationDeliveries]);

  const lpgRevenue = useMemo(() => {
    return stationLpgSales.reduce((sum, s) => sum + (s.totalSalesAmount || 0), 0);
  }, [stationLpgSales]);

  const lpgCost = useMemo(() => {
    return stationLpgPurchases.reduce((sum, p) => sum + (p.purchaseCost || 0), 0);
  }, [stationLpgPurchases]);

  const totalExpensesAmount = useMemo(() => {
    return stationExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  }, [stationExpenses]);

  const totalDeliveriesValue = stationDeliveries.reduce((sum, d) => sum + (d.totalAmount || 0), 0);
  const netOperatingProfit = totalDeliveriesValue - totalExpensesAmount;
  const profitMarginPct = totalDeliveriesValue > 0 ? (netOperatingProfit / totalDeliveriesValue) * 100 : 0;

  // Invoices & Receivables
  const totalInvoiced = stationInvoices.reduce((sum, inv) => sum + (inv.invoiceAmount || 0), 0);
  const totalInvoicesPaid = stationInvoices.reduce((sum, inv) => sum + (inv.paidAmount || 0), 0);
  const outstandingInvoicesBalance = totalInvoiced - totalInvoicesPaid;

  // Cash Position
  const latestCashPosition = stationCashPositions[0] || { cashAtHand: 0, mpesaBalance: 0 };
  const totalLiquidCash = (latestCashPosition.cashAtHand || 0) + (latestCashPosition.mpesaBalance || 0);

  // Current Fuel Rates for this station
  const currentRates = useMemo(() => {
    const rates = (fuelRates || []).filter(r => matchesStation(r.station));
    const superRate = rates.find(r => r.product.toLowerCase().includes('super'))?.rate || 198.50;
    const dieselRate = rates.find(r => r.product.toLowerCase().includes('diesel'))?.rate || 185.00;
    return { superRate, dieselRate };
  }, [fuelRates, activeName]);

  // Expenses categorized
  const expenseByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    stationExpenses.forEach(e => {
      const cat = e.category || 'General';
      map[cat] = (map[cat] || 0) + (e.amount || 0);
    });
    return Object.entries(map).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [stationExpenses]);

  // Product Revenue Distribution (for Donut Chart)
  const productDistributionData = useMemo(() => {
    const data = [
      { name: 'Super (PMS)', value: fuelMetrics.superRevenue || 0, color: '#38BDF8' },
      { name: 'Diesel (AGO)', value: fuelMetrics.dieselRevenue || 0, color: '#3B82F6' },
      { name: 'LPG Gas', value: lpgRevenue || 0, color: '#F97316' },
    ];
    if (fuelMetrics.otherRevenue > 0) {
      data.push({ name: 'Other Fuels', value: fuelMetrics.otherRevenue, color: '#10B981' });
    }
    return data.filter(d => d.value > 0);
  }, [fuelMetrics, lpgRevenue]);

  // Monthly / Daily Deliveries & Expenses Trend Line
  const timelineTrendData = useMemo(() => {
    const groups: Record<string, { dateStr: string; DeliveriesValue: number; Expenses: number; Litres: number; timestamp: number }> = {};
    
    stationDeliveries.forEach(d => {
      const dateStr = format(new Date(d.date), 'MMM dd');
      if (!groups[dateStr]) groups[dateStr] = { dateStr, DeliveriesValue: 0, Expenses: 0, Litres: 0, timestamp: d.date };
      groups[dateStr].DeliveriesValue += (d.totalAmount || 0);
      groups[dateStr].Litres += (d.litres || 0);
    });

    stationExpenses.forEach(e => {
      const dateStr = format(new Date(e.date), 'MMM dd');
      if (!groups[dateStr]) groups[dateStr] = { dateStr, DeliveriesValue: 0, Expenses: 0, Litres: 0, timestamp: e.date };
      groups[dateStr].Expenses += (e.amount || 0);
    });

    return Object.values(groups).sort((a, b) => a.timestamp - b.timestamp).slice(-14);
  }, [stationDeliveries, stationExpenses]);

  // Unified Audit Timeline Events
  const timelineEvents = useMemo(() => {
    const list: Array<{
      id: string;
      date: number;
      type: 'fuel' | 'lpg' | 'expense' | 'invoice' | 'delivery';
      title: string;
      subtitle: string;
      amount: number;
      litres?: number;
      category?: string;
      status?: string;
    }> = [];

    stationPumpReadings.forEach(r => {
      const sold = r.litresSold || (r.litresStop >= r.litresStart ? r.litresStop - r.litresStart : 0);
      const amt = r.calculatedRevenue || r.manualRevenue || (sold * (r.ratePerLitre || 0));
      list.push({
        id: `pump-${r.id || r.date}`,
        date: r.date,
        type: 'fuel',
        title: `${r.product || 'Fuel'} Dispensed`,
        subtitle: `Meters: ${r.litresStart?.toLocaleString()} → ${r.litresStop?.toLocaleString()} (${sold.toLocaleString()} L @ Ksh ${r.ratePerLitre || 0})`,
        amount: amt,
        litres: sold,
        category: r.product
      });
    });

    stationLpgSales.forEach(s => {
      list.push({
        id: `lpg-${s.id || s.date}`,
        date: s.date,
        type: 'lpg',
        title: `LPG Sale (${s.cylindersSold || 0} Cylinders)`,
        subtitle: `6kg: ${s.sold6kg || 0} | 13kg: ${s.sold13kg || 0} | Gas Refill / Complete`,
        amount: s.totalSalesAmount || 0
      });
    });

    stationExpenses.forEach(e => {
      list.push({
        id: `exp-${e.id || e.date}`,
        date: e.date,
        type: 'expense',
        title: `Expense: ${e.category || 'General'}`,
        subtitle: e.description || 'Station operating expense voucher',
        amount: e.amount || 0,
        category: e.category
      });
    });

    stationInvoices.forEach(inv => {
      list.push({
        id: `inv-${inv.id || inv.invoiceDate}`,
        date: inv.invoiceDate || inv.createdAt || Date.now(),
        type: 'invoice',
        title: `Invoice #${inv.invoiceNumber}: ${inv.customerName}`,
        subtitle: `Balance: Ksh ${(inv.balance || 0).toLocaleString()} • Status: ${inv.status || 'UNPAID'}`,
        amount: inv.invoiceAmount || 0,
        status: inv.status
      });
    });

    stationFleetExpenses.forEach(f => {
      list.push({
        id: `fleet-${f.id || f.date}`,
        date: f.date,
        type: 'delivery',
        title: `Fleet Fueling: ${f.carRegistration}`,
        subtitle: `Dispensed: ${f.litres?.toLocaleString() || 0} L by ${f.createdBy || 'Staff'}`,
        amount: f.amount || 0,
        litres: f.litres
      });
    });

    return list
      .filter(item => {
        if (timelineFilter !== 'all' && item.type !== timelineFilter) return false;
        if (timelineSearch) {
          const term = timelineSearch.toLowerCase();
          const matchTitle = item.title.toLowerCase().includes(term);
          const matchSub = item.subtitle.toLowerCase().includes(term);
          const matchCat = (item.category || '').toLowerCase().includes(term);
          return matchTitle || matchSub || matchCat;
        }
        return true;
      })
      .sort((a, b) => b.date - a.date);
  }, [stationPumpReadings, stationLpgSales, stationExpenses, stationInvoices, stationFleetExpenses, timelineFilter, timelineSearch]);

  const handlePrintDossier = () => {
    window.print();
  };

  const handleExportPDF = async () => {
    const stationLabel = currentStation.name || 'station';
    const filename = `station-statement-${stationLabel.replace(/\s+/g, '-')}-${format(new Date(), 'yyyyMMdd')}`;

    const deliveryRows = stationDeliveries.map(d => [
      format(new Date(d.date || 0), 'dd MMM yyyy'),
      d.productType || 'Diesel',
      d.litres ? d.litres.toFixed(2) : '0.00',
      d.litres > 0 ? ((d.totalAmount || 0) / d.litres).toFixed(2) : '0.00',
      `Ksh ${(d.totalAmount || 0).toLocaleString()}`
    ]);

    const allRows = [...deliveryRows];
    if (stationFleetExpenses.length > 0) {
      const fleetRows = stationFleetExpenses.map(e => [
        format(new Date(e.date || 0), 'dd MMM yyyy'),
        e.carRegistration || 'Truck',
        e.product || 'Diesel',
        e.litres ? e.litres.toFixed(2) : '0.00',
        `Ksh ${e.amount.toLocaleString()}`
      ]);
      allRows.push(['', '', '', '', '']);
      allRows.push(...fleetRows);
    }

    setExportData({
      headers: ['Date', 'Product', 'Litres', 'Rate (KES/L)', 'Amount (KES)'],
      rows: allRows,
      filename
    });
    setExportDialogOpen(true);
  };

  const handleExport = async (fmt: 'pdf' | 'xls' | 'csv') => {
    if (!exportData) return;
    const { headers, rows, filename } = exportData;

    if (fmt === 'csv') {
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
    } else if (fmt === 'xls') {
      // For XLS, we'll create an HTML table and save as .xls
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
    } else if (fmt === 'pdf') {
      const doc = new jsPDF();
      const stationLabel = currentStation.name || 'Station';
      const stationCode = currentStation.code || 'ST-001';
      const stationLocation = currentStation.location || '';
      const stationCustomer = currentStation.tradingAs || '';

      let currentY = await setupPdfHeader({
        doc,
        title: `STATION STATEMENT - ${stationLabel}`,
        leftBoxLines: [
          'Loruk Energy Limited',
          `Station: ${stationLabel}`,
          `Code: ${stationCode}`,
          stationLocation ? `Location: ${stationLocation}` : '',
          stationCustomer ? `Customer: ${stationCustomer}` : ''
        ].filter(Boolean),
        rightBoxLines: [
          { label: 'Total Deliveries:', value: `${fuelMetrics.totalLitres.toLocaleString()} L` },
          { label: 'Total Amount:', value: `Ksh ${fuelMetrics.totalFuelRev.toLocaleString()}` },
          { label: 'Profit:', value: `Ksh ${netOperatingProfit.toLocaleString()}` },
          { label: 'Records:', value: `${stationDeliveries.length}` }
        ]
      });

      // Station Summary Box
      doc.setFillColor(245, 247, 250);
      doc.setDrawColor(218, 223, 230);
      doc.setLineWidth(0.3);
      doc.roundedRect(14, currentY, 130, 14, 2, 2, 'FD');

      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(60, 60, 60);
      doc.text('Station Summary:', 18, currentY + 9);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(0, 0, 0);
      doc.text(`${stationLabel} • ${stationCode}`, 75, currentY + 9);

      currentY += 21;

      // Deliveries Table
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text('Deliveries Ledger:', 14, currentY);
      doc.setFont("helvetica", "normal");
      currentY += 6;

      autoTable(doc, {
        startY: currentY,
        theme: 'grid',
        head: [headers],
        body: rows.filter(r => r[0] !== '' || r[1] !== ''),
        foot: [['', '', fuelMetrics.totalLitres.toFixed(2), '', `Ksh ${fuelMetrics.totalFuelRev.toLocaleString()}`]],
        headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
        bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200], fontSize: 7 },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.1, lineColor: [200, 200, 200] },
        columnStyles: {
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right' }
        }
      });

      // Fleet Fueling Table (if any)
      if (stationFleetExpenses.length > 0) {
        currentY = (doc as any).lastAutoTable.finalY + 12;
        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.text('Fleet Fueling (Truck Consumption):', 14, currentY);
        doc.setFont("helvetica", "normal");
        currentY += 6;

        const fleetTotalLitres = stationFleetExpenses.reduce((acc, e) => acc + (e.litres || 0), 0);
        const fleetTotalAmount = stationFleetExpenses.reduce((acc, e) => acc + e.amount, 0);

        const fleetRows = stationFleetExpenses.map(e => [
          format(new Date(e.date || 0), 'dd MMM yyyy'),
          e.carRegistration || 'Truck',
          e.product || 'Diesel',
          e.litres ? e.litres.toFixed(2) : '0.00',
          `Ksh ${e.amount.toLocaleString()}`
        ]);

        autoTable(doc, {
          startY: currentY,
          theme: 'grid',
          head: [['Date', 'Vehicle', 'Product', 'Litres', 'Amount (KES)']],
          body: fleetRows,
          foot: [['', '', '', fleetTotalLitres.toFixed(2), `Ksh ${fleetTotalAmount.toLocaleString()}`]],
          headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
          bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200], fontSize: 7 },
          footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.1, lineColor: [200, 200, 200] },
          columnStyles: {
            3: { halign: 'right' },
            4: { halign: 'right' }
          }
        });

        currentY = (doc as any).lastAutoTable.finalY + 10;
      } else {
        currentY = (doc as any).lastAutoTable.finalY + 10;
      }

      addPdfFooter(doc, currentY, stationLabel, currentStation.poBox || 'P.O BOX 342');

      doc.save(`${filename}.pdf`);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in font-sans p-2 sm:p-4 text-theme-text" id="station-dashboard-container">
      {/* Top Breadcrumb & Station Switcher Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 glass-panel p-5 rounded-2xl border border-theme-border shadow-sm">
        <div className="flex items-center gap-3.5 flex-wrap">
          {onBack && (
            <button 
              onClick={onBack}
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-theme-text-muted hover:text-white border border-theme-border transition-all cursor-pointer shadow-sm"
              title="Return to Stations List"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}

          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-[0_0_20px_rgba(0,230,118,0.25)] shrink-0">
            <Building2 className="w-6 h-6" />
          </div>

          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono text-xs uppercase tracking-widest bg-emerald-500/10 text-emerald-400 px-2.5 py-0.5 rounded-md font-bold border border-emerald-500/25">
                {currentStation.code || 'ST-001'}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                currentStation.status === 'active' 
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' 
                  : 'bg-[#4338CA]/15 text-[#4338CA] border-[#4338CA]/30'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${currentStation.status === 'active' ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]' : 'bg-[#4338CA]'}`} />
                {currentStation.status === 'active' ? 'OPERATING STATION' : 'INACTIVE'}
              </span>
              {currentStation.location && (
                <span className="inline-flex items-center gap-1 text-xs text-theme-text-muted font-medium">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                  {currentStation.location}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-theme-text tracking-tight mt-1">
              {currentStation.name}
            </h1>
            <p className="text-xs text-theme-text-muted font-medium">
              {currentStation.tradingAs || 'Loruk Energy Fuel Operations'} • {currentStation.poBox || 'P.O. Box 342'}
            </p>
          </div>
        </div>

        {/* Station Switcher & Controls */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Station selector dropdown */}
          <div className="flex items-center gap-2 bg-theme-panel border border-theme-border rounded-xl px-3 py-2 shadow-inner">
            <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <select
              value={currentStation.id || currentStation.name}
              onChange={(e) => {
                const selected = stations.find(s => s.id === e.target.value || s.name === e.target.value);
                if (selected && onNavigateToStation) {
                  onNavigateToStation(selected.id!, selected.name);
                }
              }}
              className="bg-transparent text-xs font-bold text-theme-text focus:outline-none cursor-pointer pr-2 dropdown-green"
              title="Switch Station"
            >
              {stations.map(st => (
                <option key={st.id || st.name} value={st.id || st.name} className="bg-[var(--theme-sidebar-bg,#070914)] text-theme-text font-bold">
                  {st.name} ({st.code || 'ST'})
                </option>
              ))}
            </select>
          </div>

          {/* Date range filter */}
          <div className="flex items-center bg-theme-panel border border-theme-border rounded-xl p-1">
            {(['all', '7d', '30d', 'this_month'] as const).map(range => (
              <button
                key={range}
                onClick={() => setDateRange(range)}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg uppercase tracking-wider transition-all cursor-pointer ${
                  dateRange === range
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shadow-sm'
                    : 'text-theme-text-muted hover:text-theme-text'
                }`}
              >
                {range === 'all' ? 'All Time' : range === '7d' ? '7 Days' : range === '30d' ? '30 Days' : 'Month'}
              </button>
            ))}
          </div>

          <button
            onClick={handleExportPDF}
            className="px-3.5 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm hover:border-emerald-500/50"
            title="Export Report"
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Export</span>
          </button>
          <button
            onClick={handlePrintDossier}
            className="px-3.5 py-2 bg-white/[0.04] hover:bg-white/[0.08] text-theme-text border border-theme-border rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm hover:border-emerald-500/40"
            title="Print Station Dossier"
          >
            <Printer className="w-4 h-4 text-emerald-400" />
            <span className="hidden sm:inline">Print Report</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Cards Dashboard (6 Metrics) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        {/* Metric 1: Total Gross Deliveries (Negative/Invoice) */}
        <div className="glass-panel rounded-xl p-4 border border-[#4338CA]/30 bg-[#4338CA]/[0.03] shadow-[0_0_20px_rgba(67, 56, 202,0.08)]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Deliveries Value</p>
            <div className="w-8 h-8 rounded-lg bg-[#4338CA]/15 border border-[#4338CA]/30 flex items-center justify-center text-[#4338CA]">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="flex items-baseline">
              <span className="text-xs font-bold text-[#4338CA]/80 mr-1">Ksh</span>
              <h3 className="text-xl sm:text-2xl font-black font-mono text-[#4338CA] tracking-tight leading-none">
                {totalDeliveriesValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </h3>
            </div>
            <p className="text-[10px] text-theme-text-muted font-medium mt-1.5 truncate">
              Fuel Deliveries: <span className="font-bold text-[#4338CA]">Ksh {totalDeliveriesValue.toLocaleString()}</span>
            </p>
          </div>
        </div>

        {/* Metric 2: Fuel Volume Dispensed */}
        <div className="glass-panel rounded-xl p-4 border border-[#4338CA]/30 bg-[#4338CA]/[0.03] shadow-[0_0_20px_rgba(67, 56, 202,0.08)]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Total Dispensed</p>
            <div className="w-8 h-8 rounded-lg bg-[#4338CA]/15 border border-[#4338CA]/30 flex items-center justify-center text-[#4338CA]">
              <Fuel className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="flex items-baseline">
              <h3 className="text-xl sm:text-2xl font-black font-mono text-[#4338CA] tracking-tight leading-none">
                {fuelMetrics.totalLitres.toLocaleString('en-US', { maximumFractionDigits: 1 })}
              </h3>
              <span className="text-xs font-bold text-[#4338CA]/80 ml-1">L</span>
            </div>
            <p className="text-[10px] text-theme-text-muted font-medium mt-1.5 truncate">
              PMS: {fuelMetrics.superLitres.toLocaleString()}L • AGO: {fuelMetrics.dieselLitres.toLocaleString()}L
            </p>
          </div>
        </div>

        {/* Metric 3: Station Operating Expenses (Negative Outflow) */}
        <div className="glass-panel rounded-xl p-4 border border-[#4338CA]/30 bg-[#4338CA]/[0.03] shadow-[0_0_20px_rgba(67, 56, 202,0.08)]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Operating Expenses</p>
            <div className="w-8 h-8 rounded-lg bg-[#4338CA]/15 border border-[#4338CA]/30 flex items-center justify-center text-[#4338CA]">
              <ReceiptText className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="flex items-baseline">
              <span className="text-xs font-bold text-[#4338CA]/80 mr-1">Ksh</span>
              <h3 className="text-xl sm:text-2xl font-black font-mono text-[#4338CA] tracking-tight leading-none">
                {totalExpensesAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </h3>
            </div>
            <p className="text-[10px] text-theme-text-muted font-medium mt-1.5 truncate">
              {stationExpenses.length} expense vouchers logged
            </p>
          </div>
        </div>

        {/* Metric 4: Net Operating Profit (Positive) */}
        <div className="glass-panel rounded-xl p-4 border border-emerald-500/30 bg-emerald-500/[0.03] shadow-[0_0_20px_rgba(16,185,129,0.08)]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Deliveries vs Expenses</p>
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="flex items-baseline">
              <span className="text-xs font-bold text-emerald-400/80 mr-1">Ksh</span>
              <h3 className="text-xl sm:text-2xl font-black font-mono text-emerald-400 text-glow-green tracking-tight leading-none">
                {netOperatingProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-1 mt-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/15 px-1.5 py-0.5 rounded border border-emerald-500/30">
                <Percent className="w-2.5 h-2.5" /> Margin: {profitMarginPct.toFixed(1)}%
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/15 px-1.5 py-0.5 rounded border border-emerald-500/30">
                Ksh {Number(currentStation.margin || 0).toFixed(2)}/L → Ksh {(fuelMetrics.totalLitres * Number(currentStation.margin || 0)).toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Metric 5: Liquid Cash & M-Pesa (Positive Receipts) */}
        <div className="glass-panel rounded-xl p-4 border border-emerald-500/30 bg-emerald-500/[0.03] shadow-[0_0_20px_rgba(0,230,118,0.08)]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Cash & M-Pesa</p>
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="flex items-baseline">
              <span className="text-xs font-bold text-emerald-400/80 mr-1">Ksh</span>
              <h3 className="text-xl sm:text-2xl font-black font-mono text-emerald-400 tracking-tight leading-none">
                {totalLiquidCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </h3>
            </div>
            <p className="text-[10px] text-theme-text-muted font-medium mt-1.5 truncate">
              Cash: Ksh {(latestCashPosition.cashAtHand || 0).toLocaleString()} • M-Pesa: Ksh {(latestCashPosition.mpesaBalance || 0).toLocaleString()}
            </p>
          </div>
        </div>

        {/* Metric 6: Outstanding Invoices Balance */}
        <div className="glass-panel rounded-xl p-4 border border-amber-500/30 bg-amber-500/[0.03] shadow-[0_0_20px_rgba(245,158,11,0.08)]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Receivables Owed</p>
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="flex items-baseline">
              <span className="text-xs font-bold text-amber-400/80 mr-1">Ksh</span>
              <h3 className="text-xl sm:text-2xl font-black font-mono text-amber-400 tracking-tight leading-none">
                {outstandingInvoicesBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </h3>
            </div>
            <p className="text-[10px] text-theme-text-muted font-medium mt-1.5 truncate">
              {stationInvoices.filter(i => i.status !== 'PAID').length} pending invoices
            </p>
          </div>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="flex border-b border-theme-border overflow-x-auto gap-2 pb-1 scrollbar-none">
        {[
          { id: 'overview', label: 'Overview & Charts', icon: BarChart3 },
          { id: 'deliveries', label: 'Fuel Deliveries', icon: Droplets },
          { id: 'expenses', label: 'Operating Expenses', icon: ReceiptText },
          { id: 'timeline', label: 'Audit Statement Timeline', icon: Clock }
        ].map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap border ${
                isActive
                  ? 'bg-blue-500/15 text-blue-400 border-blue-500/30 shadow-[0_0_15px_rgba(59,130,246,0.15)] font-extrabold'
                  : 'border-transparent text-theme-text-muted hover:text-theme-text hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Chart Collapse/Expand Button */}
      <div className="flex border-b border-theme-border overflow-x-auto gap-2 pb-1 scrollbar-none">
        <button
          onClick={() => setChartCollapsed(prev => !prev)}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap border ${
            chartCollapsed
              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shadow-[0_0_15px_rgba(34,197,94,0.15)] font-extrabold'
              : 'border-transparent text-theme-text-muted hover:text-theme-text hover:bg-white/5'
          }`}
          title={chartCollapsed ? 'Expand Chart' : 'Collapse Chart'}
        >
          {chartCollapsed ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
          <span className="hidden sm:inline">{chartCollapsed ? 'Expand' : 'Collapse'}</span>
        </button>
      </div>

      {/* View Mode Toggle */}
      <div className="flex border-b border-theme-border overflow-x-auto gap-2 pb-1 scrollbar-none">
        {['delivery', 'consumption'].map((mode: 'delivery' | 'consumption') => {
          const isActive = viewMode === mode;
          const Label = mode === 'delivery' ? 'Fuel Delivery' : 'Truck Consumption';
          return (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap border ${
                isActive
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shadow-[0_0_15px_rgba(34,197,94,0.15)] font-extrabold'
                  : 'border-transparent text-theme-text-muted hover:text-theme-text hover:bg-white/5'
              }`}
            >
              {mode === 'delivery' ? (
                <Fuel className="w-4 h-4" />
              ) : (
                <Truck className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">{Label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW & ANALYTICAL CHARTS */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Chart 1: Revenue vs Expenses Evolution */}
            <div className="lg:col-span-2 glass-panel border border-theme-border rounded-xl p-6 shadow-sm">
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-base font-black text-theme-text tracking-tight">Station Deliveries & Expense Dynamics</h3>
                  <p className="text-xs text-theme-text-muted">Time-series comparison of incoming deliveries vs outflow expenses</p>
                </div>
                <div className="flex items-center gap-2 bg-blue-500/10 border border-blue-500/25 px-3 py-1.5 rounded-lg shadow-sm">
                  <TrendingUp className="w-4 h-4 text-blue-400" />
                  <span className="text-xs font-bold text-blue-300 uppercase tracking-wider">Performance Scale</span>
                </div>
              </div>

              <div className="h-72 w-full relative">
                {timelineTrendData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-theme-text-muted bg-white/[0.02] rounded-xl border border-dashed border-theme-border">
                    No timeline transactions recorded yet for this station
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={timelineTrendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.35}/>
                          <stop offset="95%" stopColor="#38BDF8" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="expGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.35}/>
                          <stop offset="95%" stopColor="#4F46E5" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.07)" />
                      <XAxis dataKey="dateStr" fontSize={11} stroke="#94A3B8" tickLine={false} />
                      <YAxis fontSize={11} stroke="#94A3B8" tickFormatter={(v) => `K${Math.round(v/1000)}k`} tickLine={false} />
                      <Tooltip
                        formatter={(val: any, name: any) => [`KES ${Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, name]}
                        contentStyle={{ 
                          backgroundColor: 'rgba(15, 23, 42, 0.95)', 
                          borderColor: 'rgba(56, 189, 248, 0.3)',
                          borderRadius: '12px', 
                          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5)',
                          color: '#F8FAFC',
                          fontSize: '12px',
                          fontWeight: 'bold'
                        }}
                      />
                      <Legend />
                      <Area type="monotone" dataKey="DeliveriesValue" name="Deliveries" stroke="#38BDF8" strokeWidth={2.5} fillOpacity={1} fill="url(#revGrad)" />
                      <Area type="monotone" dataKey="Expenses" stroke="#4F46E5" strokeWidth={2.5} fillOpacity={1} fill="url(#expGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Chart 2: Product Revenue Distribution Donut */}
            <div className="glass-panel border border-theme-border rounded-xl p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="mb-4">
                  <h3 className="text-base font-black text-theme-text tracking-tight">Revenue Stream Share</h3>
                  <p className="text-xs text-theme-text-muted">Proportional breakdown by fuel & LPG product types</p>
                </div>

                <div className="h-52 w-full relative">
                  {productDistributionData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-theme-text-muted bg-white/[0.02] rounded-xl border border-dashed border-theme-border">
                      No sales data logged
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={productDistributionData}
                          innerRadius={50}
                          outerRadius={80}
                          paddingAngle={4}
                          dataKey="value"
                        >
                          {productDistributionData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} stroke="rgba(15,23,42,0.8)" strokeWidth={2} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(val: any) => [`KES ${Number(val).toLocaleString()}`, 'Revenue']}
                          contentStyle={{ 
                            backgroundColor: 'rgba(15, 23, 42, 0.95)', 
                            borderColor: 'rgba(56, 189, 248, 0.3)',
                            borderRadius: '12px',
                            fontSize: '12px',
                            color: '#fff'
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="space-y-2 mt-4 pt-3 border-t border-theme-border">
                {productDistributionData.map(p => (
                  <div key={p.name} className="flex justify-between items-center text-xs font-semibold">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                      <span className="text-theme-text-muted">{p.name}</span>
                    </div>
                    <span className="font-mono font-bold text-theme-text">Ksh {p.value.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Operational Indicators & Rates Card */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Active Fuel Pricing */}
            <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-theme-text-muted uppercase tracking-wider">Station Pump Prices</span>
                <span className="text-[10px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/25 font-bold">Active Tariffs</span>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-3 bg-white/[0.02] border border-theme-border rounded-xl">
                  <span className="text-xs text-theme-text-muted block">Super (PMS)</span>
                  <span className="text-lg font-black font-mono text-sky-400">Ksh {currentRates.superRate.toFixed(2)}/L</span>
                </div>
                <div className="p-3 bg-white/[0.02] border border-theme-border rounded-xl">
                  <span className="text-xs text-theme-text-muted block">Diesel (AGO)</span>
                  <span className="text-lg font-black font-mono text-blue-400">Ksh {currentRates.dieselRate.toFixed(2)}/L</span>
                </div>
              </div>
            </div>

            {/* Volume Breakdown Summary */}
            <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-sm space-y-3">
              <span className="text-xs font-bold text-theme-text-muted uppercase tracking-wider">Dispensed Volume Mix</span>
              <div className="space-y-2 pt-1">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-theme-text-muted">Super Petrol</span>
                    <span className="font-mono font-bold text-sky-400">{fuelMetrics.superLitres.toLocaleString()} L</span>
                  </div>
                  <div className="h-1.5 bg-theme-panel rounded-full overflow-hidden border border-theme-border/60">
                    <div 
                      className="h-full bg-sky-400 rounded-full" 
                      style={{ width: `${fuelMetrics.totalLitres > 0 ? (fuelMetrics.superLitres / fuelMetrics.totalLitres) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-theme-text-muted">Diesel AGO</span>
                    <span className="font-mono font-bold text-blue-400">{fuelMetrics.dieselLitres.toLocaleString()} L</span>
                  </div>
                  <div className="h-1.5 bg-theme-panel rounded-full overflow-hidden border border-theme-border/60">
                    <div 
                      className="h-full bg-blue-500 rounded-full" 
                      style={{ width: `${fuelMetrics.totalLitres > 0 ? (fuelMetrics.dieselLitres / fuelMetrics.totalLitres) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Top Expenses Distribution */}
            <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-sm space-y-3">
              <span className="text-xs font-bold text-theme-text-muted uppercase tracking-wider">Operating Expense Categories</span>
              <div className="space-y-2 pt-1">
                {expenseByCategory.slice(0, 3).map((exp, idx) => (
                  <div key={exp.name} className="flex justify-between items-center text-xs font-semibold">
                    <span className="text-theme-text-muted">{exp.name}</span>
                    <span className="font-mono font-bold text-[#6366F1]">Ksh {exp.value.toLocaleString()}</span>
                  </div>
                ))}
                {expenseByCategory.length === 0 && (
                  <span className="text-xs text-theme-text-muted italic">No expense records logged</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FUEL PUMP OPERATIONS */}
            {activeTab === 'deliveries' && (
        <div className="space-y-4 animate-fade-in">
          <div className="glass-panel border border-theme-border rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/50 dark:bg-slate-900/50 border-b border-theme-border">
                    <th className="modern-th">Date</th>
                    
                    <th className="modern-th">Product</th>
                    <th className="modern-th text-right">Volume</th>
                    <th className="modern-th text-right">Value (KES)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-border/50">
                  {stationDeliveries.map(d => (
                    <tr key={d.id} className="modern-tr group">
                      <td className="modern-td">{format(d.date || 0, 'MMM dd, yyyy')}</td>
                      
                      <td className="modern-td">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                          {d.productType}
                        </span>
                      </td>
                      <td className="modern-td text-right font-medium text-slate-700 dark:text-slate-300">
                        {d.litres.toLocaleString()} L
                      </td>
                      <td className="modern-td text-right font-bold text-slate-700 dark:text-slate-300">
                        {d.totalAmount.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {stationDeliveries.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-theme-text-muted">
                        No deliveries recorded for this station.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
{activeTab === 'expenses' && (
        <div className="space-y-6">
          <div className="glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
            <div className="p-5 border-b border-theme-border flex justify-between items-center flex-wrap gap-3">
              <div>
                <h3 className="text-base font-black text-theme-text tracking-tight">Station Expense Vouchers</h3>
                <p className="text-xs text-theme-text-muted">Comprehensive cost breakdown: Utilities, staff, maintenance, and supplies</p>
              </div>
              <span className="font-mono text-xs font-bold px-3 py-1 bg-[#4338CA]/15 text-[#4338CA] rounded-lg border border-[#4338CA]/30">
                Total: Ksh {totalExpensesAmount.toLocaleString()}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="modern-table">
                <thead>
                  <tr className="modern-tr">
                    <th className="modern-th">Date</th>
                    <th className="modern-th">Category</th>
                    <th className="modern-th">Description</th>
                    <th className="modern-th text-right">Amount (Ksh)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-border text-sm font-medium">
                  {stationExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-6 py-12 text-center text-theme-text-muted text-sm">
                        No expense records registered for {currentStation.name}.
                      </td>
                    </tr>
                  ) : (
                    stationExpenses.map((e, idx) => (
                      <tr key={e.id || idx} className="hover:bg-white/[0.03] transition-colors">
                        <td className="modern-td font-mono text-xs text-theme-text-muted">
                          {format(new Date(e.date), 'dd-MMM-yyyy')}
                        </td>
                        <td className="modern-td">
                          <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-[#4338CA]/10 text-[#4338CA] border border-[#4338CA]/25">
                            {e.category || 'General'}
                          </span>
                        </td>
                        <td className="modern-td text-theme-text-muted max-w-[280px] truncate" title={e.description}>
                          {e.description || 'No notes provided'}
                        </td>
                        <td className="modern-td text-right font-mono font-bold text-xs text-[#6366F1]">
                          Ksh {(e.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: INVOICES & STATION CUSTOMERS */}
      {activeTab === 'timeline' && (
        <div className="space-y-6">
          <div className="glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
            <div className="p-5 border-b border-theme-border">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                  <h3 className="text-base font-black text-theme-text tracking-tight">Complete Station Activity Timeline</h3>
                  <p className="text-xs text-theme-text-muted">Chronological audit stream of every fuel dispense, LPG sale, delivery, and cost voucher</p>
                </div>

                {/* Filter pills */}
                <div className="flex flex-wrap gap-1.5 bg-theme-panel border border-theme-border p-1 rounded-xl">
                  {(['all', 'fuel', 'lpg', 'expense', 'invoice', 'delivery'] as const).map(f => (
                    <button
                      key={f}
                      onClick={() => setTimelineFilter(f)}
                      className={`px-3 py-1 text-xs font-bold rounded-lg uppercase tracking-wider transition-all cursor-pointer ${
                        timelineFilter === f
                          ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30 shadow-sm font-extrabold'
                          : 'text-theme-text-muted hover:text-theme-text'
                      }`}
                    >
                      {f === 'all' ? 'All Events' : f}
                    </button>
                  ))}
                </div>
              </div>

              {/* Search bar */}
              <div className="mt-4 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-400" />
                <input
                  type="text"
                  placeholder="Search activity description, product, reference..."
                  value={timelineSearch}
                  onChange={e => setTimelineSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white/[0.03] border border-theme-border rounded-xl text-xs sm:text-sm text-theme-text focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder:text-theme-text-muted"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="modern-table">
                <thead>
                  <tr className="modern-tr">
                    <th className="modern-th">Date & Time</th>
                    <th className="modern-th">Activity</th>
                    <th className="modern-th">Details & Notes</th>
                    <th className="modern-th text-right">Volume</th>
                    <th className="modern-th text-right">Financial Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-border text-sm font-medium">
                  {timelineEvents.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-theme-text-muted text-sm">
                        No transactions registered matching this filter query.
                      </td>
                    </tr>
                  ) : (
                    timelineEvents.map((e) => (
                      <tr key={e.id} className="hover:bg-white/[0.03] transition-colors">
                        <td className="modern-td font-mono text-xs text-theme-text-muted">
                          {format(new Date(e.date), 'dd-MMM-yyyy HH:mm')}
                        </td>
                        <td className="modern-td">
                          <div className="flex items-center gap-2">
                            <div className={`p-1.5 rounded-lg border ${
                              e.type === 'fuel' 
                                ? 'bg-sky-500/15 border-sky-500/30 text-sky-400' 
                                : e.type === 'lpg'
                                  ? 'bg-orange-500/15 border-orange-500/30 text-orange-400'
                                  : e.type === 'expense'
                                    ? 'bg-[#4338CA]/15 border-[#4338CA]/30 text-[#4338CA]'
                                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                            }`}>
                              {e.type === 'fuel' && <Fuel className="w-3.5 h-3.5" />}
                              {e.type === 'lpg' && <Flame className="w-3.5 h-3.5" />}
                              {e.type === 'expense' && <ReceiptText className="w-3.5 h-3.5" />}
                              {e.type === 'invoice' && <FileText className="w-3.5 h-3.5" />}
                              {e.type === 'delivery' && <Truck className="w-3.5 h-3.5" />}
                            </div>
                            <span className="font-bold text-xs text-theme-text">{e.title}</span>
                          </div>
                        </td>
                        <td className="modern-td text-xs text-theme-text-muted max-w-[280px] truncate" title={e.subtitle}>
                          {e.subtitle}
                        </td>
                        <td className="modern-td text-right font-mono text-xs">
                          {e.litres ? `${e.litres.toLocaleString()} L` : '—'}
                        </td>
                        <td className="modern-td text-right font-mono font-bold text-xs whitespace-nowrap">
                          <span className={e.type === 'expense' ? 'text-[#6366F1]' : 'text-emerald-400'}>
                            {e.type === 'expense' ? '-' : '+'}Ksh {e.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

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
