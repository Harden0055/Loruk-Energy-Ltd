/**
 * FuelSuite — Daily Fuel Records.
 * Machine stop readings for AGO/PMS per station, date and salesperson, with
 * auto-filled start readings, computed sales figures, validation flags,
 * a review step before saving, and authorized corrections with audit trail.
 */
import React, { useMemo, useState, useEffect } from 'react';
import {
  ClipboardList, Plus, Pencil, AlertTriangle, Save, Eye,
  CalendarDays, Fuel, ChevronDown, ChevronUp, History, MapPin, UserRound,
  Calculator, Smartphone, Droplets, Banknote,
  ShoppingCart, ShoppingBag, Receipt, HandCoins, Trash2, Boxes, Tag, FileText,
} from 'lucide-react';
import { format } from 'date-fns';
import {
  useFuelStations, useFuelSalespeople, useFuelDailyRecords,
  useFuelProductSales, useFuelExpenses, useFuelCreditTxs, useFuelPayments,
  useFuelProducts, useFuelPurchases, useFuelCreditCustomers, useFuelExpenseCategories,
  createFuelDailyRecord, correctFuelDailyRecord,
  createFuelProductSale, deleteFuelProductSale,
  createFuelPurchase, deleteFuelPurchase,
  createFuelExpense, deleteFuelExpense,
  recordFuelCreditTx, deleteFuelCreditTx, createFuelCreditCustomer,
  createFuelExpenseCategory,
  FuelStation, FuelSalesperson, FuelDailyRecord, FuelProductReading,
  FuelProductSale, FuelPurchase, FuelExpense, FuelCreditTx, FuelCreditCustomer,
} from '../../lib/fuelDb';
import { parseDateToTimestamp, formatDateToInput } from '../../lib/utils';
import {
  FuelPageShell, FuelSection, FuelKpiGrid, FuelTable, FuelModal,
  FuelSearch, FuelBadge, FuelStationBadge, FuelTone, ksh, fmtQty, fmtDate, todayKey, dateKeyOf,
  meterSold,
} from './fuelShared';
import { useFuelStationScope } from './fuelStationContext';
import { FuelDailyReportModal, type DailyReportData } from './FuelDailyReport';

interface FuelDailyRecordsProps {
  initialAction?: string;
  onNavigate?: (page: string) => void;
}

const emptyReading = (rate = 0): FuelProductReading => ({
  salesStart: 0, salesStop: 0, litresStart: 0, litresStop: 0, rate,
});

