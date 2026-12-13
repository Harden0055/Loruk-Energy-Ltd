import React, { useMemo } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer 
} from 'recharts';
import { formatCurrency, formatLitres, formatReportDate } from '../lib/utils';
import { formatProductLabel } from '../lib/productCatalog';
import { useDeliveries, usePayments, useFleetExpenses, useCustomers } from '../lib/db';
import { useProducts } from '../lib/operationsDb';
import { Search, Plus, Trash2, Check, X, Edit2, SlidersHorizontal, ChevronDown, ChevronUp, Fuel, DollarSign, Truck } from 'lucide-react';

interface Transaction {
  id: string;
  kind: 'delivery' | 'payment' | 'fleet';
  date: number;
  partyName: string;
  partyId?: string;
  isCustomer: boolean;
  isTruck: boolean;
  title: string;
  detail: string;
  litres?: number;
  amount: number;
  station: string;
  createdBy: string;
  receiptImage?: string;
  receiptText?: string;
}

// Format helpers
const formatLitresSafe = (litres: number | undefined) => 
  litres !== undefined && litres > 0 ? formatLitres(litres) : '-';
const formatCurrencySafe = (amount: number) => 
  amount >= 0 ? formatCurrency(amount) : formatCurrency(Math.abs(amount));

export function FuelVisualizationTable() {
  const { deliveries, loading: delLoading } = useDeliveries();
  const { payments, loading: payLoading } = usePayments();
  const { expenses, loading: expLoading } = useFleetExpenses();
  const { customers } = useCustomers();
  const { data: products } = useProducts();

  const uniqueProducts = useMemo(() => {
    return Object.values(
      (products || []).reduce((acc, p) => {
        const key = p.name.trim().toLowerCase();
        if (!acc[key]) acc[key] = p;
        return acc;
      }, {} as Record<string, any>)
    );
  }, [products]);

  // Combine all transactions
  const allTransactions = useMemo(() => {
    const transactions: Transaction[] = [];

    // Deliveries
    deliveries.forEach((d: any) => {
      const cust = customers.find((c: any) => c.id === d.customerId);
      const prodName = d.productType ? `${formatProductLabel(d.productType)} Fuel` : 'Fuel Delivery';
      transactions.push({
        id: `del-${d.id}`,
        kind: 'delivery',
        date: d.date || 0,
        partyName: cust?.name || d.customerId || 'Customer',
        partyId: d.customerId,
        isCustomer: true,
        isTruck: false,
        title: 'Customer Delivery',
        detail: prodName,
        litres: d.litres || (d.superLitres || 0) + (d.dieselLitres || 0) || 0,
        amount: d.totalAmount || 0,
        station: (d as any).station || 'Ndalu',
        createdBy: d.createdBy || 'Cashier'
      });
    });

    // Payments
    payments.forEach((p: any) => {
      const cust = customers.find((c: any) => c.id === p.customerId);
      transactions.push({
        id: `pay-${p.id}`,
        kind: 'payment',
        date: p.date || 0,
        partyName: cust?.name || p.customerId || 'Customer',
        partyId: p.customerId,
        isCustomer: true,
        isTruck: false,
        title: 'Payment Received',
        detail: 'Account Settlement',
        litres: undefined,
        amount: p.amount || 0,
        station: (p as any).station || 'Accounts',
        createdBy: p.createdBy || 'Cashier',
        receiptImage: p.receiptImage,
        receiptText: p.receiptText
      });
    });

    // Fleet Expenses
    expenses.forEach((e: any) => {
      transactions.push({
        id: `exp-${e.id}`,
        kind: 'fleet',
        date: e.date || 0,
        partyName: e.carRegistration || 'Fleet Truck',
        partyId: e.carRegistration,
        isCustomer: false,
        isTruck: true,
        title: 'Fleet Expense',
        detail: e.station ? `${e.station} Station` : 'Fleet fuelling',
        litres: e.litres || 0,
        amount: e.amount || 0,
        station: e.station || 'Station',
        createdBy: e.createdBy || 'Attendant',
        receiptImage: e.receiptImage,
        receiptText: e.receiptText
      });
    });

    return transactions.sort((a, b) => b.date - a.date);
  }, [deliveries, payments, expenses, customers]);

  // --- Summary Stats ---
  const totalVolume = useMemo(() => 
    allTransactions.reduce((sum, t) => sum + (t.litres || 0), 0), 
    [allTransactions]
  );

  const totalAmount = useMemo(() => 
    allTransactions.reduce((sum, t) => sum + t.amount, 0), 
    [allTransactions]
  );

  // Product mix by family
  const productMix = useMemo(() => {
    const mix = new Map<string, { label: string; volume: number; tone: string }>();
    
    allTransactions.forEach(d => {
      const pt = (d.detail || '').toLowerCase();
      let label = 'Other';
      let tone = 'slate';

      if (pt.includes('diesel')) {
        label = 'Diesel';
        tone = 'emerald';
      } else if (pt.includes('super') || pt.includes('premium')) {
        label = 'Super (Premium)';
        tone = 'violet';
      } else if (pt.includes('oil')) {
        label = 'Engine Oil';
        tone = 'orange';
      } else if (pt.includes('brake')) {
        label = 'Brake Fluid';
        tone = 'orange';
      } else if (pt.includes('greas') || pt.includes('lubricant')) {
        label = 'Greasing';
        tone = 'orange';
      }

      const volume = d.litres || 0;
      const entry = mix.get(label) || { label, volume: 0, tone };
      entry.volume += volume;
      mix.set(label, entry);
    });

    return Array.from(mix.entries())
      .map(([key, r]) => ({ key, ...r }))
      .filter(r => r.volume > 0)
      .sort((a, b) => b.volume - a.volume);
  }, [allTransactions]);

  // Top customers by delivery volume
  const customerVolumes = useMemo(() => {
    const byCustomer = new Map<string, { name: string; litres: number }>();
    
    allTransactions.forEach(d => {
      if (d.isCustomer) {
        const name = d.partyName;
        const entry = byCustomer.get(d.partyId || '') || { name, litres: 0 };
        entry.litres += d.litres || 0;
        byCustomer.set(d.partyId || '', entry);
      }
    });

    return Array.from(byCustomer.values())
      .sort((a, b) => b.litres - a.litres)
      .slice(0, 10); // Top 10
  }, [allTransactions]);

  // Fleet expenses by truck
  const fleetByTruck = useMemo(() => {
    const byTruck = new Map<string, { registration: string; totalAmount: number; totalLitres: number }>();
    
    allTransactions.filter(t => t.isTruck).forEach(d => {
      const reg = d.partyName;
      const entry = byTruck.get(reg) || { registration: reg, totalAmount: 0, totalLitres: 0 };
      entry.totalAmount += d.amount;
      entry.totalLitres += d.litres || 0;
      byTruck.set(reg, entry);
    });

    return Array.from(byTruck.values())
      .sort((a, b) => b.totalAmount - a.totalAmount)
      .slice(0, 8);
  }, [allTransactions]);

  return (
    <div className="space-y-6">
      {/* Summary Cards Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-sm transition-colors">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Total Volume Delivered</p>
              <p className="text-3xl sm:text-4xl font-extrabold font-mono text-theme-text">{formatLitres(totalVolume)} L</p>
            </div>
            <div className="p-3 rounded-xl shrink-0 bg-[#4338CA]/10">
              <svg className="w-5 h-5 text-[#4338CA]" viewBox="0 0 24 24">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
              </svg>
            </div>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-sm transition-colors">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Total Amount (KES)</p>
              <p className="text-3xl sm:text-4xl font-extrabold font-mono text-[#4338CA]">{formatCurrency(totalAmount)}</p>
            </div>
            <div className="p-3 rounded-xl shrink-0 bg-emerald-500/10">
              <svg className="w-5 h-5 text-emerald-400" viewBox="0 0 24 24">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
              </svg>
            </div>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-sm transition-colors">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Top Customers</p>
              <p className="text-3xl sm:text-4xl font-extrabold font-mono text-violet-400">{customerVolumes.length}</p>
            </div>
            <div className="p-3 rounded-xl shrink-0 bg-violet-500/10">
              <svg className="w-5 h-5 text-violet-400" viewBox="0 0 24 24">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
              </svg>
            </div>
          </div>
        </div>
      </div>

      {/* Product Mix Horizontal Bar Chart */}
      <div className="glass-panel p-6 rounded-xl border border-theme-border shadow-sm transition-colors">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-[#A1A1AA] uppercase tracking-wider flex items-center gap-2">
            <span 
              className="w-2 h-2 rounded-full shadow-sm" 
              style={{ backgroundColor: '#6366F1', boxShadow: `0 0 8px #6366F1` }}
            />
            Product Mix by Volume
          </h2>
          <span className="text-xs text-gray-500 font-mono">Top {productMix.length} product types</span>
        </div>
        <div className="h-[260px] w-full text-xs relative overflow-hidden">
          <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
            <BarChart data={productMix} layout="vertical" margin={{ left: 10, right: 10, top: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.03)" horizontal={false} />
              <XAxis type="number" stroke="#71717A" tickLine={false} axisLine={false} hide />
              <YAxis dataKey="name" type="category" tick={(props: any) => (
                <text 
                  x={props.x} 
                  y={props.y} 
                  dy={4} 
                  textAnchor="end" 
                  fill="#9ca3af" 
                  fontSize={10} 
                >
                  {props.children}
                </text>
              )} stroke="#71717A" tickLine={false} axisLine={false} width={160} />
              <Tooltip 
                contentStyle={{ backgroundColor: 'rgba(10, 10, 14, 0.98)', color: '#FFFFFF', border: '1px solid rgba(255, 255, 255, 0.12)', borderRadius: '12px' }} 
                cursor={{fill: '#6366F115', opacity: 0.2}} 
              />
              <Bar dataKey="volume" fill="#6366F1" radius={[0, 4, 4, 0]} barSize={12} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Top Customers Live Chart */}
      <div className="glass-panel p-6 rounded-xl border border-theme-border shadow-sm transition-colors">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-[#A1A1AA] uppercase tracking-wider flex items-center gap-2">
            <span 
              className="w-2 h-2 rounded-full shadow-sm" 
              style={{ backgroundColor: '#4F46E5', boxShadow: `0 0 8px #4F46E5` }}
            />
            Top Customers by Volume
          </h2>
          <span className="text-xs text-gray-500 font-mono">Top {customerVolumes.length} customers</span>
        </div>
        <div className="h-[260px] w-full text-xs relative overflow-hidden">
          <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
            <BarChart data={customerVolumes} layout="vertical" margin={{ left: 10, right: 10, top: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.03)" horizontal={false} />
              <XAxis type="number" stroke="#71717A" tickLine={false} axisLine={false} hide />
              <YAxis dataKey="name" type="category" tick={(props: any) => (
                <text 
                  x={props.x} 
                  y={props.y} 
                  dy={4} 
                  textAnchor="end" 
                  fill="#9ca3af" 
                  fontSize={10} 
                >
                  {props.children}
                </text>
              )} stroke="#71717A" tickLine={false} axisLine={false} width={180} />
              <Tooltip 
                contentStyle={{ backgroundColor: 'rgba(10, 10, 14, 0.98)', color: '#FFFFFF', border: '1px solid rgba(255, 255, 255, 0.12)', borderRadius: '12px' }} 
                cursor={{fill: '#4F46E515', opacity: 0.2}} 
              />
              <Bar dataKey="litres" fill="#4F46E5" radius={[0, 4, 4, 0]} barSize={12} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Fleet Expenses by Truck */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel p-6 rounded-xl border border-theme-border shadow-sm transition-colors">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#A1A1AA] uppercase tracking-wider flex items-center gap-2">
              <span 
                className="w-2 h-2 rounded-full shadow-sm" 
                style={{ backgroundColor: '#0891B2', boxShadow: `0 0 8px #0891B2` }}
              />
              Fleet Expenses by Truck
            </h2>
          </div>
          <div className="h-[200px] w-full text-xs relative overflow-hidden">
            <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
              <BarChart data={fleetByTruck} layout="vertical" margin={{ left: 10, right: 10, top: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.03)" horizontal={false} />
                <XAxis type="number" stroke="#71717A" tickLine={false} axisLine={false} hide />
                <YAxis dataKey="registration" type="category" tick={(props: any) => (
                  <text 
                    x={props.x} 
                    y={props.y} 
                    dy={4} 
                    textAnchor="end" 
                    fill="#9ca3af" 
                    fontSize={10} 
                  >
                    {props.children}
                  </text>
                )} stroke="#71717A" tickLine={false} axisLine={false} width={100} />
                <Tooltip 
                  contentStyle={{ backgroundColor: 'rgba(10, 10, 14, 0.98)', color: '#FFFFFF', border: '1px solid rgba(255, 255, 255, 0.12)', borderRadius: '12px' }} 
                  cursor={{fill: '#0891B215', opacity: 0.2}} 
                />
                <Bar dataKey="totalAmount" fill="#0891B2" radius={[0, 4, 4, 0]} barSize={12} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recent Transactions Table */}
        <div className="glass-panel p-6 rounded-xl border border-theme-border shadow-sm transition-colors">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#A1A1AA] uppercase tracking-wider flex items-center gap-2">
              <span 
                className="w-2 h-2 rounded-full shadow-sm" 
                style={{ backgroundColor: '#F59E0B', boxShadow: `0 0 8px #F59E0B` }}
              />
              Recent Transactions
            </h2>
            <span className="text-xs text-gray-500 font-mono">All types</span>
          </div>
          
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-theme-border bg-black/20">
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider">Type</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider">Party/Truck</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider">Details</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider">Litres</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider">Amount (KES)</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider">Date</th>
                </tr>
              </thead>
              <tbody>
                {allTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-gray-500">No transactions recorded yet.</td>
                  </tr>
                ) : (
                  allTransactions.slice(0, 15).map((tx, idx) => (
                    <tr key={tx.id} className="border-b border-gray-800/50 hover:bg-black/30 transition-colors">
                      <td className="text-xs text-gray-400">
                        <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${ 
                          tx.kind === 'delivery' ? 'bg-[#4338CA]/15 text-[#4338CA]/30' :
                          tx.kind === 'payment' ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' :
                          tx.kind === 'fleet' ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30' :
                          'bg-slate-500/15 text-slate-300 border border-slate-600/30'
                        }`}>
                          {tx.kind === 'delivery' && <Fuel className="w-2.5 h-2.5" />}{' '}Delivery
                          {tx.kind === 'payment' && <DollarSign className="w-2.5 h-2.5" />}{' '}Payment
                          {tx.kind === 'fleet' && <Truck className="w-2.5 h-2.5" />}{' '}Fleet
                        </span>
                      </td>
                      <td className="text-xs text-gray-300 font-medium truncate">
                        {tx.partyName}
                      </td>
                      <td className="text-xs text-gray-400 truncate">
                        {tx.detail}
                      </td>
                      <td className="text-xs font-mono text-gray-300">
                        {formatLitresSafe(tx.litres)}
                      </td>
                      <td className="text-xs font-mono">
                        {formatCurrencySafe(tx.amount)}
                      </td>
                      <td className="text-xs text-gray-400 font-mono">
                        {tx.date > 0 ? formatReportDate(tx.date) : 'Recent'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}