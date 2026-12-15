import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  useCustomers,
  useDeliveries,
  usePayments,
  useAdjustments,
  useCustomerInvoices,
  useFleetExpenses,
  createDelivery,
  createPayment,
  createAdjustment,
  updateAdjustment,
  updateCustomer,
  useCustomerStations
} from '../lib/db';
import {
  useDailyInvoices,
  updateDailyInvoice,
  useInvoicePayments,
  useProducts,
  useAdjustmentReasons,
  useStations,
  addAdjustmentReason
} from '../lib/operationsDb';
import { Customer, CustomerStation, Delivery, Payment, Adjustment, FleetExpense } from '../types';
import { shortenManualMemo, fleetMemoDescription, customerFleetMode, backfillFleetCreditMemos, isFleetFuelExpense, isNewFleetEntry } from '../lib/fleetLedger';
import { formatCurrency, parseDateToTimestamp, formatDateToInput, parseCleanNumber, formatReportDate, buildPaymentReferences } from '../lib/utils';
import { PRODUCT_NAMES, formatProductLabel, isLitreMeasuredProduct } from '../lib/productCatalog';
import { useFuelProducts } from '../lib/fuelDb';
import { useAuth } from '../lib/auth';
import { format } from 'date-fns';
import { 
  ChevronLeft, 
  ChevronDown,
  Truck, 
  DollarSign, 
  ArrowUpDown, 
  Download, 
  TrendingUp, 
  TrendingDown, 
  ShieldAlert, 
  CheckCircle, 
  HelpCircle, 
  Plus, 
  Calendar, 
  Search, 
  FileText,
  Wallet,
  X,
  Building2,
  MapPin
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  BarChart, 
  Bar,
  ComposedChart,
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  Tooltip, 
  CartesianGrid, 
  Legend,
  Brush 
} from 'recharts';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { setupPdfHeader, addPdfFooter } from '../lib/pdfTemplate';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import { QuickAddCustomerStationModal as QuickAddStationModal, QuickAddProductModal, QuickAddAdjustmentReasonModal } from '../components/QuickAddModal';
import { stationNameMatches, primaryStationFor } from '../lib/stationSeed';


