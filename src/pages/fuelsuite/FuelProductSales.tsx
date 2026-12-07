/**
 * FuelSuite — Product Sales (read-only view).
 *
 * LPG cylinders, burners, grills and other accessories are sold inside the
 * Daily Fuel Records page, where the whole day is reconciled in one place.
 * This page only reports those sales — it never creates, edits or deletes them.
 */
import React, { useMemo, useState } from 'react';
import {
  ShoppingCart, TrendingUp, CreditCard, Banknote, Info, Lock,
} from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { useFuelProductSales } from '../../lib/fuelDb';
import { useFuelDateRange } from './fuelShared';
import { useFuelStationScope } from './fuelStationContext';
import {
  FuelPageShell, FuelSection, FuelKpiGrid, FuelTable, FuelSearch, FuelBadge,
  FuelStationBadge, FuelUnassignedNotice, FuelExportButton,
  stationCsvLabel, ksh, fmtQty, fmtDate,
} from './fuelShared';

const PIE_COLORS = ['#34D399', '#6366F1', '#8B5CF6', '#F59E0B', '#38BDF8', '#94A3B8'];

export default function FuelProductSales(_props: { initialAction?: string }) {
  const { data: sales, loading } = useFuelProductSales();
  const { isAll, inScope } = useFuelStationScope();
  const range = useFuelDateRange();

  const [search, setSearch] = useState('');

  // ---- Filtering + stats (respect the station scope) ----
  const inRangeAll = useMemo(() => sales.filter(s => range.inRange(s.date)), [sales, range.start, range.end]);
  const unassignedCount = useMemo(() => inRangeAll.filter(s => !s.stationId).length, [inRangeAll]);
  const inRangeSales = useMemo(() => inRangeAll.filter(s => inScope(s.stationId)), [inRangeAll, inScope]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s
      ? inRangeSales.filter(x =>
          x.productName.toLowerCase().includes(s) ||
          (x.creditCustomerName || '').toLowerCase().includes(s) ||
          (x.reference || '').toLowerCase().includes(s))
      : inRangeSales;
  }, [inRangeSales, search]);

  const stats = useMemo(() => {
    const cash = inRangeSales.filter(s => !s.onCredit).reduce((a, s) => a + s.total, 0);
    const credit = inRangeSales.filter(s => s.onCredit).reduce((a, s) => a + s.total, 0);
    const byMethod = new Map<string, number>();
    inRangeSales.filter(s => !s.onCredit).forEach(s => byMethod.set(s.paymentMethod, (byMethod.get(s.paymentMethod) || 0) + s.total));
    const chart = [...byMethod.entries()].map(([name, value]) => ({ name, value }));

    const byProduct = new Map<string, { qty: number; total: number; unit: string }>();
    inRangeSales.forEach(s => {
      const cur = byProduct.get(s.productName) || { qty: 0, total: 0, unit: '' };
      byProduct.set(s.productName, { qty: cur.qty + s.qty, total: cur.total + s.total, unit: cur.unit });
    });
    const products = [...byProduct.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.total - a.total);

    return { cash, credit, total: cash + credit, chart, products };
  }, [inRangeSales]);

  return (
    <FuelPageShell
      icon={ShoppingCart}
      title="Product Sales"
      subtitle="Read-only view of LPG & accessory sales recorded in Daily Fuel Records"
    >
      {!isAll && <FuelUnassignedNotice count={unassignedCount} noun="product sales" />}

      <div className="text-[11px] text-violet-300 bg-violet-500/[0.06] border border-violet-500/25 rounded-xl px-3.5 py-2.5 flex items-start gap-2">
        <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          Product sales are recorded and edited only inside <span className="font-bold text-violet-200">Daily Fuel Records</span>.
          This page is a read-only report, so totals always match the day-close reconciliation.
        </span>
      </div>

      <FuelKpiGrid
        kpis={[
          { label: 'Total Sales', value: ksh(stats.total), sub: range.label, icon: TrendingUp, tone: 'green' },
          { label: 'Cash Collected', value: ksh(stats.cash), icon: Banknote, tone: 'violet' },
          { label: 'Credit Sales', value: ksh(stats.credit), sub: 'not yet collected', icon: CreditCard, tone: 'amber' },
          { label: 'Transactions', value: String(inRangeSales.length), icon: ShoppingCart, tone: 'slate' },
        ]}
      />

      <FuelSection title="Cash sales by payment method" icon={Banknote} right={<range.FilterRow />}>
        <div style={{ width: '100%', height: 200 }}>
          {stats.chart.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-theme-text-muted">No cash sales in this period yet</div>
          ) : (
            <ResponsiveContainer>
              <PieChart>
                <Pie data={stats.chart} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={78} paddingAngle={3}>
                  {stats.chart.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} stroke="rgba(0,0,0,0.3)" />)}
                </Pie>
                <Legend formatter={(v: any) => <span style={{ color: '#94a3b8', fontSize: 11 }}>{v}</span>} />
                <Tooltip
                  contentStyle={{ background: '#0B0B10', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                  formatter={(v: any) => [ksh(Number(v)), 'Collected']}
                />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </FuelSection>

      <FuelSection title="Totals by product" icon={ShoppingCart}>
        {stats.products.length === 0 ? (
          <p className="text-xs text-theme-text-muted py-2">No product sales in this period yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {stats.products.map(p => (
              <div key={p.name} className="rounded-lg border border-theme-border bg-white/[0.02] px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-theme-text truncate">{p.name}</p>
                  <p className="text-[10px] text-theme-text-muted">{fmtQty(p.qty)} sold</p>
                </div>
                <p className="text-xs font-mono font-black text-emerald-400 shrink-0">{ksh(p.total)}</p>
              </div>
            ))}
          </div>
        )}
      </FuelSection>

      <FuelSection
        title="Sales records"
        icon={ShoppingCart}
        right={<FuelSearch value={search} onChange={setSearch} placeholder="Search product, customer or reference…" />}
      >
        <FuelTable
          headers={['Date', 'Station', 'Product', 'Qty', 'Unit Price', 'Total', 'Payment', 'Customer / Ref']}
          empty={filtered.length === 0}
        >
          {filtered.map(s => (
            <tr key={s.id} className="hover:bg-white/[0.02] transition-colors">
              <td className="py-2.5 px-2.5 text-xs font-bold text-theme-text whitespace-nowrap">{fmtDate(s.dateKey)}</td>
              <td className="py-2.5 px-2.5"><FuelStationBadge stationName={s.stationName} /></td>
              <td className="py-2.5 px-2.5 text-xs text-theme-text">{s.productName}</td>
              <td className="py-2.5 px-2.5 text-xs font-mono text-emerald-400">{fmtQty(s.qty)}</td>
              <td className="py-2.5 px-2.5 text-xs font-mono text-theme-text-muted">{ksh(s.unitPrice)}</td>
              <td className="py-2.5 px-2.5 text-xs font-mono text-theme-text font-bold">{ksh(s.total)}</td>
              <td className="py-2.5 px-2.5">
                <FuelBadge tone={s.onCredit ? 'amber' : s.paymentMethod === 'Cash' ? 'green' : 'violet'}>{s.paymentMethod}</FuelBadge>
              </td>
              <td className="py-2.5 px-2.5 text-xs text-theme-text-muted">{s.creditCustomerName || s.reference || '—'}</td>
            </tr>
          ))}
        </FuelTable>
        <div className="flex items-center justify-between mt-2.5 flex-wrap gap-2">
          {loading && <p className="text-xs text-gray-500">Loading sales…</p>}
          <FuelExportButton name="fuelsuite_product_sales" rows={filtered.map(s => ({
            Date: s.dateKey, Station: stationCsvLabel(s.stationName), Product: s.productName, Qty: s.qty, 'Unit Price': s.unitPrice, Total: s.total,
            Payment: s.paymentMethod, 'On Credit': s.onCredit ? 'Yes' : 'No',
            Customer: s.creditCustomerName || '', Reference: s.reference || '', Note: s.note || '',
          }))} />
        </div>
      </FuelSection>

      <p className="text-[10px] text-theme-text-muted flex items-start gap-1.5 px-1">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-violet-400" />
        To add or remove a sale, open Daily Fuel Records, select the station and date, then use the
        <span className="font-bold text-theme-text"> LPG &amp; Accessories — sales</span> section.
      </p>
    </FuelPageShell>
  );
}
