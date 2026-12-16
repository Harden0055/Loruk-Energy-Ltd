import React, { useMemo, useState } from 'react';
import {
  useCustomers,
  useDeliveries,
  useFleetExpenses,
  useTrucks,
} from '../lib/db';
import {
  useProcDrivers,
  useProcLoadingRecords,
  useProcTransporters,
  useProcTrucks,
} from '../lib/procurementDb';
import { formatCurrency, formatLitres } from '../lib/utils';
import { format } from 'date-fns';
import {
  Truck,
  MapPin,
  Download,
  ShieldCheck,
  User,
  Wrench,
  Plus,
  Package,
  Building2,
  History,
  ArrowRight,
  Fuel,
  ReceiptText,
} from 'lucide-react';
import { FLEET_EXPENSE_CATEGORIES, fleetCategory, fleetCategoryLabel } from '../lib/fleetLedger';
import {
  buildTruckLifecycle,
  findDriver,
  findTransporter,
  matchingProcTruckIds,
  normalizeTruckReg,
  resolveTruckAssignment,
  type TruckLifecycleEvent,
} from '../lib/truckLifecycle';
import TruckExpenseModal from '../components/TruckExpenseModal';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  Cell, 
  XAxis, 
  YAxis, 
  Tooltip, 
  AreaChart,
  Area
} from 'recharts';

const FALLBACK_REGISTRATIONS = [
  'KDE 179Y',
  'KDL 019S',
  'KCY 842Y',
  'KCF 119R',
  'KDW 028Y'
];

const FLEET_PRODUCTS = ['Diesel', 'Premium', 'Engine Oil', 'Brake Fluid', 'Greasing'] as const;

