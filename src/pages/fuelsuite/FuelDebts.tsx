/**
 * FuelSuite — Debts (read-only view).
 *
 * Credit sales, customer limits and balances are recorded and edited only in
 * Daily Fuel Records. This page reports the outstanding position so staff can
 * see who owes what without creating duplicate entries here.
 */
import React, { useMemo, useState } from 'react';
import {
  HandCoins, Users, CreditCard, AlertTriangle, UserRound, Lock,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import {
  useFuelCreditCustomers, useFuelCreditTxs, useFuelProductSales,
} from '../../lib/fuelDb';
import { useFuelDateRange } from './fuelShared';
import { useFuelStationScope } from './fuelStationContext';
import {
  FuelPageShell, FuelSection, FuelKpiGrid, FuelTable, FuelSearch, FuelBadge,
  FuelStationBadge, FuelUnassignedNotice, FuelExportButton,
  stationCsvLabel, ksh, fmtDate,
} from './fuelShared';

export default function FuelDebts(_props: { initialAction?: string }) {
  const { data: customers, loading } = useFuelCreditCustomers();
  const { data: txs } = useFuelCreditTxs();
  const { data: productSales } = useFuelProductSales();
  const { isAll, inScope } = useFuelStationScope();
  const range = useFuelDateRange();

  const [search, setSearch] = useState('');

  const usageOf = (balance: number, limit: number) =>
    limit > 0 ? Math.min(100, Math.round((balance / limit) * 100)) : 0;

  // Station scope: customers belong to a station; unassigned ones stay visible
  // only under All Stations (never guessed into a station).
  const scopedCustomers = useMemo(() => customers.filter(c => inScope(c.stationId)), [customers, inScope]);
  const unassignedCount = useMemo(() => customers.filter(c => !c.stationId).length, [customers]);

  const sorted = useMemo(
    () => [...scopedCustomers].sort((a, b) => (b.balance || 0) - (a.balance || 0)),
    [scopedCustomers]
  );
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? sorted.filter(c => c.name.toLowerCase().includes(s) || (c.phone || '').includes(s)) : sorted;
  }, [sorted, search]);

  const stats = useMemo(() => {
    const outstanding = scopedCustomers.reduce((s, c) => s + (c.balance || 0), 0);
    const withBalance = scopedCustomers.filter(c => (c.balance || 0) > 0.009);
    const overLimit = scopedCustomers.filter(c => c.creditLimit > 0 && (c.balance || 0) > c.creditLimit);
    const creditSalesInRange = productSales.filter(s => s.onCredit && range.inRange(s.date) && inScope(s.stationId));
    const chart = withBalance.slice(0, 8).map(c => ({ name: c.name, balance: c.balance }));
    return { outstanding, withBalance: withBalance.length, overLimit: overLimit.length, creditSalesInRange, chart };
  }, [scopedCustomers, productSales, inScope, range.start, range.end]);

  const recentCredits = useMemo(
    () => txs.filter(t => t.type === 'credit' && inScope(t.stationId)),
    [txs, inScope]
  );

  return (
    <FuelPageShell
      icon={HandCoins}
      title="Debts"
      subtitle="Read-only view of credit customers, limits and outstanding balances"
    >
      {!isAll && <FuelUnassignedNotice count={unassignedCount} noun="credit customers" />}

      <div className="text-[11px] text-amber-300 bg-amber-500/[0.06] border border-amber-500/25 rounded-xl px-3.5 py-2.5 flex items-start gap-2">
        <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          Debts are recorded and edited only inside <span className="font-bold text-amber-200">Daily Fuel Records</span>
          {' '}(Debts given today and Paid debts today). This page is a read-only report.
        </span>
      </div>

      <FuelKpiGrid
        kpis={[
          { label: 'Outstanding Total', value: ksh(stats.outstanding), icon: HandCoins, tone: stats.overLimit > 0 ? 'red' : 'violet' },
          { label: 'Customers with Balance', value: String(stats.withBalance), sub: `of ${scopedCustomers.length}`, icon: Users, tone: 'amber' },
          { label: 'Over Limit', value: String(stats.overLimit), sub: 'needs attention', icon: AlertTriangle, tone: stats.overLimit > 0 ? 'red' : 'slate' },
          { label: 'Credit Sales (period)', value: ksh(stats.creditSalesInRange.reduce((s, x) => s + x.total, 0)), icon: CreditCard, tone: 'violet' },
        ]}
      />

      <FuelSection title="Balances by customer" icon={Users} right={<range.FilterRow />}>
        <div style={{ width: '100%', height: 200 }}>
          {stats.chart.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-theme-text-muted">No customers with balances yet</div>
          ) : (
            <ResponsiveContainer>
              <BarChart data={stats.chart} layout="vertical" margin={{ top: 4, right: 16, left: 30, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" horizontal={false} />
                <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}K`} />
                <YAxis type="category" dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} width={110} />
                <Tooltip
                  contentStyle={{ background: '#0B0B10', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                  formatter={(v: any) => [ksh(Number(v)), 'Balance']}
                />
                <Bar dataKey="balance" radius={[0, 4, 4, 0]} fill="#8B5CF6" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </FuelSection>

      <FuelSection
        title="Credit customers"
        icon={UserRound}
        right={<FuelSearch value={search} onChange={setSearch} placeholder="Search customers…" />}
      >
        <FuelTable
          headers={['Customer', 'Station', 'Phone', 'Balance', 'Credit Limit', 'Usage', 'Status']}
          empty={filtered.length === 0}
        >
          {filtered.map(c => {
            const balance = c.balance || 0;
            const usage = usageOf(balance, c.creditLimit);
            const over = c.creditLimit > 0 && balance > c.creditLimit;
            return (
              <tr key={c.id} className="hover:bg-white/[0.02] transition-colors">
                <td className="py-2.5 px-2.5 text-xs font-bold text-theme-text">{c.name}</td>
                <td className="py-2.5 px-2.5"><FuelStationBadge stationName={c.stationName} /></td>
                <td className="py-2.5 px-2.5 text-xs text-theme-text-muted">{c.phone || '—'}</td>
                <td className={`py-2.5 px-2.5 text-xs font-mono font-bold ${balance > 0 ? 'text-violet-400' : 'text-emerald-400'}`}>{ksh(balance)}</td>
                <td className="py-2.5 px-2.5 text-xs font-mono text-theme-text-muted">{ksh(c.creditLimit)}</td>
                <td className="py-2.5 px-2.5 min-w-[110px]">
                  {c.creditLimit > 0 ? (
                    <div className="flex items-center gap-1.5">
                      <div className="h-1.5 w-16 bg-white/[0.06] rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${over ? 'bg-red-500' : usage > 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${usage}%` }} />
                      </div>
                      <span className={`text-[10px] font-bold font-mono ${over ? 'text-red-400' : 'text-theme-text-muted'}`}>{usage}%</span>
                    </div>
                  ) : <span className="text-[10px] text-gray-500">no limit</span>}
                </td>
                <td className="py-2.5 px-2.5">
                  {over ? <FuelBadge tone="red">over limit</FuelBadge>
                    : balance > 0 ? <FuelBadge tone="violet">owing</FuelBadge>
                    : <FuelBadge tone="green">clear</FuelBadge>}
                </td>
              </tr>
            );
          })}
        </FuelTable>
        <div className="flex items-center justify-between mt-2.5 flex-wrap gap-2">
          {loading && <p className="text-xs text-gray-500">Loading customers…</p>}
          <FuelExportButton name="fuelsuite_credit_customers" rows={filtered.map(c => ({
            Customer: c.name, Station: stationCsvLabel(c.stationName), Phone: c.phone || '', Balance: c.balance || 0, 'Credit Limit': c.creditLimit,
            'Usage %': usageOf(c.balance || 0, c.creditLimit),
          }))} />
        </div>
      </FuelSection>

      <FuelSection title="Recent credit transactions" icon={CreditCard}>
        <FuelTable headers={['Date', 'Station', 'Customer', 'Type', 'Amount', 'Balance After', 'Note']} empty={recentCredits.length === 0}>
          {recentCredits.slice(0, 12).map(t => (
            <tr key={t.id} className="hover:bg-white/[0.02] transition-colors">
              <td className="py-2.5 px-2.5 text-xs font-bold text-theme-text whitespace-nowrap">{fmtDate(t.dateKey)}</td>
              <td className="py-2.5 px-2.5"><FuelStationBadge stationName={t.stationName} /></td>
              <td className="py-2.5 px-2.5 text-xs text-theme-text">{t.customerName}</td>
              <td className="py-2.5 px-2.5"><FuelBadge tone="amber">credit</FuelBadge></td>
              <td className="py-2.5 px-2.5 text-xs font-mono text-amber-400 font-bold">{ksh(t.amount)}</td>
              <td className="py-2.5 px-2.5 text-xs font-mono text-violet-400">{ksh(t.balanceAfter)}</td>
              <td className="py-2.5 px-2.5 text-xs text-gray-500 max-w-[200px] truncate">{t.note || '—'}</td>
            </tr>
          ))}
        </FuelTable>
      </FuelSection>
    </FuelPageShell>
  );
}