// Custom tooltip for the daily fuel-rate chart: rates per product plus the
// histogram values (litres delivered, payments received) for the day.
const RateTooltipContent = ({ active, payload, label }: any) => {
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

/** Split a signed ledger value into debit (positive) and credit (negative). */
const debitCreditOf = (val: number) => ({
  debit: val > 0 ? Math.abs(val) : 0,
  credit: val < 0 ? Math.abs(val) : 0
});

type CustomerReportKind = 'debits-credits' | 'deliveries' | 'complete';
type ReportOrientation = 'portrait' | 'landscape';

type StatementSort = 'latest' | 'oldest' | 'amount-desc' | 'amount-asc';

const STATEMENT_SORT_OPTIONS: Array<{ value: StatementSort; label: string }> = [
  { value: 'latest', label: 'Latest First' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'amount-desc', label: 'Amount: High to Low' },
  { value: 'amount-asc', label: 'Amount: Low to High' }
];

interface CustomerReportRow {
  id: string;
  date: number;
  documentNo: string;
  description: string;
  product: string;
  quantity: number | null;
  rate: number | null;
  value: number;
  debit: number;
  credit: number;
  balance: number | null;
  kind: 'opening' | 'delivery' | 'payment' | 'adjustment' | 'fleet';
}

interface CustomerTimelineEvent {
  id: string;
  date: number;
  createdAt?: number;
  type: 'opening' | 'delivery' | 'payment' | 'adjustment';
  title: string;
  description: string;
  documentNo?: string;
  amount: number;
  val: number;
  litres?: number;
  product?: string;
  quantity?: number | null;
  rate?: number | null;
  margin?: number;
  createdBy: string;
  stationName?: string;
  stationId?: string;
  stationLinks?: Array<{ id: string; name: string }>;
  sortOrder: number;
  receiptImage?: string;
  receiptText?: string;
  balanceAfter: number;
}

interface CustomerReportTotals {
  deliveriesQty: number;
  deliveriesValue: number;
  margin: number;
  payments: number;
  debits: number;
  credits: number;
  fleetQty: number;
  fleetValue: number;
  closing: number;
}

const REPORT_TITLES: Record<CustomerReportKind, string> = {
  'debits-credits': 'CUSTOMER DEBITS & CREDITS',
  deliveries: 'CUSTOMER DELIVERIES & FLEET',
  complete: 'CUSTOMER STATEMENT'
};

const REPORT_FILE_PREFIX: Record<CustomerReportKind, string> = {
  'debits-credits': 'Debits_Credits',
  deliveries: 'Deliveries_Fleet',
  complete: 'Customer_Statement'
};

const reportMoney = (value: number) =>
  value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const reportQty = (value: number) =>
  value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface CustomerDashboardProps {
  customerId: string;
  onBack: () => void;
  onNavigateToStation?: (id: string, name: string) => void;
}

export default function CustomerDashboard({ customerId, onBack, onNavigateToStation }: CustomerDashboardProps) {
  const { user } = useAuth();
  const { customers } = useCustomers();
  const { deliveries } = useDeliveries();
  const { payments } = usePayments();
  const { adjustments } = useAdjustments();
  const { invoices } = useDailyInvoices();
  const { payments: invoicePaymentsList } = useInvoicePayments();
  const { invoices: customerInvoices } = useCustomerInvoices();
  const { expenses: fleetExpenses, loading: fleetLoading } = useFleetExpenses();
  const { data: products } = useProducts();
  const { data: fuelProducts } = useFuelProducts();
  const { stations: allStations } = useStations();
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState<{ headers: string[]; rows: string[][]; filename: string } | null>(null);
  const [reportMenuOpen, setReportMenuOpen] = useState(false);
  const [exportReportKind, setExportReportKind] = useState<CustomerReportKind>('complete');
  const [exportOrientation, setExportOrientation] = useState<ReportOrientation>('landscape');

  const uniqueProducts = useMemo(() => {
    return Object.values(
      (products || []).reduce((acc, p) => {
        const key = p.name.trim().toLowerCase();
        if (!acc[key]) acc[key] = p;
        return acc;
      }, {} as Record<string, any>)
    );
  }, [products]);

  // Selected state
  const [filterType, setFilterType] = useState<'all' | 'delivery' | 'payment' | 'adjustment'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [fleetSyncNotice, setFleetSyncNotice] = useState('');
  const [sortStrategy, setSortStrategy] = useState<StatementSort>('latest');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [showCharts, setShowCharts] = useState(false);
  // Chart metric switch: litres delivered vs payments received vs daily fuel rate (AGO/PMS)
  const [chartMetric, setChartMetric] = useState<'litres' | 'received' | 'rate'>('litres');
  // Index of the day currently hovered on the rate chart (for the full-date readout)
  const [hoveredRateIdx, setHoveredRateIdx] = useState<number | null>(null);

  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  // Verify balance utility
  const verifyBalance = () => {
    if (!customer) return;
    const opening = customer.openingBalance 
      ? (customer.openingBalanceType === 'advance' ? -customer.openingBalance : customer.openingBalance) 
      : 0;
    const isAdv = calculatedBalance < 0;
    const msg = `Audit Verified: ${isAdv ? '-' : ''}KES ${Math.abs(calculatedBalance).toLocaleString('en-US', { minimumFractionDigits: 2 })} (${isAdv ? 'Advance Credit' : 'Receivable Owed'} | Opening: KES ${opening.toLocaleString()} | Dispensed: +KES ${totalSalesValue.toLocaleString()} | Settled: -KES ${totalPaymentsValue.toLocaleString()})`;
    setVerificationNotice(msg);
  };

  // Quick action modals
  const [activeModal, setActiveModal] = useState<'delivery' | 'payment' | 'adjustment' | 'edit_adjustment' | null>(null);
  const [editingAdjustment, setEditingAdjustment] = useState<any>(null);
  const [modalLoading, setModalLoading] = useState(false);

  // Modal input states
  const [deliveryStationId, setDeliveryStationId] = useState('');
  // "+ Add New Station..." shortcut state for the Log Delivery modal
  const [showAddStationModal, setShowAddStationModal] = useState(false);
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [showAddReasonModal, setShowAddReasonModal] = useState(false);
  const { reasons: adjustReasonList, loading: reasonsLoading } = useAdjustmentReasons();
  const seededReasonsRef = useRef(false);

  // Seed the starter reasons once, app-side (Firestore rules only allow writes
  // from the authenticated app, so this is done from the UI layer).
  useEffect(() => {
    if (reasonsLoading || seededReasonsRef.current) return;
    seededReasonsRef.current = true;
    if (adjustReasonList.length > 0) return;
    addAdjustmentReason('Fuel Card Credit Note').catch(() => {});
    addAdjustmentReason('KDY 340A Fuel bill').catch(() => {});
  }, [reasonsLoading, adjustReasonList]);
  const [pendingStationName, setPendingStationName] = useState('');
  const [deliveryProduct, setDeliveryProduct] = useState<string>('Diesel');
  const [deliveryLitres, setDeliveryLitres] = useState('');
  const [deliveryAmount, setDeliveryAmount] = useState('');
  const [deliverySuperAmount, setDeliverySuperAmount] = useState('');
  const [deliveryDieselAmount, setDeliveryDieselAmount] = useState('');
  const [deliveryRate, setDeliveryRate] = useState('');
  const [deliverySuperRate, setDeliverySuperRate] = useState('');
  const [deliveryDieselRate, setDeliveryDieselRate] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  // Multi-station delivery wizard: one page per station, all saved as ONE delivery.
  const [deliveryPages, setDeliveryPages] = useState<Array<{
    stationId: string; stationName: string; productType: string;
    litres: number; amount: number; rate?: number;
    superLitres?: number; dieselLitres?: number; superAmount?: number; dieselAmount?: number;
    superRate?: number; dieselRate?: number;
  }>>([]);
  const [deliveryPageIndex, setDeliveryPageIndex] = useState(0);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [adjustType, setAdjustType] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustDate, setAdjustDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [adjustReason, setAdjustReason] = useState('');

  useEffect(() => {
    if (activeModal === 'delivery' && customerId && deliveryProduct) {
      if (deliveryProduct !== 'Super/Diesel Split') {
        const savedRate = localStorage.getItem(`customer_rate_${customerId}_${deliveryProduct}`);
        if (savedRate) setDeliveryRate(savedRate);
      } else {
        const savedSuper = localStorage.getItem(`customer_super_rate_${customerId}`);
        if (savedSuper) setDeliverySuperRate(savedSuper);
        
        const savedDiesel = localStorage.getItem(`customer_diesel_rate_${customerId}`);
        if (savedDiesel) setDeliveryDieselRate(savedDiesel);
      }
    }
  }, [customerId, deliveryProduct, activeModal]);

  useEffect(() => {
    if (activeModal === 'delivery' && customerId && deliveryProduct && deliveryRate) {
      if (deliveryProduct !== 'Super/Diesel Split') {
        localStorage.setItem(`customer_rate_${customerId}_${deliveryProduct}`, deliveryRate);
      }
    }
  }, [customerId, deliveryProduct, deliveryRate, activeModal]);

  useEffect(() => {
    if (activeModal === 'delivery' && customerId && deliverySuperRate) {
      localStorage.setItem(`customer_super_rate_${customerId}`, deliverySuperRate);
    }
  }, [customerId, deliverySuperRate, activeModal]);

  useEffect(() => {
    if (activeModal === 'delivery' && customerId && deliveryDieselRate) {
      localStorage.setItem(`customer_diesel_rate_${customerId}`, deliveryDieselRate);
    }
  }, [customerId, deliveryDieselRate, activeModal]);

  // Bidirectional calculations for CustomerDashboard:
  const handleProductTypeChange = (newProduct: string) => {
    setDeliveryRate('');
    setDeliverySuperRate('');
    setDeliveryDieselRate('');
    setDeliveryProduct(newProduct);
    setDeliveryLitres('');
    setDeliverySuperAmount('');
    setDeliveryDieselAmount('');
    setDeliveryAmount('');
  };

  const handleLitresChange = (newLitresStr: string) => {
    setDeliveryLitres(newLitresStr);
    const isSplit = deliveryProduct === 'Super/Diesel Split';
    if (isSplit) {
      const parts = newLitresStr.split('/');
      if (parts.length === 2) {
        const superL = (parseFloat(parts[0]) || 0) * 1000;
        const dieselL = (parseFloat(parts[1]) || 0) * 1000;
        
        let calculatedSuperAmount = deliverySuperAmount;
        let calculatedDieselAmount = deliveryDieselAmount;
        
        const sRate = parseFloat(deliverySuperRate) || 0;
        if (sRate > 0) {
          calculatedSuperAmount = String(Math.round(superL * sRate));
        } else if (parseFloat(deliverySuperAmount) > 0 && superL > 0) {
          setDeliverySuperRate((parseFloat(deliverySuperAmount) / superL).toFixed(2));
        }
        
        const dRate = parseFloat(deliveryDieselRate) || 0;
        if (dRate > 0) {
          calculatedDieselAmount = String(Math.round(dieselL * dRate));
        } else if (parseFloat(deliveryDieselAmount) > 0 && dieselL > 0) {
          setDeliveryDieselRate((parseFloat(deliveryDieselAmount) / dieselL).toFixed(2));
        }
        
        const sum = (parseFloat(calculatedSuperAmount) || 0) + (parseFloat(calculatedDieselAmount) || 0);
        setDeliverySuperAmount(calculatedSuperAmount);
        setDeliveryDieselAmount(calculatedDieselAmount);
        setDeliveryAmount(String(sum));
      }
    } else {
      const l = parseFloat(newLitresStr) || 0;
      const r = parseFloat(deliveryRate) || 0;
      if (l > 0 && r > 0) {
        setDeliveryAmount(String(Math.round(l * r)));
      } else if (l > 0 && parseFloat(deliveryAmount) > 0) {
        setDeliveryRate((parseFloat(deliveryAmount) / l).toFixed(2));
      }
    }
  };

  const handleRateChange = (newRateStr: string) => {
    setDeliveryRate(newRateStr);
    const l = parseFloat(deliveryLitres) || 0;
    const r = parseFloat(newRateStr) || 0;
    if (l > 0 && r > 0) {
      setDeliveryAmount(String(Math.round(l * r)));
    }
  };

  const handleTotalAmountChange = (newAmountStr: string) => {
    setDeliveryAmount(newAmountStr);
    const l = parseFloat(deliveryLitres) || 0;
    const amt = parseFloat(newAmountStr) || 0;
    if (l > 0 && amt > 0) {
      setDeliveryRate((amt / l).toFixed(2));
    }
  };

  const handleSuperRateChange = (newRateStr: string) => {
    setDeliverySuperRate(newRateStr);
    const parts = String(deliveryLitres).split('/');
    if (parts.length === 2) {
      const superL = (parseFloat(parts[0]) || 0) * 1000;
      const r = parseFloat(newRateStr) || 0;
      if (superL > 0 && r > 0) {
        const calculatedSuperAmount = String(Math.round(superL * r));
        setDeliverySuperAmount(calculatedSuperAmount);
        setDeliveryAmount(String((parseFloat(calculatedSuperAmount) || 0) + (parseFloat(deliveryDieselAmount) || 0)));
      }
    }
  };

  const handleDieselRateChange = (newRateStr: string) => {
    setDeliveryDieselRate(newRateStr);
    const parts = String(deliveryLitres).split('/');
    if (parts.length === 2) {
      const dieselL = (parseFloat(parts[1]) || 0) * 1000;
      const r = parseFloat(newRateStr) || 0;
      if (dieselL > 0 && r > 0) {
        const calculatedDieselAmount = String(Math.round(dieselL * r));
        setDeliveryDieselAmount(calculatedDieselAmount);
        setDeliveryAmount(String((parseFloat(deliverySuperAmount) || 0) + (parseFloat(calculatedDieselAmount) || 0)));
      }
    }
  };

  const handleSuperAmountChange = (newAmountStr: string) => {
    setDeliverySuperAmount(newAmountStr);
    const parts = String(deliveryLitres).split('/');
    if (parts.length === 2) {
      const superL = (parseFloat(parts[0]) || 0) * 1000;
      const amt = parseFloat(newAmountStr) || 0;
      if (superL > 0 && amt > 0) {
        setDeliverySuperRate((amt / superL).toFixed(2));
      }
    }
    setDeliveryAmount(String((parseFloat(newAmountStr) || 0) + (parseFloat(deliveryDieselAmount) || 0)));
  };

  const handleDieselAmountChange = (newAmountStr: string) => {
    setDeliveryDieselAmount(newAmountStr);
    const parts = String(deliveryLitres).split('/');
    if (parts.length === 2) {
      const dieselL = (parseFloat(parts[1]) || 0) * 1000;
      const amt = parseFloat(newAmountStr) || 0;
      if (dieselL > 0 && amt > 0) {
        setDeliveryDieselRate((amt / dieselL).toFixed(2));
      }
    }
    setDeliveryAmount(String((parseFloat(deliverySuperAmount) || 0) + (parseFloat(newAmountStr) || 0)));
  };

  // Retrieve current customer
  const customer = useMemo(() => {
    return customers.find(c => c.id === customerId);
  }, [customers, customerId]);

  // Aggregate Customer Data
  const customerDeliveries = useMemo(() => {
    return deliveries.filter(d => d.customerId === customerId);
  }, [deliveries, customerId]);

  const customerPayments = useMemo(() => {
    return payments.filter(p => p.customerId === customerId);
  }, [payments, customerId]);

  const customerAdjustments = useMemo(() => {
    return adjustments.filter(a => a.customerId === customerId);
  }, [adjustments, customerId]);

  // Filling stations of this customer (each with its own profit margin)
  const { stations: allCustomerStations } = useCustomerStations();
  const customerStations = useMemo(
    () => allCustomerStations.filter(s => s.customerId === customerId),
    [allCustomerStations, customerId]
  );

  // Invoice number for every delivery (the report's document number).
  const invoiceNumberByDelivery = useMemo(() => {
    const map = new Map<string, string>();
    (customerInvoices || []).forEach(inv => {
      if (inv.deliveryId && inv.invoiceNumber) map.set(inv.deliveryId, String(inv.invoiceNumber));
    });
    return map;
  }, [customerInvoices]);

  // Deterministic receipt references for historical payments; newly recorded
  // payments also store this reference when they are created.
  const paymentReferenceById = useMemo(
    () => buildPaymentReferences(customerPayments),
    [customerPayments]
  );

  // Credit memo / debit memo numbers, numbered per type in date order.
  const memoNumberByAdjustment = useMemo(() => {
    const ordered = [...customerAdjustments].sort(
      (a, b) =>
        (a.date || 0) - (b.date || 0) ||
        (a.createdAt || 0) - (b.createdAt || 0) ||
        String(a.id).localeCompare(String(b.id))
    );
    const counts = { credit: 0, debit: 0 };
    const map = new Map<string, string>();
    ordered.forEach(a => {
      if (a.type === 'credit') {
        counts.credit += 1;
        map.set(a.id, `CM-${String(counts.credit).padStart(4, '0')}`);
      } else {
        counts.debit += 1;
        map.set(a.id, `DM-${String(counts.debit).padStart(4, '0')}`);
      }
    });
    return map;
  }, [customerAdjustments]);

  // Fleet fuelling recorded at any of this customer's stations. Fleet spend is
  // an internal cost and never changes the customer's account balance.
  const customerFleetExpenses = useMemo(() => {
    const stationNames = customerStations.map(s => s.name).filter(Boolean);
    return (fleetExpenses || []).filter(f =>
      f.customerId === customerId ||
      stationNames.some(name => stationNameMatches(f.station, name))
    );
  }, [fleetExpenses, customerStations, customerId]);

  // A fleet credit memo carries the truck's product and litres, which the
  // statement shows in the Product / Quantity / Rate columns. Index the *whole*
  // fleet ledger: a memo's sourceId/adjustmentId points at its expense even
  // when that expense's station label did not match this customer's stations.
  const fleetExpenseByAdjustment = useMemo(() => {
    const map = new Map<string, FleetExpense>();
    (fleetExpenses || []).forEach(expense => {
      if (expense.adjustmentId) map.set(expense.adjustmentId, expense);
      if (expense.id) map.set(`src:${expense.id}`, expense);
    });
    return map;
  }, [fleetExpenses]);

  // Delivery litres exist under two storage conventions (current: split halves
  // ×1000; older records: raw litres) — detect per record by plausible-rate reading.
  const plausibleLitres = (stored: number, amount: number, preferThousand: boolean): number => {
    if (!(stored > 0)) return 0;
    const asThousand = amount / (stored / 1000);
    const asRaw = amount / stored;
    const ok = (r: number) => r >= 10 && r <= 10000;
    if (ok(asThousand)) return stored / 1000;
    if (ok(asRaw)) return stored;
    return preferThousand ? stored / 1000 : stored;
  };
  /** Total litres of a delivery; split records store their halves ×1000. */
  const deliveryLitresOf = (delivery: Delivery): number => {
    if (delivery.productType === 'Super/Diesel Split') {
      return (
        plausibleLitres(Number(delivery.superLitres) || 0, Number(delivery.superAmount) || 0, true) +
        plausibleLitres(Number(delivery.dieselLitres) || 0, Number(delivery.dieselAmount) || 0, true)
      );
    }
    return Number(delivery.litres) || 0;
  };

  /**
   * Product, litres and rate consumed by the truck for a fleet memo.
   *
   * The linked fleet expense is authoritative. Historical manual truck memos
   * (created before auto-posting) carry no link, so they are matched to a
   * same-day, same-amount fuelling expense for the same registration — first
   * within this customer, then across the whole fleet ledger. When the matching
   * expense has no litres stored (older entries), the litres are back-calculated
   * from the truck's own average fuel rate; the memo wording alone still labels
   * the product AGO.
   */
  const fleetConsumption = useMemo(() => {
    const allFleet = fleetExpenses || [];
    const sameDay = (a?: number, b?: number) => {
      if (!a || !b) return false;
      const d1 = new Date(a);
      const d2 = new Date(b);
      return (
        d1.getFullYear() === d2.getFullYear() &&
        d1.getMonth() === d2.getMonth() &&
        d1.getDate() === d2.getDate()
      );
    };
    const normalizeReg = (value?: string) => (value || '').replace(/\s+/g, '').toUpperCase();
    const isFuelExpense = (expense: FleetExpense) => isFleetFuelExpense(expense);
    const litresOf = (expense: FleetExpense): number => {
      const stored = Number(expense.litres);
      if (Number.isFinite(stored) && stored > 0) return stored;
      const rate = Number(expense.rate);
      const amount = Number(expense.amount);
      if (Number.isFinite(rate) && rate > 0 && Number.isFinite(amount) && amount > 0) {
        return amount / rate;
      }
      return 0;
    };
    const latestExpenseWithRate = (filter: (expense: FleetExpense) => boolean): number => {
      const matches = allFleet.filter(
        expense => isFuelExpense(expense) && Number(expense.rate) > 0 && filter(expense)
      );
      if (!matches.length) return 0;
      // Most recent fill wins: prices move over time.
      return Number([...matches].sort((a, b) => (b.date || 0) - (a.date || 0))[0].rate);
    };
    /** Average KES/L the truck has actually paid for AGO. */
    const averageRateForTruck = (registration?: string): number => {
      const key = normalizeReg(registration);
      if (!key) return 0;
      let litres = 0;
      let amount = 0;
      const rates: number[] = [];
      allFleet.forEach(expense => {
        if (!isFuelExpense(expense)) return;
        if (normalizeReg(expense.carRegistration) !== key) return;
        const expenseLitres = litresOf(expense);
        const expenseAmount = Number(expense.amount) || 0;
        if (expenseLitres > 0 && expenseAmount > 0) {
          litres += expenseLitres;
          amount += expenseAmount;
        }
        const storedRate = Number(expense.rate);
        if (Number.isFinite(storedRate) && storedRate > 0) rates.push(storedRate);
      });
      if (litres > 0) return amount / litres;
      // Older fills may only have a rate stored (no litres): use its average.
      return rates.length ? rates.reduce((sum, value) => sum + value, 0) / rates.length : 0;
    };
    /** Fleet-wide AGO average, used when the truck has no usable history. */
    const fleetAgoRate = (): number => {
      let litres = 0;
      let amount = 0;
      const rates: number[] = [];
      allFleet.forEach(expense => {
        if (!isFuelExpense(expense)) return;
        const expenseLitres = litresOf(expense);
        const expenseAmount = Number(expense.amount) || 0;
        if (expenseLitres > 0 && expenseAmount > 0) {
          litres += expenseLitres;
          amount += expenseAmount;
        }
        const storedRate = Number(expense.rate);
        if (Number.isFinite(storedRate) && storedRate > 0) rates.push(storedRate);
      });
      if (litres > 0) return amount / litres;
      return rates.length ? rates.reduce((sum, value) => sum + value, 0) / rates.length : 0;
    };
    /** Weighted AGO selling rate from this customer's own deliveries. */
    const customerAgoRate = (): number => {
      let litres = 0;
      let amount = 0;
      customerDeliveries.forEach(delivery => {
        const product = (delivery.productType || '').toLowerCase();
        if (product.includes('split')) {
          // Split litres are stored ×1000 in current records, raw in older ones.
          litres += plausibleLitres(
            Number(delivery.dieselLitres) || 0,
            Number(delivery.dieselAmount) || 0,
            true
          );
          amount += Number(delivery.dieselAmount) || 0;
        } else if (product.includes('diesel') || product.includes('ago')) {
          litres += Number(delivery.litres) || 0;
          amount += Number(delivery.totalAmount) || 0;
        }
      });
      return litres > 0 ? amount / litres : 0;
    };
    /** AGO selling price maintained in the fuel product catalogue. */
    const productSellingRate = (): number => {
      const candidates = (fuelProducts || []).filter(product => {
        const name = `${product.name || ''} ${product.category || ''}`.toLowerCase();
        return (
          (name.includes('diesel') || name.includes('ago')) &&
          Number(product.sellingPrice) > 0
        );
      });
      if (!candidates.length) return 0;
      const stationNames = customerStations
        .map(station => (station.name || '').toLowerCase().trim())
        .filter(Boolean);
      const atCustomerStation = candidates.filter(product => {
        const station = (product.stationName || '').toLowerCase().trim();
        return !!station && stationNames.some(name => name.includes(station) || station.includes(name));
      });
      const pool = atCustomerStation.length ? atCustomerStation : candidates;
      return pool.reduce((sum, product) => sum + Number(product.sellingPrice), 0) / pool.length;
    };
    const estimateRate = (registration?: string): number =>
      averageRateForTruck(registration) ||
      latestExpenseWithRate(
        expense => !registration || normalizeReg(expense.carRegistration) === normalizeReg(registration)
      ) ||
      fleetAgoRate() ||
      latestExpenseWithRate(() => true) ||
      customerAgoRate() ||
      productSellingRate();

    const resolve = (
      description: string,
      amount: number,
      date: number | undefined,
      linked?: FleetExpense
    ): { product: string; quantity: number | null; rate: number | null } => {
      const text = (description || '').toLowerCase();
      const fuelWords = /fuel|fuelling|fueling|diesel|ago/.test(text);
      const nonFuelWords = /insurance|loan|salary|maintenance|repair|service/.test(text);
      const isFuelMemo = fuelWords && !nonFuelWords;
      const truckMatch = description.match(/\b([A-Z]{3}\s?\d{3}[A-Z])\b/i);
      const memoReg = truckMatch ? truckMatch[1] : '';
      const memoAmount = Number(amount) || 0;

      const sameAmount = (expense: FleetExpense) =>
        isFuelExpense(expense) && Math.abs((Number(expense.amount) || 0) - memoAmount) <= 0.5;

      // Only a fuel expense can explain truck fuel. A memo linked to a loan,
      // insurance or other expense is not fuelling and shows no product/litres.
      let expense = linked && isFuelMemo && isFuelExpense(linked) ? linked : undefined;
      if (!expense && isFuelMemo) {
        // 1. Truck + amount + same day (the usual case).
        const exact = allFleet.filter(
          candidate =>
            sameAmount(candidate) &&
            sameDay(candidate.date, date) &&
            (!memoReg || normalizeReg(candidate.carRegistration) === normalizeReg(memoReg))
        );
        // 2. Amount + same day when the truck was not captured.
        const dayOnly = exact.length
          ? []
          : allFleet.filter(candidate => sameAmount(candidate) && sameDay(candidate.date, date));
        // 3. Same truck + amount on another day (hand-entered memo dates drift).
        const truckAnyDay = exact.length || dayOnly.length || !memoReg
          ? []
          : allFleet.filter(
              candidate =>
                sameAmount(candidate) &&
                normalizeReg(candidate.carRegistration) === normalizeReg(memoReg)
            );
        // 4. Amount alone, closest to the memo date.
        const amountOnly =
          exact.length || dayOnly.length || truckAnyDay.length
            ? []
            : allFleet.filter(sameAmount);
        const candidates = exact.length
          ? exact
          : dayOnly.length
            ? dayOnly
            : truckAnyDay.length
              ? truckAnyDay
              : amountOnly;
        if (candidates.length) {
          expense = [...candidates].sort((a, b) => (a.date || 0) - (b.date || 0))[0];
        }
      }

      if (!expense) {
        // No expense record: estimate litres from the truck's own rate, then the
        // fleet-wide AGO rate, then this customer's selling rate.
        const rate = estimateRate(memoReg);
        const pms = /pms|super|petrol/.test(text);
        const ago = /diesel|ago/.test(text);
        return {
          product: isFuelMemo ? (pms ? (ago ? 'PMS & AGO' : 'PMS') : 'AGO') : '—',
          quantity: isFuelMemo && rate > 0 && memoAmount > 0 ? memoAmount / rate : null,
          rate: isFuelMemo && rate > 0 ? rate : null
        };
      }

      let quantity = litresOf(expense);
      let rate = Number(expense.rate) > 0 ? Number(expense.rate) : 0;
      if (quantity <= 0) {
        const fallbackRate = rate > 0
          ? rate
          : estimateRate(expense.carRegistration || memoReg);
        const value = Number(expense.amount) || memoAmount;
        if (fallbackRate > 0 && value > 0) {
          quantity = value / fallbackRate;
          rate = fallbackRate;
        }
      }
      if (rate <= 0 && quantity > 0) {
        rate = (Number(expense.amount) || memoAmount) / quantity;
      }

      return {
        product: formatProductLabel(expense.product || 'Diesel'),
        quantity: quantity > 0 ? quantity : null,
        rate: rate > 0 ? rate : null
      };
    };

    return {
      /** Resolve product / litres / rate for a fleet credit memo. */
      forMemo: (memo: Adjustment) => {
        const linked =
          fleetExpenseByAdjustment.get(memo.id) ||
          (memo.sourceId ? fleetExpenseByAdjustment.get(`src:${memo.sourceId}`) : undefined);
        // Historic memos stay plain credit memos: they must not be enriched
        // with product/litres/rate fetched from fleet fuelling, so the ledger
        // reads exactly as it did before auto-crediting. Only entries logged
        // from the auto-credit cutover onward show the truck's consumption.
        const historical = memo.historical === true || !linked || !isNewFleetEntry(linked);
        if (historical) {
          return { product: '—', quantity: null, rate: null };
        }
        return resolve(memo.description || '', Number(memo.amount) || 0, memo.date, linked);
      },
      /** Resolve product / litres / rate for a raw fleet expense row. */
      forExpense: (expense: FleetExpense) =>
        resolve(
          fleetMemoDescription(expense),
          Number(expense.amount) || 0,
          expense.date,
          expense
        )
    };
  }, [fleetExpenses, fleetExpenseByAdjustment, customerDeliveries, customerStations, fuelProducts]);

  // Profit (margin) date-range filter for the green profit card
  const [profitStartDate, setProfitStartDate] = useState('');
  const [profitEndDate, setProfitEndDate] = useState('');

  // The station a delivery belongs to, resolved by id first, then by name, then
  // the only station (legacy untagged records).
  const stationForDelivery = (d: Delivery): CustomerStation | undefined => {
    const byId = customerStations.find(s => s.id === d.stationId);
    if (byId) return byId;
    const byName = customerStations.find(s => stationNameMatches(s.name, d.stationName));
    if (byName) return byName;
    return customerStations.length === 1 ? customerStations[0] : undefined;
  };

  // Profit margin that applies to a delivery: its station's margin, or for older untagged
  // deliveries the single station's margin, or the customer-level margin as final fallback
  const marginForDelivery = (d: Delivery): number => {
    const st = stationForDelivery(d);
    if (st) return st.profitMargin || 0;
    return customer?.profitMargin ?? 0;
  };

  // When the Log Delivery modal opens, pre-select the customer's own station
  // (Gel-Bungoma, Gel-Kapenguria, …) rather than whichever record Firestore
  // happens to return first. Off Court is never the default unless it is the
  // customer's only station.
  useEffect(() => {
    if (activeModal === 'delivery' && customerStations.length > 0) {
      const preferred = primaryStationFor(customerStations, customer?.name);
      setDeliveryStationId(prev =>
        prev && customerStations.some(s => s.id === prev) ? prev : (preferred?.id || customerStations[0].id)
      );
    }
  }, [activeModal, customerStations, customer?.name]);

  // Shortcut: after creating a new station from the dropdown, auto-select it once it appears
  useEffect(() => {
    if (!pendingStationName) return;
    const match = customerStations.find(
      s => (s.name || '').trim().toLowerCase() === pendingStationName.trim().toLowerCase()
    );
    if (match) {
      setDeliveryStationId(match.id);
      setPendingStationName('');
    }
  }, [pendingStationName, customerStations]);

  // Unified unified transaction log
  const textMatches = (text: string, search: string) => {
    return text.toLowerCase().includes(search.toLowerCase());
  };

  /** Customer opening balance signed for the ledger (advance = credit). */
  const customerOpeningBalance = useMemo(
    () =>
      customer?.openingBalance
        ? (customer.openingBalanceType === 'advance' ? -customer.openingBalance : customer.openingBalance)
        : 0,
    [customer]
  );

  const calculatedBalance = useMemo(() => {
    if (!customer) return 0;
    let balance = customer.openingBalance 
      ? (customer.openingBalanceType === 'advance' ? -customer.openingBalance : customer.openingBalance) 
      : 0;
    
    // Add all deliveries
    customerDeliveries.forEach(d => { balance += (d.totalAmount || 0); });
    
    // Subtract all payments
    customerPayments.forEach(p => { balance -= (p.amount || 0); });
    
    // Adjust for adjustments
    customerAdjustments.forEach(a => {
        balance += (a.type === 'debit' ? (a.amount || 0) : -(a.amount || 0));
    });

    return balance;
  }, [customer, customerDeliveries, customerPayments, customerAdjustments]);

  const timelineEvents = useMemo(() => {
    const rawTransactions: Array<Omit<CustomerTimelineEvent, 'balanceAfter'>> = [
      ...customerDeliveries.map(d => {
        // Resolve the station(s) for the STATION column. Multi-station
        // deliveries use their entry breakdown; single deliveries use their
        // stored station, with a single-station customer absorbing untagged
        // legacy records.
        const entryStations = (d.stationEntries || [])
          .map(se => {
            const st = customerStations.find(s => s.id === se.stationId)
              || customerStations.find(s => stationNameMatches(s.name, se.stationName))
              // A single-station customer absorbs untagged legacy entries. With
              // several stations, never guess by list position: that is how
              // deliveries ended up displayed under Off Court.
              || (customerStations.length === 1 ? customerStations[0] : undefined);
            if (st) return { id: st.id, name: st.name };
            if (se.stationName) return { id: se.stationId || '', name: se.stationName };
            return null;
          })
          .filter((x): x is { id: string; name: string } => !!x);

        const baseDesc = d.stationEntries && d.stationEntries.length > 1
          ? `Delivered ${d.litres.toLocaleString()}L across ${d.stationEntries.length} stations: ` + d.stationEntries.map((se, idx) => `${entryStations[idx]?.name || 'Station'} ${se.litres.toLocaleString()}L`).join(', ')
          : d.productType === 'Super/Diesel Split' ? `Delivered ${(d.superLitres || 0)/1000}/${(d.dieselLitres || 0)/1000} K L (PMS & AGO)` : !isLitreMeasuredProduct(d.productType) ? `Delivered ${formatProductLabel(d.productType)}` : `Delivered ${d.litres.toLocaleString()}L of ${formatProductLabel(d.productType)}`;
        const deliveryMargin = (d.litres || 0) * marginForDelivery(d);

        let stationName = entryStations.map(s => s.name).join(', ');
        let stationId = entryStations[0]?.id || '';
        if (!stationName) {
          const ownStation = customerStations.find(s => s.id === d.stationId)
            || customerStations.find(s => stationNameMatches(s.name, d.stationName));
          const fallback = ownStation || (customerStations.length === 1 ? customerStations[0] : undefined);
          stationName = fallback?.name || d.stationName || '';
          stationId = d.stationId || fallback?.id || '';
        }
        return {
          id: `del-${d.id}`,
          date: d.date,
          createdAt: d.createdAt,
          type: 'delivery' as const,
          title: 'Fuel Delivery',
          description: deliveryMargin > 0 ? `${baseDesc} · Margin Ksh ${Math.round(deliveryMargin).toLocaleString()}` : baseDesc,
          documentNo: invoiceNumberByDelivery.get(d.id) ? `INV-${invoiceNumberByDelivery.get(d.id)}` : '—',
          amount: d.totalAmount, 
          val: d.totalAmount,
          litres: d.litres || 0,
          product: formatProductLabel(d.productType),
          quantity: d.litres || 0,
          rate: d.litres ? (d.totalAmount || 0) / d.litres : null,
          margin: deliveryMargin,
          createdBy: d.createdBy || 'System',
          stationName,
          stationId,
          stationLinks: entryStations,
          sortOrder: 1
        };
      }),
      ...customerPayments.map(p => ({ 
        id: `pay-${p.id}`, 
        date: p.date, 
        createdAt: p.createdAt,
        type: 'payment' as const, 
        title: 'Payment Received',
        description: 'Payment processed successfully',
        documentNo: paymentReferenceById.get(p.id) || '—',
        amount: p.amount, 
        val: -p.amount,
        createdBy: p.createdBy || 'System',
        sortOrder: 2,
        receiptImage: p.receiptImage,
        receiptText: p.receiptText
      })),
      ...customerAdjustments.map(a => {
        const fleet = fleetConsumption.forMemo(a);
        return {
          id: `adj-${a.id}`, 
          date: a.date, 
          createdAt: a.createdAt,
          type: 'adjustment' as const, 
          title: a.type === 'credit' ? 'Credit Memo' : 'Debit Memo',
          description: shortenManualMemo(a.description, a.type, a.sourceType),
          documentNo: memoNumberByAdjustment.get(a.id) || '—',
          amount: a.amount, 
          val: a.type === 'debit' ? a.amount : -a.amount,
          product: fleet.product,
          quantity: fleet.quantity,
          rate: fleet.rate,
          createdBy: a.createdBy || 'System',
          sortOrder: 3
        };
      })
    ];

    // Chronologically rearrange by calendar date, same-day transaction types (debits/deliveries first), then entry creation timestamp
    rawTransactions.sort((a, b) => {
      // 1. Primary: Compare calendar date (YYYY-MM-DD key)
      const dA = new Date(a.date);
      const dB = new Date(b.date);
      const keyA = dA.getFullYear() * 10000 + (dA.getMonth() + 1) * 100 + dA.getDate();
      const keyB = dB.getFullYear() * 10000 + (dB.getMonth() + 1) * 100 + dB.getDate();
      if (keyA !== keyB) return keyA - keyB;

      // 2. Secondary: Debits/deliveries first, then payments/credits, then adjustments
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;

      // 3. Tertiary: Creation timestamp ascending (FIFO: first entered first)
      const cA = a.createdAt || a.date;
      const cB = b.createdAt || b.date;
      return cA - cB;
    });

    const openingBalanceVal = customerOpeningBalance;

    let runningBalance = openingBalanceVal;

    const eventsWithBalance = rawTransactions.map(t => {
      runningBalance = Math.round((runningBalance + t.val) * 100) / 100;
      return { ...t, balanceAfter: runningBalance };
    });

    // If customer has an opening balance, include it at the start of the account statement
    const allEvents = customer && customer.openingBalance ? [
      {
        id: `opening-${customer.id}`,
        date: customer.createdAt ? Math.min(customer.createdAt, rawTransactions[0]?.date ? rawTransactions[0].date - 86400000 : customer.createdAt) : (rawTransactions[0]?.date ? rawTransactions[0].date - 86400000 : Date.now() - 30 * 86400000),
        createdAt: customer.createdAt || 0,
        type: 'opening' as const,
        title: 'Opening Balance',
        description: customer.openingBalanceType === 'advance' ? 'Opening Balance (Advance/Prepayment)' : 'Opening Balance (Brought Forward / Arrears)',
        amount: customer.openingBalance,
        val: openingBalanceVal,
        balanceAfter: openingBalanceVal,
        createdBy: customer.updatedBy || 'System',
        sortOrder: 0
      },
      ...eventsWithBalance
    ] : eventsWithBalance;

    const filtered = allEvents.filter(e => {
      if (filterType !== 'all') {
        if (e.type === 'opening') return true;
        if (e.type !== filterType) return false;
      }
      
      if (searchTerm.trim() !== '') {
        const matchTitle = textMatches(e.title, searchTerm);
        const matchDesc = textMatches(e.description, searchTerm);
        const matchUser = textMatches(e.createdBy, searchTerm);
        if (!matchTitle && !matchDesc && !matchUser) return false;
      }

      if (startDate) {
        const startMs = parseDateToTimestamp(startDate) - 43200000;
        if (e.date < startMs) return false;
      }

      if (endDate) {
        const endMs = parseDateToTimestamp(endDate) + 43200000;
        if (e.date > endMs) return false;
      }

      return true;
    });

    if (sortStrategy === 'oldest') return filtered;
    if (sortStrategy === 'latest') return [...filtered].reverse();
    const dir = sortStrategy === 'amount-desc' ? -1 : 1;
    return [...filtered].sort(
      (a, b) => dir * (Math.abs(a.val) - Math.abs(b.val)) || b.date - a.date
    );
  }, [customerDeliveries, customerPayments, customerAdjustments, customerStations, filterType, searchTerm, startDate, endDate, customer, sortStrategy, invoiceNumberByDelivery, paymentReferenceById, memoNumberByAdjustment, fleetConsumption]);

  // Filtered statement totals: everything below is recalculated from the rows
  // currently visible (type, search and date filters included).
  const statementTotals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    let deliveriesValue = 0;
    let deliveriesLitres = 0;
    let deliveryMargin = 0;
    let deliveryCount = 0;
    let paymentsValue = 0;
    let paymentCount = 0;

    timelineEvents.forEach(e => {
      // The opening balance is a carried-forward position, not a movement, so
      // it never contributes to the debit/credit movements shown in the totals.
      if (e.type !== 'opening') {
        const { debit: d, credit: c } = debitCreditOf(e.val);
        debit += d;
        credit += c;
      }

      if (e.type === 'delivery') {
        deliveriesValue += e.amount || 0;
        deliveriesLitres += e.litres || 0;
        deliveryMargin += e.margin || 0;
        deliveryCount += 1;
      } else if (e.type === 'payment') {
        paymentsValue += e.amount || 0;
        paymentCount += 1;
      }
    });

    // Closing balance is the actual balance after the last visible transaction
    // in date order (not after the last row when sorted by amount).
    const chronological = [...timelineEvents].sort(
      (a, b) => a.date - b.date || (a.createdAt || 0) - (b.createdAt || 0)
    );
    const closing = chronological.length
      ? chronological[chronological.length - 1].balanceAfter
      : customerOpeningBalance;

    return {
      debit,
      credit,
      net: debit - credit,
      deliveriesValue,
      deliveriesLitres,
      deliveryMargin,
      deliveryCount,
      paymentsValue,
      paymentCount,
      closing
    };
  }, [timelineEvents, customerOpeningBalance]);

  // Automated background synchronization so stored customer.balance matches calculated balance
  useEffect(() => {
    if (!customer) return;
    const trueBal = Math.round(calculatedBalance * 100) / 100;
    const storedBal = Math.round((customer.balance || 0) * 100) / 100;
    if (storedBal !== trueBal) {
      updateCustomer(customer.id, { balance: trueBal }, undefined, user?.email || 'System');
    }
  }, [customer, calculatedBalance, user]);

  // Compute stats for charts and display
  const totalFuelLitres = useMemo(() => {
    return customerDeliveries.reduce((sum, d) => sum + d.litres, 0);
  }, [customerDeliveries]);

  // Month-by-month trend data: fuel litres delivered AND payments received (shared month axis)
  const monthlyTrendData = useMemo(() => {
    const byMonth = new Map<string, { label: string; Litres: number; Received: number; sortKey: string }>();
    const ensureMonth = (dateMs: number) => {
      const dt = new Date(dateMs);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      let entry = byMonth.get(key);
      if (!entry) {
        entry = {
          label: `${dt.toLocaleString('en-GB', { month: 'short' })} ${String(dt.getFullYear()).slice(-2)}`,
          Litres: 0,
          Received: 0,
          sortKey: key
        };
        byMonth.set(key, entry);
      }
      return entry;
    };
    for (const d of customerDeliveries) {
      if (!d.date) continue;
      ensureMonth(d.date).Litres += d.litres || 0;
    }
    for (const p of customerPayments) {
      if (!p.date) continue;
      ensureMonth(p.date).Received += p.amount || 0;
    }
    return Array.from(byMonth.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }, [customerDeliveries, customerPayments]);

  // Daily fuel rate KPI: delivery debit (KES) ÷ litres delivered that day, per product.
  // AGO = Diesel, PMS = Super/Petrol. Split deliveries feed both lines from their own halves.
  const dailyRateData = useMemo(() => {
    interface DayPoint { key: string; label: string; sortKey: string; agoAmount: number; agoLitres: number; pmsAmount: number; pmsLitres: number; }
    const byDay = new Map<string, DayPoint>();
    for (const d of customerDeliveries) {
      if (!d.date || !(d.litres > 0) && !(d.superLitres || d.dieselLitres)) continue;
      const pt = String(d.productType || '');
      const isNonLiquid = !isLitreMeasuredProduct(pt);
      if (isNonLiquid) continue;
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
      } else if (pt.toLowerCase().includes('diesel')) {
        entry.agoLitres += plausibleLitres(d.litres || 0, d.totalAmount || 0, false);
        entry.agoAmount += d.totalAmount || 0;
      } else if (pt.toLowerCase().includes('super')) {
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
  }, [customerDeliveries]);

  // Two-band layout for the daily rate chart on a single hidden display axis
  // (domain [0, 300] → bottom edge to top edge):
  //   • top band    — AGO/PMS rate lines (their own axis is scaled to only use it)
  //   • bottom band — green litres-delivered bars, one per delivery day.
  // Days without a delivery are absent from the axis entirely (empty).
  const rateHistogramData = useMemo(() => {
    const maxLitres = Math.max(0, ...dailyRateData.map(r => r.litres || 0));
    return dailyRateData.map(r => ({
      ...r,
      litresNorm: maxLitres > 0 ? (r.litres / maxLitres) * 100 : 0
    }));
  }, [dailyRateData]);

  // Rate axis domain: stretches the AGO/PMS lines into the top band only, so
  // they never overlap the histogram bands at the bottom of the grid.
  const rateAxisDomain = useMemo(() => {
    const rates = dailyRateData.flatMap(r => [r.AGO, r.PMS]).filter((v): v is number => v != null);
    if (rates.length === 0) return ['auto', 'auto'] as [number | string, number | string];
    const min = Math.min(...rates);
    const max = Math.max(...rates);
    const span = max - min || Math.abs(max) * 0.5 || 100;
    return [min - 1.5 * span, max] as [number, number];
  }, [dailyRateData]);

  const totalSalesValue = useMemo(() => {
    return customerDeliveries.reduce((sum, d) => sum + d.totalAmount, 0);
  }, [customerDeliveries]);

  const totalPaymentsValue = useMemo(() => {
    return customerPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
  }, [customerPayments]);

  // Gel-Kapenguria / Gel-Bungoma settle fleet fuelling against delivery profit
  // instead of a customer credit memo, so their fuel cost reduces the margin.
  const fleetsMergeWithDeliveries = !!customer && customerFleetMode(customer) === 'deliveries';
  const fleetFuelCost = (startMs: number | null, endMs: number | null) =>
    fleetsMergeWithDeliveries
      ? customerFleetExpenses.reduce((sum, expense) => {
          if (!isFleetFuelExpense(expense)) return sum;
          const date = expense.date || 0;
          if (startMs != null && date < startMs) return sum;
          if (endMs != null && date > endMs) return sum;
          return sum + (Number(expense.amount) || 0);
        }, 0)
      : 0;

  // Profit generated from this customer's deliveries within the selected period
  // (litres × station margin), less truck fuelling where it merges with deliveries.
  const profitInRange = useMemo(() => {
    const startMs = profitStartDate ? parseDateToTimestamp(profitStartDate) - 43200000 : null;
    const endMs = profitEndDate ? parseDateToTimestamp(profitEndDate) + 43200000 : null;
    const margin = customerDeliveries.reduce((sum, d) => {
      if (startMs != null && (d.date || 0) < startMs) return sum;
      if (endMs != null && (d.date || 0) > endMs) return sum;
      return sum + deliveryLitresOf(d) * marginForDelivery(d);
    }, 0);
    return margin - fleetFuelCost(startMs, endMs);
  }, [customerDeliveries, customerStations, customer, profitStartDate, profitEndDate, fleetsMergeWithDeliveries, customerFleetExpenses]);

  // Profit margin applied retroactively: every recorded delivery (dated back) earns litres × margin
  const totalMarginValue = useMemo(() => {
    if (!customer) return 0;
    const margin = customerStations.length > 0
      ? customerDeliveries.reduce((sum, d) => sum + deliveryLitresOf(d) * marginForDelivery(d), 0)
      : (customer.profitMargin || 0) > 0
        ? customerDeliveries.reduce((sum, d) => sum + deliveryLitresOf(d) * (customer.profitMargin || 0), 0)
        : 0;
    return margin - fleetFuelCost(null, null);
  }, [customer, customerDeliveries, customerStations, fleetsMergeWithDeliveries, customerFleetExpenses]);

  // Keep the statement in step with fleet fuelling without ever rewriting the
  // historic ledger. Existing credit memos are left untouched; only fuelling
  // logged from the auto-credit cutover onward is posted automatically, with
  // the truck, product, litres, rate and amount.
  const fleetSyncKeys = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!customer || fleetLoading || !user) return;
    if (customerFleetMode(customer) !== 'ledger') return;
    // Versioned key: bump when the crediting rules change so a browser that
    // already ran an older sync once still reconciles.
    const key = `v5|${customer.id}`;
    const storageKey = `fleet_memo_sync_${key}`;
    if (fleetSyncKeys.current.has(key) || sessionStorage.getItem(storageKey)) return;
    fleetSyncKeys.current.add(key);
    let cancelled = false;
    backfillFleetCreditMemos(user.email || 'System', undefined, undefined, {
      customerId: customer.id
    })
      .then(result => {
        if (cancelled) return;
        sessionStorage.setItem(storageKey, '1');
        if (result.posted || result.adopted) {
          setFleetSyncNotice(
            `Fleet fuelling synced: ${result.posted} new credit memo${result.posted === 1 ? '' : 's'} posted. Existing memos were left unchanged.`
          );
        }
      })
      .catch(error => console.warn('Fleet memo sync failed', error));
    return () => {
      cancelled = true;
    };
  }, [customer, fleetLoading, user]);

  // Deliveries and fleet fuelling side by side, used by the merge-mode page
  // and its PDF. Delivery profit is litres × station margin; fleet fuelling is
  // subtracted from that profit to show the net position.
  const deliveriesFleetPage = useMemo(() => {
    const startMs = startDate ? parseDateToTimestamp(startDate) - 43200000 : -Infinity;
    const endMs = endDate ? parseDateToTimestamp(endDate) + 43200000 : Infinity;
    const inRange = (ts?: number) => {
      const value = ts || 0;
      return value >= startMs && value <= endMs;
    };

    const deliveryRows = customerDeliveries
      .filter(d => inRange(d.date))
      .flatMap(d => {
        const invoiceNo = invoiceNumberByDelivery.get(d.id);
        const documentNo = invoiceNo ? `INV-${invoiceNo}` : '—';
        // A multi-station delivery is split per entry so each station's own
        // margin is applied to the litres actually delivered there.
        const entries = (d.stationEntries || []).filter(
          entry => (entry.litres || 0) > 0 || (entry.amount || 0) > 0
        );
        if (entries.length > 1) {
          return entries.map((entry, index) => {
            const station =
              customerStations.find(s => s.id === entry.stationId) ||
              customerStations.find(s => stationNameMatches(s.name, entry.stationName));
            const litres = Number(entry.litres) || 0;
            const amount = Number(entry.amount) || 0;
            const margin = station ? station.profitMargin || 0 : (customer?.profitMargin ?? 0);
            return {
              id: `${d.id}-${index}`,
              date: d.date || 0,
              documentNo,
              station: station?.name || entry.stationName || d.stationName || '',
              product: formatProductLabel(entry.productType || d.productType),
              litres,
              rate: litres > 0 ? amount / litres : null,
              amount,
              margin,
              profit: litres * margin
            };
          });
        }
        const litres = deliveryLitresOf(d);
        const amount = Number(d.totalAmount) || 0;
        const margin = marginForDelivery(d);
        return [{
          id: d.id,
          date: d.date || 0,
          documentNo,
          station: stationForDelivery(d)?.name || d.stationName || '',
          product: formatProductLabel(d.productType),
          litres,
          rate: litres > 0 ? amount / litres : null,
          amount,
          margin,
          profit: litres * margin
        }];
      })
      .sort((a, b) => a.date - b.date);

    const stationProfits = Array.from(
      deliveryRows.reduce((map, row) => {
        const key = row.station || 'Unassigned';
        const current = map.get(key) || { station: key, litres: 0, amount: 0, profit: 0 };
        current.litres += row.litres;
        current.amount += row.amount;
        current.profit += row.profit;
        map.set(key, current);
        return map;
      }, new Map<string, { station: string; litres: number; amount: number; profit: number }>())
    )
      .map(([, value]) => value)
      .sort((a, b) => a.station.localeCompare(b.station));

    const fleetRows = customerFleetExpenses
      .filter(f => inRange(f.date) && isFleetFuelExpense(f))
      .map(f => {
        const consumption = fleetConsumption.forExpense(f);
        return {
          id: f.id,
          date: f.date || 0,
          documentNo: f.adjustmentId ? (memoNumberByAdjustment.get(f.adjustmentId) || '—') : '—',
          truck: f.carRegistration || '—',
          station: f.station || '',
          product: consumption.product,
          quantity: consumption.quantity || 0,
          rate: consumption.rate,
          amount: Number(f.amount) || 0
        };
      })
      .sort((a, b) => a.date - b.date);

    const deliveryLitres = deliveryRows.reduce((sum, row) => sum + row.litres, 0);
    const deliveryAmount = deliveryRows.reduce((sum, row) => sum + row.amount, 0);
    const deliveryProfit = deliveryRows.reduce((sum, row) => sum + row.profit, 0);
    const fleetLitres = fleetRows.reduce((sum, row) => sum + row.quantity, 0);
    const fleetCost = fleetRows.reduce((sum, row) => sum + row.amount, 0);

    return {
      deliveryRows,
      stationProfits,
      fleetRows,
      deliveryLitres,
      deliveryAmount,
      deliveryProfit,
      fleetLitres,
      fleetCost,
      netProfit: deliveryProfit - fleetCost
    };
  }, [
    customerDeliveries,
    customerFleetExpenses,
    startDate,
    endDate,
    invoiceNumberByDelivery,
    memoNumberByAdjustment,
    fleetConsumption,
    customerStations,
    customer
  ]);

  const remainingCredit = useMemo(() => {
    if (!customer) return 0;
    const limit = customer.creditLimit || 0;
    const bal = calculatedBalance || 0;
    return Math.max(0, limit - bal);
  }, [customer, calculatedBalance]);

  // Chart data generation (Last 15 chronological transactions or chronological trends)
  const chartData = useMemo(() => {
    // Generate running balance history in chronological FIFO order
    const chronologicalEvents = [
      ...customerDeliveries.map(d => ({ date: d.date, createdAt: d.createdAt, sortOrder: 1, type: 'delivery', val: d.totalAmount })),
      ...customerPayments.map(p => ({ date: p.date, createdAt: p.createdAt, sortOrder: 2, type: 'payment', val: -(p.amount || 0) })),
      ...customerAdjustments.map(a => ({ date: a.date, createdAt: a.createdAt, sortOrder: 3, type: 'adjustment', val: a.type === 'debit' ? a.amount : -a.amount }))
    ].sort((a, b) => {
      if (a.date !== b.date) return a.date - b.date;
      if (a.createdAt && b.createdAt && a.createdAt !== b.createdAt) {
        return a.createdAt - b.createdAt;
      }
      return a.sortOrder - b.sortOrder;
    });

    let runningBalance = customer?.openingBalance 
      ? (customer.openingBalanceType === 'advance' ? -customer.openingBalance : customer.openingBalance) 
      : 0;

    const data = chronologicalEvents.map((ev) => {
      runningBalance += ev.val;
      return {
        name: format(ev.date, 'MMM dd'),
        Timestamp: ev.date,
        'Running Balance': runningBalance,
        'Transaction Value': Math.abs(ev.val),
        type: ev.type,
      };
    });

    return data.slice(-12); // Limit to last 12 history points for readability
  }, [customerDeliveries, customerPayments, customerAdjustments, customer]);

  /**
   * Build every customer report from one chronological pass. The three reports
   * differ only in which row kinds they show, so sharing the drafts and the
   * running balance keeps their totals consistent and avoids sorting the same
   * records three times. Memoised: this only recomputes when the records or the
   * selected period change, not on every render or export click.
   */
  const customerReports = useMemo<
    Record<CustomerReportKind, { rows: CustomerReportRow[]; totals: CustomerReportTotals }>
  >(() => {
    const startMs = startDate ? parseDateToTimestamp(startDate) - 43200000 : -Infinity;
    const endMs = endDate ? parseDateToTimestamp(endDate) + 43200000 : Infinity;
    const inRange = (ts: number) => ts >= startMs && ts <= endMs;

    const openingBase = customer?.openingBalance
      ? (customer.openingBalanceType === 'advance' ? -customer.openingBalance : customer.openingBalance)
      : 0;

    // With a start date selected, the opening row is the balance brought
    // forward into the period so the closing balance still reconciles.
    let opening = openingBase;
    if (startMs !== -Infinity) {
      opening += customerDeliveries
        .filter(d => (d.date || 0) < startMs)
        .reduce((sum, d) => sum + (d.totalAmount || 0), 0);
      opening -= customerPayments
        .filter(p => (p.date || 0) < startMs)
        .reduce((sum, p) => sum + (p.amount || 0), 0);
      opening += customerAdjustments
        .filter(a => (a.date || 0) < startMs)
        .reduce((sum, a) => sum + (a.type === 'debit' ? (a.amount || 0) : -(a.amount || 0)), 0);
    }
    opening = Math.round(opening * 100) / 100;

    type Draft = Omit<CustomerReportRow, 'balance' | 'rate'> & { createdAt: number; sortOrder: number };
    const drafts: Draft[] = [];

    customerDeliveries.forEach(d => {
      if (!inRange(d.date || 0)) return;
      const amount = d.totalAmount || 0;
      const invoiceNo = invoiceNumberByDelivery.get(d.id);
      drafts.push({
        id: `delivery-${d.id}`,
        date: d.date || 0,
        createdAt: d.createdAt || 0,
        sortOrder: 1,
        documentNo: invoiceNo ? `INV-${invoiceNo}` : '—',
        description: 'Invoice',
        product: formatProductLabel(d.productType),
        quantity: d.litres || 0,
        value: amount,
        debit: amount,
        credit: 0,
        kind: 'delivery'
      });
    });

    customerPayments.forEach(p => {
      if (!inRange(p.date || 0)) return;
      const amount = p.amount || 0;
      drafts.push({
        id: `payment-${p.id}`,
        date: p.date || 0,
        createdAt: p.createdAt || 0,
        sortOrder: 4,
        documentNo: paymentReferenceById.get(p.id) || '—',
        description: 'Receipt',
        product: '—',
        quantity: null,
        value: -amount,
        debit: 0,
        credit: amount,
        kind: 'payment'
      });
    });

    customerAdjustments.forEach(a => {
      if (!inRange(a.date || 0)) return;
      const amount = a.amount || 0;
      const isDebit = a.type === 'debit';
      const reason = (a.description || '').trim();
      const memoLabel = isDebit ? 'Debit Memo' : 'Credit Memo';
      const fleet = fleetConsumption.forMemo(a);
      drafts.push({
        id: `adjustment-${a.id}`,
        date: a.date || 0,
        createdAt: a.createdAt || 0,
        sortOrder: isDebit ? 3 : 4,
        documentNo: memoNumberByAdjustment.get(a.id) || '—',
        // Fleet memos keep the requested "KDY 340A - fuelling" wording. Manual
        // memos are shortened to "From - name" / "To - name".
        description: shortenManualMemo(reason, a.type, a.sourceType) || memoLabel,
        product: fleet.product,
        quantity: fleet.quantity,
        value: isDebit ? amount : -amount,
        debit: isDebit ? amount : 0,
        credit: isDebit ? 0 : amount,
        kind: 'adjustment'
      });
    });

    customerFleetExpenses.forEach(f => {
      if (!inRange(f.date || 0)) return;
      // Loans, insurance, salaries and repairs are not fuelling: they never
      // count towards truck fuel litres/cost or the fleet fuelling table.
      if (!isFleetFuelExpense(f)) return;
      // Older fleet entries may have no litres recorded; resolve them from the
      // expense rate or the truck's own average so the row still shows a quantity.
      const fleetRow = fleetConsumption.forExpense(f);
      drafts.push({
        id: `fleet-${f.id}`,
        date: f.date || 0,
        createdAt: 0,
        sortOrder: 2,
        documentNo: f.adjustmentId ? (memoNumberByAdjustment.get(f.adjustmentId) || '—') : '—',
        description: fleetMemoDescription(f),
        // Older fleet entries have no product recorded; they are diesel
        // fuelling, matching the Fleet page default.
        product: fleetRow.product,
        quantity: fleetRow.quantity || 0,
        value: f.amount || 0,
        debit: 0,
        credit: 0,
        kind: 'fleet'
      });
    });

    drafts.sort(
      (a, b) =>
        a.date - b.date ||
        a.sortOrder - b.sortOrder ||
        a.createdAt - b.createdAt ||
        a.id.localeCompare(b.id)
    );

    const toRow = (draft: Draft, balance: number | null): CustomerReportRow => ({
      id: draft.id,
      date: draft.date,
      documentNo: draft.documentNo,
      description: draft.description,
      product: draft.product,
      quantity: draft.quantity,
      rate:
        draft.quantity != null && draft.quantity > 0 && Math.abs(draft.value) > 0
          ? Math.abs(draft.value) / draft.quantity
          : null,
      value: draft.value,
      debit: draft.debit,
      credit: draft.credit,
      balance,
      kind: draft.kind
    });

    const openingDate = startMs !== -Infinity
      ? startMs
      : (customer?.createdAt || (drafts[0]?.date ? drafts[0].date - 86400000 : Date.now()));
    const openingRow: CustomerReportRow | null = Math.abs(opening) > 0.005
      ? {
          id: 'opening',
          date: openingDate,
          documentNo: '—',
          description: 'Opening Balance',
          product: '—',
          quantity: null,
          rate: null,
          value: opening,
          debit: opening > 0 ? opening : 0,          credit: opening < 0 ? Math.abs(opening) : 0,
          balance: opening,
          kind: 'opening'
        }
      : null;

    // Running balances are always calculated over the whole chronological
    // ledger so the closing balance reconciles. Filters and sorting are applied
    // afterwards, only affecting which rows (and totals) are shown.
    let running = opening;
    const ledger: CustomerReportRow[] = openingRow ? [openingRow] : [];
    drafts.forEach(draft => {
      // Fleet fuelling is internal to the station and never changes the
      // customer's account balance, but it still belongs in the complete report.
      if (draft.kind !== 'fleet') {
        running = Math.round((running + draft.value) * 100) / 100;
      }
      ledger.push(toRow(draft, running));
    });

    // Same type/search filters as the on-screen statement. The opening row is
    // kept for type filters (it is the brought-forward position), but it can be
    // excluded by a search term.
    const matchesFilters = (row: CustomerReportRow): boolean => {
      if (row.kind !== 'opening' && filterType !== 'all') {
        if (filterType === 'delivery' && row.kind !== 'delivery') return false;
        if (filterType === 'payment' && row.kind !== 'payment') return false;
        if (filterType === 'adjustment' && row.kind !== 'adjustment') return false;
      }
      if (searchTerm.trim() !== '') {
        const q = searchTerm.toLowerCase();
        const haystack = `${row.description} ${row.product} ${row.documentNo}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    };

    const applySort = (rows: CustomerReportRow[]): CustomerReportRow[] => {
      if (sortStrategy === 'oldest') return rows;
      if (sortStrategy === 'latest') return [...rows].reverse();
      const dir = sortStrategy === 'amount-desc' ? -1 : 1;
      return [...rows].sort(
        (a, b) => dir * (Math.abs(a.value) - Math.abs(b.value)) || b.date - a.date
      );
    };

    const completeFiltered = ledger.filter(matchesFilters);
    const accountFiltered = completeFiltered.filter(r => r.kind !== 'fleet');
    const deliveryFiltered = completeFiltered.filter(r => r.kind === 'delivery' || r.kind === 'fleet');

    const completeRows = applySort(accountFiltered);
    const accountRows = applySort(accountFiltered);
    const deliveryRows = applySort(deliveryFiltered);

    // Totals follow the rows currently visible after filters + search.
    const visibleDeliveryIds = new Set(
      completeFiltered.filter(r => r.kind === 'delivery').map(r => r.id)
    );
    const visibleDeliveries = customerDeliveries.filter(d => visibleDeliveryIds.has(`delivery-${d.id}`));
    const visibleFleetRows = completeFiltered.filter(r => r.kind === 'fleet');
    const visiblePaymentRows = completeFiltered.filter(r => r.kind === 'payment');

    const deliveriesQty = visibleDeliveries.reduce((sum, d) => sum + (d.litres || 0), 0);
    const deliveriesValue = visibleDeliveries.reduce((sum, d) => sum + (d.totalAmount || 0), 0);
    const companyTotals = {
      deliveriesQty,
      deliveriesValue,
      margin: visibleDeliveries.reduce((sum, d) => sum + (d.litres || 0) * marginForDelivery(d), 0),
      fleetQty: visibleFleetRows.reduce((sum, r) => sum + (r.quantity || 0), 0),
      fleetValue: visibleFleetRows.reduce((sum, r) => sum + (r.value || 0), 0),
      // Closing balance after the last visible movement in date order.
      closing: completeFiltered.length
        ? (completeFiltered[completeFiltered.length - 1].balance ?? Math.round(opening * 100) / 100)
        : Math.round(opening * 100) / 100
    };

    // The opening row is a carried-forward position, not a movement: exclude it
    // from the debit/credit movement totals so they reconcile with visible rows.
    const sumMovements = (rows: CustomerReportRow[]) =>
      rows.reduce(
        (acc, r) => {
          if (r.kind === 'opening') return acc;
          return { debits: acc.debits + r.debit, credits: acc.credits + r.credit };
        },
        { debits: 0, credits: 0 }
      );

    const accountMovements = sumMovements(accountRows);
    const paymentTotal = visiblePaymentRows.reduce((sum, r) => sum + Math.abs(r.value), 0);

    return {
      'debits-credits': {
        rows: accountRows,
        totals: {
          ...companyTotals,
          payments: paymentTotal,
          debits: accountMovements.debits,
          credits: accountMovements.credits
        }
      },
      deliveries: {
        rows: deliveryRows,
        totals: {
          ...companyTotals,
          payments: 0,
          debits: deliveriesValue,
          credits: 0
        }
      },
      complete: {
        rows: completeRows,
        totals: {
          ...companyTotals,
          payments: paymentTotal,
          debits: accountMovements.debits,
          credits: accountMovements.credits
        }
      }
    };
  }, [
    customer,
    customerDeliveries,
    customerPayments,
    customerAdjustments,
    customerFleetExpenses,
    fleetConsumption,
    customerStations,
    invoiceNumberByDelivery,
    paymentReferenceById,
    memoNumberByAdjustment,
    startDate,
    endDate,
    filterType,
    searchTerm,
    sortStrategy
  ]);

  // PDF export for any of the three customer reports.
  const handleExportStatement = async (
    kind: CustomerReportKind = 'complete',
    orientation: ReportOrientation = 'landscape'
  ) => {
    if (!customer) return;
    try {
      const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
      const report = customerReports[kind];
      const totals = report.totals;
      const periodLabel = startDate || endDate
        ? `Period: ${startDate ? formatReportDate(parseDateToTimestamp(startDate)) : 'Start'} - ${endDate ? formatReportDate(parseDateToTimestamp(endDate)) : 'Today'}`
        : 'Period: All Records';

      const rightBoxLines =
        kind === 'deliveries'
          ? [
              { label: 'Delivered :', value: `${reportQty(totals.deliveriesQty)} L` },
              { label: 'Value :', value: `KES ${reportMoney(totals.deliveriesValue)}` },
              { label: 'Truck Fuel :', value: `${reportQty(totals.fleetQty)} L` },
              { label: 'Truck Cost :', value: `KES ${reportMoney(totals.fleetValue)}` }
            ]
          : kind === 'debits-credits'
            ? [
                { label: 'Debits :', value: `KES ${reportMoney(totals.debits)}` },
                { label: 'Credits :', value: `KES ${reportMoney(totals.credits)}` },
                { label: 'Closing Bal :', value: `KES ${reportMoney(totals.closing)}` }
              ]
            : [
                { label: 'Delivered :', value: `${reportQty(totals.deliveriesQty)} L` },
                { label: 'Value :', value: `KES ${reportMoney(totals.deliveriesValue)}` },
                { label: 'Truck Fuel :', value: `${reportQty(totals.fleetQty)} L` },
                { label: 'Truck Cost :', value: `KES ${reportMoney(totals.fleetValue)}` },
                { label: 'Payments :', value: `KES ${reportMoney(totals.payments)}` },
                { label: 'Closing Bal :', value: `KES ${reportMoney(totals.closing)}` }
              ];

      const currentY = await setupPdfHeader({
        doc,
        title: REPORT_TITLES[kind],
        leftBoxLines: [
          'Loruk Energy Limited',
          'T/A Sales & Distributor',
          'P.O BOX 342',
          `Customer: ${customer.name}`,
          `Customer ID: ${customer.customerId}`,
          periodLabel
        ],
        rightBoxLines
      });

      const showBalance = kind !== 'deliveries';
      const headers = ['Date', 'Document No', 'Description', 'Product', 'Quantity (L)', 'Rate (KES/L)', 'Amount (KES)'];
      if (showBalance) headers.push('Closing Balance (KES)');

      const body = report.rows.map(r => {
        const cells = [
          formatReportDate(r.date),
          r.documentNo,
          r.description,
          r.product,
          r.quantity != null ? reportQty(r.quantity) : '',
          r.rate != null ? reportQty(r.rate) : '',
          r.value !== 0 ? `${r.value < 0 ? '-' : ''}${reportMoney(Math.abs(r.value))}` : ''
        ];
        if (showBalance) {
          cells.push(r.balance != null ? `${r.balance < 0 ? '-' : ''}${reportMoney(Math.abs(r.balance))}` : '');
        }
        return cells;
      });

      const totalQty = report.rows.reduce((sum, r) => sum + (r.quantity || 0), 0);
      const accountNet = report.rows
        .filter(r => r.kind === 'delivery' || r.kind === 'payment' || r.kind === 'adjustment')
        .reduce((sum, r) => sum + r.value, 0);
      const signedMoney = (v: number) => `${v < 0 ? '-' : ''}${reportMoney(Math.abs(v))}`;
      const foot = showBalance
        ? [['Totals', '', '', '', reportQty(totalQty), '', signedMoney(accountNet), signedMoney(totals.closing)]]
        : [['Totals', '', '', '', reportQty(totalQty), '', reportMoney(report.rows.reduce((sum, r) => sum + r.value, 0))]];

      // Orientation-aware widths keep every header above its own column, and
      // give the date column enough room that "Nov 30, 2026" stays on one line.
      const contentWidth = doc.internal.pageSize.getWidth() - 28;
      const columnFractions = showBalance
        ? (orientation === 'landscape'
            ? [0.11, 0.12, 0.24, 0.10, 0.09, 0.09, 0.12, 0.13]
            : [0.13, 0.12, 0.21, 0.10, 0.09, 0.09, 0.13, 0.13])
        : (orientation === 'landscape'
            ? [0.12, 0.13, 0.29, 0.12, 0.10, 0.10, 0.14]
            : [0.14, 0.13, 0.26, 0.12, 0.10, 0.10, 0.15]);
      const columnStyles: Record<number, { cellWidth: number; halign: 'left' | 'right'; fontStyle?: 'bold' }> = {};
      columnFractions.forEach((fraction, index) => {
        columnStyles[index] = {
          cellWidth: contentWidth * fraction,
          halign: index >= 4 ? 'right' : 'left'
        };
      });

      autoTable(doc, {
        head: [headers],
        body,
        foot,
        startY: currentY,
        theme: 'grid',
        showFoot: 'lastPage',
        headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
        bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200] },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.1, lineColor: [200, 200, 200] },
        styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak' },
        columnStyles,
        didParseCell: function(data) {
          if (data.section !== 'body') return;
          const row = report.rows[data.row.index];
          if (!row) return;

          // Slightly muted movement colours, close to the closing-balance tone.
          if (data.column.index === 6 && row.value < 0) {
            data.cell.styles.textColor = [70, 135, 110]; // credit / receipt
          } else if (data.column.index === 6 && row.value > 0) {
            data.cell.styles.textColor = [105, 100, 165]; // debit / invoice
          }
          if (showBalance && data.column.index === 7 && row.balance != null) {
            if (row.balance > 0) data.cell.styles.textColor = [79, 70, 229];
            else if (row.balance < 0) data.cell.styles.textColor = [5, 150, 105];
          }
        }
      });

      // @ts-ignore
      addPdfFooter(doc, (doc as any).lastAutoTable.finalY + 10);

      doc.save(`${REPORT_FILE_PREFIX[kind]}_${customer.customerId}_${format(new Date(), 'yyyyMMdd')}.pdf`);
    } catch (err) {
      console.error(err);
      alert('Could not download report: ' + err);
    }
  };

  // PDF for customers whose fleet fuelling is merged with deliveries: the
  // delivery profit table, the fleet fuelling table, and the net profit.
  const handleExportProfitFleetPdf = async () => {
    if (!customer) return;
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const page = deliveriesFleetPage;
      const periodLabel =
        startDate || endDate
          ? `Period: ${startDate ? formatReportDate(parseDateToTimestamp(startDate)) : 'Start'} - ${endDate ? formatReportDate(parseDateToTimestamp(endDate)) : 'Today'}`
          : 'Period: All Records';

      const currentY = await setupPdfHeader({
        doc,
        title: 'DELIVERIES, FLEET & PROFIT',
        leftBoxLines: [
          'Loruk Energy Limited',
          'T/A Sales & Distributor',
          'P.O BOX 342',
          `Customer: ${customer.name}`,
          `Customer ID: ${customer.customerId}`,
          periodLabel
        ],
        rightBoxLines: [
          { label: 'Delivered :', value: `${reportQty(page.deliveryLitres)} L` },
          { label: 'Value :', value: `KES ${reportMoney(page.deliveryAmount)}` },
          { label: 'Profit :', value: `KES ${reportMoney(page.deliveryProfit)}` },
          { label: 'Truck Fuel :', value: `${reportQty(page.fleetLitres)} L` },
          { label: 'Truck Cost :', value: `KES ${reportMoney(page.fleetCost)}` },
          { label: 'Net Profit :', value: `KES ${reportMoney(page.netProfit)}` }
        ]
      });

      const headStyles = {
        fillColor: [245, 245, 245] as [number, number, number],
        textColor: [0, 0, 0] as [number, number, number],
        fontStyle: 'normal' as const,
        lineWidth: 0.1,
        lineColor: [200, 200, 200] as [number, number, number]
      };
      const bodyStyles = {
        textColor: [0, 0, 0] as [number, number, number],
        lineWidth: 0.1,
        lineColor: [200, 200, 200] as [number, number, number]
      };
      const footStyles = {
        fillColor: [245, 245, 245] as [number, number, number],
        textColor: [0, 0, 0] as [number, number, number],
        fontStyle: 'bold' as const,
        lineWidth: 0.1,
        lineColor: [200, 200, 200] as [number, number, number]
      };

      autoTable(doc, {
        head: [['Date', 'Document No', 'Station', 'Product', 'Litres', 'Rate (KES/L)', 'Amount (KES)', 'Margin (KES/L)', 'Profit (KES)']],
        body: page.deliveryRows.map(row => [
          formatReportDate(row.date),
          row.documentNo,
          row.station || '',
          row.product,
          reportQty(row.litres),
          row.rate != null ? reportQty(row.rate) : '',
          reportMoney(row.amount),
          reportMoney(row.margin),
          reportMoney(row.profit)
        ]),
        foot: [['Deliveries total', '', '', '', reportQty(page.deliveryLitres), '', reportMoney(page.deliveryAmount), '', reportMoney(page.deliveryProfit)]],
        startY: currentY,
        theme: 'grid',
        showFoot: 'lastPage',
        headStyles,
        bodyStyles,
        footStyles,
        styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak' },
        columnStyles: {
          0: { cellWidth: 25 },
          1: { cellWidth: 23 },
          2: { cellWidth: 30 },
          3: { cellWidth: 27 },
          4: { cellWidth: 20, halign: 'right' },
          5: { cellWidth: 24, halign: 'right' },
          6: { cellWidth: 28, halign: 'right' },
          7: { cellWidth: 26, halign: 'right' },
          8: { cellWidth: 28, halign: 'right' }
        }
      });

      // @ts-ignore
      const fleetStartY = (doc as any).lastAutoTable.finalY + 7;

      autoTable(doc, {
        head: [['Date', 'Document No', 'Truck', 'Station', 'Product', 'Qty (L)', 'Rate (KES/L)', 'Amount (KES)']],
        body: page.fleetRows.map(row => [
          formatReportDate(row.date),
          row.documentNo,
          row.truck,
          row.station,
          row.product,
          reportQty(row.quantity),
          row.rate != null ? reportQty(row.rate) : '',
          reportMoney(row.amount)
        ]),
        foot: [['Fleet fuelling total', '', '', '', '', reportQty(page.fleetLitres), '', reportMoney(page.fleetCost)]],
        startY: fleetStartY,
        theme: 'grid',
        showFoot: 'lastPage',
        headStyles,
        bodyStyles,
        footStyles,
        styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak' },
        columnStyles: {
          0: { cellWidth: 27 },
          1: { cellWidth: 25 },
          2: { cellWidth: 30 },
          3: { cellWidth: 34 },
          4: { cellWidth: 25 },
          5: { cellWidth: 22, halign: 'right' },
          6: { cellWidth: 25, halign: 'right' },
          7: { cellWidth: 30, halign: 'right' }
        }
      });

      // @ts-ignore
      const stationStartY = (doc as any).lastAutoTable.finalY + 7;

      autoTable(doc, {
        head: [['Station', 'Litres delivered', 'Value (KES)', 'Profit payable to truck (KES)']],
        body: page.stationProfits.map(row => [
          row.station,
          reportQty(row.litres),
          reportMoney(row.amount),
          reportMoney(row.profit)
        ]),
        foot: [['Total profit payable', reportQty(page.deliveryLitres), reportMoney(page.deliveryAmount), reportMoney(page.deliveryProfit)]],
        startY: stationStartY,
        theme: 'grid',
        showFoot: 'lastPage',
        headStyles,
        bodyStyles,
        footStyles,
        styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak' },
        columnStyles: {
          0: { cellWidth: 80 },
          1: { cellWidth: 45, halign: 'right' },
          2: { cellWidth: 45, halign: 'right' },
          3: { cellWidth: 60, halign: 'right' }
        }
      });

      // @ts-ignore
      const netY = (doc as any).lastAutoTable.finalY + 9;
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(
        `Net profit after fleet fuelling: KES ${reportMoney(page.netProfit)}`,
        14,
        netY
      );

      addPdfFooter(doc, netY + 8);
      doc.save(`Deliveries_Fleet_Profit_${customer.customerId}_${format(new Date(), 'yyyyMMdd')}.pdf`);
    } catch (err) {
      console.error(err);
      alert('Could not download report: ' + err);
    }
  };

  const openExportDialog = (kind: CustomerReportKind) => {
    if (!customer) return;
    const report = customerReports[kind];
    const showBalance = kind !== 'deliveries';
    const headers = ['Date', 'Document No', 'Description', 'Product', 'Quantity (L)', 'Rate (KES/L)', 'Amount (KES)'];
    if (showBalance) headers.push('Closing Balance (KES)');

    const rows = report.rows.map(r => {
      const cells = [
        formatReportDate(r.date),
        r.documentNo,
        r.description,
        r.product,
        r.quantity != null ? reportQty(r.quantity) : '',
        r.rate != null ? reportQty(r.rate) : '',
        r.value !== 0 ? r.value.toFixed(2) : ''
      ];
      if (showBalance) cells.push(r.balance != null ? r.balance.toFixed(2) : '');
      return cells;
    });

    setExportReportKind(kind);
    setExportOrientation(kind === 'deliveries' ? 'portrait' : 'landscape');
    setExportData({
      headers,
      rows,
      filename: `${REPORT_FILE_PREFIX[kind]}_${customer.customerId}_${format(new Date(), 'yyyy-MM-dd')}`
    });
    setReportMenuOpen(false);
    setExportDialogOpen(true);
  };

  const handleExport = async (fmt: 'pdf' | 'xls' | 'csv', orientation?: ReportOrientation) => {
    if (fmt === 'pdf') {
      await handleExportStatement(exportReportKind, orientation || exportOrientation);
      return;
    }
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
      return;
    }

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

  // Submit handers for quick operations
  // Build one station entry from the current form values (shared by next/prev/save).
  const buildDeliveryEntryFromForm = () => {
    const isNonLiquid = !isLitreMeasuredProduct(deliveryProduct);
    const isSplit = deliveryProduct === 'Super/Diesel Split';
    if (!isSplit && ((!isNonLiquid && !deliveryLitres) || !deliveryAmount)) return null;
    if (isSplit && (!deliveryLitres || !deliverySuperAmount || !deliveryDieselAmount)) return null;

    const selectedStation =
      customerStations.find(s => s.id === deliveryStationId) ||
      (customerStations.length === 1 ? customerStations[0] : undefined);
    if (customerStations.length > 0 && !selectedStation) {
      // Every page of a multi-station delivery must be tied to a station.
      return null;
    }
    let litres = isNonLiquid ? 0 : (parseFloat(deliveryLitres) || 0);
    let amt = parseFloat(deliveryAmount) || 0;
    const entry: {
      stationId: string; stationName: string; productType: string;
      litres: number; amount: number; rate?: number;
      superLitres?: number; dieselLitres?: number; superAmount?: number; dieselAmount?: number;
      superRate?: number; dieselRate?: number;
    } = {
      stationId: selectedStation?.id || '',
      stationName: selectedStation?.name || '',
      productType: deliveryProduct,
      litres,
      amount: amt
    };
    // Only attach rate fields when they parse — never write `undefined` into
    // nested entries (Firestore rejects undefined deep inside documents)
    const rateNum = parseFloat(deliveryRate);
    if (Number.isFinite(rateNum) && rateNum > 0) entry.rate = rateNum;
    if (isSplit) {
      const parts = String(deliveryLitres).split('/');
      const superL = parts.length === 2 ? (parseFloat(parts[0]) || 0) * 1000 : 0;
      const dieselL = parts.length === 2 ? (parseFloat(parts[1]) || 0) * 1000 : 0;
      entry.litres = superL + dieselL;
      entry.superLitres = superL;
      entry.dieselLitres = dieselL;
      entry.superAmount = parseFloat(deliverySuperAmount) || 0;
      entry.dieselAmount = parseFloat(deliveryDieselAmount) || 0;
      const sRate = parseFloat(deliverySuperRate);
      if (Number.isFinite(sRate) && sRate > 0) entry.superRate = sRate;
      const dRate = parseFloat(deliveryDieselRate);
      if (Number.isFinite(dRate) && dRate > 0) entry.dieselRate = dRate;
      entry.amount = entry.superAmount + entry.dieselAmount;
    }
    return entry;
  };

  const resetDeliveryFormFields = () => {
    setDeliveryStationId('');
    setDeliveryLitres('');
    setDeliveryAmount('');
    setDeliverySuperAmount('');
    setDeliveryDieselAmount('');
    setDeliveryRate('');
    setDeliverySuperRate('');
    setDeliveryDieselRate('');
    // Rates are sticky: a fresh page (modal open / Next Station) starts with
    // the customer's saved rate for the current product, so it never has to be
    // retyped — it only changes when a different rate is entered.
    if (customerId && deliveryProduct === 'Super/Diesel Split') {
      const savedSuper = localStorage.getItem(`customer_super_rate_${customerId}`);
      const savedDiesel = localStorage.getItem(`customer_diesel_rate_${customerId}`);
      if (savedSuper) setDeliverySuperRate(savedSuper);
      if (savedDiesel) setDeliveryDieselRate(savedDiesel);
    } else if (customerId && deliveryProduct) {
      const savedRate = localStorage.getItem(`customer_rate_${customerId}_${deliveryProduct}`);
      if (savedRate) setDeliveryRate(savedRate);
    }
  };

  // Load a saved page back into the form (used by Previous / chip jumps for rechecking)
  const loadDeliveryPageIntoForm = (entry?: {
    stationId: string; stationName: string; productType: string;
    litres: number; amount: number; rate?: number;
    superLitres?: number; dieselLitres?: number; superAmount?: number; dieselAmount?: number;
    superRate?: number; dieselRate?: number;
  }) => {
    if (!entry) {
      resetDeliveryFormFields();
      return;
    }
    setDeliveryStationId(entry.stationId || '');
    setDeliveryProduct(entry.productType || 'Diesel');
    if (entry.superLitres != null) {
      setDeliveryLitres(`${(entry.superLitres || 0) / 1000}/${(entry.dieselLitres || 0) / 1000}`);
      setDeliverySuperAmount(String(entry.superAmount || ''));
      setDeliveryDieselAmount(String(entry.dieselAmount || ''));
      setDeliverySuperRate(entry.superRate != null ? String(entry.superRate) : (customerId ? localStorage.getItem(`customer_super_rate_${customerId}`) || '' : ''));
      setDeliveryDieselRate(entry.dieselRate != null ? String(entry.dieselRate) : (customerId ? localStorage.getItem(`customer_diesel_rate_${customerId}`) || '' : ''));
      setDeliveryAmount(String(entry.amount || ''));
      setDeliveryRate('');
    } else {
      setDeliveryLitres(entry.litres ? String(entry.litres) : '');
      setDeliveryAmount(entry.amount ? String(entry.amount) : '');
      const savedForProduct = customerId && entry.productType && entry.productType !== 'Super/Diesel Split'
        ? localStorage.getItem(`customer_rate_${customerId}_${entry.productType}`)
        : null;
      setDeliveryRate(entry.rate != null ? String(entry.rate) : (savedForProduct || ''));
      setDeliverySuperAmount('');
      setDeliveryDieselAmount('');
      setDeliverySuperRate('');
      setDeliveryDieselRate('');
    }
  };

  const closeDeliveryModal = () => {
    setActiveModal(null);
    setDeliveryPages([]);
    setDeliveryPageIndex(0);
    resetDeliveryFormFields();
  };

  // Store the current page's form values into the wizard (create or replace)
  const commitCurrentDeliveryPage = () => {
    const entry = buildDeliveryEntryFromForm();
    if (!entry) return false;
    setDeliveryPages(prev => {
      const next = [...prev];
      if (deliveryPageIndex < next.length) next[deliveryPageIndex] = entry;
      else next.push(entry);
      return next;
    });
    return true;
  };

  // "Next Station →": keep the current station on its page and open the next page.
  const handleNextStationPage = () => {
    if (!commitCurrentDeliveryPage()) {
      alert('Please select a filling station and fill in the current station details before moving to the next one');
      return;
    }
    setDeliveryPageIndex(i => i + 1);
  };

  // "← Previous": keep the current page and reopen the earlier one for rechecking.
  const handlePrevStationPage = () => {
    commitCurrentDeliveryPage();
    if (deliveryPageIndex > 0) {
      setDeliveryPageIndex(i => i - 1);
    }
  };

  const handleAddDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;

    // A delivery can only be recorded against a filling station. Customers
    // created before stations existed must add one from the form first.
    if (customerStations.length === 0) {
      alert('Add at least one filling station for this customer before recording a delivery.');
      return;
    }

    // Commit the page currently in the form, if it's valid
    const currentEntry = buildDeliveryEntryFromForm();
    let pages = [...deliveryPages];
    if (currentEntry) {
      if (deliveryPageIndex < pages.length) pages[deliveryPageIndex] = currentEntry;
      else pages.push(currentEntry);
    }
    if (pages.length === 0) {
      alert('Please fill in required fields');
      return;
    }

    setModalLoading(true);
    try {
      const amt = pages.reduce((s, x) => s + x.amount, 0);
      const finalLitres = pages.reduce((s, x) => s + x.litres, 0);
      // Same product across pages → keep that product; mixed → label as multi-station
      const distinctProducts = new Set(pages.map(x => x.productType));
      const productType = distinctProducts.size === 1 ? pages[0].productType : 'Multi-Station';

      await createDelivery({
        customerId: customer.id,
        stationId: pages[0].stationId || '',
        stationName: pages[0].stationName || '',
        date: parseDateToTimestamp(deliveryDate),
        productType,
        litres: finalLitres,
        totalAmount: amt,
        ...(pages.length > 1 ? { stationEntries: pages } : {}),
        ...(pages.length === 1 && pages[0].superLitres != null ? {
          superLitres: pages[0].superLitres,
          dieselLitres: pages[0].dieselLitres,
          superAmount: pages[0].superAmount,
          dieselAmount: pages[0].dieselAmount
        } : {}),
        createdBy: user?.email || 'Unknown'
      }, user?.email || 'Unknown');

      // Update customer balance & purchases volume
      await updateCustomer(customer.id, {}, { balance: amt, totalPurchases: amt }, user?.email || 'Unknown');

      setActiveModal(null);
      setDeliveryPages([]);
      setDeliveryPageIndex(0);
      resetDeliveryFormFields();
    } catch (err) {
      console.error(err);
      alert('Error recording delivery');
    } finally {
      setModalLoading(false);
    }
  };

  // Wizard page loader: whenever the page index (or modal) changes, load that page's
  // saved values back into the form — blank when on a fresh trailing page.
  useEffect(() => {
    if (activeModal !== 'delivery') return;
    const entry = deliveryPages[deliveryPageIndex];
    loadDeliveryPageIntoForm(entry);
    // A fresh page pre-selects the next station that is not already used, so a
    // multi-station delivery can never save a page with a blank station.
    if (!entry && customerStations.length > 0) {
      const used = new Set(deliveryPages.map(p => p.stationId).filter(Boolean));
      const next = customerStations.find(s => !used.has(s.id))
        || primaryStationFor(customerStations, customer?.name)
        || customerStations[0];
      setDeliveryStationId(next.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryPageIndex, activeModal]);

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    const amountVal = parseCleanNumber(paymentAmount);
    if (!amountVal || amountVal <= 0) {
      alert('Please enter a valid payment amount (greater than 0)');
      return;
    }

    setModalLoading(true);
    try {
      const paymentData: Omit<Payment, 'id' | 'updatedBy' | 'actionType'> = {
        customerId: customer.id,
        date: parseDateToTimestamp(paymentDate),
        amount: amountVal,
        createdBy: user?.email || 'Unknown'
      };

      await createPayment(paymentData, user?.email || 'Unknown');
      await updateCustomer(customer.id, {}, { balance: -amountVal }, user?.email || 'Unknown');

      // Reconcile invoice if matching open invoice found
      const invoice = invoices.find(i => i.customerName === customer.name && i.balance > 0);
      if (invoice) {
        try {
          const newPaidAmount = Math.min(invoice.invoiceAmount, (invoice.paidAmount || 0) + amountVal);
          const newBalance = invoice.invoiceAmount - newPaidAmount;
          await updateDailyInvoice(invoice.id!, {
            paidAmount: newPaidAmount,
            balance: newBalance,
            status: newBalance <= 0 ? 'PAID' : 'PARTIAL'
          });
        } catch (invErr) {
          console.warn('Invoice balance update notice:', invErr);
        }
      }

      setActiveModal(null);
      setPaymentAmount('');
    } catch (err: any) {
      console.error('Payment creation error:', err);
      alert(`Error recording payment: ${err?.message || 'Please check the values and try again'}`);
    } finally {
      setModalLoading(false);
    }
  };

  
  const handleUpdateAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer || !editingAdjustment) return;
    const amountVal = parseFloat(adjustAmount);
    if (!amountVal || amountVal <= 0 || !adjustReason.trim()) {
      alert('Please enter valid amount and adjustment explanation');
      return;
    }
    setModalLoading(true);
    try {
      const oldAmount = editingAdjustment.amount;
      const oldType = editingAdjustment.originalType; // credit or debit
      
      await updateAdjustment(editingAdjustment.id.replace('adj-', ''), {
        date: parseDateToTimestamp(adjustDate),
        type: adjustType,
        amount: amountVal,
        description: adjustReason.trim(),
      }, user?.email || 'Unknown');
      
      // Calculate delta to apply to customer balance
      let balanceChange = 0;
      // Revert old transaction effect
      if (oldType === 'credit') {
        balanceChange += oldAmount; // reverting a credit increases balance
      } else {
        balanceChange -= oldAmount; // reverting a debit decreases balance
      }
      
      // Apply new transaction effect
      if (adjustType === 'credit') {
        balanceChange -= amountVal; // new credit reduces balance
      } else {
        balanceChange += amountVal; // new debit increases balance
      }
      
      if (balanceChange !== 0) {
        await updateCustomer(customer.id, {}, { balance: balanceChange }, user?.email || 'Unknown');
      }
      
      setActiveModal(null);
      setAdjustAmount('');
      setAdjustReason('');
      setEditingAdjustment(null);
    } catch (err) {
      console.error(err);
      alert('Failed to update adjustment');
    } finally {
      setModalLoading(false);
    }
  };

  const handleAddAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    const amountVal = parseFloat(adjustAmount);
    if (!amountVal || amountVal <= 0 || !adjustReason.trim()) {
      alert('Please enter progress amount and adjustment explanation');
      return;
    }

    setModalLoading(true);
    try {
      await createAdjustment({
        customerId: customer.id,
        date: parseDateToTimestamp(adjustDate),
        type: adjustType,
        amount: amountVal,
        description: adjustReason.trim(),
        createdBy: user?.uid ? 'Admin App' : (user?.email || 'Unknown')
      }, user?.email || 'Unknown');

      // Adjust customer balance
      const balChange = adjustType === 'debit' ? amountVal : -amountVal;
      const purchChange = adjustType === 'debit' ? amountVal : 0;
      await updateCustomer(customer.id, {}, { balance: balChange, totalPurchases: purchChange }, user?.email || 'Unknown');

      setActiveModal(null);
      setAdjustAmount('');
      setAdjustReason('');
    } catch (err) {
      console.error(err);
      alert('Error recording adjustment');
    } finally {
      setModalLoading(false);
    }
  };

  if (!customer) {
    return (
      <div className="flex flex-col items-center justify-center py-20 glass-panel rounded-xl border border-theme-border shadow-sm transition-colors">
        <ShieldAlert className="w-16 h-16 text-amber-500 animate-pulse mb-4" />
        <p className="text-lg font-semibold text-theme-text">Customer account record not found</p>
        <button 
          onClick={onBack}
          className="mt-4 px-4 py-2 border border-theme-border text-sm font-medium rounded-lg text-theme-text-muted hover:bg-gray-55 transition-colors cursor-pointer"
        >
          Return to Customer List
        </button>
      </div>
    );
  }

  const isCreditRisk = customer.status === 'credit_risk' || calculatedBalance > customer.creditLimit;

  return (
    <div className="space-y-3">
      {/* Compressed Customer Profile Header & Quick Actions Bar */}
      <div className="glass-panel border border-white/[0.08] bg-[#000000] rounded-xl px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <button 
            onClick={onBack}
            className="px-2.5 py-1.5 glass-panel hover:bg-white/10 border border-theme-border text-theme-text-muted hover:text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
            id="btn-customer-dash-back"
            title="Return to customer list"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-xs uppercase tracking-wider bg-[#4338CA]/15 text-[#4338CA] px-2 py-0.5 rounded-md font-bold border border-[#4338CA]/30 shrink-0">
              {customer.customerId}
            </span>
            <h2 className="text-base sm:text-xl font-black text-slate-200 tracking-tight truncate">
              {customer.name}
            </h2>
          </div>
        </div>

        {/* Action Triggers & PDF Export */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={() => setActiveModal('delivery')}
            className="px-2.5 py-1.5 bg-[#6366F1]/15 hover:bg-[#6366F1]/25 text-slate-100 border border-[#6366F1]/30 hover:border-[#6366F1]/50 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#6366F1]" />
            <span>Log Delivery</span>
          </button>
          <button
            onClick={() => setActiveModal('payment')}
            className="px-2.5 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 hover:border-emerald-400 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span>Record Payment</span>
          </button>
          <button
            onClick={() => setActiveModal('adjustment')}
            className="px-2.5 py-1.5 bg-[#6366F1]/15 hover:bg-[#6366F1]/25 text-slate-100 border border-[#6366F1]/30 hover:border-[#6366F1]/50 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-[#6366F1]" />
            <span>Adjust</span>
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setReportMenuOpen(v => !v)}
              className="px-2.5 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 hover:border-emerald-400 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
              id="btn-customer-dash-export-pdf"
              title="Export customer reports"
              aria-expanded={reportMenuOpen}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Statement</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${reportMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {reportMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setReportMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-1.5 w-64 z-40 glass-panel border border-theme-border bg-[#0b0b0f] rounded-xl shadow-2xl overflow-hidden">
                  {[
                    {
                      kind: 'debits-credits' as const,
                      label: 'Debits & Credits',
                      icon: <ArrowUpDown className="w-4 h-4 text-indigo-400" />
                    },
                    {
                      kind: 'deliveries' as const,
                      label: 'Deliveries',
                      icon: <Truck className="w-4 h-4 text-emerald-400" />
                    },
                    {
                      kind: 'complete' as const,
                      label: 'Complete Report',
                      icon: <FileText className="w-4 h-4 text-amber-400" />
                    }
                  ].map(option => (
                    <button
                      key={option.kind}
                      type="button"
                      onClick={() => openExportDialog(option.kind)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-white/[0.06] flex items-center gap-2.5 transition-colors cursor-pointer border-b border-theme-border last:border-b-0"
                    >
                      <span className="shrink-0">{option.icon}</span>
                      <span className="text-xs font-bold text-theme-text">{option.label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Filling Stations strip — every station belonging to this customer is a
          one-click hyperlink to its own delivery ledger, even before any
          delivery has been recorded against it. */}
      {customerStations.length > 0 && (
        <div className="glass-panel border border-white/[0.08] bg-[#000000] rounded-xl px-3.5 py-2.5 shadow-sm flex items-center gap-2 flex-wrap">
          <span className="text-[10px] font-bold uppercase tracking-wider text-theme-text-muted flex items-center gap-1.5 shrink-0">
            <Building2 className="w-3.5 h-3.5 text-emerald-400" />
            Stations ({customerStations.length})
          </span>
          {customerStations.length > 1 && (
            <button
              type="button"
              onClick={() =>
                onNavigateToStation?.(
                  `combined:${customerId}`,
                  customer?.name ? `All ${customer.name} stations` : 'All stations'
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-violet-300 hover:text-violet-200 text-xs font-bold transition-colors cursor-pointer"
              title="Open combined data for all stations"
            >
              <Building2 className="w-3 h-3" />
              All Stations
            </button>
          )}
          {[...customerStations]
            .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
            .map(st => (
              <button
                key={st.id}
                type="button"
                onClick={() => onNavigateToStation?.(st.id, st.name)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 hover:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer"
                title={`Open ${st.name} delivery ledger`}
              >
                {st.location ? <MapPin className="w-3 h-3" /> : null}
                {st.name}
              </button>
            ))}
        </div>
      )}

      {verificationNotice && (
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-xs font-mono text-slate-200 animate-fade-in shadow-sm">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>{verificationNotice}</span>
          </div>
          <button 
            type="button" 
            onClick={() => setVerificationNotice(null)} 
            className="text-slate-400 hover:text-white text-xs px-2 py-0.5 rounded hover:bg-white/10 cursor-pointer transition-colors"
          >
            ✕ Dismiss
          </button>
        </div>
      )}

      {/* Profit (Margin) Generated now lives beside the Daily Fuel Rate chart in the
          analytics grid below — internal figure, excluded from the customer PDF. */}

      {/* Compressed Stats Row (4 compact columns) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {/* Card 1: Outstanding Balance (Indigo Indigo figure) OR Advance Balance (Green figure) */}
        <div className={`rounded-xl px-3.5 py-2.5 border border-white/10 bg-white/[0.02] cursor-pointer transition-all duration-200 ${
          statementTotals.closing < 0 
            ? 'card-hover-green' 
            : 'card-hover-indigo'
        }`}>
          <div className="flex items-center justify-between">
            <span className={`text-[10px] font-extrabold uppercase tracking-wider ${
              statementTotals.closing < 0 ? 'text-green-accent' : 'text-slate-400'
            }`}>
              {statementTotals.closing < 0 ? 'Advance Balance' : 'Outstanding Balance'}
            </span>
            <button
              onClick={verifyBalance}
              className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-white/10 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
              title="Verify Balance Calculation"
            >
              Verify
            </button>
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className={`text-xs font-bold ${statementTotals.closing < 0 ? 'text-green-accent' : 'text-indigo-accent'}`}>Ksh</span>
            <span className={`text-base sm:text-lg font-black font-mono tracking-tight leading-none ${
              statementTotals.closing < 0 ? 'text-green-accent' : 'text-indigo-accent'
            }`}>
              {statementTotals.closing < 0 ? '-' : ''}{Math.abs(statementTotals.closing).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="mt-1 text-[10px] truncate">
            {statementTotals.closing < 0 ? (
              <span className="text-green-accent font-bold">Advance Credit Balance</span>
            ) : isCreditRisk ? (
              <span className="text-red-400 font-extrabold">Credit Limit Exceeded</span>
            ) : statementTotals.closing > 0 ? (
              <span className="text-slate-400 font-medium">Receivable Balance Owed</span>
            ) : (
              <span className="text-slate-400 font-medium">Settled (Nil Balance)</span>
            )}
          </div>
        </div>

        {/* Card 2: Credit Limit - Grey figure & Grey progress bar, hover border */}
        <div className="rounded-xl px-3.5 py-2.5 border border-white/10 bg-white/[0.02] cursor-pointer card-hover-grey transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Credit Limit</span>
            <span className="text-[10px] font-mono text-slate-400 font-bold">
              Rem: Ksh {remainingCredit.toLocaleString()}
            </span>
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xs font-bold text-slate-400">Ksh</span>
            <span className="text-base sm:text-lg font-black font-mono text-slate-300 tracking-tight leading-none">
              {(customer.creditLimit || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700/60">
            <div 
              className="h-full rounded-full transition-all duration-500 bg-slate-500"
              style={{ width: `${Math.min(100, Math.max(0, (remainingCredit / (customer.creditLimit || 1)) * 100))}%` }}
            />
          </div>
        </div>

        {/* Card 3: Total Deliveries - Indigo Indigo figure, hover border */}
        <div className="rounded-xl px-3.5 py-2.5 border border-white/10 bg-white/[0.02] cursor-pointer card-hover-indigo transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Total Deliveries</span>
            <span className="text-[10px] font-mono text-slate-300 font-bold bg-white/5 px-1.5 py-0.5 rounded border border-white/10">
              {statementTotals.deliveriesLitres.toLocaleString()} L
            </span>
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xs font-bold text-indigo-accent">Ksh</span>
            <span className="text-base sm:text-lg font-black font-mono text-indigo-accent tracking-tight leading-none">
              {statementTotals.deliveriesValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="mt-1 text-[10px] text-slate-400 font-medium">
            {statementTotals.deliveryCount} orders dispensed
          </div>
          {(customer?.profitMargin || 0) > 0 && (
            <div className="mt-0.5 text-[10px] font-extrabold text-green-accent">
              Est. Margin: Ksh {statementTotals.deliveryMargin.toLocaleString('en-US', { maximumFractionDigits: 0 })} @ KES {(customer?.profitMargin || 0).toLocaleString()}/L
            </div>
          )}
          <div className="mt-0.5 text-[10px] font-semibold text-slate-400">
            Truck fuel: {customerReports.complete.totals.fleetQty.toLocaleString('en-US', { maximumFractionDigits: 2 })} L · KES {customerReports.complete.totals.fleetValue.toLocaleString('en-US', { maximumFractionDigits: 2 })}
          </div>
        </div>

        {/* Card 4: Total Payments Received - Green figure, hover border */}
        <div className="rounded-xl px-3.5 py-2.5 border border-white/10 bg-white/[0.02] cursor-pointer card-hover-green transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Total Received</span>
            <span className="text-[10px] font-mono text-slate-300 font-bold bg-white/5 px-1.5 py-0.5 rounded border border-white/10">
              {statementTotals.paymentCount} receipts
            </span>
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xs font-bold text-green-accent">Ksh</span>
            <span className="text-base sm:text-lg font-black font-mono text-green-accent tracking-tight leading-none">
              {statementTotals.paymentsValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="mt-1 text-[10px] text-slate-400 font-medium">
            Settled via till & bank
          </div>
        </div>
      </div>

      {/* Collapsible Visual Analytics Segment (Expandable on click so it doesn't push the table down) */}
      <div className="flex items-center justify-between px-1">
        <button 
          type="button"
          onClick={() => setShowCharts(prev => !prev)}
          className="inline-flex items-center gap-1.5 text-xs text-theme-text-muted hover:text-emerald-400 font-semibold transition-colors cursor-pointer py-0.5"
          title="Toggle chart visualization"
        >
          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
          <span>{showCharts ? 'Hide Visual Charts' : 'View Visual Analytics & Trend Charts'}</span>
          <span className="text-[10px] text-theme-text-muted/70">({showCharts ? '▲ Click to collapse' : '▼ Click to expand'})</span>
        </button>
      </div>

      {showCharts && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Chart 1: Monthly trend — fuel delivered / amount received (switchable) */}
          <div className="lg:col-span-2 glass-panel border border-theme-border rounded-xl p-4 shadow-sm transition-colors">
            <div className="flex justify-between items-center mb-3">
              <div>
                <h3 className="text-sm font-black text-theme-text tracking-tight">
                  {chartMetric === 'litres' ? 'Monthly Fuel Delivered' : chartMetric === 'received' ? 'Monthly Amount Received' : 'Daily Fuel Rate (AGO vs PMS)'}
                </h3>
                <p className="text-[11px] text-theme-text-muted">
                  {chartMetric === 'litres' ? 'Month-by-month litres dispensed to this customer' : chartMetric === 'received' ? 'Month-by-month payments settled by this customer' : 'Delivery debit ÷ litres delivered each day, per product'}
                </p>
              </div>
              <div className="flex items-center gap-0.5 bg-white/[0.03] border border-white/10 rounded-lg p-0.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => setChartMetric('litres')}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                    chartMetric === 'litres'
                      ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                      : 'text-theme-text-muted hover:text-white border border-transparent'
                  }`}
                >
                  Fuel Volume
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('received')}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                    chartMetric === 'received'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-theme-text-muted hover:text-white border border-transparent'
                  }`}
                >
                  Amount Received
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('rate')}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                    chartMetric === 'rate'
                      ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                      : 'text-theme-text-muted hover:text-white border border-transparent'
                  }`}
                >
                  Fuel Rate
                </button>
              </div>
            </div>
            
            <div className="h-52 w-full relative overflow-hidden">
              {(chartMetric === 'rate' ? dailyRateData.length === 0 : monthlyTrendData.length === 0) ? (
                <div className="h-full flex items-center justify-center text-xs text-theme-text-muted bg-white/[0.02] rounded-xl border border-dashed border-theme-border">
                  Not enough transactions to map chart data
                </div>
              ) : chartMetric === 'rate' ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                  <ComposedChart
                    data={rateHistogramData}
                    margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                    onMouseMove={(s: any) => setHoveredRateIdx(s?.activeTooltipIndex ?? null)}
                    onMouseLeave={() => setHoveredRateIdx(null)}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.07)" />
                    <XAxis dataKey="label" fontSize={10} stroke="#94A3B8" tickLine={false} minTickGap={18} />
                    <YAxis yAxisId="rate" fontSize={10} stroke="#94A3B8" tickFormatter={(v) => `K${Math.round(v)}`} tickLine={false} domain={rateAxisDomain} />
                    {/* Hidden display axis for the two-band layout: litres occupy
                        the bottom third, rate lines stay in the upper region */}
                    <YAxis yAxisId="vol" hide domain={[0, 300]} />
                    <Tooltip
                      content={<RateTooltipContent />}
                      cursor={{ fill: 'rgba(99, 102, 241, 0.06)' }}
                    />
                    <Legend verticalAlign="top" height={20} iconType="circle" wrapperStyle={{ fontSize: '10px', fontWeight: 'bold' }} />
                    <Bar yAxisId="vol" dataKey="litresNorm" name="Delivered (L)" fill="#34D399" fillOpacity={0.45} radius={[2, 2, 0, 0]} maxBarSize={12} />
                    <Line yAxisId="rate" type="monotone" dataKey="AGO" stroke="#34D399" strokeWidth={2} dot={{ r: 2 }} strokeOpacity={0.95} />
                    <Line yAxisId="rate" type="monotone" dataKey="PMS" stroke="#6366F1" strokeWidth={2} dot={{ r: 2 }} strokeOpacity={0.95} />
                    <Brush
                      dataKey="label"
                      height={22}
                      travellerWidth={9}
                      stroke="#6366F1"
                      fill="rgba(99, 102, 241, 0.06)"
                      startIndex={rateHistogramData.length > 56 ? rateHistogramData.length - 56 : 0}
                      tickFormatter={() => ''}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                  <BarChart data={monthlyTrendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="fuelGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366F1" stopOpacity={0.95}/>
                        <stop offset="95%" stopColor="#4338CA" stopOpacity={0.55}/>
                      </linearGradient>
                      <linearGradient id="receivedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#34D399" stopOpacity={0.95}/>
                        <stop offset="95%" stopColor="#059669" stopOpacity={0.55}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.07)" />
                    <XAxis dataKey="label" fontSize={10} stroke="#94A3B8" tickLine={false} />
                    <YAxis
                      fontSize={10}
                      stroke="#94A3B8"
                      tickFormatter={(v) => chartMetric === 'litres' ? `${Math.round(v/1000)}k L` : `K${Math.round(v/1000)}k`}
                      tickLine={false}
                    />
                    <Tooltip 
                      formatter={(val: any) => chartMetric === 'litres'
                        ? [`${Number(val).toLocaleString('en-US')} L`, 'Fuel Delivered']
                        : [`KES ${Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Amount Received']}
                      cursor={{ fill: chartMetric === 'litres' ? 'rgba(99, 102, 241, 0.08)' : 'rgba(52, 211, 153, 0.06)' }}
                      contentStyle={{ 
                        backgroundColor: 'rgba(0, 0, 0, 0.95)', 
                        borderColor: chartMetric === 'litres' ? 'rgba(99, 102, 241, 0.4)' : 'rgba(52, 211, 153, 0.4)',
                        borderRadius: '12px', 
                        boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.8)',
                        color: '#F8FAFC',
                        fontSize: '11px',
                        fontWeight: 'bold',
                        zIndex: 100 
                      }}
                    />
                    <Bar
                      dataKey={chartMetric === 'litres' ? 'Litres' : 'Received'}
                      fill={chartMetric === 'litres' ? 'url(#fuelGrad)' : 'url(#receivedGrad)'}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={46}
                    />
                    <Brush
                      dataKey="label"
                      height={22}
                      travellerWidth={9}
                      stroke={chartMetric === 'litres' ? '#6366F1' : '#34D399'}
                      fill="rgba(99, 102, 241, 0.06)"
                      startIndex={monthlyTrendData.length > 12 ? monthlyTrendData.length - 12 : 0}
                      tickFormatter={() => ''}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
            {/* Full-date readout for the hovered day, pinned under the x-axis (rate view only) */}
            {chartMetric === 'rate' && (
              <div className="h-4 mt-0.5 text-center text-[10px] font-bold tracking-wide text-theme-text-muted">
                {hoveredRateIdx != null && rateHistogramData[hoveredRateIdx]
                  ? rateHistogramData[hoveredRateIdx].fullDate
                  : ''}
              </div>
            )}
          </div>

          {/* Right column: internal profit panel + activity distribution */}
          <div className="flex flex-col gap-3 min-w-0">
            {/* Profit payable — internal figure, intentionally excluded from the exported customer PDF. */}
            <div className="glass-panel rounded-xl px-4 py-3.5 shadow-sm transition-colors border border-emerald-500/25 bg-emerald-500/[0.04] card-hover-green">
              <div className="min-w-0">
                <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  Profit payable to loruk trucks logistics company
                </span>
                <div className="flex items-baseline gap-1 mt-0.5">
                  <span className="text-xs font-bold text-green-accent">Ksh</span>
                  <span className="text-lg font-black font-mono text-green-accent tracking-tight leading-none">
                    {profitInRange.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-white/10 flex items-end gap-2 flex-wrap">
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">From</label>
                  <input
                    type="date"
                    value={profitStartDate}
                    onChange={e => setProfitStartDate(e.target.value)}
                    className="px-2 py-1.5 bg-black/40 border border-white/10 rounded-lg text-[11px] text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">To</label>
                  <input
                    type="date"
                    value={profitEndDate}
                    onChange={e => setProfitEndDate(e.target.value)}
                    className="px-2 py-1.5 bg-black/40 border border-white/10 rounded-lg text-[11px] text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                  />
                </div>
                {(profitStartDate || profitEndDate) && (
                  <button
                    onClick={() => { setProfitStartDate(''); setProfitEndDate(''); }}
                    className="px-2 py-1.5 text-[10px] font-bold text-slate-400 hover:text-white border border-white/10 hover:border-white/25 rounded-lg transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Chart 2: Transaction Volume Distribution */}
            <div className="glass-panel border border-theme-border rounded-xl p-4 shadow-sm transition-colors flex flex-col justify-between">
              <div>
                <div className="mb-3">
                  <h3 className="text-sm font-black text-theme-text tracking-tight">Recent Activity Distribution</h3>
                  <p className="text-[11px] text-theme-text-muted">Magnitude comparing customer payments to fuel orders</p>
                </div>
              </div>

              <div className="pt-2.5 mt-2.5 border-t border-theme-border text-center">
                <button
                  type="button"
                  className="text-xs text-[#4338CA] hover:text-indigo-300 font-bold hover:underline cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#4338CA]/10 border border-[#4338CA]/25 transition-all"
                  onClick={() => handleExportStatement('complete', 'landscape')}
                >
                  <Calendar className="w-3.5 h-3.5 text-[#4338CA]" />
                  <span>Open complete report (PDF)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filter Options & Transaction Log Table - Compressed Header Toolbar */}
      <div className="table-colored glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm transition-colors">
        <div className="p-3 border-b border-theme-border bg-white/[0.02]">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-theme-text tracking-tight">Customer Statement — Debits &amp; Credits</h3>
              <span className="text-xs font-mono font-bold text-[#4338CA] bg-[#4338CA]/15 border border-[#4338CA]/30 px-2 py-0.5 rounded-md">
                {timelineEvents.length} items
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Arrange / sort dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setSortMenuOpen(prev => !prev)}
                  className="px-2.5 py-1 text-xs font-bold rounded-lg uppercase tracking-wider transition-all cursor-pointer border bg-emerald-500/15 text-emerald-400 border-emerald-500/30 font-extrabold shadow-[0_0_15px_rgba(0,230,118,0.2)] flex items-center gap-1.5"
                  title="Rearrange the statement"
                  aria-haspopup="menu"
                  aria-expanded={sortMenuOpen}
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  <span>{STATEMENT_SORT_OPTIONS.find(option => option.value === sortStrategy)?.label || 'Latest First'}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${sortMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {sortMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1 z-30 w-52 rounded-lg border border-theme-border bg-[#0B0F19] shadow-2xl overflow-hidden"
                  >
                    {STATEMENT_SORT_OPTIONS.map(option => {
                      const isActive = option.value === sortStrategy;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setSortStrategy(option.value);
                            setSortMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'text-theme-text-muted hover:bg-white/5 hover:text-theme-text'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quick type filter */}
              <div className="flex flex-wrap gap-1 bg-theme-panel border border-theme-border p-0.5 rounded-lg">
                {(['all', 'delivery', 'payment', 'adjustment'] as const).map(f => {
                  const isActive = filterType === f;
                  let activeStyle = 'bg-white/10 text-white border-white/20 shadow-sm';
                  if (f === 'delivery') activeStyle = 'bg-[#4338CA]/20 text-slate-100 border-[#4338CA]/40';
                  if (f === 'payment') activeStyle = 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 shadow-[0_0_15px_rgba(0,230,118,0.2)]';
                  if (f === 'adjustment') activeStyle = 'bg-[#4338CA]/20 text-slate-100 border-[#4338CA]/40';

                  return (
                    <button
                       key={f}
                       onClick={() => setFilterType(f)}
                       className={`px-2.5 py-0.5 text-xs font-bold rounded-md uppercase tracking-wider transition-all cursor-pointer border ${
                         isActive 
                           ? `${activeStyle} font-extrabold`
                           : 'border-transparent text-theme-text-muted hover:text-theme-text hover:bg-white/5'
                       }`}
                    >
                      {f === 'all' ? 'All Logs' : f}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Advanced filters: search, date range */}
          <div className="flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-theme-border/60">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-emerald-400" />
              <input 
                type="text"
                placeholder="Search description, author..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-2.5 py-1 bg-white/[0.04] border border-theme-border rounded-lg text-xs text-theme-text focus:outline-none focus:ring-1 focus:ring-emerald-500 placeholder:text-theme-text-muted"
              />
            </div>
            
            <div className="flex items-center gap-1.5 text-xs text-theme-text-muted">
              <span>Date:</span>
              <input 
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="px-2 py-1 bg-white/[0.04] border border-theme-border rounded-lg text-xs text-theme-text focus:outline-none focus:ring-1 focus:ring-emerald-500"
                placeholder="Start Date"
                title="Start Date"
              />
              <span>to</span>
              <input 
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="px-2 py-1 bg-white/[0.04] border border-theme-border rounded-lg text-xs text-theme-text focus:outline-none focus:ring-1 focus:ring-emerald-500"
                placeholder="End Date"
                title="End Date"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="modern-table">
            <thead className="border-b border-theme-border">
              <tr className="modern-tr">
                <th className="modern-th">Date</th>
                <th className="modern-th">Document No</th>
                <th className="modern-th">Activity</th>
                <th className="modern-th">Description</th>
                <th className="modern-th">Product</th>
                <th className="modern-th text-right">Qty (L)</th>
                <th className="modern-th text-right">Rate (KES/L)</th>
                <th className="modern-th">Station</th>
                <th className="modern-th text-right">Amount (KES)</th>
                <th className="modern-th text-right">Closing Balance (KES)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-theme-border">
              {timelineEvents.length === 0 ? (
                <tr className="modern-tr">
                  <td colSpan={10} className="px-6 py-12 text-center text-theme-text-muted text-sm font-medium">
                    No matching activity logs registered for this filter set.
                  </td>
                </tr>
              ) : (
                timelineEvents.map(e => {
                  const isOpening = e.type === 'opening';
                  const { debit, credit } = debitCreditOf(e.val);
                  return (
                    <tr key={e.id} className={`hover:bg-white/[0.04] transition-colors ${isOpening ? 'bg-white/[0.02] border-b-2 border-white/10' : ''}`}>
                      <td className="modern-td font-mono text-xs text-theme-text-muted whitespace-nowrap">
                        {formatReportDate(e.date)}
                      </td>
                      <td className="modern-td font-mono text-[11px] font-semibold text-theme-text">
                        {e.documentNo || '—'}
                      </td>
                      <td className="modern-td">
                        <div className="flex items-center gap-2.5">
                          <div 
                            className={`p-1.5 rounded-lg transition-transform border ${
                              isOpening
                                ? (customer?.openingBalanceType === 'advance' 
                                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shadow-[0_0_15px_rgba(0,230,118,0.2)]' 
                                    : 'bg-[#4338CA]/15 border-[#4338CA]/30 text-slate-100')
                                : e.type === 'payment'
                                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shadow-[0_0_15px_rgba(0,230,118,0.2)]'
                                  : e.type === 'delivery'
                                    ? 'bg-[#4338CA]/15 border-[#4338CA]/30 text-slate-100'
                                    : e.title.includes('Credit')
                                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shadow-[0_0_15px_rgba(0,230,118,0.2)]'
                                      : 'bg-[#4338CA]/15 border-[#4338CA]/30 text-slate-100'
                            } ${e.type === 'adjustment' ? 'cursor-pointer hover:scale-110' : ''}`} 
                            onClick={() => {
                              if (e.type === 'adjustment') {
                                const source = customerAdjustments.find(a => `adj-${a.id}` === e.id);
                                setEditingAdjustment({ ...e, originalType: e.title.includes('Credit') ? 'credit' : 'debit' });
                                setAdjustType(e.title.includes('Credit') ? 'credit' : 'debit');
                                setAdjustAmount(e.amount.toString());
                                setAdjustDate(format(e.date, 'yyyy-MM-dd'));
                                setAdjustReason(source?.description || e.description);
                                setActiveModal('edit_adjustment');
                              }
                            }}
                            title={e.type === 'adjustment' ? "Click to edit override" : undefined}
                          >
                            {isOpening ? <Wallet className="w-4 h-4" /> : null}
                            {e.type === 'adjustment' ? <ArrowUpDown className="w-4 h-4" /> : null}
                            {e.type === 'delivery' ? <Truck className="w-4 h-4" /> : null}
                            {e.type === 'payment' ? <DollarSign className="w-4 h-4" /> : null}
                          </div>
                          <span className={`text-sm font-bold ${
                            isOpening 
                              ? (customer?.openingBalanceType === 'advance' ? 'text-[#059669]' : 'text-indigo-300') 
                              : 'text-theme-text'
                          }`}>
                            {e.title}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-xs sm:text-sm font-medium text-theme-text-muted max-w-[200px] sm:max-w-[280px]" title={e.description}>
                        <span className="truncate block">{e.description}</span>
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-xs font-semibold text-theme-text whitespace-nowrap">
                        {e.product || '—'}
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-right font-mono text-xs text-theme-text whitespace-nowrap tabular-nums">
                        {e.quantity != null && e.quantity > 0
                          ? e.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })
                          : '—'}
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-right font-mono text-xs text-theme-text-muted whitespace-nowrap tabular-nums">
                        {(() => {
                          const rate =
                            e.rate != null && e.rate > 0
                              ? e.rate
                              : e.quantity != null && e.quantity > 0 && Math.abs(e.amount) > 0
                                ? Math.abs(e.amount) / e.quantity
                                : null;
                          return rate != null
                            ? rate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                            : '—';
                        })()}
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-sm text-theme-text">
                        {e.type === 'delivery' && e.stationName ? (
                          e.stationLinks && e.stationLinks.length > 1 ? (
                            <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                              {e.stationLinks.map((st, i) => (
                                <button
                                  key={`${st.id}-${i}`}
                                  onClick={() => onNavigateToStation?.(st.id, st.name)}
                                  className="hover:underline text-emerald-400 hover:text-emerald-300 text-sm font-semibold cursor-pointer focus:outline-none"
                                  title={`Open ${st.name} dashboard`}
                                >
                                  {st.name}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <button 
                              onClick={() => onNavigateToStation?.(e.stationId || '', e.stationName)}
                              className="hover:underline text-emerald-400 hover:text-emerald-300 text-sm font-semibold cursor-pointer focus:outline-none"
                              title="Open station dashboard"
                            >
                              {e.stationName}
                            </button>
                          )
                        ) : (
                          <span className="text-theme-text-muted/60">–</span>
                        )}
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-right font-mono font-bold text-sm whitespace-nowrap tabular-nums">
                        {debit > 0 ? (
                          <span className="!text-indigo-300/80">
                            Ksh {debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : credit > 0 ? (
                          <span className="!text-emerald-300/80">
                            -Ksh {credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-theme-text-muted/50">–</span>
                        )}
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-right font-mono font-bold text-sm whitespace-nowrap tabular-nums">
                        {e.balanceAfter > 0 ? (
                          <span className="!text-[#4338CA]">
                            Ksh {e.balanceAfter.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : e.balanceAfter < 0 ? (
                          <span className="!text-[#059669]">
                            -Ksh {Math.abs(e.balanceAfter).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="!text-theme-text-muted font-bold">
                            Ksh 0.00
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="border-t-2 border-white/10 bg-white/[0.02]">
              <tr className="modern-tr">
                <td colSpan={8} className="px-4 sm:px-6 py-4 text-xs font-mono uppercase tracking-wider text-theme-text-muted">
                  Reconciliation Summary &amp; Total Position
                  <span className="ml-2 normal-case tracking-normal font-sans text-[10px] text-theme-text-muted/70">
                    ({timelineEvents.length} visible {timelineEvents.length === 1 ? 'row' : 'rows'})
                  </span>
                </td>
                <td className="px-4 sm:px-6 py-4 text-right font-mono text-xs whitespace-nowrap">
                  <span className="block text-[10px] uppercase font-sans tracking-widest text-indigo-accent">
                    Total Debits: Ksh {statementTotals.debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="block text-[10px] uppercase font-sans tracking-widest text-green-accent mt-0.5">
                    Total Credits: Ksh {statementTotals.credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </td>
                <td className="px-4 sm:px-6 py-4 text-right font-mono font-black text-sm sm:text-base whitespace-nowrap">
                  <span className="block text-[10px] uppercase font-sans tracking-widest text-slate-400">Filtered Closing Balance</span>
                  <span className={statementTotals.closing > 0 ? 'text-indigo-accent' : statementTotals.closing < 0 ? 'text-green-accent' : 'text-slate-300'}>
                    {statementTotals.closing < 0 ? '-' : ''}Ksh {Math.abs(statementTotals.closing).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {fleetSyncNotice && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          <span className="font-semibold">{fleetSyncNotice}</span>
          <button
            type="button"
            onClick={() => setFleetSyncNotice('')}
            className="text-[11px] font-semibold underline cursor-pointer text-emerald-300 hover:text-emerald-200"
          >
            Dismiss
          </button>
        </div>
      )}

      {fleetsMergeWithDeliveries && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-theme-text flex items-center gap-2">
                <Truck className="w-4 h-4 text-emerald-400" />
                Deliveries, Fleet Fuelling &amp; Profit
              </h3>
              <p className="text-[11px] text-theme-text-muted">
                Fleet fuelling is merged with deliveries for this customer. Truck fuel cost is deducted from delivery profit.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportProfitFleetPdf}
              className="px-2.5 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 hover:border-emerald-400 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export PDF
            </button>
          </div>

          <div className="table-colored glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-2.5 border-b border-theme-border flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-theme-text-muted">Deliveries</h4>
              <span className="text-[11px] text-theme-text-muted">
                {deliveriesFleetPage.deliveryRows.length} row{deliveriesFleetPage.deliveryRows.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="modern-table">
                <thead className="border-b border-theme-border">
                  <tr className="modern-tr">
                    <th className="modern-th">Date</th>
                    <th className="modern-th">Document No</th>
                    <th className="modern-th">Station</th>
                    <th className="modern-th">Product</th>
                    <th className="modern-th text-right">Litres</th>
                    <th className="modern-th text-right">Rate (KES/L)</th>
                    <th className="modern-th text-right">Amount (KES)</th>
                    <th className="modern-th text-right">Margin (KES/L)</th>
                    <th className="modern-th text-right">Profit (KES)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-border">
                  {deliveriesFleetPage.deliveryRows.length === 0 ? (
                    <tr className="modern-tr">
                      <td colSpan={9} className="px-4 py-8 text-center text-xs text-theme-text-muted">
                        No deliveries in this period.
                      </td>
                    </tr>
                  ) : (
                    deliveriesFleetPage.deliveryRows.map(row => (
                      <tr key={row.id} className="modern-tr">
                        <td className="px-4 py-2.5 text-xs text-theme-text-muted whitespace-nowrap">{formatReportDate(row.date)}</td>
                        <td className="px-4 py-2.5 text-[11px] font-mono font-semibold text-theme-text whitespace-nowrap">{row.documentNo}</td>
                        <td className="px-4 py-2.5 text-xs font-semibold text-theme-text whitespace-nowrap">{row.station || '—'}</td>
                        <td className="px-4 py-2.5 text-xs font-semibold text-theme-text whitespace-nowrap">{row.product}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-theme-text tabular-nums whitespace-nowrap">{reportQty(row.litres)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-theme-text-muted tabular-nums whitespace-nowrap">{row.rate != null ? reportQty(row.rate) : '—'}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-theme-text tabular-nums whitespace-nowrap">{reportMoney(row.amount)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-theme-text-muted tabular-nums whitespace-nowrap">{reportMoney(row.margin)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-bold text-emerald-300 tabular-nums whitespace-nowrap">{reportMoney(row.profit)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="border-t-2 border-white/10 bg-white/[0.02]">
                  <tr className="modern-tr">
                    <td colSpan={4} className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-theme-text-muted">Delivery totals</td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-theme-text tabular-nums whitespace-nowrap">{reportQty(deliveriesFleetPage.deliveryLitres)}</td>
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-theme-text tabular-nums whitespace-nowrap">{reportMoney(deliveriesFleetPage.deliveryAmount)}</td>
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-emerald-300 tabular-nums whitespace-nowrap">{reportMoney(deliveriesFleetPage.deliveryProfit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="table-colored glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-2.5 border-b border-theme-border flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-theme-text-muted">Fleet Fuelling</h4>
              <span className="text-[11px] text-theme-text-muted">
                {deliveriesFleetPage.fleetRows.length} row{deliveriesFleetPage.fleetRows.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="modern-table">
                <thead className="border-b border-theme-border">
                  <tr className="modern-tr">
                    <th className="modern-th">Date</th>
                    <th className="modern-th">Document No</th>
                    <th className="modern-th">Truck</th>
                    <th className="modern-th">Station</th>
                    <th className="modern-th">Product</th>
                    <th className="modern-th text-right">Qty (L)</th>
                    <th className="modern-th text-right">Rate (KES/L)</th>
                    <th className="modern-th text-right">Amount (KES)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-border">
                  {deliveriesFleetPage.fleetRows.length === 0 ? (
                    <tr className="modern-tr">
                      <td colSpan={8} className="px-4 py-8 text-center text-xs text-theme-text-muted">
                        No fleet fuelling in this period.
                      </td>
                    </tr>
                  ) : (
                    deliveriesFleetPage.fleetRows.map(row => (
                      <tr key={row.id} className="modern-tr">
                        <td className="px-4 py-2.5 text-xs text-theme-text-muted whitespace-nowrap">{formatReportDate(row.date)}</td>
                        <td className="px-4 py-2.5 text-[11px] font-mono font-semibold text-theme-text whitespace-nowrap">{row.documentNo}</td>
                        <td className="px-4 py-2.5 text-xs font-bold text-theme-text whitespace-nowrap">{row.truck}</td>
                        <td className="px-4 py-2.5 text-xs text-theme-text-muted whitespace-nowrap">{row.station || '—'}</td>
                        <td className="px-4 py-2.5 text-xs font-semibold text-theme-text whitespace-nowrap">{row.product}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-theme-text tabular-nums whitespace-nowrap">{row.quantity > 0 ? reportQty(row.quantity) : '—'}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-theme-text-muted tabular-nums whitespace-nowrap">{row.rate != null && row.rate > 0 ? reportQty(row.rate) : '—'}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-bold text-rose-300 tabular-nums whitespace-nowrap">{reportMoney(row.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="border-t-2 border-white/10 bg-white/[0.02]">
                  <tr className="modern-tr">
                    <td colSpan={5} className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-theme-text-muted">Fleet fuelling total</td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-theme-text tabular-nums whitespace-nowrap">{reportQty(deliveriesFleetPage.fleetLitres)}</td>
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-rose-300 tabular-nums whitespace-nowrap">{reportMoney(deliveriesFleetPage.fleetCost)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="table-colored glass-panel border border-theme-border rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-2.5 border-b border-theme-border">
              <h4 className="text-xs font-bold uppercase tracking-wider text-theme-text-muted">Profit by station</h4>
              <p className="text-[11px] text-theme-text-muted mt-0.5">
                Litres delivered × that station's profit margin = profit payable to the truck.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="modern-table">
                <thead className="border-b border-theme-border">
                  <tr className="modern-tr">
                    <th className="modern-th">Station</th>
                    <th className="modern-th text-right">Litres</th>
                    <th className="modern-th text-right">Value (KES)</th>
                    <th className="modern-th text-right">Profit (KES)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-border">
                  {deliveriesFleetPage.stationProfits.length === 0 ? (
                    <tr className="modern-tr">
                      <td colSpan={4} className="px-4 py-6 text-center text-xs text-theme-text-muted">
                        No station profit in this period.
                      </td>
                    </tr>
                  ) : (
                    deliveriesFleetPage.stationProfits.map(row => (
                      <tr key={row.station} className="modern-tr">
                        <td className="px-4 py-2.5 text-xs font-semibold text-theme-text whitespace-nowrap">{row.station}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-theme-text tabular-nums whitespace-nowrap">{reportQty(row.litres)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-theme-text tabular-nums whitespace-nowrap">{reportMoney(row.amount)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-bold text-emerald-300 tabular-nums whitespace-nowrap">{reportMoney(row.profit)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="border-t-2 border-white/10 bg-white/[0.02]">
                  <tr className="modern-tr">
                    <td className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-theme-text-muted">Total profit payable</td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-theme-text tabular-nums whitespace-nowrap">{reportQty(deliveriesFleetPage.deliveryLitres)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-theme-text tabular-nums whitespace-nowrap">{reportMoney(deliveriesFleetPage.deliveryAmount)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-emerald-300 tabular-nums whitespace-nowrap">{reportMoney(deliveriesFleetPage.deliveryProfit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="glass-panel border border-theme-border rounded-xl px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-theme-text-muted">Delivery profit</p>
              <p className="mt-1 font-mono text-lg font-bold text-emerald-300">Ksh {reportMoney(deliveriesFleetPage.deliveryProfit)}</p>
            </div>
            <div className="glass-panel border border-theme-border rounded-xl px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-theme-text-muted">Fleet fuelling cost</p>
              <p className="mt-1 font-mono text-lg font-bold text-rose-300">Ksh {reportMoney(deliveriesFleetPage.fleetCost)}</p>
            </div>
            <div className="glass-panel border border-theme-border rounded-xl px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-theme-text-muted">Net profit after fleet</p>
              <p className={`mt-1 font-mono text-lg font-bold ${deliveriesFleetPage.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                Ksh {reportMoney(deliveriesFleetPage.netProfit)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* QUICK MODALS MAP */}
      {activeModal === 'edit_adjustment' && editingAdjustment && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-[#000000] rounded-2xl shadow-2xl border border-white/10 w-full max-w-md overflow-hidden transform transition-all duration-300">
            <form onSubmit={handleUpdateAdjustment}>
              <div className="px-6 py-5 border-b border-white/10 bg-[#000000] flex justify-between items-center">
                <div>
                  <h3 className="text-xl font-bold text-white">Edit Ledger Override</h3>
                </div>
                <button type="button" onClick={() => { setActiveModal(null); setEditingAdjustment(null); }} className="p-1 px-2 text-[#A1A1AA] hover:text-white rounded-lg transition-colors cursor-pointer"><X className="w-5 h-5"/></button>
              </div>
              <div className="p-6 space-y-4">
                 <div>
                  <label className="block text-sm font-semibold text-white mb-1.5">Adjustment Action *</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button type="button" onClick={() => setAdjustType('credit')} className={`px-4 py-3 rounded-lg border text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${adjustType === 'credit' ? 'bg-emerald-500/15 border-emerald-500 text-emerald-400' : 'bg-white/[0.03] border-white/10 text-gray-400 hover:text-white'}`}>
                       Credit (-)
                    </button>
                    <button type="button" onClick={() => setAdjustType('debit')} className={`px-4 py-3 rounded-lg border text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${adjustType === 'debit' ? 'bg-[#6366F1]/15 border-[#6366F1] text-[#6366F1]' : 'bg-white/[0.03] border-white/10 text-gray-400 hover:text-white'}`}>
                       Debit (+)
                    </button>
                  </div>
                </div>
                <div>
                  <label className={`block text-sm font-semibold mb-1.5 transition-colors ${adjustType === 'credit' ? 'text-emerald-400' : 'text-[#6366F1]'}`}>
                    Override Amount (KES) * {adjustType === 'credit' ? '(Credit - Deduct)' : '(Debit - Add)'}
                  </label>
                  <div className="relative">
                    <span className={`absolute left-3.5 top-2.5 font-bold font-mono transition-colors ${adjustType === 'credit' ? 'text-emerald-400' : 'text-[#6366F1]'}`}>KSh</span>
                    <input 
                      type="number" 
                      required 
                      min="0" 
                      step="0.01" 
                      value={adjustAmount} 
                      onChange={e => setAdjustAmount(e.target.value)} 
                      className={`w-full pl-14 pr-3.5 py-2.5 bg-[#000000] rounded-lg text-lg font-mono font-bold outline-none transition-all border ${
                        adjustType === 'credit' 
                          ? 'text-emerald-400 border-emerald-500/50 focus:border-emerald-400 focus:ring-1 focus:ring-emerald-500/50' 
                          : 'text-[#6366F1] border-[#6366F1]/50 focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/50'
                      }`} 
                      placeholder="0.00" 
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-white mb-1.5">Date *</label>
                  <input type="date" required value={adjustDate} onChange={e => setAdjustDate(e.target.value)} className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-base text-white outline-none focus:border-emerald-500 shadow-sm" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-white mb-1.5">Reason for Override *</label>
                  <textarea required value={adjustReason} onChange={e => setAdjustReason(e.target.value)} rows={3} className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-sm text-white outline-none focus:border-emerald-500 shadow-sm resize-none" placeholder="Explain why this ledger override is necessary..."></textarea>
                </div>
              </div>
              <div className="px-6 py-4 border-t border-white/10 bg-[#000000] flex justify-end gap-3">
                 <button type="button" onClick={() => { setActiveModal(null); setEditingAdjustment(null); }} className="px-4 py-2 text-sm font-semibold text-gray-400 hover:text-white rounded-lg transition-colors cursor-pointer">Cancel</button>
                 <button type="submit" disabled={modalLoading} className={`px-5 py-2 disabled:opacity-50 text-sm font-bold rounded-lg shadow-sm transition-all cursor-pointer ${
                   adjustType === 'credit'
                     ? 'bg-emerald-500 hover:bg-emerald-400 text-black'
                     : 'bg-[#4338CA] hover:bg-[#4338CA]/90 text-white'
                 }`}>
                   {modalLoading ? 'Saving...' : 'Update'}
                 </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeModal === 'delivery' && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-[#000000] rounded-2xl shadow-2xl border border-white/10 w-full max-w-sm overflow-hidden transform transition-all duration-300">
            <form onSubmit={handleAddDelivery}>
              <div className="px-6 py-5 border-b border-white/10 bg-[#000000] flex justify-between items-center">
                <div>
                  <h3 className="text-xl font-bold text-white">Log Fuel Delivery</h3>
                  <p className="text-xs text-theme-text-muted font-medium pb-1">
                    For {customer.name} · Station {deliveryPageIndex + 1}
                  </p>
                </div>
                <button type="button" onClick={closeDeliveryModal} className="p-1 px-2 text-[#A1A1AA] hover:text-white rounded-lg transition-colors cursor-pointer"><X className="w-5 h-5"/></button>
              </div>
              {deliveryPages.length > 0 && (
                <div className="px-6 pt-4 space-y-1.5">
                  <p className="text-[10px] font-bold text-theme-text-muted uppercase tracking-wider">Captured Stations ({deliveryPages.length}) — click to recheck</p>
                  {deliveryPages.map((st, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        commitCurrentDeliveryPage();
                        setDeliveryPageIndex(idx);
                      }}
                      className={`w-full flex items-center justify-between gap-2 border rounded-lg px-3 py-1.5 text-left transition-colors cursor-pointer ${
                        idx === deliveryPageIndex
                          ? 'bg-indigo-500/15 border-indigo-500/40'
                          : 'bg-white/5 border-white/10 hover:bg-white/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          <span className="text-theme-text-muted font-medium">{idx + 1}. </span>
                          {st.stationName || 'No station'} <span className="text-theme-text-muted font-medium">· {formatProductLabel(st.productType)}</span>
                        </p>
                        <p className="text-[10px] text-theme-text-muted font-mono">{st.litres.toLocaleString('en-US', { maximumFractionDigits: 2 })} L · KES {st.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                      </div>
                      <X
                        className="w-3.5 h-3.5 text-gray-500 hover:text-red-400 shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeliveryPages(prev => prev.filter((_, i) => i !== idx));
                          if (idx < deliveryPageIndex) setDeliveryPageIndex(i => i - 1);
                          else if (idx === deliveryPageIndex && deliveryPageIndex >= deliveryPages.length - 1) setDeliveryPageIndex(Math.max(0, deliveryPages.length - 2));
                        }}
                      />
                    </button>
                  ))}
                </div>
              )}
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Date *</label>
                  <input
                    type="date"
                    required
                    value={deliveryDate}
                    onChange={e => setDeliveryDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Filling Station *</label>
                  <select
                    value={deliveryStationId}
                    onChange={e => {
                      if (e.target.value === '__ADD_NEW_STATION__') {
                        setShowAddStationModal(true);
                        return;
                      }
                      setDeliveryStationId(e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-white font-semibold cursor-pointer outline-none hover:border-violet-500 hover:text-violet-300 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 shadow-sm transition-colors"
                  >
                    {customerStations.length === 0 && (
                      <option value="" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">No stations yet — choose "+ Add New Station..."</option>
                    )}
                    {customerStations.map(s => (
                      <option key={s.id} value={s.id} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">
                        {s.name}{s.location ? ` — ${s.location}` : ''}{(s.profitMargin || 0) > 0 ? ` · KES ${s.profitMargin}/L` : ''}
                      </option>
                    ))}
                    <option value="__ADD_NEW_STATION__" className="bg-[#1e1b4b] text-indigo-300 font-bold">+ Add New Station...</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Fuel Product</label>
                  <select 
                    value={deliveryProduct}
                    onChange={e => {
                      if (e.target.value === '__ADD_NEW_PRODUCT__') {
                        setShowAddProductModal(true);
                        return;
                      }
                      handleProductTypeChange(e.target.value as any);
                    }}
                    className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-white font-semibold cursor-pointer outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 shadow-sm transition-colors"
                  >
                    {uniqueProducts.map(p => (
                      <option key={p.id} value={p.name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{formatProductLabel(p.name)}</option>
                    ))}
                    {uniqueProducts.length === 0 && (
                      <>
                        {PRODUCT_NAMES.map(name => (
                          <option key={name} value={name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{formatProductLabel(name)}</option>
                        ))}
                      </>
                    )}
                    <option value="Super/Diesel Split" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">PMS &amp; AGO</option>
                    <option value="__ADD_NEW_PRODUCT__" className="bg-emerald-500/10 text-emerald-300 font-bold">+ Add New Product...</option>
                  </select>
                </div>
                
                {deliveryProduct === 'Super/Diesel Split' ? (
                  <>
                    <div>
                      <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Litres — PMS / AGO (e.g. 7/3)</label>
                      <input 
                        type="text" placeholder="e.g. 7/3"
                        value={deliveryLitres} onChange={e => handleLitresChange(e.target.value)}
                        className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                      />
                      <p className="text-xs text-gray-500 mt-1">Multiplies digit by 1000 (e.g. 7/3 = 7,000L PMS, 3,000L AGO)</p>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Super Rate (KES/L)</label>
                        <input 
                          type="number" step="0.01" placeholder="e.g. 200.00"
                          value={deliverySuperRate} onChange={e => handleSuperRateChange(e.target.value)}
                          className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Diesel Rate (KES/L)</label>
                        <input 
                          type="number" step="0.01" placeholder="e.g. 180.00"
                          value={deliveryDieselRate} onChange={e => handleDieselRateChange(e.target.value)}
                          className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Super Amount (KES)</label>
                        <input 
                          type="number" step="0.01" placeholder="0.00"
                          value={deliverySuperAmount} onChange={e => handleSuperAmountChange(e.target.value)}
                          className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Diesel Amount (KES)</label>
                        <input 
                          type="number" step="0.01" placeholder="0.00"
                          value={deliveryDieselAmount} onChange={e => handleDieselAmountChange(e.target.value)}
                          className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Total Amount (KES)</label>
                      <input 
                        type="number" step="1"
                        value={deliveryAmount} onChange={e => handleTotalAmountChange(e.target.value)}
                        className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                      />
                    </div>
                  </>
                ) : (
                  <div className="space-y-4">
                    {isLitreMeasuredProduct(deliveryProduct) ? (
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Litres / Quantity *</label>
                          <input 
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={deliveryLitres}
                            onChange={e => handleLitresChange(e.target.value)}
                            className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Rate (KES/L)</label>
                          <input 
                            type="number"
                            step="0.01"
                            placeholder="e.g. 195.50"
                            value={deliveryRate}
                            onChange={e => handleRateChange(e.target.value)}
                            className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                          />
                        </div>
                      </div>
                    ) : null}
                    <div>
                      <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Total Amount Cost (KES) *</label>
                      <input 
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={deliveryAmount}
                        onChange={e => handleTotalAmountChange(e.target.value)}
                        className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg text-base text-blue-900 dark:text-blue-50 outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
                      />
                    </div>
                  </div>
                )}
                {/* Live pre-save summary: combined totals + balance impact, each metric
                    color-distinct; balances violet when outstanding, green when advance */}
                {(() => {
                  const currentEntryPreview = buildDeliveryEntryFromForm();
                  const previewPages = currentEntryPreview
                    ? (deliveryPageIndex < deliveryPages.length
                        ? deliveryPages.map((p, i) => i === deliveryPageIndex ? currentEntryPreview : p)
                        : [...deliveryPages, currentEntryPreview])
                    : deliveryPages;
                  if (previewPages.length === 0) return null;
                  const previewLitres = previewPages.reduce((s, x) => s + x.litres, 0);
                  const previewAmount = previewPages.reduce((s, x) => s + x.amount, 0);
                  const balBefore = calculatedBalance || 0;
                  const balAfter = balBefore + previewAmount;
                  const balClass = (v: number) => v > 0
                    ? 'border-violet-500/25 bg-violet-500/[0.07] text-violet-300'
                    : v < 0
                      ? 'border-emerald-500/25 bg-emerald-500/[0.07] text-emerald-400'
                      : 'border-white/10 bg-white/[0.03] text-gray-300';
                  const balLabel = (v: number) => v > 0 ? 'Outstanding' : v < 0 ? 'Advance' : 'Settled';
                  return (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2">
                        <p className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">Combined Litres</p>
                        <p className="text-sm font-black font-mono text-emerald-400 mt-0.5">
                          {previewLitres.toLocaleString('en-US', { maximumFractionDigits: 2 })} L
                        </p>
                      </div>
                      <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/[0.06] px-3 py-2">
                        <p className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">Combined Amount</p>
                        <p className="text-sm font-black font-mono text-indigo-300 mt-0.5">
                          KES {previewAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                      <div className={`rounded-lg border px-3 py-2 ${balClass(balBefore)}`}>
                        <p className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">Balance Before · {balLabel(balBefore)}</p>
                        <p className="text-sm font-black font-mono mt-0.5">
                          {formatCurrency(balBefore)}
                        </p>
                      </div>
                      <div className={`rounded-lg border px-3 py-2 ${balClass(balAfter)}`}>
                        <p className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">Expected Closing · {balLabel(balAfter)}</p>
                        <p className="text-sm font-black font-mono mt-0.5">
                          {formatCurrency(balAfter)}
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>
              <div className="px-6 py-4 bg-[#000000] border-t border-white/10 flex justify-end gap-3 rounded-b-xl">
                {deliveryPageIndex > 0 && (
                  <button
                    type="button"
                    onClick={handlePrevStationPage}
                    className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 rounded-lg text-sm font-bold transition-colors cursor-pointer"
                    title="Go back to the previous station to recheck"
                  >
                    ← Previous
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeDeliveryModal}
                  className="px-4 py-2 font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleNextStationPage}
                  className="px-4 py-2 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-lg text-sm font-bold transition-colors cursor-pointer"
                  title="Keep this station and open the next page for another station"
                >
                  Next Station →
                </button>
                <button
                  type="submit"
                  disabled={modalLoading}
                  className="px-5 py-2 bg-[#4338CA] hover:bg-[#4338CA]/90 text-white rounded-lg text-sm font-bold shadow-md shadow-[#4338CA]/25 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {(() => {
                    const currentValid = !!buildDeliveryEntryFromForm();
                    const trailingNew = deliveryPageIndex >= deliveryPages.length;
                    const total = trailingNew ? deliveryPages.length + (currentValid ? 1 : 0) : deliveryPages.length;
                    return total > 1 ? `Save Delivery (${total} stations)` : 'Save Delivery';
                  })()}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeModal === 'payment' && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-[#000000] rounded-2xl shadow-2xl border border-white/10 w-full max-w-md overflow-hidden transform transition-all duration-300">
            <form onSubmit={handleAddPayment}>
              <div className="px-6 py-5 border-b border-white/10 bg-[#000000] flex justify-between items-center">
                <div>
                  <h3 className="text-xl font-bold text-white">Record Payment</h3>
                  <p className="text-xs text-theme-text-muted font-medium pb-1">For {customer.name}</p>
                </div>
                <button 
                  type="button" 
                  onClick={() => setActiveModal(null)} 
                  className="p-1 px-2 text-[#A1A1AA] hover:text-white rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5"/>
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-white mb-1.5">Date *</label>
                  <input 
                    type="date"
                    required
                    value={paymentDate}
                    onChange={e => setPaymentDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-base text-white outline-none focus:border-emerald-500 shadow-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-white mb-1.5">Payment Amount (KES) *</label>
                  <input 
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={paymentAmount}
                    onChange={e => setPaymentAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-base text-white outline-none focus:border-emerald-500 shadow-sm"
                  />
                </div>
              </div>
              <div className="px-6 py-4 bg-[#000000] border-t border-white/10 flex justify-end gap-3 rounded-b-xl">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={modalLoading}
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-black rounded-lg text-sm font-bold shadow-md shadow-emerald-500/25 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Record Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeModal === 'adjustment' && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-[#000000] rounded-2xl shadow-2xl border border-white/10 w-full max-w-sm overflow-hidden transform transition-all duration-300">
            <form onSubmit={handleAddAdjustment}>
              <div className="px-6 py-5 border-b border-white/10 bg-[#000000] flex justify-between items-center">
                <div>
                  <h3 className="text-xl font-bold text-white">Log Adjustment</h3>
                  <p className="text-xs text-theme-text-muted font-medium pb-1">Manual Ledger Adjustment overriding standard log flows</p>
                </div>
                <button type="button" onClick={() => setActiveModal(null)} className="p-1 px-2 text-[#A1A1AA] hover:text-white rounded-lg transition-colors cursor-pointer"><X className="w-5 h-5"/></button>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-white mb-1.5">Adjustment Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustType('credit')}
                      className={`py-2 px-3 rounded-lg border text-sm font-bold transition-all cursor-pointer ${
                        adjustType === 'credit'
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-400'
                          : 'border-white/10 text-gray-400 bg-white/[0.03] hover:text-white'
                      }`}
                    >
                      Credit (-)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustType('debit')}
                      className={`py-2 px-3 rounded-lg border text-sm font-bold transition-all cursor-pointer ${
                        adjustType === 'debit'
                          ? 'border-[#6366F1] bg-[#6366F1]/20 text-[#6366F1]'
                          : 'border-white/10 text-gray-400 bg-white/[0.03] hover:text-white'
                      }`}
                    >
                      Debit (+)
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-white mb-1.5">Date *</label>
                  <input 
                    type="date"
                    required
                    value={adjustDate}
                    onChange={e => setAdjustDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-base text-white outline-none focus:border-emerald-500 shadow-sm"
                  />
                </div>
                <div>
                  <label className={`block text-sm font-semibold mb-1.5 transition-colors ${adjustType === 'credit' ? 'text-emerald-400' : 'text-[#6366F1]'}`}>
                    Override Amount (KES) * {adjustType === 'credit' ? '(Credit - Deduct)' : '(Debit - Add)'}
                  </label>
                  <input 
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={adjustAmount}
                    onChange={e => setAdjustAmount(e.target.value)}
                    className={`w-full px-3.5 py-2.5 bg-[#000000] rounded-lg text-base font-mono font-bold outline-none transition-all border ${
                      adjustType === 'credit'
                        ? 'text-emerald-400 border-emerald-500/50 focus:border-emerald-400 focus:ring-1 focus:ring-emerald-500/50'
                        : 'text-[#6366F1] border-[#6366F1]/50 focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/50'
                    }`}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-semibold text-white">Adjustment Reason</label>
                    <button
                      type="button"
                      onClick={() => setShowAddReasonModal(true)}
                      title="Add a new reason"
                      className="flex items-center gap-1 text-[11px] font-bold text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-1.5 py-0.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                  <select
                    value=""
                    onChange={e => {
                      if (e.target.value === '__ADD_NEW_REASON__') {
                        setShowAddReasonModal(true);
                        return;
                      }
                      if (e.target.value) setAdjustReason(e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-sm text-white font-semibold cursor-pointer outline-none hover:border-emerald-500 focus:border-emerald-500 shadow-sm transition-colors"
                  >
                    <option value="">{adjustReasonList.length > 0 ? '— select a saved reason —' : '— no saved reasons yet —'}</option>
                    {adjustReasonList.map(r => (
                      <option key={r.id} value={r.name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{r.name}</option>
                    ))}
                    <option value="__ADD_NEW_REASON__" className="bg-emerald-500/10 text-emerald-300 font-bold">+ Add New Reason...</option>
                  </select>
                  <p className="text-[10px] text-gray-500 mt-1">Picking a reason fills the explanation below — you can still edit or extend it.</p>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-white mb-1.5">Adjustment Reason Explanation *</label>
                  <textarea 
                    required
                    placeholder="Enter context, memo, or invoice reason..."
                    value={adjustReason}
                    onChange={e => setAdjustReason(e.target.value)}
                    rows={3}
                    className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-sm text-white outline-none focus:border-[#4338CA] shadow-sm resize-none"
                  />
                </div>
              </div>
              <div className="px-6 py-4 bg-[#000000] border-t border-white/10 flex justify-end gap-3 rounded-b-xl">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={modalLoading}
                  className={`px-5 py-2 text-sm font-bold rounded-lg shadow-sm disabled:opacity-50 transition-colors cursor-pointer ${
                    adjustType === 'credit'
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-black'
                      : 'bg-[#4338CA] hover:bg-[#4338CA]/90 text-white'
                  }`}
                >
                  Confirm Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <QuickAddStationModal
        isOpen={showAddStationModal}
        customerId={customerId}
        customerName={customer.name}
        onClose={() => setShowAddStationModal(false)}
        onCreated={(name) => setPendingStationName(name)}
      />

      <QuickAddProductModal
        isOpen={showAddProductModal}
        onClose={() => setShowAddProductModal(false)}
        onCreated={(name) => {
          setDeliveryProduct(name);
          handleProductTypeChange(name);
        }}
      />

      <QuickAddAdjustmentReasonModal
        isOpen={showAddReasonModal}
        onClose={() => setShowAddReasonModal(false)}
        onCreated={(reason) => setAdjustReason(reason)}
      />

      {exportDialogOpen && (
        <ExportFormatDialog
          isOpen={exportDialogOpen}
          onClose={() => setExportDialogOpen(false)}
          title="Export Customer Report"
          filename={exportData?.filename || 'statement'}
          onExport={handleExport}
          showOrientation
          defaultOrientation={exportOrientation}
        />
      )}
    </div>
  );
}