export default function TruckDashboard({ 
  truckReg, 
  onNavigateToTruck, 
  onBack,
  onNavigateToStation
}: { 
  truckReg?: string | null;
  onNavigateToTruck?: (reg: string) => void;
  onBack?: () => void;
  onNavigateToStation?: (id: string, name: string) => void;
}) {
  const { expenses: allExpenses, refresh: refreshExpenses } = useFleetExpenses();
  const { trucks, refresh: refreshTrucks } = useTrucks();
  const { loadingRecords } = useProcLoadingRecords();
  const { trucks: procTrucks } = useProcTrucks();
  const { transporters } = useProcTransporters();
  const { drivers } = useProcDrivers();
  const { deliveries } = useDeliveries();
  const { customers } = useCustomers();
  const [selectedProduct, setSelectedProduct] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [showExpenseModal, setShowExpenseModal] = useState(false);

  const CAR_REGISTRATIONS = useMemo(() => {
    return trucks.length > 0 ? trucks.map(t => t.registration) : FALLBACK_REGISTRATIONS;
  }, [trucks]);

  const truck = useMemo(
    () => trucks.find(t => t.registration === truckReg),
    [trucks, truckReg]
  );

  const expenses = useMemo(() => {
    return truckReg ? allExpenses.filter(e => e.carRegistration === truckReg) : allExpenses;
  }, [allExpenses, truckReg]);

  const assignment = useMemo(
    () => resolveTruckAssignment(truck, procTrucks),
    [truck, procTrucks]
  );
  const transporter = useMemo(
    () => findTransporter(assignment.transporterId, transporters),
    [assignment.transporterId, transporters]
  );
  const assignedDriver = useMemo(
    () => findDriver(assignment.driverId, drivers),
    [assignment.driverId, drivers]
  );

  const linkedLoadingRecords = useMemo(() => {
    if (!truckReg) return [];
    const ids = new Set(matchingProcTruckIds(truckReg, truck, procTrucks));
    return loadingRecords.filter(record => record.truckId && ids.has(record.truckId));
  }, [truckReg, truck, procTrucks, loadingRecords]);

  const linkedDeliveries = useMemo(() => {
    const reg = normalizeTruckReg(truckReg);
    if (!reg) return [];
    return deliveries.filter(d => normalizeTruckReg(d.truckRegistration) === reg);
  }, [truckReg, deliveries]);

  const lifecycleEvents = useMemo(
    () =>
      buildTruckLifecycle({
        loadingRecords: linkedLoadingRecords,
        deliveries: linkedDeliveries,
        expenses: truckReg ? expenses : [],
        customers,
        procTrucks,
      }),
    [linkedLoadingRecords, linkedDeliveries, expenses, customers, procTrucks, truckReg]
  );

  const lifecycleCounts = useMemo(
    () => ({
      loading: linkedLoadingRecords.length,
      deliveries: linkedDeliveries.length,
      fuelling: expenses.filter(e => fleetCategory(e) === 'fuel').length,
      otherExpenses: expenses.filter(e => fleetCategory(e) !== 'fuel').length,
    }),
    [linkedLoadingRecords.length, linkedDeliveries.length, expenses]
  );

  const displayedExpenses = useMemo(() => {
    let result = expenses;
    if (selectedProduct !== 'all') {
      const target = selectedProduct.toLowerCase().trim();
      result = result.filter(e => (e.product || 'Diesel').toLowerCase().trim() === target);
    }
    if (selectedCategory !== 'all') {
      result = result.filter(e => fleetCategory(e) === selectedCategory);
    }
    return result;
  }, [expenses, selectedProduct, selectedCategory]);

  const totalExpense = displayedExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalLitres = displayedExpenses.reduce((sum, e) => sum + (e.litres || 0), 0);
  const fuelSpend = displayedExpenses
    .filter(e => fleetCategory(e) === 'fuel')
    .reduce((sum, e) => sum + e.amount, 0);
  const runningSpend = totalExpense - fuelSpend;

  const categoryBreakdown = useMemo(() => {
    return FLEET_EXPENSE_CATEGORIES.map(cat => {
      const rows = displayedExpenses.filter(e => fleetCategory(e) === cat.value);
      return {
        value: cat.value,
        label: cat.label,
        amount: rows.reduce((sum, e) => sum + e.amount, 0),
        count: rows.length
      };
    }).filter(row => row.count > 0).sort((a, b) => b.amount - a.amount);
  }, [displayedExpenses]);

  // Per-station fuel consumption summary for this truck
  const stationFuelData = useMemo(() => {
    const map = new Map<string, { name: string; litres: number; amount: number }>();
    for (const e of displayedExpenses) {
      const name = (e.station || '').trim() || 'Unknown Station';
      const key = name.toLowerCase();
      const cur = map.get(key) || { name, litres: 0, amount: 0 };
      cur.litres += e.litres || 0;
      cur.amount += e.amount || 0;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.litres - a.litres);
  }, [displayedExpenses]);

  // Per-station badge colors (same palette as Fleet Consumption Logs):
  // Bungoma = indigo, Ndalu = violet, Junction = purple, Kapenguria = green,
  // everyone else gets a slightly different shade of green (deterministic).
  const getStationBadgeStyle = (stationName: string) => {
    const s = (stationName || '').toLowerCase();
    if (s.includes('bungoma')) return 'bg-indigo-500/15 text-indigo-400 border border-transparent hover:border-indigo-400/40';
    if (s.includes('ndalu')) return 'bg-violet-500/15 text-violet-400 border border-transparent hover:border-violet-400/40';
    if (s.includes('junction')) return 'bg-purple-500/15 text-purple-400 border border-transparent hover:border-purple-400/40';
    if (s.includes('kapenguria')) return 'bg-emerald-500/15 text-emerald-400 border border-transparent hover:border-emerald-400/40';
    const greens = [
      'bg-emerald-500/15 text-emerald-400 border border-transparent hover:border-emerald-400/40',
      'bg-emerald-600/15 text-emerald-500 border border-transparent hover:border-emerald-500/40',
      'bg-green-500/15 text-green-400 border border-transparent hover:border-green-400/40',
      'bg-emerald-400/15 text-emerald-300 border border-transparent hover:border-emerald-300/40',
      'bg-green-600/15 text-green-500 border border-transparent hover:border-green-500/40',
    ];
    let hash = 0;
    for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    return greens[hash % greens.length];
  };

  const vehicleSpendData = useMemo(() => {
    return CAR_REGISTRATIONS.map(car => {
      // Use allExpenses to compare all vehicles
      const carExpenses = allExpenses.filter(e => e.carRegistration === car);
      const amount = carExpenses.reduce((sum, e) => sum + e.amount, 0);
      return {
        name: car,
        amount,
        isCurrent: car === truckReg
      };
    });
  }, [allExpenses, truckReg]);

  const timelineChartData = useMemo(() => {
    const sorted = [...expenses].sort((a, b) => a.date - b.date);
    const grouped: { [key: string]: { dateStr: string; amount: number } } = {};
    
    sorted.forEach(e => {
        const dateStr = format(e.date, 'MMM dd');
        if (!grouped[dateStr]) grouped[dateStr] = { dateStr, amount: 0 };
        grouped[dateStr].amount += e.amount;
    });

    return Object.values(grouped).slice(-10);
  }, [expenses]);

  const getProductBadgeStyle = (productName?: string) => {
    const p = (productName || 'Diesel').toLowerCase();
    if (p.includes('engine oil')) {
      return 'bg-[#6366F1]/15 text-[#818CF8] border border-transparent hover:border-[#818CF8]/40';
    }
    if (p.includes('brake fluid')) {
      return 'bg-amber-500/15 text-amber-300 border border-transparent hover:border-amber-400/40';
    }
    if (p.includes('greasing')) {
      return 'bg-cyan-500/15 text-cyan-300 border border-transparent hover:border-cyan-400/40';
    }
    if (p.includes('premium') || p.includes('super')) {
      return 'bg-teal-500/15 text-teal-300 border border-transparent hover:border-teal-400/40';
    }
    return 'bg-emerald-500/15 text-emerald-400 border border-transparent hover:border-emerald-400/40';
  };

  return (
    <div className="space-y-6 animate-fade-in font-sans p-2">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          {onBack && (
            <button 
              onClick={onBack}
              className="px-3 py-1.5 glass-panel hover:bg-white/5 dark:hover:bg-blue-900 border border-theme-border text-theme-text-muted text-sm font-semibold rounded-lg flex items-center gap-2 transition-colors cursor-pointer shadow-sm"
              title="Go Back"
            >
              &larr; Back
            </button>
          )}
          <h2 className="text-2xl font-bold tracking-tight text-theme-text">Truck Dashboard</h2>
        </div>
        <button className="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:border-emerald-400 px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 cursor-pointer transition-colors shadow-sm">
           <Download className="w-4 h-4" /> Export Report
        </button>
      </div>
      
       {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel border border-transparent hover:border-[#6366F1]/50 bg-[#4338CA]/[0.03] p-4 rounded-xl transition-colors">
           <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Total Spend</p>
           <h3 className="text-xl font-black font-mono text-[#4338CA] mt-2">{formatCurrency(totalExpense)}</h3>
        </div>
        <div className="glass-panel border border-transparent hover:border-emerald-400/50 bg-emerald-500/[0.03] p-4 rounded-xl transition-colors">
           <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Fuel</p>
           <h3 className="text-xl font-black font-mono text-[#059669] mt-2">{formatCurrency(fuelSpend)}</h3>
        </div>
        <div className="glass-panel border border-transparent hover:border-amber-400/50 bg-amber-500/[0.03] p-4 rounded-xl transition-colors">
           <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Other Expenses</p>
           <h3 className="text-xl font-black font-mono text-amber-300 mt-2">{formatCurrency(runningSpend)}</h3>
        </div>
        <div className="glass-panel border border-transparent hover:border-emerald-400/50 bg-emerald-500/[0.03] p-4 rounded-xl transition-colors">
           <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Litres</p>
           <h3 className="text-xl font-black font-mono text-[#059669] mt-2">{totalLitres.toLocaleString()} <span className="text-xs font-sans font-bold">L</span></h3>
        </div>
      </div>

      {truck && (
        <div className="glass-panel border border-theme-border rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-theme-text flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#4338CA]" /> {truck.registration}
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${truck.status === 'active' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-gray-500/15 text-gray-400'}`}>
                  {truck.status === 'active' ? 'Active' : 'Inactive'}
                </span>
                {transporter && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                    {transporter.name} · {transporter.code}
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-theme-text-muted mt-0.5">
                {transporter
                  ? `${transporter.name}${transporter.contactPerson ? ` · Contact: ${transporter.contactPerson}` : ''}`
                  : 'Own fleet / unassigned transporter'}
                {' · '}
                {assignedDriver?.name || truck.driverName || 'No driver assigned'}
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-5 gap-y-2 text-xs">
              <InfoPill icon={<Building2 className="w-3.5 h-3.5" />} label="Transporter" value={transporter?.name || 'Unassigned'} />
              <InfoPill icon={<User className="w-3.5 h-3.5" />} label="Driver" value={assignedDriver?.name || truck.driverName || '—'} />
              <InfoPill icon={<MapPin className="w-3.5 h-3.5" />} label="Phone" value={assignedDriver?.phone || truck.driverPhone || '—'} />
              <InfoPill icon={<ShieldCheck className="w-3.5 h-3.5" />} label="Licence" value={assignedDriver?.licenseNumber || truck.driverLicence || '—'} />
              <InfoPill icon={<ShieldCheck className="w-3.5 h-3.5" />} label="Insurance" value={truck.insuranceExpiry ? format(truck.insuranceExpiry, 'dd MMM yyyy') : '—'} />
              <InfoPill icon={<Wrench className="w-3.5 h-3.5" />} label="Next Service" value={truck.nextServiceDate ? format(truck.nextServiceDate, 'dd MMM yyyy') : '—'} />
            </div>
          </div>
        </div>
      )}

      {/* Truck lifecycle: loading -> delivery -> station fuelling / expenses */}
      <div className="glass-panel border border-theme-border rounded-xl overflow-hidden" id="truck-lifecycle-panel">
        <div className="p-4 border-b border-theme-border bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-theme-text flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-400" />
              Truck Lifecycle
              {truckReg && <span className="font-mono text-xs text-[#818CF8]">{truckReg}</span>}
            </h3>
            <p className="text-[11px] text-theme-text-muted mt-0.5">
              Loading &amp; dispatch → customer station delivery → fuelling and expenses
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
            <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/25">
              {lifecycleCounts.loading} Loading
            </span>
            <span className="px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/25">
              {lifecycleCounts.deliveries} Deliveries
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
              {lifecycleCounts.fuelling} Fuelling
            </span>
            <span className="px-2.5 py-1 rounded-full bg-slate-500/10 text-slate-300 border border-slate-500/25">
              {lifecycleCounts.otherExpenses} Other Expenses
            </span>
          </div>
        </div>

        {lifecycleEvents.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-theme-text-muted">
            No lifecycle events recorded for {truckReg || 'this truck'} yet.
            <p className="text-[11px] mt-1">
              Loading records from Procurement, deliveries assigned to this truck, and fleet fuelling/expenses will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/5 max-h-[460px] overflow-y-auto" id="truck-lifecycle-events">
            {lifecycleEvents.map(event => (
              <LifecycleRow key={event.id} event={event} />
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="glass-panel border border-transparent hover:border-emerald-400/50 bg-emerald-500/[0.03] p-4 rounded-xl lg:col-span-2">
           <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Consumption by Station</p>
           {stationFuelData.length === 0 ? (
             <p className="text-xs text-theme-text-muted py-2">No fuel consumed yet.</p>
           ) : (
             <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
               {stationFuelData.map(st => (
                 <div key={st.name}>
                   <div className="flex items-center justify-between gap-2">
                     <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold truncate transition-all cursor-default ${getStationBadgeStyle(st.name)}`}>
                       {st.name}
                     </span>
                     <span className="font-mono text-sm font-bold text-emerald-400 whitespace-nowrap">
                       {st.litres.toLocaleString('en-US', { maximumFractionDigits: 2 })} L
                     </span>
                   </div>
                   <div className="h-1 mt-1.5 rounded-full bg-white/5 overflow-hidden">
                     <div
                       className="h-full rounded-full bg-emerald-500/60 transition-all"
                       style={{ width: `${totalLitres > 0 ? Math.max(2, (st.litres / totalLitres) * 100) : 0}%` }}
                     />
                   </div>
                 </div>
               ))}
             </div>
           )}
        </div>
        <div className="glass-panel border border-theme-border p-4 rounded-xl">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Expense Breakdown</p>
          {categoryBreakdown.length === 0 ? (
            <p className="text-xs text-theme-text-muted py-2">No expenses recorded.</p>
          ) : (
            <div className="space-y-2">
              {categoryBreakdown.map(row => (
                <div key={row.value} className="flex items-center justify-between text-xs">
                  <span className="text-theme-text-muted">{row.label}</span>
                  <span className="font-mono font-bold text-theme-text">{formatCurrency(row.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

       <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel border border-[#4338CA]/30 p-5 rounded-xl">
            <h3 className="font-bold text-lg mb-4 text-[#4338CA]">Spend by Truck</h3>
            <div className="h-56 relative overflow-hidden" >
                <ResponsiveContainer width="100%" height="100%"  minWidth={1} minHeight={1}>
                    <BarChart data={vehicleSpendData}>
                        <XAxis dataKey="name" stroke="#9ca3af" tickLine={false} />
                        <YAxis stroke="#9ca3af" tickLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#09090b', color: '#f3f4f6', border: '1px solid rgba(67, 56, 202,0.4)', borderRadius: '8px', fontSize: '12px' }}
                          formatter={(value: number) => [formatCurrency(value), 'Spend']} 
                        />
                        <Bar dataKey="amount" radius={[4, 4, 0, 0]}>
                          {vehicleSpendData.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.isCurrent ? "#059669" : "#4338CA"} />
                          ))}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </div>
        <div className="glass-panel border border-[#4338CA]/30 p-5 rounded-xl">
            <h3 className="font-bold text-lg mb-4 text-[#059669]">Spend Trend</h3>
            <div className="h-56 relative overflow-hidden" >
                <ResponsiveContainer width="100%" height="100%"  minWidth={1} minHeight={1}>
                    <AreaChart data={timelineChartData}>
                        <XAxis dataKey="dateStr" stroke="#9ca3af" tickLine={false} />
                        <YAxis stroke="#9ca3af" tickLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#09090b', color: '#f3f4f6', border: '1px solid rgba(5,150,105,0.4)', borderRadius: '8px', fontSize: '12px' }}
                          formatter={(value: number) => [formatCurrency(value), 'Expenditure']}
                        />
                        <Area dataKey="amount" fill="rgba(67, 56, 202,0.35)" stroke="#4338CA" strokeWidth={2} />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </div>
       </div>

       <div className="glass-panel rounded-xl border border-theme-border overflow-hidden mt-6 shadow-[0_0_15px_rgba(79, 70, 229,0.15)]">
        <div className="p-3.5 border-b border-theme-border flex flex-wrap items-center justify-between gap-3 bg-white/[0.02]">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-base text-slate-200">Expense History</h3>
            <span className="text-xs font-mono text-slate-400">
              ({displayedExpenses.length} {displayedExpenses.length === 1 ? 'log' : 'logs'})
            </span>
            {selectedProduct !== 'all' && (
              <span className="text-[10px] font-semibold text-slate-100 bg-[#4338CA]/15 border border-[#4338CA]/30 px-2 py-0.5 rounded">
                Viewing {selectedProduct} Only
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <label className="text-xs font-semibold text-slate-400">Type:</label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="px-2.5 py-1 bg-black border border-theme-border rounded-lg text-xs font-bold text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#4338CA] shadow-sm cursor-pointer"
              >
                <option value="all" className="bg-black text-slate-200">All Types ({expenses.length})</option>
                {FLEET_EXPENSE_CATEGORIES.map(cat => {
                  const count = expenses.filter(e => fleetCategory(e) === cat.value).length;
                  return (
                    <option key={`td-cat-${cat.value}`} value={cat.value} className="bg-black text-slate-200">
                      {cat.label} ({count})
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-xs font-semibold text-slate-400">Product:</label>
              <select
                value={selectedProduct}
                onChange={(e) => setSelectedProduct(e.target.value)}
                className="px-2.5 py-1 bg-black border border-[#4338CA]/40 rounded-lg text-xs font-bold text-[#4338CA] focus:outline-none focus:ring-1 focus:ring-[#4338CA] shadow-sm cursor-pointer"
              >
                <option value="all" className="bg-black text-slate-200">All Products ({expenses.length})</option>
                {FLEET_PRODUCTS.map((prod) => {
                  const count = expenses.filter(e => (e.product || 'Diesel').toLowerCase().trim() === prod.toLowerCase().trim()).length;
                  return (
                    <option key={`td-prod-${prod}`} value={prod} className="bg-black text-slate-200">
                      {prod} ({count})
                    </option>
                  );
                })}
              </select>
            </div>

            {(selectedProduct !== 'all' || selectedCategory !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedProduct('all');
                  setSelectedCategory('all');
                }}
                className="text-[11px] text-slate-400 hover:text-white underline cursor-pointer ml-1"
              >
                Reset
              </button>
            )}

            {truckReg && (
              <button
                type="button"
                onClick={() => setShowExpenseModal(true)}
                className="flex items-center gap-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 hover:border-emerald-400 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-sm"
                title={`Add an expense for ${truckReg}`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Expense
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="modern-table">
            <thead>
              <tr className="modern-tr">
                <th className="modern-th">Date</th>
                <th className="modern-th">Truck Reg</th>
                <th className="modern-th">Station</th>
                <th className="modern-th">Product</th>
                <th className="modern-th">Type</th>
                <th className="modern-th">Litres / Qty</th>
                <th className="modern-th">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {displayedExpenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-400">
                    No expenses found for this filter.
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProduct('all');
                        setSelectedCategory('all');
                      }}
                      className="ml-2 text-indigo-400 hover:underline cursor-pointer font-semibold"
                    >
                      Clear filter
                    </button>
                  </td>
                </tr>
              ) : (
                [...displayedExpenses].sort((a, b) => b.date - a.date).map(e => {
                  const stationClass = getStationBadgeStyle(e.station);

                  return (
                    <tr key={e.id} className="hover:bg-white/5 transition-colors">
                      <td className="modern-td">{format(e.date, 'MMM d, yyyy')}</td>
                      <td className="px-4 py-3 font-semibold text-[#4338CA] hover:text-indigo-300 cursor-pointer hover:underline font-bold transition-colors" onClick={() => onNavigateToTruck?.(e.carRegistration)}>{e.carRegistration}</td>
                      <td className="modern-td">
                        {e.station && (
                          <button
                            type="button"
                            onClick={() => onNavigateToStation?.(e.station, e.station)}
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold transition-all cursor-pointer ${stationClass}`}
                            title={`Open ${e.station} Dashboard`}
                          >
                            <span>{e.station}</span>
                          </button>
                        )}
                      </td>
                      <td className="modern-td">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${getProductBadgeStyle(e.product)}`}>
                          {e.product || 'Diesel'}
                        </span>
                      </td>
                      <td className="modern-td">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 text-slate-300 border border-white/10">
                          {fleetCategoryLabel(e.category)}
                        </span>
                        {e.notes && (
                          <div className="text-[10px] text-slate-500 mt-1 truncate max-w-[180px]" title={e.notes}>{e.notes}</div>
                        )}
                      </td>
                      <td className="modern-td">{e.litres ? `${e.litres.toLocaleString()} ${e.product === 'Greasing' ? 'serv' : 'L'}` : '-'}</td>
                      <td className="modern-td">
                        <span className="!text-[#4338CA] font-mono font-bold text-base tabular-nums">{formatCurrency(e.amount)}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showExpenseModal && truckReg && (
        <TruckExpenseModal
          truckReg={truckReg}
          onClose={() => setShowExpenseModal(false)}
          onSaved={() => {
            refreshExpenses();
            refreshTrucks();
          }}
        />
      )}
    </div>
  );
}

function LifecycleRow({ event }: { event: TruckLifecycleEvent }) {
  const tone =
    event.type === 'loading'
      ? {
          icon: Package,
          wrap: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
          badge: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
          label: 'Loading',
        }
      : event.type === 'delivery'
        ? {
            icon: Truck,
            wrap: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
            badge: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25',
            label: 'Delivery',
          }
        : event.type === 'fuelling'
          ? {
              icon: Fuel,
              wrap: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
              badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
              label: 'Fuelling',
            }
          : {
              icon: ReceiptText,
              wrap: 'bg-slate-500/15 text-slate-300 border-slate-500/25',
              badge: 'bg-slate-500/10 text-slate-300 border-slate-500/25',
              label: 'Expense',
            };
  const Icon = tone.icon;
  return (
    <div className="px-4 py-3 hover:bg-white/[0.02] transition-colors">
      <div className="flex items-start gap-3">
        <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${tone.wrap}`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-theme-text">{event.title}</span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${tone.badge}`}>
              {tone.label}
            </span>
            {event.status && (
              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-white/5 text-slate-300 border border-white/10">
                {event.status}
              </span>
            )}
            <span className="text-[11px] text-theme-text-muted ml-auto whitespace-nowrap">
              {event.date ? format(event.date, 'dd MMM yyyy') : '—'}
            </span>
          </div>
          <p className="text-xs text-theme-text-muted mt-0.5">{event.subtitle}</p>
          {event.route && (
            <p className="text-[11px] text-theme-text-muted mt-1 flex items-center gap-1">
              <MapPin className="w-3 h-3 shrink-0" /> {event.route}
            </p>
          )}
          {event.lines.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {event.lines.map((line, idx) => (
                <span
                  key={`${event.id}-line-${idx}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/5 text-slate-200 border border-white/10"
                >
                  <Package className="w-3 h-3 text-theme-text-muted" />
                  {line.label}
                  {line.quantity != null && line.quantity > 0 && (
                    <span className="font-mono text-emerald-400">
                      {line.unit === 'L'
                        ? `${formatLitres(line.quantity)} L`
                        : `${line.quantity.toLocaleString()} ${line.unit || ''}`}
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
          {event.type === 'fuelling' && event.rate != null && event.rate > 0 && (
            <p className="text-[10px] text-theme-text-muted mt-1">
              Rate: {formatCurrency(event.rate)}/L
              {event.litres ? ` · ${formatLitres(event.litres)} L` : ''}
            </p>
          )}
          {event.notes && (
            <p className="text-[11px] text-theme-text-muted mt-1 italic line-clamp-2" title={event.notes}>
              {event.notes}
            </p>
          )}
        </div>
        {event.amount != null && (
          <div className="text-right shrink-0">
            <div
              className={`font-mono text-sm font-bold ${
                event.type === 'delivery'
                  ? 'text-emerald-400'
                  : event.type === 'fuelling'
                    ? 'text-[#818CF8]'
                    : 'text-amber-300'
              }`}
            >
              {formatCurrency(event.amount)}
            </div>
            <div className="text-[10px] text-theme-text-muted">
              {event.type === 'delivery' ? 'delivery value' : event.type === 'fuelling' ? 'fuelling' : 'expense'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function InfoPill({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span className="text-theme-text-muted shrink-0">{icon}</span>
      <span className="text-theme-text-muted">{label}:</span>
      <span className="font-semibold text-theme-text truncate">{value}</span>
    </div>
  );
}

