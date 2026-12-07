/**
 * FuelSuite — Paid Debts (read-only view).
 *
 * Debt repayments are recorded and edited only in Daily Fuel Records. This
 * page reports repayments received and each customer's remaining balance.
 */
import React, { useMemo, useState } from 'react';
import {
  Banknote, TrendingUp, CheckCircle2, UserRound, Lock,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';
import {
  useFuelCreditCustomers, useFuelCreditTxs,
} from '../../lib/fuelDb';
import { useFuelDateRange } from './fuelShared';
import { useFuelStationScope } from './fuelStationContext';
import {
  FuelPageShell, FuelSection, FuelKpiGrid, FuelTable, FuelSearch, FuelBadge,
  FuelStationBadge, FuelUnassignedNotice, FuelExportButton,
  stationCsvLabel, ksh, fmtDate,
} from './fuelShared';

const BAR_COLORS = ['#34D399', '#6366F1', '#8B5CF6', '#F59E0B', '#38BDF8', '#A3E635'];

export default function FuelPaidDebts(_props: { initialAction?: string }) {
  const { data: customers } = useFuelCreditCustomers();
  const { data: txs, loading } = useFuelCreditTxs();
  const { isAll, inScope } = useFuelStationScope();
  const range = useFuelDateRange();

  const [search, setSearch] = useState('');

  // Station scope: repayments are tagged with the customer's station.
  const owingCustomers = useMemo(
    () => customers.filter(c => (c.balance || 0) > 0.009 && inScope(c.stationId)),
    [customers, inScope]
  );
  const unassignedCount = useMemo(
    () => txs.filter(t => t.type === 'repayment' && !t.stationId).length,
    [txs]
  );

  const repaymentsInRangeAll = useMemo(() => txs.filter(t => t.type === 'repayment' && range.inRange(t.date)), [txs, range.start, range.end]);
  const repaymentsInRange = useMemo(() => repaymentsInRangeAll.filter(t => inScope(t.stationId)), [repaymentsInRangeAll, inScope]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s
      ? repaymentsInRange.filter(t =>
          t.customerName.toLowerCase().includes(s) ||
          (t.reference || '').toLowerCase().includes(s))
      : repaymentsInRange;
  }, [repaymentsInRange, search]);

  const stats = useMemo(() => {
    const total = repaymentsInRange.reduce((s, t) => s + t.amount, 0);
    const remaining = owingCustomers.reduce((s, c) => s + (c.balance || 0), 0);
    const byCustomer = new Map<string, number>();
    repaymentsInRange.forEach(t => byCustomer.set(t.customerName, (byCustomer.get(t.customerName) || 0) + t.amount));
    const chart = [...byCustomer.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 8);
    return { total, remaining, chart, count: repaymentsInRange.length };
  }, [repaymentsInRange, owingCustomers]);

  return (
    <FuelPageShell
      icon={Banknote}
      title="Paid Debts"
      subtitle="Read-only view of repayments received from credit customers"
    >
      {!isAll && <FuelUnassignedNotice count={unassignedCount} noun="repayments" />}

      <div className="text-[11px] text-emerald-300 bg-emerald-500/[0.06] border border-emerald-500/25 rounded-xl px-3.5 py-2.5 flex items-start gap-2">
        <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          Repayments are recorded and edited only inside <span className="font-bold text-emerald-200">Daily Fuel Records</span>
          {' '}(Paid debts today). This page is a read-only report.
        </span>
      </div>

      <FuelKpiGrid
        kpis={[
          { label: 'Repayments Received', value: ksh(stats.total), sub: range.label, icon: TrendingUp, tone: 'green' },
          { label: 'Remaining Owed', value: ksh(stats.remaining), icon: Banknote, tone: stats.remaining > 0 ? 'violet' : 'green' },
          { label: 'Payments', value: String(stats.count), icon: CheckCircle2, tone: 'slate' },
          { label: 'Customers Owing', value: String(owingCustomers.length), icon: UserRound, tone: 'amber' },
        ]}
      />

      <FuelSection title="Repayments by customer" icon={UserRound} right={<range.FilterRow />}>
        <div style={{ width: '100%', height: 200 }}>
          {stats.chart.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-theme-text-muted">No repayments in this period yet</div>
          ) : (
            <ResponsiveContainer>
              <BarChart data={stats.chart} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 9 }} interval={0} angle={-16} dy={10} height={48} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}K`} />
                <Tooltip
                  contentStyle={{ background: '#0B0B10', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                  formatter={(v: any) => [ksh(Number(v)), 'Repaid']}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                  {stats.chart.map((_, i) => <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </FuelSection>

      {/* Remaining balances summary */}
      <FuelSection title="Remaining balances" icon={Banknote}>
        {owingCustomers.length === 0 ? (
          <p className="text-xs text-emerald-400 flex items-center gap-1.5 py-2">
            <CheckCircle2 className="w-4 h-4" /> All credit customers are fully settled.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {owingCustomers.map(c => (
              <div key={c.id} className="rounded-lg border border-theme-border bg-white/[0.02] px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-theme-text truncate">{c.name}</p>
                  <p className="text-[10px] text-theme-text-muted">Limit {ksh(c.creditLimit)}</p>
                </div>
                <p className="text-xs font-mono font-black text-violet-400 shrink-0">{ksh(c.balance)}</p>
              </div>
            ))}
          </div>
        )}
      </FuelSection>

      <FuelSection
        title="Repayment records"
        icon={CheckCircle2}
        right={<FuelSearch value={search} onChange={setSearch} placeholder="Search customer or reference…" />}
      >
        <FuelTable
          headers={['Date', 'Station', 'Customer', 'Amount', 'Method', 'Balance After', 'Ref', 'Note']}
          empty={filtered.length === 0}
        >
          {filtered.map(t => (
            <tr key={t.id} className="hover:bg-white/[0.02] transition-colors">
              <td className="py-2.5 px-2.5 text-xs font-bold text-theme-text whitespace-nowrap">{fmtDate(t.dateKey)}</td>
              <td className="py-2.5 px-2.5"><FuelStationBadge stationName={t.stationName} /></td>
              <td className="py-2.5 px-2.5 text-xs text-theme-text">{t.customerName}</td>
              <td className="py-2.5 px-2.5 text-xs font-mono text-emerald-400 font-bold">{ksh(t.amount)}</td>
              <td className="py-2.5 px-2.5"><FuelBadge tone={t.method === 'Cash' ? 'green' : 'violet'}>{t.method || '—'}</FuelBadge></td>
              <td className="py-2.5 px-2.5 text-xs font-mono text-theme-text">{ksh(t.balanceAfter)}</td>
              <td className="py-2.5 px-2.5 text-xs text-gray-500">{t.reference || '—'}</td>
              <td className="py-2.5 px-2.5 text-xs text-gray-500 max-w-[180px] truncate">{t.note || '—'}</td>
            </tr>
          ))}
        </FuelTable>
        <div className="flex items-center justify-between mt-2.5 flex-wrap gap-2">
          {loading && <p className="text-xs text-gray-500">Loading repayments…</p>}
          <FuelExportButton name="fuelsuite_paid_debts" rows={filtered.map(t => ({
            Date: t.dateKey, Station: stationCsvLabel(t.stationName), Customer: t.customerName, Amount: t.amount, Method: t.method || '',
            'Balance After': t.balanceAfter, Reference: t.reference || '', Note: t.note || '',
          }))} />
        </div>
      </FuelSection>
    </FuelPageShell>
  );
}
