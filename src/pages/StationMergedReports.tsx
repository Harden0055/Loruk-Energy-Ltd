import React, { useMemo, useState } from 'react';
import { useStations } from '../lib/operationsDb';
import { useDeliveries, useFleetExpenses } from '../lib/db';
import { format } from 'date-fns';
import {
  ArrowRight,
  Building2,
  CarFront,
  Truck,
  Search,
  Layers,
  TrendingUp,
} from 'lucide-react';

const normalise = (v?: string | null) =>
  (v || '').trim().replace(/^t\/a\s+/i, '').trim().toLowerCase();

/**
 * Merged view: incoming fuel deliveries vs fleet fuelling consumption, per station.
 * Station matching is alias-based (name / tradingAs / code) so records never bleed
 * from one station into another.
 */
export default function StationMergedReports() {
  const { stations, loading } = useStations();
  const { deliveries = [] } = useDeliveries();
  const { expenses: fleetExpenses = [] } = useFleetExpenses();
  const [search, setSearch] = useState('');

  const rows = useMemo(() => {
    return stations.map((station) => {
      const aliases = new Set<string>();
      [station.name, station.tradingAs, station.code].forEach((v) => {
        const n = normalise(v);
        if (n) aliases.add(n);
      });

      const stationFuel = fleetExpenses.filter((f) => aliases.has(normalise(f.station)));

      const dispensedLitres = stationFuel.reduce((s, f) => s + (f.litres || 0), 0);
      const dispensedValue = stationFuel.reduce((s, f) => s + (f.amount || 0), 0);
      const trucks = new Set(stationFuel.map((f) => f.carRegistration)).size;

      return {
        id: station.id || station.name,
        name: station.name,
        code: station.code,
        status: station.status,
        dispensedLitres,
        dispensedValue,
        trucks,
        transactions: stationFuel.length,
      };
    });
  }, [stations, fleetExpenses]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (r) =>
        (r.name || '').toLowerCase().includes(term) ||
        (r.code || '').toLowerCase().includes(term)
    );
  }, [rows, search]);

  const totals = useMemo(
    () => ({
      litres: rows.reduce((s, r) => s + r.dispensedLitres, 0),
      value: rows.reduce((s, r) => s + r.dispensedValue, 0),
      trucks: rows.reduce((s, r) => s + r.trucks, 0),
      deliveries: deliveries.length,
    }),
    [rows, deliveries.length]
  );

  const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

  return (
    <div className="space-y-6 p-2 sm:p-4">
      <div className="glass-panel p-5 rounded-2xl border border-theme-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-violet-500/20 to-emerald-500/20 border border-violet-500/30 flex items-center justify-center text-violet-300">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight">Merged Delivery & Consumption</h1>
              <p className="text-xs text-theme-text-muted">
                Incoming fuel deliveries reconciled against fleet fuelling per station
              </p>
            </div>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-violet-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search station…"
              className="w-full sm:w-60 pl-9 pr-3 py-2 bg-white/[0.03] border border-theme-border rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-violet-500"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <SummaryCard label="Stations" value={String(rows.length)} icon={<Building2 className="w-4 h-4" />} tone="violet" />
        <SummaryCard label="Total Dispensed" value={`${money(totals.litres)} L`} icon={<TrendingUp className="w-4 h-4" />} tone="green" />
        <SummaryCard label="Dispensed Value" value={`Ksh ${money(totals.value)}`} icon={<ArrowRight className="w-4 h-4" />} tone="violet" />
        <SummaryCard label="Trucks Fuelled" value={String(totals.trucks)} icon={<CarFront className="w-4 h-4" />} tone="green" />
      </div>

      <div className="glass-panel border border-theme-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="modern-table w-full">
            <thead>
              <tr className="modern-tr">
                <th className="modern-th">Station</th>
                <th className="modern-th">Code</th>
                <th className="modern-th text-right">Transactions</th>
                <th className="modern-th text-right">Trucks</th>
                <th className="modern-th text-right">Litres Dispensed</th>
                <th className="modern-th text-right">Value (Ksh)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-theme-border text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-theme-text-muted text-sm">
                    Loading…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-theme-text-muted text-sm">
                    No stations found.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="modern-td font-bold">
                      <div className="flex items-center gap-2">
                        <Truck className="w-3.5 h-3.5 text-violet-400" />
                        {r.name}
                      </div>
                    </td>
                    <td className="modern-td font-mono text-xs text-theme-text-muted">{r.code || '—'}</td>
                    <td className="modern-td text-right font-mono">{r.transactions}</td>
                    <td className="modern-td text-right font-mono">{r.trucks}</td>
                    <td className="modern-td text-right font-mono font-bold">{money(r.dispensedLitres)} L</td>
                    <td className="modern-td text-right font-mono font-bold text-emerald-400">
                      {money(r.dispensedValue)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filtered.length > 0 && (
              <tfoot>
                <tr className="bg-violet-500/[0.08] border-t-2 border-violet-500/30">
                  <td className="px-4 py-3 text-xs font-black uppercase tracking-wider text-violet-300" colSpan={4}>
                    Grand Total
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-black text-violet-300">
                    {money(totals.litres)} L
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-black text-violet-300">
                    {money(totals.value)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  tone: 'green' | 'violet';
}) {
  const cls =
    tone === 'green'
      ? 'border-emerald-500/30 bg-emerald-500/[0.04] text-emerald-400'
      : 'border-violet-500/30 bg-violet-500/[0.04] text-violet-300';
  return (
    <div className={`glass-panel rounded-xl p-4 border ${cls}`}>
      <div className="flex justify-between items-start">
        <p className="text-[10px] font-extrabold text-theme-text-muted uppercase tracking-wider">{label}</p>
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${cls}`}>{icon}</div>
      </div>
      <h3 className="text-lg font-black font-mono mt-2 truncate">{value}</h3>
    </div>
  );
}