const num = (v: string) => {
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

// Derived figures for one product reading. Uses meterSold so a totalizer that
// wrapped past 1,000,000 (stop < start) adds the final cycle instead of going
// negative.
const compute = (r: FuelProductReading) => {
  const litresSold = meterSold(r.litresStop || 0, r.litresStart || 0);
  const machineSales = meterSold(r.salesStop || 0, r.salesStart || 0);
  const expected = litresSold * (r.rate || 0);
  const difference = machineSales - expected;
  return { litresSold, machineSales, expected, difference };
};

const diffTone = (d: number): FuelTone => (d < 0 ? 'red' : Math.abs(d) > 1000 ? 'violet' : 'green');

// ---- Layout primitives for the daily entry page -----------------------------
// The page keeps a calm, mostly-neutral surface. Colour is reserved for
// meaningful signals only (short / excess cash, negative readings), so the
// figures and inputs are easy to scan.

const dayInputClass =
  'w-full px-3 py-2.5 bg-black/30 border border-theme-border rounded-lg text-sm text-theme-text outline-none transition-colors focus:border-emerald-500/50 focus:ring-2 focus:ring-emerald-500/20 placeholder:text-gray-600';

const DayField = ({ label, hint, required, labelRight, children }: {
  label: string;
  hint?: string;
  required?: boolean;
  labelRight?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <div className="min-w-0">
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <label className="text-[11px] font-semibold text-theme-text-muted">
        {label}{required && <span className="text-red-400"> *</span>}
      </label>
      {labelRight}
    </div>
    {children}
    {hint && <p className="text-[10px] text-gray-500 mt-1">{hint}</p>}
  </div>
);

const DayCard = ({ step, icon: Icon, title, right, children }: {
  step?: string;
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <section className="rounded-xl border border-theme-border bg-white/[0.02] overflow-hidden">
    <div className="flex items-center justify-between gap-2 flex-wrap px-4 py-2.5 border-b border-theme-border">
      <h3 className="text-xs font-black text-theme-text flex items-center gap-2">
        {step && <span className="w-6 h-6 shrink-0 rounded-md border border-theme-border bg-white/[0.04] grid place-items-center text-[10px] font-black text-theme-text-muted">{step}</span>}
        {Icon && <Icon className="w-4 h-4 text-theme-text-muted shrink-0" />}
        {title}
      </h3>
      {right}
    </div>
    <div className="p-4 space-y-3">{children}</div>
  </section>
);

const ResultStat = ({ label, value, tone = 'neutral' }: {
  label: string;
  value: string;
  tone?: 'neutral' | 'short' | 'excess' | 'warn';
}) => {
  const toneClass =
    tone === 'short' ? 'text-red-400'
    : tone === 'excess' ? 'text-emerald-400'
    : tone === 'warn' ? 'text-amber-400'
    : 'text-theme-text';
  return (
    <div className="rounded-lg border border-theme-border bg-white/[0.03] px-3 py-2">
      <p className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">{label}</p>
      <p className={`text-sm font-mono font-bold mt-0.5 ${toneClass}`}>{value}</p>
    </div>
  );
};

// Machine-readings card for one product. Defined at module scope so React keeps
// the same component type across renders — otherwise every keystroke remounts
// the inputs and the cursor jumps out after one digit.
const ReadingGrid = ({ reading, computed, setter, label }: {
  reading: FuelProductReading;
  computed: ReturnType<typeof compute>;
  setter: (k: keyof FuelProductReading, v: string) => void;
  label: string;
}) => {
  const diffState: 'short' | 'excess' | 'warn' | 'neutral' =
    computed.difference < 0 ? 'short'
    : Math.abs(computed.difference) > 1000 ? 'warn'
    : 'neutral';
  return (
    <div className="rounded-xl border border-theme-border bg-white/[0.02] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-theme-border">
        <h3 className="text-xs font-black text-theme-text flex items-center gap-2">
          <Fuel className="w-4 h-4 text-theme-text-muted" /> {label}
        </h3>
        <span className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">Machine readings</span>
      </div>
      <div className="p-4 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <DayField label="Litres — start">
            <input type="number" className={dayInputClass} value={reading.litresStart || ''} onChange={e => setter('litresStart', e.target.value)} placeholder="0" />
          </DayField>
          <DayField label="Litres — stop">
            <input type="number" className={dayInputClass} value={reading.litresStop || ''} onChange={e => setter('litresStop', e.target.value)} placeholder="0" />
          </DayField>
          <DayField label="Sales — start (KSh)">
            <input type="number" className={dayInputClass} value={reading.salesStart || ''} onChange={e => setter('salesStart', e.target.value)} placeholder="0" />
          </DayField>
          <DayField label="Sales — stop (KSh)">
            <input type="number" className={dayInputClass} value={reading.salesStop || ''} onChange={e => setter('salesStop', e.target.value)} placeholder="0" />
          </DayField>
        </div>
        <DayField label="Rate per litre (KSh)" hint="Auto-filled from the product's selling price — editable.">
          <input type="number" className={dayInputClass} value={reading.rate || ''} onChange={e => setter('rate', e.target.value)} placeholder="0" />
        </DayField>
        <div className="grid grid-cols-2 gap-2">
          <ResultStat label="Litres sold" value={`${fmtQty(computed.litresSold)} L`} tone={computed.litresSold < 0 ? 'short' : 'neutral'} />
          <ResultStat label="Machine sales" value={ksh(computed.machineSales)} />
          <ResultStat label="Expected sales" value={ksh(computed.expected)} />
          <ResultStat label="Difference" value={ksh(computed.difference)} tone={diffState} />
        </div>
      </div>
    </div>
  );
};

export default function FuelDailyRecords({ initialAction, onNavigate }: FuelDailyRecordsProps) {
  const { data: stations, loading: stationsLoading } = useFuelStations();
  const salespeople = useFuelSalespeople().data;
  const { data: records, loading } = useFuelDailyRecords();
  const { data: productSales } = useFuelProductSales();
  const { data: expenses } = useFuelExpenses();
  const { data: creditTxs } = useFuelCreditTxs();
  const { data: payments } = useFuelPayments();
  const { data: products } = useFuelProducts();
  const { data: purchases } = useFuelPurchases();
  const { data: creditCustomers } = useFuelCreditCustomers();
  const { data: expenseCategories } = useFuelExpenseCategories();
  const { scope, isAll, scopeName, inScope } = useFuelStationScope();

  const activeStations = stations.filter(s => s.active !== false);

  const [stationId, setStationId] = useState<string>('');
  const [dateKey, setDateKey] = useState(todayKey());
  const [salespersonId, setSalespersonId] = useState('');

  // Form state
  const [ago, setAgo] = useState<FuelProductReading>(emptyReading());
  const [pms, setPms] = useState<FuelProductReading>(emptyReading());
  const [note, setNote] = useState('');
  const [startSource, setStartSource] = useState<'auto' | 'manual'>('manual');

  // Daily cash & M-Pesa reconciliation + fuel dip balance (paper-sheet fields)
  // M-Pesa is a single manually-entered figure for the day.
  const [mpesaReceived, setMpesaReceived] = useState('');
  const [cashBroughtForward, setCashBroughtForward] = useState('');
  const [cashAtHand, setCashAtHand] = useState('');
  const [deposited, setDeposited] = useState('');
  const [transactionFee, setTransactionFee] = useState('');
  const [fuelBalanceSuper, setFuelBalanceSuper] = useState('');
  const [fuelBalanceDiesel, setFuelBalanceDiesel] = useState('');

  // ---- Quick entries (each saves a real record into its ledger, for the
  // form's station & date). Sales & purchases cover LPG + Accessories. ----
  const [qsProductId, setQsProductId] = useState('');
  const [qsQty, setQsQty] = useState('');
  const [qsPrice, setQsPrice] = useState('');
  const [qsTotal, setQsTotal] = useState('');
  const [qpProductId, setQpProductId] = useState('');
  const [qpSupplier, setQpSupplier] = useState('');
  const [qpQty, setQpQty] = useState('');
  const [qpPrice, setQpPrice] = useState('');
  const [qpTotal, setQpTotal] = useState('');
  const [qeCategory, setQeCategory] = useState('');
  const [qeDescription, setQeDescription] = useState('');
  const [qeAmount, setQeAmount] = useState('');
  const [qdCustomerId, setQdCustomerId] = useState('');
  const [qdAmount, setQdAmount] = useState('');
  const [qdNote, setQdNote] = useState('');
  const [qrCustomerId, setQrCustomerId] = useState('');
  const [qrAmount, setQrAmount] = useState('');
  const [busy, setBusy] = useState<string | null>(null); // which quick action is saving
  const [quickError, setQuickError] = useState<string | null>(null);

  // Add-customer shortcut from the debts / paid-debts customer dropdowns
  const [custModal, setCustModal] = useState<{ open: boolean; for: 'debt' | 'repayment' }>({ open: false, for: 'debt' });
  const [ncName, setNcName] = useState('');
  const [ncPhone, setNcPhone] = useState('');
  const [ncBusy, setNcBusy] = useState(false);
  const [ncError, setNcError] = useState<string | null>(null);

  // "+ Add" shortcut from the expense-category dropdown (section 3)
  const [ecModalOpen, setEcModalOpen] = useState(false);
  const [ecName, setEcName] = useState('');
  const [ecBusy, setEcBusy] = useState(false);
  const [ecError, setEcError] = useState<string | null>(null);

  const [editingRecord, setEditingRecord] = useState<FuelDailyRecord | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [dayReport, setDayReport] = useState<DailyReportData | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  // Default station once stations load; follow the header station switcher
  // when it changes (the form picker can still be changed manually after).
  useEffect(() => {
    if (editingRecord) return;
    if (scope !== 'all') { setStationId(scope); return; }
    if (!stationId && activeStations.length > 0) setStationId(activeStations[0].id);
  }, [scope, activeStations.length, stationId, editingRecord]);

  const station = stations.find(s => s.id === stationId);
  const stationSalespeople = salespeople.filter(
    sp => sp.active !== false && (!stationId || sp.stationIds?.includes(stationId))
  );

  // Salesperson options for the selected station
  useEffect(() => {
    if (stationSalespeople.length > 0 && !stationSalespeople.some(sp => sp.id === salespersonId)) {
      setSalespersonId(stationSalespeople[0].id);
    }
    if (stationSalespeople.length === 0) setSalespersonId('');
  }, [stationId, salespeople.length]);

  // Auto-fill start readings from the previous recorded stop for this station.
  // Station data is distinct, so only this station's records are considered —
  // and a record with no stop readings yet is skipped so the starts always come
  // from the last real machine reading of this station.
  const previousRecord = useMemo(() => {
    if (!stationId) return null;
    const candidates = records
      .filter(r => r.stationId === stationId && r.dateKey < dateKey)
      .filter(r =>
        (r.ago?.salesStop || 0) > 0 || (r.pms?.salesStop || 0) > 0 ||
        (r.ago?.litresStop || 0) > 0 || (r.pms?.litresStop || 0) > 0)
      .sort((a, b) =>
        b.dateKey.localeCompare(a.dateKey) || (b.createdAt || 0) - (a.createdAt || 0));
    return candidates[0] || null;
  }, [records, stationId, dateKey]);

  // Load auto start readings when station/date changes and not editing
  useEffect(() => {
    if (editingRecord) return;
    if (previousRecord) {
      setAgo({ ...emptyReading(ago.rate), salesStart: previousRecord.ago?.salesStop || 0, litresStart: previousRecord.ago?.litresStop || 0 });
      setPms({ ...emptyReading(pms.rate), salesStart: previousRecord.pms?.salesStop || 0, litresStart: previousRecord.pms?.litresStop || 0 });
      setStartSource('auto');
    } else {
      setStartSource('manual');
    }
  }, [previousRecord?.id, dateKey, stationId, editingRecord]);

  // Keep rates when previousRecord changes
  const setAgoField = (k: keyof FuelProductReading, v: string) => setAgo(prev => ({ ...prev, [k]: num(v) }));
  const setPmsField = (k: keyof FuelProductReading, v: string) => setPms(prev => ({ ...prev, [k]: num(v) }));

  // Auto-fill the AGO / PMS rate from the station's White Oils products
  // (their selling price), so Expected Sales = litres sold × price. The rate
  // stays editable — this only fills it when it is still zero.
  useEffect(() => {
    if (editingRecord) return;
    const fuelProducts = products.filter(p => stationOf(p.stationId) && p.category === 'White Oils');
    const dieselP = fuelProducts.find(p => /diesel|ago/i.test(p.name));
    const petrolP = fuelProducts.find(p => /petrol|pms|super|premium/i.test(p.name));
    setAgo(prev => (prev.rate === 0 && dieselP && (dieselP.sellingPrice || 0) > 0 ? { ...prev, rate: dieselP.sellingPrice } : prev));
    setPms(prev => (prev.rate === 0 && petrolP && (petrolP.sellingPrice || 0) > 0 ? { ...prev, rate: petrolP.sellingPrice } : prev));
  }, [products, stationId, editingRecord]);

  const agoC = compute(ago);
  const pmsC = compute(pms);
  const totalExpected = agoC.expected + pmsC.expected;
  const totalDifference = agoC.difference + pmsC.difference;

  // ---- Day figures pulled from the other FuelSuite ledgers (for the cash check).
  // Restricted to the form's station so the reconciliation never mixes stations.
  // Quick entries below save into these same ledgers, so they are included here
  // automatically. ----
  const stationOfTarget = (targetStationId: string, id?: string) => (!targetStationId ? true : id === targetStationId);
  const stationOf = (id?: string) => stationOfTarget(stationId, id);
  const isCash = (m?: string) => (m || '').toLowerCase().startsWith('cash');
  const isMpesa = (m?: string) => (m || '').toLowerCase().includes('m-pesa');

  // Day figures for any station + date (so a saved day can be reported too).
  const figuresFor = (targetStationId: string, dk: string) => {
    const match = (id?: string) => stationOfTarget(targetStationId, id);
    const ps = productSales.filter(s => s.dateKey === dk && match(s.stationId));
    const ex = expenses.filter(e => e.dateKey === dk && match(e.stationId));
    const tx = creditTxs.filter(t => t.dateKey === dk && match(t.stationId));
    const pm = payments.filter(p => p.dateKey === dk && match(p.stationId));
    const pu = purchases.filter(p => p.dateKey === dk && match(p.stationId));
    const catOf = new Map(products.map(p => [p.id, p.category]));
    const isLpgAcc = (pid: string) => catOf.get(pid) !== 'White Oils'; // deleted products count as LPG/Acc
    const lpgAcc = ps.filter(s => isLpgAcc(s.productId));
    const lpgAccPurchases = pu.filter(p => isLpgAcc(p.productId));
    return {
      ps, ex, tx, pm, pu,
      lpgAccRows: lpgAcc,
      productCash: ps.filter(s => !s.onCredit).reduce((a, s) => a + s.total, 0),
      productCredit: ps.filter(s => s.onCredit).reduce((a, s) => a + s.total, 0),
      lpgAccSales: lpgAcc.reduce((a, s) => a + s.total, 0),
      lpgAccSalesCash: lpgAcc.filter(s => !s.onCredit).reduce((a, s) => a + s.total, 0),
      lpgAccQty: lpgAcc.reduce((a, s) => a + s.qty, 0),
      lpgAccCount: lpgAcc.length,
      lpgAccPurchases: lpgAccPurchases.reduce((a, p) => a + p.totalCost, 0),
      lpgAccPurchaseRows: lpgAccPurchases,
      lpgAccPurchaseQty: lpgAccPurchases.reduce((a, p) => a + p.qty, 0),
      lpgAccPurchaseCount: lpgAccPurchases.length,
      purchasesCash: pu.filter(p => isCash(p.paymentMethod)).reduce((a, p) => a + p.totalCost, 0),
      purchasesTotal: pu.reduce((a, p) => a + p.totalCost, 0),
      purchaseQty: pu.reduce((a, p) => a + p.qty, 0),
      purchaseCount: pu.length,
      expensesCash: ex.filter(e => isCash(e.paymentMethod)).reduce((a, e) => a + e.amount, 0),
      expensesMpesa: ex.filter(e => isMpesa(e.paymentMethod)).reduce((a, e) => a + e.amount, 0),
      expensesTotal: ex.reduce((a, e) => a + e.amount, 0),
      expenseCount: ex.length,
      repaymentsAll: tx.filter(t => t.type === 'repayment').reduce((a, t) => a + t.amount, 0),
      repaymentCount: tx.filter(t => t.type === 'repayment').length,
      paymentsAll: pm.reduce((a, p) => a + p.amount, 0),
      debtsGiven: tx.filter(t => t.type === 'credit').reduce((a, t) => a + t.amount, 0),
      debtCount: tx.filter(t => t.type === 'credit').length,
    };
  };
  const dayFigures = useMemo(() => figuresFor(stationId, dateKey),
    [productSales, expenses, creditTxs, payments, purchases, products, stationId, dateKey]);

  // ---- Products for the LPG/Accessories quick entries: this station's stock
  // plus unassigned (legacy) products, excluding the machine fuels (White Oils).
  const stationProducts = useMemo(
    () => products.filter(p => stationOf(p.stationId) && p.category !== 'White Oils'),
    [products, stationId]
  );
  const stationCustomers = useMemo(
    () => creditCustomers.filter(c => stationOf(c.stationId)),
    [creditCustomers, stationId]
  );

  // ---- Closing inventory rows (section 9): every product in scope (including
  // White Oils), with today's sold/bought totals, the opening stock (before
  // today's sales) and the closing stock. Works for any station + day so a
  // saved record can be reported too. ----
  const inventoryFor = (targetStationId: string, fig: ReturnType<typeof figuresFor>) => {
    const soldByProduct = new Map<string, number>();
    fig.ps.forEach(s => soldByProduct.set(s.productId, (soldByProduct.get(s.productId) || 0) + s.qty));
    const boughtByProduct = new Map<string, number>();
    fig.pu.forEach(p => boughtByProduct.set(p.productId, (boughtByProduct.get(p.productId) || 0) + p.qty));
    return products
      .filter(p => stationOfTarget(targetStationId, p.stationId))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(p => ({
        id: p.id,
        name: p.name,
        category: p.category,
        unit: p.unit || 'pcs',
        sold: soldByProduct.get(p.id) || 0,
        bought: boughtByProduct.get(p.id) || 0,
        stock: p.stock || 0,
        opening: (p.stock || 0) + (soldByProduct.get(p.id) || 0) - (boughtByProduct.get(p.id) || 0),
        closing: p.stock || 0,
      }));
  };
  const inventoryRows = useMemo(() => inventoryFor(stationId, dayFigures),
    [products, dayFigures, stationId]);

  // ---- Systematic day report (screen + PDF/Excel/CSV). Built for any station
  // and date so both the live form and a saved record can be reported. ----
  const assembleReport = (o: {
    stationId: string;
    stationName: string;
    dk: string;
    salespersonName?: string;
    recordedBy?: string;
    startSource?: string;
    agoReading: FuelProductReading;
    pmsReading: FuelProductReading;
    fig: ReturnType<typeof figuresFor>;
    mpesa: number;
    cashBroughtForward: number;
    deposited: number;
    transactionFee: number;
    countedCash: number;
    cashExpected?: number;
    cashDifference?: number;
    fuelBalanceSuper: number;
    fuelBalanceDiesel: number;
    note?: string;
  }): DailyReportData => {
    const a = compute(o.agoReading);
    const p = compute(o.pmsReading);
    const totalSales = p.machineSales + a.machineSales + o.fig.lpgAccSales;
    const dayTotal = totalSales - o.fig.expensesTotal - o.fig.purchasesTotal
      - o.fig.debtsGiven + o.fig.repaymentsAll;
    const expectedCash = o.cashExpected != null
      ? o.cashExpected
      : o.cashBroughtForward + dayTotal - o.mpesa - o.deposited - o.transactionFee;
    const countedCash = o.countedCash || 0;
    const cashDifference = o.cashDifference != null ? o.cashDifference : countedCash - expectedCash;
    return {
      stationName: o.stationName,
      dateKey: o.dk,
      salespersonName: o.salespersonName,
      recordedBy: o.recordedBy,
      startSource: o.startSource,
      readings: [
        {
          label: 'AGO (Diesel)',
          litresStart: o.agoReading.litresStart || 0,
          litresStop: o.agoReading.litresStop || 0,
          salesStart: o.agoReading.salesStart || 0,
          salesStop: o.agoReading.salesStop || 0,
          rate: o.agoReading.rate || 0,
          litresSold: a.litresSold,
          machineSales: a.machineSales,
          expected: a.expected,
          difference: a.difference,
        },
        {
          label: 'PMS (Petrol)',
          litresStart: o.pmsReading.litresStart || 0,
          litresStop: o.pmsReading.litresStop || 0,
          salesStart: o.pmsReading.salesStart || 0,
          salesStop: o.pmsReading.salesStop || 0,
          rate: o.pmsReading.rate || 0,
          litresSold: p.litresSold,
          machineSales: p.machineSales,
          expected: p.expected,
          difference: p.difference,
        },
      ],
      sales: o.fig.lpgAccRows.map(s => ({
        productName: s.productName,
        qty: s.qty,
        total: s.total,
        payment: s.onCredit
          ? `Credit${s.creditCustomerName ? ` · ${s.creditCustomerName}` : ''}`
          : 'Cash',
      })),
      salesQty: o.fig.lpgAccQty,
      salesTotal: o.fig.lpgAccSales,
      purchases: o.fig.lpgAccPurchaseRows.map(x => ({
        productName: x.productName,
        qty: x.qty,
        totalCost: x.totalCost,
        supplier: x.supplier,
        payment: x.paymentMethod,
      })),
      purchaseQty: o.fig.lpgAccPurchaseQty,
      purchaseTotal: o.fig.lpgAccPurchases,
      expenses: o.fig.ex.map(e => ({
        category: e.category,
        description: e.description,
        amount: e.amount,
        payment: e.paymentMethod,
      })),
      expensesTotal: o.fig.expensesTotal,
      debts: o.fig.tx.filter(t => t.type === 'credit').map(t => ({
        customerName: t.customerName,
        amount: t.amount,
        note: t.note && !t.note.startsWith('Product sale') ? t.note : undefined,
      })),
      debtsTotal: o.fig.debtsGiven,
      repayments: o.fig.tx.filter(t => t.type === 'repayment').map(t => ({
        customerName: t.customerName,
        amount: t.amount,
      })),
      repaymentsTotal: o.fig.repaymentsAll,
      totalSales,
      dayTotal,
      mpesa: o.mpesa,
      cashBroughtForward: o.cashBroughtForward,
      deposited: o.deposited,
      transactionFee: o.transactionFee,
      expectedCash,
      countedCash,
      cashDifference,
      fuelBalanceSuper: o.fuelBalanceSuper,
      fuelBalanceDiesel: o.fuelBalanceDiesel,
      inventory: inventoryFor(o.stationId, o.fig).map(i => ({
        name: i.name,
        category: i.category,
        unit: i.unit,
        opening: i.opening,
        sold: i.sold,
        bought: i.bought,
        closing: i.closing,
      })),
      note: o.note,
    };
  };

  const openFormReport = () => setDayReport(assembleReport({
    stationId,
    stationName: station?.name || '',
    dk: dateKey,
    salespersonName: salespeople.find(sp => sp.id === salespersonId)?.name,
    startSource,
    agoReading: ago,
    pmsReading: pms,
    fig: dayFigures,
    mpesa: mpesaReceivedToday,
    cashBroughtForward: num(cashBroughtForward),
    deposited: num(deposited),
    transactionFee: num(transactionFee),
    countedCash: dayClose.counted,
    cashExpected: dayClose.expectedCash,
    cashDifference: dayClose.difference,
    fuelBalanceSuper: num(fuelBalanceSuper),
    fuelBalanceDiesel: num(fuelBalanceDiesel),
    note,
  }));

  const openRecordReport = (rec: FuelDailyRecord) => setDayReport(assembleReport({
    stationId: rec.stationId || '',
    stationName: rec.stationName || '',
    dk: rec.dateKey,
    salespersonName: rec.salespersonName,
    recordedBy: rec.createdBy,
    startSource: rec.startSource,
    agoReading: rec.ago,
    pmsReading: rec.pms,
    fig: figuresFor(rec.stationId || '', rec.dateKey),
    mpesa: rec.mpesaReceived || 0,
    cashBroughtForward: rec.cashBroughtForward || 0,
    deposited: rec.deposited || 0,
    transactionFee: rec.transactionFee || 0,
    countedCash: rec.cashAtHand || 0,
    cashExpected: rec.cashExpected,
    cashDifference: rec.cashDifference,
    fuelBalanceSuper: rec.fuelBalanceSuper || 0,
    fuelBalanceDiesel: rec.fuelBalanceDiesel || 0,
    note: rec.note,
  }));

  /** + shortcut: create a credit customer for this station right from the debts dropdowns. */
  const saveNewCustomer = async () => {
    const name = ncName.trim();
    if (!name) { setNcError('Customer name is required.'); return; }
    setNcBusy(true);
    setNcError(null);
    try {
      const id = await createFuelCreditCustomer({
        name,
        phone: ncPhone.trim() || undefined,
        stationId: stationId || undefined,
        stationName: station?.name || undefined,
        creditLimit: 0,
      });
      if (custModal.for === 'repayment') setQrCustomerId(id); else setQdCustomerId(id);
      setNotice(`${name} added to ${station?.name || 'this station'}'s credit customers.`);
      setTimeout(() => setNotice(null), 4000);
      setCustModal({ open: false, for: 'debt' });
      setNcName(''); setNcPhone('');
    } catch (err) {
      console.error(err);
      setNcError('Failed to add the customer. Try again.');
    } finally {
      setNcBusy(false);
    }
  };

  /** + shortcut: create a new expense type right from the category dropdown. */
  const saveNewExpenseCategory = async () => {
    const name = ecName.trim();
    if (!name) { setEcError('Expense type name is required.'); return; }
    if (expenseCategories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      setEcError('That expense type already exists.');
      return;
    }
    setEcBusy(true);
    setEcError(null);
    try {
      await createFuelExpenseCategory(name);
      setQeCategory(name);
      setNotice(`${name} added to your expense types.`);
      setTimeout(() => setNotice(null), 4000);
      setEcModalOpen(false);
      setEcName('');
    } catch (err) {
      console.error(err);
      setEcError('Failed to add the expense type. Try again.');
    } finally {
      setEcBusy(false);
    }
  };

  // M-Pesa for the day: one figure, entered manually.
  const mpesaReceivedToday = num(mpesaReceived);

  // ---- Day close math (the paper report's formula, verbatim):
  // 1. Total sales = Premium (PMS machine) + Diesel (AGO machine) + all
  //    Accessories/LPG sales — each shown separately.
  // 2. Day total = total sales − ALL expenses − ALL purchases − ALL debts
  //    + ALL paid debts.
  // 3. Expected cash at hand = day total − M-Pesa (− deposited − fees
  //    + cash brought forward).
  // 4. Difference = counted (manual) − expected. Manual LOWER → violet
  //    (short), manual GREATER → green (excess), within 1 → balanced.
  const dayClose = useMemo(() => {
    const premiumSales = pmsC.machineSales;
    const dieselSales = agoC.machineSales;
    const accSales = dayFigures.lpgAccSales;
    const totalSales = premiumSales + dieselSales + accSales;
    const expensesTotal = dayFigures.expensesTotal;
    const purchasesTotal = dayFigures.purchasesTotal;
    const debtsGiven = dayFigures.debtsGiven;
    const repaymentsAll = dayFigures.repaymentsAll;
    const dayNet = totalSales - expensesTotal - purchasesTotal - debtsGiven + repaymentsAll;
    const expectedCash =
      num(cashBroughtForward) + dayNet - mpesaReceivedToday - num(deposited) - num(transactionFee);
    const counted = num(cashAtHand);
    return {
      premiumSales, dieselSales, accSales, totalSales,
      expensesTotal, purchasesTotal, debtsGiven, repaymentsAll,
      dayNet, expectedCash, counted, difference: counted - expectedCash,
    };
  }, [agoC.machineSales, pmsC.machineSales, dayFigures, cashBroughtForward, mpesaReceivedToday, deposited, transactionFee, cashAtHand]);

  // ---- Flags ----
  const duplicate = useMemo(() => {
    if (editingRecord) return null;
    return records.find(r => r.stationId === stationId && r.dateKey === dateKey && r.salespersonId === salespersonId) || null;
  }, [records, stationId, dateKey, salespersonId, editingRecord]);

  const duplicateAnySalesperson = useMemo(
    () => records.filter(r => r.stationId === stationId && r.dateKey === dateKey),
    [records, stationId, dateKey]
  );

  const missingReadings =
    ago.litresStop <= 0 || ago.salesStop <= 0 || pms.litresStop <= 0 || pms.salesStop <= 0;

  const negativeReading =
    agoC.litresSold < 0 || agoC.machineSales < 0 || pmsC.litresSold < 0 || pmsC.machineSales < 0;

  const unreliablePrevious = previousRecord
    ? (compute(previousRecord.ago).litresSold < 0 || compute(previousRecord.pms).litresSold < 0)
    : false;

  const unusualDifference =
    Math.abs(agoC.difference) > Math.max(1000, Math.abs(agoC.expected) * 0.02) ||
    Math.abs(pmsC.difference) > Math.max(1000, Math.abs(pmsC.expected) * 0.02);

  const flags: Array<{ tone: FuelTone; text: string }> = [];
  if (duplicate) flags.push({ tone: 'red', text: 'Duplicate: this station, date and salesperson already has a record' });
  else if (duplicateAnySalesperson.length > 0) flags.push({ tone: 'amber', text: `${duplicateAnySalesperson.length} record(s) already exist for this station & date (different salesperson)` });
  if (missingReadings) flags.push({ tone: 'amber', text: 'Some stop readings are missing or zero' });
  if (negativeReading) flags.push({ tone: 'red', text: 'Negative difference: a stop reading is below its start reading' });
  if (unreliablePrevious) flags.push({ tone: 'amber', text: 'Previous record has negative readings — auto start figures may be unreliable' });
  if (unusualDifference) flags.push({ tone: 'violet', text: 'Unusual difference between machine sales and expected sales (>2%)' });
  if (num(cashAtHand) > 0 && Math.abs(dayClose.difference) > 0.99) {
    flags.push({
      tone: dayClose.difference < 0 ? 'violet' : 'green',
      text: dayClose.difference < 0
        ? `Cash short: counted ${ksh(dayClose.counted)} is LOWER than expected ${ksh(dayClose.expectedCash)} — missing ${ksh(-dayClose.difference)}`
        : `Cash excess: counted ${ksh(dayClose.counted)} is GREATER than expected ${ksh(dayClose.expectedCash)} — extra ${ksh(dayClose.difference)}`,
    });
  }

  const blockingSave = !!duplicate || negativeReading || !stationId || !dateKey;

  // Load a record into the form for editing
  const startEdit = (rec: FuelDailyRecord) => {
    setEditingRecord(rec);
    setStationId(rec.stationId);
    setDateKey(rec.dateKey);
    setSalespersonId(rec.salespersonId || '');
    setAgo({ ...emptyReading(), ...rec.ago });
    setPms({ ...emptyReading(), ...rec.pms });
    setNote(rec.note || '');
    setStartSource(rec.startSource || 'manual');
    setMpesaReceived(rec.mpesaReceived != null ? String(rec.mpesaReceived) : '');
    setCashBroughtForward(rec.cashBroughtForward != null ? String(rec.cashBroughtForward) : '');
    setCashAtHand(rec.cashAtHand != null ? String(rec.cashAtHand) : '');
    setDeposited(rec.deposited != null ? String(rec.deposited) : '');
    setTransactionFee(rec.transactionFee != null ? String(rec.transactionFee) : '');
    setFuelBalanceSuper(rec.fuelBalanceSuper != null ? String(rec.fuelBalanceSuper) : '');
    setFuelBalanceDiesel(rec.fuelBalanceDiesel != null ? String(rec.fuelBalanceDiesel) : '');
    setCorrectionReason('');
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    setEditingRecord(null);
    setCorrectionReason('');
    setNotice(null);
    if (previousRecord) {
      setAgo({ ...emptyReading(ago.rate), salesStart: previousRecord.ago?.salesStop || 0, litresStart: previousRecord.ago?.litresStop || 0 });
      setPms({ ...emptyReading(pms.rate), salesStart: previousRecord.pms?.salesStop || 0, litresStart: previousRecord.pms?.litresStop || 0 });
    } else {
      setAgo(emptyReading(ago.rate));
      setPms(emptyReading(pms.rate));
    }
    setMpesaReceived('');
    setCashBroughtForward(''); setCashAtHand(''); setDeposited(''); setTransactionFee('');
    setFuelBalanceSuper(''); setFuelBalanceDiesel('');
  };

  const openReview = () => {
    setError(null);
    if (blockingSave) {
      setError(duplicate ? 'A record already exists for this station, date and salesperson.' : 'Fix the flagged issues before continuing.');
      return;
    }
    setReviewOpen(true);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const dateTs = parseDateToTimestamp(dateKey);
      const salesperson = salespeople.find(sp => sp.id === salespersonId);
      if (editingRecord) {
        if (!correctionReason.trim()) {
          setError('A reason is required for authorized corrections.');
          setSaving(false);
          return;
        }
        await correctFuelDailyRecord(
          editingRecord,
          {
            ago, pms, note, startSource,
            mpesaReceived: mpesaReceivedToday,
            cashBroughtForward: num(cashBroughtForward),
            cashAtHand: num(cashAtHand),
            cashExpected: dayClose.expectedCash,
            cashDifference: dayClose.difference,
            deposited: num(deposited),
            transactionFee: num(transactionFee),
            fuelBalanceSuper: num(fuelBalanceSuper),
            fuelBalanceDiesel: num(fuelBalanceDiesel),
            salespersonId: salespersonId || undefined,
            salespersonName: salesperson?.name || editingRecord.salespersonName,
          },
          correctionReason.trim()
        );
        setNotice('Correction saved and logged in the audit trail.');
      } else {
        await createFuelDailyRecord({
          stationId,
          stationName: station?.name || '',
          dateKey,
          date: dateTs,
          salespersonId: salespersonId || undefined,
          salespersonName: salesperson?.name,
          ago, pms, note, startSource,
          mpesaReceived: mpesaReceivedToday,
          cashBroughtForward: num(cashBroughtForward),
          cashAtHand: num(cashAtHand),
          cashExpected: dayClose.expectedCash,
          cashDifference: dayClose.difference,
          deposited: num(deposited),
          transactionFee: num(transactionFee),
          fuelBalanceSuper: num(fuelBalanceSuper),
          fuelBalanceDiesel: num(fuelBalanceDiesel),
        });
        setNotice('Daily record saved.');
      }
      setReviewOpen(false);
      setEditingRecord(null);
      setCorrectionReason('');
      setNote('');
      setAgo(emptyReading(ago.rate));
      setPms(emptyReading(pms.rate));
      setStartSource(previousRecord ? 'auto' : 'manual');
      setMpesaReceived('');
      setCashBroughtForward(''); setCashAtHand(''); setDeposited(''); setTransactionFee('');
      setFuelBalanceSuper(''); setFuelBalanceDiesel('');
    } catch (err) {
      console.error(err);
      setError('Failed to save the record. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // ================= QUICK ENTRIES =================
  // Each one saves a real record into its ledger, tagged with the form's
  // station & date, so the ledgers, stock and the day's cash math all update.

  const quickFail = (err: unknown, what: string) => {
    console.error(err);
    setQuickError(`Failed to save the ${what}.`);
  };

  /** LPG / Accessories sale — paid on the spot (cash or M-Pesa figure is
   *  reconciled once per day), stock reduces at this station. */
  const saveQuickSale = async () => {
    const product = products.find(p => p.id === qsProductId);
    if (!product) { setQuickError('Choose a product.'); return; }
    const qty = num(qsQty);
    const price = num(qsPrice) || product.sellingPrice;
    if (qty <= 0) { setQuickError('Quantity must be greater than zero.'); return; }
    if (!product.sellable) { setQuickError('That product is a container — it cannot be sold.'); return; }
    const computedTotal = Math.round(qty * price * 100) / 100;
    const total = num(qsTotal) > 0 ? Math.round(num(qsTotal) * 100) / 100 : computedTotal;
    setBusy('sale');
    setQuickError(null);
    try {
      await createFuelProductSale({
        date: parseDateToTimestamp(dateKey), dateKey,
        stationId: stationId || undefined, stationName: station?.name || undefined,
        productId: product.id, productName: product.name,
        qty, unitPrice: price, total,
        paymentMethod: 'Cash', onCredit: false,
      }, product, undefined);
      setQsQty(''); setQsTotal('');
    } catch (err) { quickFail(err, 'sale'); } finally { setBusy(null); }
  };

  /** Remove a quick sale — restores stock, and reverses the credit debt if it was on credit. */
  const removeQuickSale = async (s: FuelProductSale) => {
    setBusy(`sale-${s.id}`);
    setQuickError(null);
    try {
      if (s.onCredit && s.creditCustomerId) {
        const linked = creditTxs.find(t =>
          t.type === 'credit' && t.customerId === s.creditCustomerId && t.dateKey === s.dateKey &&
          Math.abs(t.amount - s.total) < 0.01 && (t.note || '').startsWith('Product sale:'));
        if (linked) await deleteFuelCreditTx(linked, creditCustomers.find(c => c.id === linked.customerId));
      }
      await deleteFuelProductSale(s, products.find(p => p.id === s.productId));
    } catch (err) { quickFail(err, 'delete'); } finally { setBusy(null); }
  };

  /** LPG / Accessories purchase — adds stock at this station. */
  const saveQuickPurchase = async () => {
    const product = products.find(p => p.id === qpProductId);
    if (!product) { setQuickError('Choose a product.'); return; }
    const qty = num(qpQty);
    const price = num(qpPrice);
    const total = num(qpTotal) || Math.round(qty * price * 100) / 100;
    if (qty <= 0) { setQuickError('Quantity must be greater than zero.'); return; }
    if (price <= 0) { setQuickError('Buying price must be greater than zero.'); return; }
    if (total <= 0) { setQuickError('Total amount must be greater than zero.'); return; }
    setBusy('purchase');
    setQuickError(null);
    try {
      await createFuelPurchase({
        date: parseDateToTimestamp(dateKey), dateKey,
        stationId: stationId || undefined, stationName: station?.name || undefined,
        supplier: qpSupplier.trim() || '—',
        productId: product.id, productName: product.name,
        qty, buyingPrice: price, totalCost: total,
        paymentMethod: 'Cash',
      }, product, { updateBuyingPrice: true });
      setQpQty(''); setQpPrice(''); setQpSupplier(''); setQpTotal('');
    } catch (err) { quickFail(err, 'purchase'); } finally { setBusy(null); }
  };

  const removeQuickPurchase = async (p: FuelPurchase) => {
    setBusy(`purchase-${p.id}`);
    setQuickError(null);
    try {
      await deleteFuelPurchase(p, products.find(x => x.id === p.productId));
    } catch (err) { quickFail(err, 'delete'); } finally { setBusy(null); }
  };

  /** Day expense. */
  const saveQuickExpense = async () => {
    const category = qeCategory || expenseCategories[0]?.name || '';
    const amount = num(qeAmount);
    if (!category) { setQuickError('Add an expense category first (Expenses page).'); return; }
    if (amount <= 0) { setQuickError('Amount must be greater than zero.'); return; }
    setBusy('expense');
    setQuickError(null);
    try {
      await createFuelExpense({
        date: parseDateToTimestamp(dateKey), dateKey,
        stationId: stationId || undefined, stationName: station?.name || undefined,
        category, description: qeDescription.trim(),
        amount, paymentMethod: 'Cash',
        source: 'daily-records',
      });
      setQeAmount(''); setQeDescription('');
    } catch (err) { quickFail(err, 'expense'); } finally { setBusy(null); }
  };

  const removeQuickExpense = async (e: FuelExpense) => {
    setBusy(`expense-${e.id}`);
    setQuickError(null);
    try {
      await deleteFuelExpense(e);
    } catch (err) { quickFail(err, 'delete'); } finally { setBusy(null); }
  };

  /** Manual debt (credit given, no product sale attached). */
  const saveQuickDebt = async () => {
    const customer = stationCustomers.find(c => c.id === qdCustomerId);
    const amount = num(qdAmount);
    if (!customer) { setQuickError('Choose the customer being given credit.'); return; }
    if (amount <= 0) { setQuickError('Amount must be greater than zero.'); return; }
    setBusy('debt');
    setQuickError(null);
    try {
      await recordFuelCreditTx({
        customerId: customer.id, customerName: customer.name,
        stationId: customer.stationId, stationName: customer.stationName,
        date: parseDateToTimestamp(dateKey), dateKey,
        amount, type: 'credit', note: qdNote.trim() || 'Manual credit',
      }, customer.balance || 0);
      setQdAmount(''); setQdNote('');
    } catch (err) { quickFail(err, 'debt'); } finally { setBusy(null); }
  };

  /** Day repayment (paid debt). */
  const saveQuickRepayment = async () => {
    const customer = stationCustomers.find(c => c.id === qrCustomerId);
    const amount = num(qrAmount);
    if (!customer) { setQuickError('Choose the customer paying.'); return; }
    if (amount <= 0) { setQuickError('Amount must be greater than zero.'); return; }
    if (amount > (customer.balance || 0) + 0.009) { setQuickError(`That is more than ${customer.name} owes (${ksh(customer.balance || 0)}).`); return; }
    setBusy('repayment');
    setQuickError(null);
    try {
      await recordFuelCreditTx({
        customerId: customer.id, customerName: customer.name,
        stationId: customer.stationId, stationName: customer.stationName,
        date: parseDateToTimestamp(dateKey), dateKey,
        amount, type: 'repayment',
      }, customer.balance || 0);
      setQrAmount('');
    } catch (err) { quickFail(err, 'repayment'); } finally { setBusy(null); }
  };

  const removeQuickCreditTx = async (t: FuelCreditTx) => {
    setBusy(`tx-${t.id}`);
    setQuickError(null);
    try {
      await deleteFuelCreditTx(t, creditCustomers.find(c => c.id === t.customerId));
    } catch (err) { quickFail(err, 'delete'); } finally { setBusy(null); }
  };

  // ---- Records table for the selected station scope ----
  const stationRecords = useMemo(() => {
    const base = records.filter(r => inScope(r.stationId));
    const q = search.trim().toLowerCase();
    const filtered = q
      ? base.filter(r =>
          r.dateKey.includes(q) ||
          (r.salespersonName || '').toLowerCase().includes(q) ||
          r.stationName.toLowerCase().includes(q))
      : base;
    return [...filtered].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [records, inScope, search]);

  const rangeKpis = useMemo(() => {
    const todays = records.filter(r => r.dateKey === todayKey() && inScope(r.stationId));
    const litres = todays.reduce((s, r) => s + compute(r.ago).litresSold + compute(r.pms).litresSold, 0);
    const expected = todays.reduce((s, r) => s + compute(r.ago).expected + compute(r.pms).expected, 0);
    const diff = todays.reduce((s, r) => s + compute(r.ago).difference + compute(r.pms).difference, 0);
    return { count: todays.length, litres, expected, diff };
  }, [records, inScope]);

  return (
    <FuelPageShell
      icon={ClipboardList}
      title="Daily Fuel Records"
      subtitle="Machine stop readings per station, date and salesperson — recorded after collection"
      actions={
        <button
          type="button"
          onClick={openFormReport}
          className="px-3.5 py-2 bg-white/[0.04] hover:bg-white/[0.08] text-theme-text border border-theme-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <FileText className="w-4 h-4" /> Day report
        </button>
      }
    >
      {/* KPI strip */}
      <FuelKpiGrid
        kpis={[
          { label: 'Records Today', value: String(rangeKpis.count), icon: ClipboardList, tone: 'slate' },
          { label: 'Litres Sold Today', value: `${fmtQty(rangeKpis.litres)} L`, icon: Fuel, tone: 'slate' },
          { label: 'Expected Sales Today', value: ksh(rangeKpis.expected), icon: CalendarDays, tone: 'slate' },
          { label: 'Difference Today', value: ksh(rangeKpis.diff), icon: AlertTriangle, tone: diffTone(rangeKpis.diff) },
        ]}
      />

      {/* Entry form */}
      <FuelSection
        title={editingRecord ? `Editing record — ${editingRecord.stationName} · ${editingRecord.dateKey}` : 'New daily record'}
        icon={editingRecord ? Pencil : Plus}
      >
        {editingRecord && (
          <div className="flex items-center justify-between gap-2 flex-wrap mb-1 bg-violet-500/[0.07] border border-violet-500/25 rounded-lg px-3 py-2">
            <span className="text-[11px] font-bold text-violet-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> Authorized edit — a reason is required, and the change is kept in the audit trail.
            </span>
            <button type="button" onClick={cancelEdit} className="text-[10px] font-bold text-gray-400 hover:text-white cursor-pointer">Cancel edit</button>
          </div>
        )}

        {/* Selectors & start reading */}
        <DayCard title="Record setup" icon={CalendarDays}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <DayField label="Station" required>
              <select value={stationId} onChange={e => setStationId(e.target.value)} className={`${dayInputClass} cursor-pointer`}>
                {activeStations.length === 0 && <option value="">No active stations</option>}
                {activeStations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </DayField>
            <DayField label="Date" required>
              <input type="date" value={dateKey} onChange={e => setDateKey(e.target.value)} className={`${dayInputClass} cursor-pointer`} />
            </DayField>
            <DayField label="Salesperson" required hint={stationSalespeople.length === 0 ? 'No salesperson assigned to this station — add one in Stations & Salespeople.' : undefined}>
              <select value={salespersonId} onChange={e => setSalespersonId(e.target.value)} className={`${dayInputClass} cursor-pointer`} disabled={stationSalespeople.length === 0}>
                {stationSalespeople.length === 0 && <option value="">—</option>}
                {stationSalespeople.map(sp => <option key={sp.id} value={sp.id}>{sp.name}</option>)}
              </select>
            </DayField>
          </div>
          <div className="flex items-start gap-2 text-[11px] rounded-lg border border-theme-border bg-white/[0.02] px-3 py-2">
            {previousRecord ? (
              <>
                <History className="w-3.5 h-3.5 text-theme-text-muted shrink-0 mt-0.5" />
                <span className="text-theme-text-muted">
                  Start readings auto-filled from{' '}
                  <span className="font-semibold text-theme-text">{fmtDate(previousRecord.date)}</span>
                  {' '}({previousRecord.salespersonName || 'record'} · {previousRecord.stationName || station?.name || 'this station'}) — editable if authorized.
                </span>
              </>
            ) : (
              <>
                <Pencil className="w-3.5 h-3.5 text-theme-text-muted shrink-0 mt-0.5" />
                <span className="text-theme-text-muted">First record for this station — enter the start readings manually.</span>
              </>
            )}
          </div>
        </DayCard>

        {/* Live day-close summary (the paper sheet's headline, computed live) */}
        <DayCard
          title="Live position"
          icon={Calculator}
          right={<span className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">updates as you type</span>}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            <ResultStat label="Premium (PMS)" value={ksh(dayClose.premiumSales)} />
            <ResultStat label="Diesel (AGO)" value={ksh(dayClose.dieselSales)} />
            <ResultStat label="LPG & accessories" value={ksh(dayClose.accSales)} />
            <ResultStat label="Total sales" value={ksh(dayClose.totalSales)} />
            <ResultStat label="Day total" value={ksh(dayClose.dayNet)} />
            <ResultStat label="M-Pesa" value={ksh(mpesaReceivedToday)} />
            <ResultStat label="Expected cash" value={ksh(dayClose.expectedCash)} />
            <ResultStat
              label={dayClose.counted > 0 ? 'Cash difference' : 'Cash difference (enter count)'}
              value={dayClose.counted > 0
                ? `${dayClose.difference > 0 ? '+' : ''}${ksh(dayClose.difference)}`
                : '—'}
              tone={dayClose.counted <= 0 ? 'neutral'
                : Math.abs(dayClose.difference) <= 0.99 ? 'neutral'
                : dayClose.difference < 0 ? 'short' : 'excess'}
            />
          </div>
        </DayCard>

        {/* ---- Quantity & amount reconciliation: one clear line per ledger ---- */}
        <DayCard
          title="Day reconciliation — quantity & amount"
          icon={Calculator}
          right={<span className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">auto-calculated · updates live</span>}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[11px]">
              <thead>
                <tr className="text-[9px] uppercase tracking-wider text-theme-text-muted border-b border-theme-border">
                  <th className="text-left font-bold px-3 py-1.5">Item</th>
                  <th className="text-left font-bold px-2 py-1.5">Basis</th>
                  <th className="text-right font-bold px-2 py-1.5">Quantity / Count</th>
                  <th className="text-right font-bold px-3 py-1.5">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {[
                  { label: 'White oils — Premium (PMS)', basis: 'machine sales', qty: `${fmtQty(pmsC.litresSold)} L`, amount: pmsC.machineSales },
                  { label: 'White oils — Diesel (AGO)', basis: 'machine sales', qty: `${fmtQty(agoC.litresSold)} L`, amount: agoC.machineSales },
                  { label: 'LPG & Accessories sales', basis: `${dayFigures.lpgAccCount} sale${dayFigures.lpgAccCount === 1 ? '' : 's'}`, qty: fmtQty(dayFigures.lpgAccQty), amount: dayFigures.lpgAccSales },
                  { label: 'Purchases', basis: `${dayFigures.purchaseCount} entr${dayFigures.purchaseCount === 1 ? 'y' : 'ies'}`, qty: fmtQty(dayFigures.purchaseQty), amount: dayFigures.purchasesTotal },
                  { label: 'Expenses', basis: `${dayFigures.expenseCount} entr${dayFigures.expenseCount === 1 ? 'y' : 'ies'}`, qty: String(dayFigures.expenseCount), amount: dayFigures.expensesTotal },
                  { label: 'Debts given', basis: `${dayFigures.debtCount} entr${dayFigures.debtCount === 1 ? 'y' : 'ies'}`, qty: String(dayFigures.debtCount), amount: dayFigures.debtsGiven },
                  { label: 'Paid debts', basis: `${dayFigures.repaymentCount} entr${dayFigures.repaymentCount === 1 ? 'y' : 'ies'}`, qty: String(dayFigures.repaymentCount), amount: dayFigures.repaymentsAll },
                ].map(row => (
                  <tr key={row.label} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-3 py-2 font-semibold text-theme-text">{row.label}</td>
                    <td className="px-2 py-2 text-[10px] text-theme-text-muted">{row.basis}</td>
                    <td className="px-2 py-2 text-right font-mono text-theme-text-muted">{row.qty}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-theme-text">{ksh(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-theme-border bg-white/[0.03]">
                <tr>
                  <td className="px-3 py-2 text-[10px] font-black uppercase tracking-wider text-theme-text">Total sales</td>
                  <td className="px-2 py-2 text-[10px] text-theme-text-muted">white oils + LPG/accessories</td>
                  <td className="px-2 py-2 text-right font-mono text-theme-text-muted">{fmtQty(pmsC.litresSold + agoC.litresSold)} L</td>
                  <td className="px-3 py-2 text-right font-mono font-black text-theme-text">{ksh(dayClose.totalSales)}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 text-[10px] font-black uppercase tracking-wider text-theme-text">Day total</td>
                  <td className="px-2 py-2 text-[10px] text-theme-text-muted">sales − expenses − purchases − debts + paid debts</td>
                  <td className="px-2 py-2 text-right text-theme-text-muted">—</td>
                  <td className="px-3 py-2 text-right font-mono font-black text-theme-text">{ksh(dayClose.dayNet)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </DayCard>

        {station?.readingOrder === 'pms' ? (
          <>
            <ReadingGrid reading={pms} computed={pmsC} setter={setPmsField} label="PMS (Petrol)" />
            <ReadingGrid reading={ago} computed={agoC} setter={setAgoField} label="AGO (Diesel)" />
          </>
        ) : (
          <>
            <ReadingGrid reading={ago} computed={agoC} setter={setAgoField} label="AGO (Diesel)" />
            <ReadingGrid reading={pms} computed={pmsC} setter={setPmsField} label="PMS (Petrol)" />
          </>
        )}

        {quickError && (
          <div className="text-xs text-red-400 bg-red-500/[0.06] border border-red-500/30 rounded-lg px-3 py-2">{quickError}</div>
        )}

        {/* ---- Quick entries: real ledger records for this station & date ---- */}
        <DayCard
          step="1"
          icon={ShoppingCart}
          title="LPG & accessories — sales"
          right={<span className="text-[10px] font-mono text-theme-text-muted">{fmtQty(dayFigures.lpgAccQty)} sold · {ksh(dayFigures.lpgAccSales)}</span>}
        >
          {stationProducts.filter(p => p.sellable).length === 0 ? (
            <p className="text-[11px] text-amber-400">No sellable LPG/Accessories products for this station yet — add them in Products &amp; Prices.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <DayField label="Product">
                  <select value={qsProductId} onChange={e => {
                    setQsProductId(e.target.value);
                    const p = products.find(x => x.id === e.target.value);
                    setQsPrice(p ? String(p.sellingPrice || '') : '');
                    setQsTotal(p && num(qsQty) > 0 ? String(Math.round(num(qsQty) * (p.sellingPrice || 0) * 100) / 100) : '');
                  }} className={`${dayInputClass} cursor-pointer`}>
                    <option value="">— choose —</option>
                    {stationProducts.filter(p => p.sellable).map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}{(p.stock || 0) <= 0 ? ' · no stock' : ''}
                      </option>
                    ))}
                  </select>
                </DayField>
                <DayField label="Qty">
                  <input type="number" className={dayInputClass} value={qsQty} onChange={e => {
                    setQsQty(e.target.value);
                    if (num(qsPrice) > 0) setQsTotal(String(Math.round(num(e.target.value) * num(qsPrice) * 100) / 100));
                  }} placeholder="0" min="0" />
                </DayField>
                <DayField label="Unit price (KSh)">
                  <input type="number" className={dayInputClass} value={qsPrice} onChange={e => {
                    setQsPrice(e.target.value);
                    if (num(qsQty) > 0) setQsTotal(String(Math.round(num(qsQty) * num(e.target.value) * 100) / 100));
                  }} placeholder="0" />
                </DayField>
                <DayField label="Total amount (KSh)" hint="qty × price, editable">
                  <input type="number" className={dayInputClass} value={qsTotal} onChange={e => setQsTotal(e.target.value)} placeholder="0" />
                </DayField>
              </div>
              <button type="button" onClick={saveQuickSale} disabled={busy === 'sale'} className="px-3 py-2 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 border border-violet-500/30 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40">
                <Plus className="w-3.5 h-3.5" /> {busy === 'sale' ? 'Saving…' : 'Add sale'}
              </button>
              {dayFigures.ps.length > 0 && (
                <div className="pt-3 border-t border-theme-border max-h-44 overflow-y-auto space-y-1">
                  {dayFigures.ps.map(s => (
                    <div key={s.id} className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.03] border border-theme-border rounded-lg px-2.5 py-1.5">
                      <span className="text-theme-text font-semibold truncate">{s.productName} × {fmtQty(s.qty)}</span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-theme-text">{ksh(s.total)}</span>
                        {s.onCredit
                          ? <FuelBadge tone="slate">credit{s.creditCustomerName ? ` · ${s.creditCustomerName}` : ''}</FuelBadge>
                          : <FuelBadge tone="slate">cash</FuelBadge>}
                        <button type="button" onClick={() => removeQuickSale(s)} disabled={busy === `sale-${s.id}`} className="p-1 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors cursor-pointer disabled:opacity-40" title="Remove (stock restored, credit reversed)">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </DayCard>

        <DayCard
          step="2"
          icon={ShoppingBag}
          title="LPG & accessories — purchases"
          right={<span className="text-[10px] font-mono text-theme-text-muted">{fmtQty(dayFigures.lpgAccPurchaseQty)} bought · {ksh(dayFigures.lpgAccPurchases)}</span>}
        >
          {stationProducts.length === 0 ? (
            <p className="text-[11px] text-amber-400">No LPG/Accessories products for this station yet — add them in Products &amp; Prices.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <DayField label="Product">
                  <select value={qpProductId} onChange={e => {
                    setQpProductId(e.target.value);
                    const p = products.find(x => x.id === e.target.value);
                    setQpPrice(p ? String(p.buyingPrice || '') : '');
                    setQpTotal(p && num(qpQty) > 0 ? String(Math.round(num(qpQty) * (p.buyingPrice || 0) * 100) / 100) : '');
                  }} className={`${dayInputClass} cursor-pointer`}>
                    <option value="">— choose —</option>
                    {stationProducts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </DayField>
                <DayField label="Supplier (optional)"><input type="text" className={dayInputClass} value={qpSupplier} onChange={e => setQpSupplier(e.target.value)} placeholder="e.g. Manata" /></DayField>
                <DayField label="Qty">
                  <input type="number" className={dayInputClass} value={qpQty} onChange={e => {
                    setQpQty(e.target.value);
                    if (num(qpPrice) > 0) setQpTotal(String(Math.round(num(e.target.value) * num(qpPrice) * 100) / 100));
                  }} placeholder="0" min="0" />
                </DayField>
                <DayField label="Buying price (KSh)">
                  <input type="number" className={dayInputClass} value={qpPrice} onChange={e => {
                    setQpPrice(e.target.value);
                    if (num(qpQty) > 0) setQpTotal(String(Math.round(num(qpQty) * num(e.target.value) * 100) / 100));
                  }} placeholder="0" />
                </DayField>
                <DayField label="Total amount (KSh)" hint="qty × rate, editable">
                  <input type="number" className={dayInputClass} value={qpTotal} onChange={e => setQpTotal(e.target.value)} placeholder="0" />
                </DayField>
              </div>
              <button type="button" onClick={saveQuickPurchase} disabled={busy === 'purchase'} className="px-3 py-2 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 border border-violet-500/30 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40">
                <Plus className="w-3.5 h-3.5" /> {busy === 'purchase' ? 'Saving…' : 'Add purchase'}
              </button>
              {dayFigures.lpgAccPurchaseRows.length > 0 && (
                <div className="pt-3 border-t border-theme-border max-h-44 overflow-y-auto space-y-1">
                  {dayFigures.lpgAccPurchaseRows.map(p => (
                    <div key={p.id} className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.03] border border-theme-border rounded-lg px-2.5 py-1.5">
                      <span className="text-theme-text font-semibold truncate">{p.productName} × {fmtQty(p.qty)}{p.supplier && p.supplier !== '—' ? ` · ${p.supplier}` : ''}</span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-theme-text">{ksh(p.totalCost)}</span>
                        <FuelBadge tone="slate">{p.paymentMethod}</FuelBadge>
                        <button type="button" onClick={() => removeQuickPurchase(p)} disabled={busy === `purchase-${p.id}`} className="p-1 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors cursor-pointer disabled:opacity-40" title="Remove (stock reversed)">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </DayCard>

        <DayCard
          step="3"
          icon={Receipt}
          title="Expenses today"
          right={<span className="text-[10px] font-mono text-theme-text-muted">{dayFigures.expenseCount} entr{dayFigures.expenseCount === 1 ? 'y' : 'ies'} · {ksh(dayFigures.expensesTotal)}</span>}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <DayField
              label="Category"
              labelRight={
                <button
                  type="button"
                  onClick={() => { setEcName(''); setEcError(null); setEcModalOpen(true); }}
                  title="Add a new type of expense"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold text-violet-300 hover:text-violet-200 bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/30 transition-colors cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add
                </button>
              }
            >
              <select value={qeCategory || expenseCategories[0]?.name || ''} onChange={e => setQeCategory(e.target.value)} className={`${dayInputClass} cursor-pointer`}>
                {expenseCategories.length === 0 && <option value="">— no expense types yet —</option>}
                {expenseCategories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
            </DayField>
            <DayField label="Description (optional)"><input type="text" className={dayInputClass} value={qeDescription} onChange={e => setQeDescription(e.target.value)} placeholder="e.g. cleaning" /></DayField>
            <DayField label="Amount (KSh)"><input type="number" className={dayInputClass} value={qeAmount} onChange={e => setQeAmount(e.target.value)} placeholder="0" /></DayField>
          </div>
          <button type="button" onClick={saveQuickExpense} disabled={busy === 'expense'} className="px-3 py-2 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 border border-violet-500/30 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40">
            <Plus className="w-3.5 h-3.5" /> {busy === 'expense' ? 'Saving…' : 'Add expense'}
          </button>
          {dayFigures.ex.length > 0 && (
            <div className="pt-3 border-t border-theme-border max-h-44 overflow-y-auto space-y-1">
              {dayFigures.ex.map(e => (
                <div key={e.id} className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.03] border border-theme-border rounded-lg px-2.5 py-1.5">
                  <span className="text-theme-text font-semibold truncate">{e.category}{e.description ? ` — ${e.description}` : ''}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold text-theme-text">{ksh(e.amount)}</span>
                    <FuelBadge tone="slate">{e.paymentMethod}</FuelBadge>
                    <button type="button" onClick={() => removeQuickExpense(e)} disabled={busy === `expense-${e.id}`} className="p-1 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors cursor-pointer disabled:opacity-40" title="Remove">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
        </DayCard>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
          <DayCard
            step="4"
            icon={HandCoins}
            title="Debts given today"
            right={<span className="text-[10px] font-mono text-theme-text-muted">{dayFigures.debtCount} entr{dayFigures.debtCount === 1 ? 'y' : 'ies'} · {ksh(dayFigures.debtsGiven)}</span>}
          >
            <div className="grid grid-cols-2 gap-3">
              <DayField
                label="Customer"
                labelRight={
                  <button
                    type="button"
                    onClick={() => { setNcName(''); setNcPhone(''); setNcError(null); setCustModal({ open: true, for: 'debt' }); }}
                    title="Add a new credit customer"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold text-violet-300 hover:text-violet-200 bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/30 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                }
              >
                <select value={qdCustomerId} onChange={e => setQdCustomerId(e.target.value)} className={`${dayInputClass} cursor-pointer`}>
                  <option value="">— choose —</option>
                  {stationCustomers.map(c => <option key={c.id} value={c.id}>{c.name} · owes {ksh(c.balance || 0)}</option>)}
                </select>
              </DayField>
              <DayField label="Amount (KSh)"><input type="number" className={dayInputClass} value={qdAmount} onChange={e => setQdAmount(e.target.value)} placeholder="0" /></DayField>
              <DayField label="Note (optional)"><input type="text" className={dayInputClass} value={qdNote} onChange={e => setQdNote(e.target.value)} placeholder="e.g. fuel on account" /></DayField>
            </div>
            <button type="button" onClick={saveQuickDebt} disabled={busy === 'debt'} className="px-3 py-2 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 border border-violet-500/30 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40">
              <Plus className="w-3.5 h-3.5" /> {busy === 'debt' ? 'Saving…' : 'Add debt'}
            </button>
            {dayFigures.tx.filter(t => t.type === 'credit').length > 0 && (
              <div className="pt-3 border-t border-theme-border max-h-36 overflow-y-auto space-y-1">
                {dayFigures.tx.filter(t => t.type === 'credit').map(t => (
                  <div key={t.id} className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.03] border border-theme-border rounded-lg px-2.5 py-1.5">
                    <span className="text-theme-text font-semibold truncate">{t.customerName}{t.note && !t.note.startsWith('Product sale') ? ` — ${t.note}` : t.note ? ' (product sale)' : ''}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-bold text-theme-text">{ksh(t.amount)}</span>
                      <button type="button" onClick={() => removeQuickCreditTx(t)} disabled={busy === `tx-${t.id}`} className="p-1 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors cursor-pointer disabled:opacity-40" title="Remove (customer balance reversed)">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </DayCard>

          <DayCard
            step="5"
            icon={Banknote}
            title="Paid debts today"
            right={<span className="text-[10px] font-mono text-theme-text-muted">{dayFigures.repaymentCount} entr{dayFigures.repaymentCount === 1 ? 'y' : 'ies'} · {ksh(dayFigures.repaymentsAll)}</span>}
          >
            <div className="grid grid-cols-2 gap-3">
              <DayField
                label="Customer"
                labelRight={
                  <button
                    type="button"
                    onClick={() => { setNcName(''); setNcPhone(''); setNcError(null); setCustModal({ open: true, for: 'repayment' }); }}
                    title="Add a new credit customer"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold text-violet-300 hover:text-violet-200 bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/30 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                }
              >
                <select value={qrCustomerId} onChange={e => setQrCustomerId(e.target.value)} className={`${dayInputClass} cursor-pointer`}>
                  <option value="">— choose —</option>
                  {stationCustomers.map(c => <option key={c.id} value={c.id}>{c.name} · owes {ksh(c.balance || 0)}</option>)}
                </select>
              </DayField>
              <DayField label="Amount (KSh)"><input type="number" className={dayInputClass} value={qrAmount} onChange={e => setQrAmount(e.target.value)} placeholder="0" /></DayField>
            </div>
            <button type="button" onClick={saveQuickRepayment} disabled={busy === 'repayment'} className="px-3 py-2 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 border border-violet-500/30 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40">
              <Plus className="w-3.5 h-3.5" /> {busy === 'repayment' ? 'Saving…' : 'Add repayment'}
            </button>
            {dayFigures.tx.filter(t => t.type === 'repayment').length > 0 && (
              <div className="pt-3 border-t border-theme-border max-h-36 overflow-y-auto space-y-1">
                {dayFigures.tx.filter(t => t.type === 'repayment').map(t => (
                  <div key={t.id} className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.03] border border-theme-border rounded-lg px-2.5 py-1.5">
                    <span className="text-theme-text font-semibold truncate">{t.customerName}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-bold text-theme-text">{ksh(t.amount)}</span>
                      <button type="button" onClick={() => removeQuickCreditTx(t)} disabled={busy === `tx-${t.id}`} className="p-1 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors cursor-pointer disabled:opacity-40" title="Remove (customer balance reversed)">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </DayCard>
        </div>

        {/* ---- Money position: M-Pesa & where the day's money is ---- */}
        <DayCard step="6" icon={Smartphone} title="M-Pesa & money position">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <DayField label="M-Pesa (KSh)" hint="one figure for the day, entered manually">
              <input type="number" className={dayInputClass} value={mpesaReceived} onChange={e => setMpesaReceived(e.target.value)} placeholder="amount in M-Pesa today" />
            </DayField>
            <DayField label="Cash brought forward" hint="cash carried into today">
              <input type="number" className={dayInputClass} value={cashBroughtForward} onChange={e => setCashBroughtForward(e.target.value)} placeholder="0" />
            </DayField>
            <DayField label="Deposited (Bank)"><input type="number" className={dayInputClass} value={deposited} onChange={e => setDeposited(e.target.value)} placeholder="0" /></DayField>
            <DayField label="Transaction Fee"><input type="number" className={dayInputClass} value={transactionFee} onChange={e => setTransactionFee(e.target.value)} placeholder="0" /></DayField>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <ResultStat label="Total sales" value={ksh(dayClose.totalSales)} />
            <ResultStat label="Day total (after outflows)" value={ksh(dayClose.dayNet)} />
            <ResultStat label="Into M-Pesa" value={ksh(mpesaReceivedToday)} />
            <ResultStat label="Expected cash at hand" value={ksh(dayClose.expectedCash)} />
          </div>
          <div className="border-t border-theme-border pt-3 text-[10px] text-theme-text-muted leading-relaxed space-y-1">
            <p>
              <span className="font-semibold text-theme-text">{ksh(dayClose.premiumSales)}</span> Premium
              {' + '}<span className="font-semibold text-theme-text">{ksh(dayClose.dieselSales)}</span> Diesel
              {' + '}<span className="font-semibold text-theme-text">{ksh(dayClose.accSales)}</span> Accessories
              {' = '}<span className="font-semibold text-theme-text">{ksh(dayClose.totalSales)}</span> total sales
              {' − '}<span className="font-semibold text-theme-text">{ksh(dayClose.expensesTotal)}</span> expenses
              {' − '}<span className="font-semibold text-theme-text">{ksh(dayClose.purchasesTotal)}</span> purchases
              {' − '}<span className="font-semibold text-theme-text">{ksh(dayClose.debtsGiven)}</span> debts
              {' + '}<span className="font-semibold text-theme-text">{ksh(dayClose.repaymentsAll)}</span> paid debts
              {' = '}<span className="font-semibold text-theme-text">{ksh(dayClose.dayNet)}</span> day total
            </p>
            <p>
              {num(cashBroughtForward) > 0 && (<><span className="font-semibold text-theme-text">{ksh(num(cashBroughtForward))}</span> brought forward + </>)}
              <span className="font-semibold text-theme-text">{ksh(dayClose.dayNet)}</span> day total
              {' − '}<span className="font-semibold text-theme-text">{ksh(mpesaReceivedToday)}</span> M-Pesa
              {num(deposited) > 0 && (<>{' − '}<span className="font-semibold text-theme-text">{ksh(num(deposited))}</span> deposited</>)}
              {num(transactionFee) > 0 && (<>{' − '}<span className="font-semibold text-theme-text">{ksh(num(transactionFee))}</span> fees</>)}
              {' = '}<span className="font-semibold text-theme-text">{ksh(dayClose.expectedCash)}</span> expected cash at hand
            </p>
            <p className="text-gray-500">
              Premium &amp; Diesel use machine sales (stop − start), never litres × rate. Credit given today is subtracted because no cash comes in; purchases include LPG &amp; accessories bought.
            </p>
            <p className="text-gray-500">
              The quick-entry cards above save into the Product Sales, Purchases, Expenses, Debts and Paid Debts ledgers for {fmtDate(dateKey)} — those figures flow into this math automatically.
            </p>
          </div>
        </DayCard>

        {/* ---- Cash at hand: auto vs counted ---- */}
        <DayCard step="7" icon={Calculator} title="Cash at hand — count & compare">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
            <ResultStat label="Expected (auto)" value={ksh(dayClose.expectedCash)} />
            <DayField label="Counted (manual)" hint="physical cash on hand now">
              <input type="number" className={dayInputClass} value={cashAtHand} onChange={e => setCashAtHand(e.target.value)} placeholder="count the cash" />
            </DayField>
            <div>
              <ResultStat
                label="Difference (loss / excess)"
                value={dayClose.counted > 0 ? `${dayClose.difference > 0 ? '+' : ''}${ksh(dayClose.difference)}` : '—'}
                tone={dayClose.counted <= 0 ? 'neutral'
                  : Math.abs(dayClose.difference) <= 0.99 ? 'neutral'
                  : dayClose.difference < 0 ? 'short' : 'excess'}
              />
              {dayClose.counted > 0 && (
                <p className={`text-[10px] mt-1 font-semibold ${
                  Math.abs(dayClose.difference) <= 0.99 ? 'text-theme-text-muted'
                    : dayClose.difference < 0 ? 'text-red-400' : 'text-emerald-400'
                }`}>
                  {Math.abs(dayClose.difference) <= 0.99 ? 'Balanced ✓'
                    : dayClose.difference < 0 ? 'Short — manual is lower'
                    : 'Excess — manual is greater'}
                </p>
              )}
            </div>
          </div>
        </DayCard>

        {/* Fuel balance (dip) */}
        <DayCard step="8" icon={Droplets} title="Fuel balance (dip) — litres left in tank">
          <div className="grid grid-cols-2 gap-3">
            <DayField label="Super / PMS left (L)"><input type="number" className={dayInputClass} value={fuelBalanceSuper} onChange={e => setFuelBalanceSuper(e.target.value)} placeholder="0" /></DayField>
            <DayField label="Diesel / AGO left (L)"><input type="number" className={dayInputClass} value={fuelBalanceDiesel} onChange={e => setFuelBalanceDiesel(e.target.value)} placeholder="0" /></DayField>
          </div>
        </DayCard>

        {/* ---- Closing inventory balance per product (section 9) ---- */}
        <DayCard
          step="9"
          icon={Boxes}
          title="Closing inventory — all products"
          right={<span className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">opening → sold · bought → closing</span>}
        >
          {inventoryRows.length === 0 ? (
            <p className="text-[11px] text-theme-text-muted">No products for this station yet — add them in Products &amp; Prices.</p>
          ) : (
            <div className="max-h-64 overflow-y-auto rounded-lg border border-theme-border">
              <table className="w-full text-[11px]">
                <thead className="sticky top-0 bg-[#0B0B10]">
                  <tr className="text-[9px] uppercase tracking-wider text-theme-text-muted">
                    <th className="text-left font-bold px-2.5 py-1.5">Product</th>
                    <th className="text-left font-bold px-2 py-1.5">Category</th>
                    <th className="text-right font-bold px-2 py-1.5">Opening</th>
                    <th className="text-right font-bold px-2 py-1.5">Sold today</th>
                    <th className="text-right font-bold px-2 py-1.5">Bought today</th>
                    <th className="text-right font-bold px-2.5 py-1.5">Closing stock</th>
                  </tr>
                </thead>
                <tbody>
                  {inventoryRows.map(r => (
                    <tr key={r.id} className="border-t border-theme-border hover:bg-white/[0.02] transition-colors">
                      <td className="px-2.5 py-1.5 font-semibold text-theme-text">{r.name}</td>
                      <td className="px-2 py-1.5"><FuelBadge tone="slate">{r.category}</FuelBadge></td>
                      <td className="px-2 py-1.5 text-right font-mono text-theme-text-muted">{fmtQty(r.opening)} {r.unit}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-theme-text-muted">{r.sold > 0 ? `−${fmtQty(r.sold)}` : '—'}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-theme-text-muted">{r.bought > 0 ? `+${fmtQty(r.bought)}` : '—'}</td>
                      <td className="px-2.5 py-1.5 text-right font-mono font-bold text-theme-text">{fmtQty(r.stock)} {r.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[10px] text-gray-500">
            Opening is each product's stock before today's sales. Closing = opening − sold today + bought today, including any manual reconciliations made on the Products &amp; Prices page.
          </p>
        </DayCard>

        <DayField label="Note (optional)">
          <input type="text" className={dayInputClass} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. generator ran overnight" />
        </DayField>

        {/* Flags */}
        {flags.length > 0 && (
          <div className="space-y-1.5">
            {flags.map((f, i) => (
              <div key={i} className="flex items-start gap-2 text-[11px] font-semibold rounded-lg px-3 py-2 border border-theme-border bg-white/[0.03] text-theme-text">
                <AlertTriangle className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                  f.tone === 'red' ? 'text-red-400'
                  : f.tone === 'amber' ? 'text-amber-400'
                  : f.tone === 'green' ? 'text-emerald-400'
                  : 'text-violet-400'
                }`} />
                <span>{f.text}</span>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="text-xs text-red-400 bg-red-500/[0.06] border border-red-500/30 rounded-lg px-3 py-2">{error}</div>
        )}
        {notice && !editingRecord && (
          <div className="text-xs text-emerald-400 bg-emerald-500/[0.06] border border-emerald-500/30 rounded-lg px-3 py-2">{notice}</div>
        )}

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="text-xs text-theme-text-muted">
            Expected total: <span className="font-mono font-bold text-theme-text">{ksh(totalExpected)}</span>
            {' · '}Difference: <span className={`font-mono font-bold ${totalDifference < 0 ? 'text-red-400' : 'text-theme-text'}`}>{ksh(totalDifference)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openFormReport}
              className="px-4 py-2 bg-white/[0.04] hover:bg-white/[0.08] text-theme-text border border-theme-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" /> Day report
            </button>
            <button
              type="button"
              onClick={openReview}
              disabled={saving}
              className="px-4 py-2 bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
            >
              <Eye className="w-4 h-4" /> Review &amp; Save
            </button>
          </div>
        </div>
      </FuelSection>

      {/* Records table */}
      <FuelSection title={`Recorded days — ${isAll ? 'all stations' : scopeName}`} icon={MapPin}
        right={<FuelSearch value={search} onChange={setSearch} placeholder="Search date or salesperson…" />}
      >
        <FuelTable
          headers={['Date', 'Station', 'Salesperson', 'AGO Litres', 'AGO Sales', 'AGO Diff', 'PMS Litres', 'PMS Sales', 'PMS Diff', 'Status', '']}
          empty={stationRecords.length === 0}
        >
          {stationRecords.map(rec => {
            const ra = compute(rec.ago);
            const rp = compute(rec.pms);
            const isExpanded = expandedRow === rec.id;
            return (
              <React.Fragment key={rec.id}>
                <tr className="hover:bg-white/[0.02] transition-colors">
                  <td className="py-2 px-2.5 text-xs font-bold text-theme-text whitespace-nowrap">{fmtDate(rec.dateKey)}</td>
                  <td className="py-2 px-2.5"><FuelStationBadge stationName={rec.stationName} /></td>
                  <td className="py-2 px-2.5 text-xs text-theme-text-muted whitespace-nowrap">{rec.salespersonName || '—'}</td>
                  <td className="py-2 px-2.5 text-xs font-mono text-emerald-400">{fmtQty(ra.litresSold)} L</td>
                  <td className="py-2 px-2.5 text-xs font-mono text-theme-text">{ksh(ra.machineSales)}</td>
                  <td className={`py-2 px-2.5 text-xs font-mono ${ra.difference < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{ksh(ra.difference)}</td>
                  <td className="py-2 px-2.5 text-xs font-mono text-violet-400">{fmtQty(rp.litresSold)} L</td>
                  <td className="py-2 px-2.5 text-xs font-mono text-theme-text">{ksh(rp.machineSales)}</td>
                  <td className={`py-2 px-2.5 text-xs font-mono ${rp.difference < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{ksh(rp.difference)}</td>
                  <td className="py-2 px-2.5">
                    <div className="flex gap-1 flex-wrap">
                      {(rec.corrections?.length || 0) > 0 && <FuelBadge tone="violet">corrected</FuelBadge>}
                      {ra.difference < 0 || rp.difference < 0 ? <FuelBadge tone="red">negative</FuelBadge>
                        : Math.abs(ra.difference) > 1000 || Math.abs(rp.difference) > 1000 ? <FuelBadge tone="violet">unusual</FuelBadge>
                        : <FuelBadge tone="green">ok</FuelBadge>}
                    </div>
                  </td>
                  <td className="py-2 px-2.5">
                    <div className="flex items-center gap-1 justify-end">
                      <button type="button" onClick={() => setExpandedRow(isExpanded ? null : rec.id)} className="p-1.5 text-gray-500 hover:text-white rounded-md cursor-pointer" title="Details">
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                      <button type="button" onClick={() => openRecordReport(rec)} className="p-1.5 text-gray-400 hover:text-violet-300 hover:bg-violet-500/10 rounded-md transition-colors cursor-pointer" title="Day report for this record">
                        <FileText className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => startEdit(rec)} className="p-1.5 text-gray-400 hover:text-emerald-400 hover:bg-emerald-500/10 rounded-md transition-colors cursor-pointer" title="Correct this record">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
                {isExpanded && (
                  <tr>
                    <td colSpan={11} className="px-2.5 pb-3">
                      <div className="bg-white/[0.02] border border-theme-border rounded-lg p-3 text-[11px] space-y-1.5">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                          {(['ago', 'pms'] as const).map(p => (
                            <div key={p} className="space-y-0.5">
                              <p className="font-bold text-theme-text uppercase text-[9px] tracking-wider">{p}</p>
                              <p className="text-gray-400">Start: L {fmtQty(rec[p].litresStart)} / KSh {fmtQty(rec[p].salesStart)}</p>
                              <p className="text-gray-400">Stop: L {fmtQty(rec[p].litresStop)} / KSh {fmtQty(rec[p].salesStop)}</p>
                              <p className="text-gray-400">Rate: {ksh(rec[p].rate)}/L</p>
                            </div>
                          ))}
                          <div className="space-y-0.5">
                            <p className="font-bold text-theme-text uppercase text-[9px] tracking-wider">Meta</p>
                            <p className="text-gray-400">Start source: {rec.startSource || 'manual'}</p>
                            <p className="text-gray-400">Recorded by: {rec.createdBy || '—'}</p>
                            <p className="text-gray-400">Saved: {format(rec.createdAt, 'dd MMM yyyy HH:mm')}</p>
                          </div>
                        </div>
                        {(rec.mpesaReceived != null || rec.cashAtHand != null || rec.cashExpected != null || rec.deposited != null || rec.fuelBalanceSuper != null || rec.fuelBalanceDiesel != null) && (
                          <div className="pt-1.5 border-t border-white/[0.06] grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 font-mono text-gray-400">
                            <p>M-Pesa received: <span className="text-violet-400 font-bold">{ksh(rec.mpesaReceived || 0)}</span></p>
                            <p>Cash counted: <span className="text-emerald-400 font-bold">{ksh(rec.cashAtHand || 0)}</span></p>
                            <p>Expected cash: <span className="text-theme-text font-bold">{ksh(rec.cashExpected || 0)}</span></p>
                            <p>Cash difference: <span className={(rec.cashDifference || 0) < 0 ? 'text-red-400 font-bold' : 'text-emerald-400 font-bold'}>{ksh(rec.cashDifference || 0)}</span></p>
                            <p>Deposited: <span className="text-theme-text font-bold">{ksh(rec.deposited || 0)}</span></p>
                            <p>Fees: <span className="text-theme-text font-bold">{ksh(rec.transactionFee || 0)}</span></p>
                            <p>Fuel balance Super: <span className="text-emerald-400 font-bold">{fmtQty(rec.fuelBalanceSuper || 0)} L</span></p>
                            <p>Fuel balance Diesel: <span className="text-emerald-400 font-bold">{fmtQty(rec.fuelBalanceDiesel || 0)} L</span></p>
                          </div>
                        )}
                        {rec.note && <p className="text-gray-400">Note: {rec.note}</p>}
                        {(rec.corrections?.length || 0) > 0 && (
                          <div className="pt-1.5 border-t border-white/[0.06] space-y-1">
                            <p className="font-bold text-violet-400 uppercase text-[9px] tracking-wider">Correction history</p>
                            {rec.corrections!.map((c, i) => (
                              <p key={i} className="text-gray-400">{format(c.at, 'dd MMM yyyy HH:mm')} — {c.by}: {c.reason} ({c.changes})</p>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </FuelTable>
        {loading && <p className="text-xs text-gray-500 mt-2">Loading records…</p>}
      </FuelSection>

      {/* Review step modal */}
      {reviewOpen && (
        <FuelModal
          title={editingRecord ? 'Review correction' : 'Review daily record'}
          icon={Eye}
          onClose={() => setReviewOpen(false)}
          footer={
            <>
              <button type="button" onClick={() => setReviewOpen(false)} className="px-4 py-2 text-xs font-bold text-gray-400 hover:text-white cursor-pointer">Go back</button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || (editingRecord && !correctionReason.trim())}
                className="px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
              >
                <Save className="w-4 h-4" /> {saving ? 'Saving…' : editingRecord ? 'Save correction' : 'Confirm & save record'}
              </button>
            </>
          }
        >
          <div className="text-xs space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-white/[0.03] border border-theme-border rounded-lg p-2.5">
                <p className="text-[9px] uppercase tracking-wider text-theme-text-muted font-bold mb-1">Station &amp; date</p>
                <p className="font-bold text-theme-text">{station?.name}</p>
                <p className="text-gray-400">{fmtDate(dateKey)}</p>
              </div>
              <div className="bg-white/[0.03] border border-theme-border rounded-lg p-2.5">
                <p className="text-[9px] uppercase tracking-wider text-theme-text-muted font-bold mb-1">Salesperson</p>
                <p className="font-bold text-theme-text flex items-center gap-1.5"><UserRound className="w-3.5 h-3.5 text-violet-400" /> {salespeople.find(sp => sp.id === salespersonId)?.name || '—'}</p>
                <p className="text-gray-400">Start source: {startSource}</p>
              </div>
            </div>
            {([['AGO (Diesel)', ago, agoC], ['PMS (Petrol)', pms, pmsC]] as [string, FuelProductReading, ReturnType<typeof compute>][]).map(([label, r, c]) => (
              <div key={label} className="bg-white/[0.03] border border-theme-border rounded-lg p-2.5">
                <p className="text-[9px] uppercase tracking-wider text-theme-text-muted font-bold mb-1">{label}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 font-mono">
                  <span className="text-gray-400">Litres sold: <span className="text-emerald-400 font-bold">{fmtQty(c.litresSold)} L</span></span>
                  <span className="text-gray-400">Machine: <span className="text-theme-text font-bold">{ksh(c.machineSales)}</span></span>
                  <span className="text-gray-400">Expected: <span className="text-violet-400 font-bold">{ksh(c.expected)}</span></span>
                  <span className="text-gray-400">Difference: <span className={`${c.difference < 0 ? 'text-red-400' : 'text-emerald-400'} font-bold`}>{ksh(c.difference)}</span></span>
                </div>
              </div>
            ))}
            <div className="bg-white/[0.03] border border-theme-border rounded-lg p-2.5">
              <p className="text-[9px] uppercase tracking-wider text-theme-text-muted font-bold mb-1 flex items-center gap-1.5">
                <Calculator className="w-3 h-3 text-violet-400" /> Money position &amp; cash check
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 font-mono">
                <span className="text-gray-400">Premium: <span className="text-emerald-400 font-bold">{ksh(dayClose.premiumSales)}</span></span>
                <span className="text-gray-400">Diesel: <span className="text-violet-400 font-bold">{ksh(dayClose.dieselSales)}</span></span>
                <span className="text-gray-400">Accessories: <span className="text-theme-text font-bold">{ksh(dayClose.accSales)}</span></span>
                <span className="text-gray-400">Total sales: <span className="text-emerald-400 font-bold">{ksh(dayClose.totalSales)}</span></span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 font-mono mt-1">
                <span className="text-gray-400">− Expenses: <span className="text-red-400 font-bold">{ksh(dayClose.expensesTotal)}</span></span>
                <span className="text-gray-400">− Purchases: <span className="text-red-400 font-bold">{ksh(dayClose.purchasesTotal)}</span></span>
                <span className="text-gray-400">− Debts: <span className="text-amber-400 font-bold">{ksh(dayClose.debtsGiven)}</span></span>
                <span className="text-gray-400">+ Paid debts: <span className="text-emerald-400 font-bold">{ksh(dayClose.repaymentsAll)}</span></span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 font-mono mt-1">
                <span className="text-gray-400">Day total: <span className="text-theme-text font-bold">{ksh(dayClose.dayNet)}</span></span>
                <span className="text-gray-400">Into M-Pesa: <span className="text-violet-400 font-bold">{ksh(mpesaReceivedToday)}</span></span>
                <span className="text-gray-400">Counted: <span className="text-emerald-400 font-bold">{ksh(dayClose.counted)}</span></span>
                <span className="text-gray-400">Expected cash: <span className="text-theme-text font-bold">{ksh(dayClose.expectedCash)}</span></span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 font-mono mt-1">
                <span className="text-gray-400">Difference: <span className={`${Math.abs(dayClose.difference) <= 0.99 ? 'text-emerald-400' : dayClose.difference < 0 ? 'text-violet-400' : 'text-emerald-400'} font-bold`}>{dayClose.difference > 0 ? '+' : ''}{ksh(dayClose.difference)}</span></span>
                <span className="text-gray-400">Deposited: <span className="text-theme-text font-bold">{ksh(num(deposited))}</span></span>
                <span className="text-gray-400">Fees: <span className="text-theme-text font-bold">{ksh(num(transactionFee))}</span></span>
                <span className="text-gray-400">Fuel dip: <span className="text-emerald-400 font-bold">{fmtQty(num(fuelBalanceSuper))} / {fmtQty(num(fuelBalanceDiesel))} L</span></span>
              </div>
              {num(cashAtHand) > 0 && (
                <p className={`mt-1.5 text-[11px] font-bold ${Math.abs(dayClose.difference) <= 0.99 ? 'text-emerald-400' : dayClose.difference < 0 ? 'text-violet-400' : 'text-emerald-400'}`}>
                  {Math.abs(dayClose.difference) <= 0.99
                    ? '✓ Cash check passes — counted matches expected.'
                    : dayClose.difference < 0
                    ? `Short ${ksh(-dayClose.difference)} (violet) — counted is LOWER than expected. Confirm against your paper sheet before saving.`
                    : `Excess ${ksh(dayClose.difference)} (green) — counted is GREATER than expected. Confirm against your paper sheet before saving.`}
                </p>
              )}
            </div>
            {editingRecord && (
              <DayField label="Reason for correction" required>
                <input type="text" className={dayInputClass} value={correctionReason} onChange={e => setCorrectionReason(e.target.value)} placeholder="e.g. wrong stop figure keyed yesterday" />
              </DayField>
            )}
            {flags.some(f => f.tone === 'red') && (
              <div className="text-red-400 bg-red-500/[0.06] border border-red-500/30 rounded-lg px-3 py-2 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> Some flags are still active — double-check before saving.
              </div>
            )}
          </div>
        </FuelModal>
      )}

      {/* Add-customer shortcut — create a credit customer from the debts dropdowns */}
      {custModal.open && (
        <FuelModal
          title={custModal.for === 'repayment' ? 'Add credit customer (for repayment)' : 'Add credit customer'}
          icon={HandCoins}
          onClose={() => setCustModal({ open: false, for: 'debt' })}
          width="max-w-md"
          footer={
            <>
              <button type="button" onClick={() => setCustModal({ open: false, for: 'debt' })} className="px-3.5 py-2 rounded-lg text-xs font-bold text-gray-300 border border-theme-border hover:bg-white/[0.05] transition-colors cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={saveNewCustomer}
                disabled={ncBusy || !ncName.trim()}
                className="px-3.5 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" /> {ncBusy ? 'Saving…' : 'Add customer'}
              </button>
            </>
          }
        >
          <div className="text-xs space-y-3">
            <div className="bg-white/[0.03] border border-theme-border rounded-lg p-2.5">
              <span className="text-gray-400">Saved to station: <span className="text-theme-text font-bold">{station?.name || 'Unassigned'}</span></span>
            </div>
            <DayField label="Customer name" required>
              <input type="text" className={dayInputClass} value={ncName} onChange={e => setNcName(e.target.value)} placeholder="e.g. St. Peters School" />
            </DayField>
            <DayField label="Phone (optional)">
              <input type="text" className={dayInputClass} value={ncPhone} onChange={e => setNcPhone(e.target.value)} placeholder="e.g. 0712 345 678" />
            </DayField>
            <p className="text-[10px] text-gray-500">
              The customer starts with a zero balance. They are selected automatically once saved.
            </p>
            {ncError && <div className="text-[11px] text-red-400 bg-red-500/[0.06] border border-red-500/30 rounded-lg px-3 py-2">{ncError}</div>}
          </div>
        </FuelModal>
      )}

      {/* Add-expense-type shortcut — create a category from the expenses dropdown */}
      {ecModalOpen && (
        <FuelModal
          title="Add type of expense"
          icon={Tag}
          width="max-w-md"
          onClose={() => setEcModalOpen(false)}
          footer={
            <>
              <button type="button" onClick={() => setEcModalOpen(false)} className="px-3.5 py-2 rounded-lg text-xs font-bold text-gray-300 border border-theme-border hover:bg-white/[0.05] transition-colors cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={saveNewExpenseCategory}
                disabled={ecBusy || !ecName.trim()}
                className="px-3.5 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" /> {ecBusy ? 'Saving…' : 'Add type'}
              </button>
            </>
          }
        >
          <div className="text-xs space-y-3">
            <DayField label="Expense type name" required hint="e.g. Lunch meal, generator fuel, airtime">
              <input
                type="text"
                className={dayInputClass}
                value={ecName}
                onChange={e => setEcName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveNewExpenseCategory(); } }}
                placeholder="e.g. Lunch meal"
                autoFocus
              />
            </DayField>
            <p className="text-[10px] text-gray-500">
              Saved to your expense types and selected automatically for this expense.
            </p>
            {ecError && <div className="text-[11px] text-red-400 bg-red-500/[0.06] border border-red-500/30 rounded-lg px-3 py-2">{ecError}</div>}
          </div>
        </FuelModal>
      )}

      {/* Systematic day report — screen recap + PDF / Excel / CSV */}
      <FuelDailyReportModal report={dayReport} onClose={() => setDayReport(null)} />
    </FuelPageShell>
  );
}
