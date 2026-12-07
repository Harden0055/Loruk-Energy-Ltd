/**
 * FuelSuite — Payments: money received from sales and cash banked.
 *
 * Sales money can only arrive in one of two places:
 *   1. M-Pesa (Till) — mobile money received at the till.
 *   2. Cash at Hand — physical cash counted at the station.
 * Cash at hand is later deposited into a bank account from this page. Bank
 * deposits are movements of existing cash, never new sales income.
 */
import React, { useMemo, useState } from 'react';
import {
  Smartphone, Plus, Trash2, Save, TrendingUp, Banknote, Landmark, ArrowDownToLine, Lock,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';
import {
  useFuelPayments, useFuelStations, createFuelPayment, deleteFuelPayment,
  FuelPayment,
} from '../../lib/fuelDb';
import { useFuelDateRange } from './fuelShared';
import { useFuelStationScope } from './fuelStationContext';
import { parseDateToTimestamp } from '../../lib/utils';
import {
  FuelPageShell, FuelSection, FuelKpiGrid, FuelTable, FuelModal, FuelField,
  FuelSearch, FuelBadge, FuelStationBadge, FuelUnassignedNotice, FuelExportButton,
  stationCsvLabel, ksh, fmtDate, todayKey, fuelInputClass,
} from './fuelShared';

const RECEIPT_METHODS = ['M-Pesa (Till)', 'Cash at Hand'];
const BAR_COLORS = ['#8B5CF6', '#34D399', '#6366F1', '#F59E0B'];

type PaymentMode = 'receipt' | 'deposit';

const isBankDeposit = (p: FuelPayment) => p.kind === 'bank-deposit' || p.method === 'Bank Deposit';
const isMpesa = (method: string) => method.toLowerCase().includes('m-pesa');
const isCash = (method: string) => method.toLowerCase().startsWith('cash');

export default function FuelPayments({ initialAction }: { initialAction?: string }) {
  const { data: payments, loading } = useFuelPayments();
  const { data: stations } = useFuelStations();
  const { scope, isAll, inScope } = useFuelStationScope();
  const range = useFuelDateRange();

  const initialMode: PaymentMode | null =
    initialAction === 'depositCash' ? 'deposit' : initialAction === 'addPayment' ? 'receipt' : null;

  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<PaymentMode | null>(initialMode);
  const [deleteTarget, setDeleteTarget] = useState<FuelPayment | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form
  const [date, setDate] = useState(todayKey());
  const [formStationId, setFormStationId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(RECEIPT_METHODS[0]);
  const [bankName, setBankName] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');

  const openModal = (next: PaymentMode) => {
    setMode(next);
    setDate(todayKey());
    setFormStationId(scope !== 'all' ? scope : '');
    setAmount('');
    setMethod(RECEIPT_METHODS[0]);
    setBankName('');
    setReference('');
    setNote('');
    setError(null);
  };

  const save = async () => {
    if (!mode) return;
    const amt = parseFloat(amount) || 0;
    if (amt <= 0) { setError('Amount must be greater than zero.'); return; }
    if (mode === 'deposit' && !bankName.trim()) { setError('Enter the bank receiving the deposit.'); return; }
    setSaving(true);
    try {
      await createFuelPayment({
        date: parseDateToTimestamp(date),
        dateKey: date,
        stationId: formStationId || undefined,
        stationName: stations.find(s => s.id === formStationId)?.name || undefined,
        amount: amt,
        method: mode === 'deposit' ? 'Bank Deposit' : method,
        kind: mode === 'deposit' ? 'bank-deposit' : 'receipt',
        bankName: mode === 'deposit' ? bankName.trim() : undefined,
        reference: reference.trim() || undefined,
        note: note.trim() || (mode === 'deposit' ? 'Cash deposited from cash at hand' : undefined),
      });
      setMode(null);
      setAmount(''); setReference(''); setNote(''); setBankName('');
      setError(null);
    } catch (err) {
      console.error(err);
      setError(mode === 'deposit' ? 'Failed to record the bank deposit.' : 'Failed to record the payment.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await deleteFuelPayment(deleteTarget);
      setDeleteTarget(null);
    } catch (err) {
      console.error(err);
      setError('Failed to delete the payment.');
    } finally {
      setSaving(false);
    }
  };

  const inRangeAll = useMemo(() => payments.filter(p => range.inRange(p.date)), [payments, range.start, range.end]);
  const unassignedCount = useMemo(() => inRangeAll.filter(p => !p.stationId).length, [inRangeAll]);
  const inRange = useMemo(() => inRangeAll.filter(p => inScope(p.stationId)), [inRangeAll, inScope]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s
      ? inRange.filter(p =>
          p.method.toLowerCase().includes(s) ||
          (p.bankName || '').toLowerCase().includes(s) ||
          (p.reference || '').toLowerCase().includes(s) ||
          (p.note || '').toLowerCase().includes(s))
      : inRange;
  }, [inRange, search]);

  const stats = useMemo(() => {
    const receipts = inRange.filter(p => !isBankDeposit(p));
    const deposits = inRange.filter(isBankDeposit);
    const totalReceived = receipts.reduce((s, p) => s + p.amount, 0);
    const mpesa = receipts.filter(p => isMpesa(p.method)).reduce((s, p) => s + p.amount, 0);
    const cashReceived = receipts.filter(p => isCash(p.method)).reduce((s, p) => s + p.amount, 0);
    const deposited = deposits.reduce((s, p) => s + p.amount, 0);

    const byMethod = new Map<string, number>();
    receipts.forEach(p => byMethod.set(p.method, (byMethod.get(p.method) || 0) + p.amount));
    const chart = [...byMethod.entries()].map(([name, value]) => ({ name, value }));

    const byBank = new Map<string, number>();
    deposits.forEach(p => {
      const bank = p.bankName || 'Unspecified bank';
      byBank.set(bank, (byBank.get(bank) || 0) + p.amount);
    });
    const banks = [...byBank.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

    return {
      receipts, deposits, totalReceived, mpesa, cashReceived, deposited,
      cashAtHand: cashReceived - deposited,
      chart, banks,
    };
  }, [inRange]);

  return (
    <FuelPageShell
      icon={Smartphone}
      title="Payments"
      subtitle="Sales money in M-Pesa (Till) or cash at hand — bank the cash from here"
      actions={
        <>
          <button type="button" onClick={() => openModal('receipt')} className="px-3 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Add Sales Receipt
          </button>
          <button type="button" onClick={() => openModal('deposit')} className="px-3 py-2 bg-violet-500/15 hover:bg-violet-500/25 text-violet-400 border border-violet-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer">
            <ArrowDownToLine className="w-3.5 h-3.5" /> Deposit Cash to Bank
          </button>
        </>
      }
    >
      {!isAll && <FuelUnassignedNotice count={unassignedCount} noun="payments" />}

      <div className="text-[11px] text-violet-300 bg-violet-500/[0.06] border border-violet-500/25 rounded-xl px-3.5 py-2.5 flex items-start gap-2">
        <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          Sales money can only be received via <span className="font-bold text-violet-200">M-Pesa (Till)</span> or
          <span className="font-bold text-emerald-200"> Cash at Hand</span>. Cash at hand is later deposited into a bank
          account — deposits move existing cash and are never counted as new sales income.
        </span>
      </div>

      <FuelKpiGrid
        kpis={[
          { label: 'Sales Receipts', value: ksh(stats.totalReceived), sub: range.label, icon: TrendingUp, tone: 'green' },
          { label: 'M-Pesa (Till)', value: ksh(stats.mpesa), icon: Smartphone, tone: 'violet' },
          { label: 'Cash Received', value: ksh(stats.cashReceived), icon: Banknote, tone: 'green' },
          { label: 'Cash at Hand', value: ksh(stats.cashAtHand), sub: stats.cashAtHand < 0 ? 'deposits exceed receipts' : 'after bank deposits', icon: Landmark, tone: stats.cashAtHand < 0 ? 'red' : 'amber' },
        ]}
      />

      {/* Cash position + bank deposits */}
      <FuelSection title="Cash position & bank deposits" icon={Landmark}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[
            { l: 'Cash Received', v: ksh(stats.cashReceived), tone: 'text-emerald-400' },
            { l: 'Deposited to Bank', v: ksh(stats.deposited), tone: 'text-violet-400' },
            { l: 'Cash at Hand', v: ksh(stats.cashAtHand), tone: stats.cashAtHand < 0 ? 'text-red-400' : 'text-amber-400' },
            { l: 'Deposit Entries', v: String(stats.deposits.length), tone: 'text-slate-300' },
          ].map(x => (
            <div key={x.l} className="rounded-lg border border-theme-border bg-white/[0.02] px-3 py-2">
              <p className="text-[9px] font-bold uppercase tracking-wider text-theme-text-muted">{x.l}</p>
              <p className={`text-sm font-black font-mono mt-0.5 ${x.tone}`}>{x.v}</p>
            </div>
          ))}
        </div>
        {stats.banks.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {stats.banks.map(b => (
              <span key={b.name} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-500/20 bg-emerald-500/[0.06] text-[10px] font-bold text-emerald-300">
                <Landmark className="w-3 h-3" /> {b.name}
                <span className="font-mono text-theme-text">{ksh(b.value)}</span>
              </span>
            ))}
          </div>
        )}
        <p className="text-[10px] text-theme-text-muted mt-2.5">
          Cash at hand = cash received from sales − cash deposited to the bank. Deposits do not change sales totals.
        </p>
      </FuelSection>

      <FuelSection title="Sales receipts by method" icon={Smartphone} right={<range.FilterRow />}>
        <div style={{ width: '100%', height: 180 }}>
          {stats.chart.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-theme-text-muted">No sales receipts in this period yet</div>
          ) : (
            <ResponsiveContainer>
              <BarChart data={stats.chart} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} interval={0} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}K`} />
                <Tooltip
                  contentStyle={{ background: '#0B0B10', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                  formatter={(v: any) => [ksh(Number(v)), 'Received']}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                  {stats.chart.map((_, i) => <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </FuelSection>

      <FuelSection
        title="Payment records"
        icon={Smartphone}
        right={<FuelSearch value={search} onChange={setSearch} placeholder="Search method, bank, reference or note…" />}
      >
        <FuelTable
          headers={['Date', 'Station', 'Type', 'Amount', 'Method / Bank', 'Reference', 'Note', '']}
          empty={filtered.length === 0}
        >
          {filtered.map(p => {
            const deposit = isBankDeposit(p);
            return (
              <tr key={p.id} className="hover:bg-white/[0.02] transition-colors">
                <td className="py-2.5 px-2.5 text-xs font-bold text-theme-text whitespace-nowrap">{fmtDate(p.dateKey)}</td>
                <td className="py-2.5 px-2.5"><FuelStationBadge stationName={p.stationName} /></td>
                <td className="py-2.5 px-2.5">
                  <FuelBadge tone={deposit ? 'violet' : 'green'}>{deposit ? 'Bank deposit' : 'Sales receipt'}</FuelBadge>
                </td>
                <td className={`py-2.5 px-2.5 text-xs font-mono font-bold ${deposit ? 'text-violet-400' : 'text-emerald-400'}`}>{ksh(p.amount)}</td>
                <td className="py-2.5 px-2.5">
                  {deposit ? (
                    <span className="inline-flex items-center gap-1 text-xs text-theme-text">
                      <Landmark className="w-3 h-3 text-violet-400" /> {p.bankName || 'Bank'}
                    </span>
                  ) : (
                    <FuelBadge tone={isMpesa(p.method) ? 'violet' : isCash(p.method) ? 'green' : 'slate'}>{p.method}</FuelBadge>
                  )}
                </td>
                <td className="py-2.5 px-2.5 text-xs text-theme-text-muted font-mono">{p.reference || '—'}</td>
                <td className="py-2.5 px-2.5 text-xs text-gray-500 max-w-[200px] truncate">{p.note || '—'}</td>
                <td className="py-2.5 px-2.5">
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setDeleteTarget(p)} className="p-1.5 text-gray-400 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors cursor-pointer" title={deposit ? 'Delete bank deposit' : 'Delete payment'}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </FuelTable>
        <div className="flex items-center justify-between mt-2.5 flex-wrap gap-2">
          {loading && <p className="text-xs text-gray-500">Loading payments…</p>}
          <FuelExportButton name="fuelsuite_payments" rows={filtered.map(p => ({
            Date: p.dateKey, Station: stationCsvLabel(p.stationName),
            Type: isBankDeposit(p) ? 'Bank Deposit' : 'Sales Receipt',
            Amount: p.amount, Method: p.method, Bank: p.bankName || '',
            Reference: p.reference || '', Note: p.note || '',
          }))} />
        </div>
      </FuelSection>

      {error && (
        <div className="text-xs text-red-400 bg-red-500/[0.06] border border-red-500/30 rounded-lg px-3 py-2">{error}</div>
      )}

      {/* Add receipt / bank deposit modal */}
      {mode && (
        <FuelModal
          title={mode === 'deposit' ? 'Deposit cash to bank' : 'Add sales receipt'}
          icon={mode === 'deposit' ? Landmark : Smartphone}
          onClose={() => setMode(null)}
          footer={
            <>
              <button type="button" onClick={() => setMode(null)} className="px-4 py-2 text-xs font-bold text-gray-400 hover:text-white cursor-pointer">Cancel</button>
              <button type="button" onClick={save} disabled={saving} className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 ${mode === 'deposit' ? 'bg-violet-500/15 hover:bg-violet-500/25 text-violet-400 border border-violet-500/40' : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40'}`}>
                <Save className="w-4 h-4" /> {saving ? 'Saving…' : mode === 'deposit' ? 'Record deposit' : 'Save payment'}
              </button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <FuelField label="Date" required>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} max={todayKey()} className={`${fuelInputClass} cursor-pointer`} />
            </FuelField>
            <FuelField label="Amount (KSh)" required>
              <input type="number" className={fuelInputClass} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" min="0" />
            </FuelField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FuelField label="Station" hint={mode === 'deposit' ? 'Where the cash was held' : 'Where the money was received'}>
              <select value={formStationId} onChange={e => setFormStationId(e.target.value)} className={`${fuelInputClass} cursor-pointer`}>
                <option value="">— Unassigned / company-wide —</option>
                {stations.filter(s => s.active !== false).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </FuelField>
            {mode === 'deposit' ? (
              <FuelField label="Bank" required hint="Bank receiving the cash">
                <input type="text" className={fuelInputClass} value={bankName} onChange={e => setBankName(e.target.value)} placeholder="e.g. KCB — Eldoret West" />
              </FuelField>
            ) : (
              <FuelField label="Method" required hint="Sales money is M-Pesa or cash only">
                <select value={method} onChange={e => setMethod(e.target.value)} className={`${fuelInputClass} cursor-pointer`}>
                  {RECEIPT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </FuelField>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FuelField label={mode === 'deposit' ? 'Deposit slip / reference (optional)' : 'Transaction reference (optional)'}>
              <input type="text" className={fuelInputClass} value={reference} onChange={e => setReference(e.target.value)} placeholder={mode === 'deposit' ? 'Slip no.' : 'M-Pesa code / receipt no.'} />
            </FuelField>
            <FuelField label="Note (optional)">
              <input type="text" className={fuelInputClass} value={note} onChange={e => setNote(e.target.value)} placeholder="Anything worth noting" />
            </FuelField>
          </div>
          {mode === 'deposit' ? (
            <p className="text-[10px] text-violet-300 bg-violet-500/[0.06] border border-violet-500/25 rounded-lg px-3 py-2 flex items-start gap-1.5">
              <Landmark className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              This moves cash out of cash at hand and into the bank. It is not a new sale and does not change sales receipts.
            </p>
          ) : (
            <p className="text-[10px] text-emerald-300 bg-emerald-500/[0.06] border border-emerald-500/25 rounded-lg px-3 py-2 flex items-start gap-1.5">
              <Smartphone className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              Cash received stays in cash at hand until you deposit it to the bank.
            </p>
          )}
          {error && <div className="text-xs text-red-400 bg-red-500/[0.06] border border-red-500/30 rounded-lg px-3 py-2">{error}</div>}
        </FuelModal>
      )}

      {/* Delete confirm */}
      {deleteTarget && (
        <FuelModal
          title={isBankDeposit(deleteTarget) ? 'Delete bank deposit?' : 'Delete payment?'}
          icon={Trash2}
          width="max-w-md"
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-4 py-2 text-xs font-bold text-gray-400 hover:text-white cursor-pointer">Keep it</button>
              <button type="button" onClick={confirmDelete} disabled={saving} className="px-4 py-2 bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40">
                <Trash2 className="w-4 h-4" /> Delete
              </button>
            </>
          }
        >
          <p className="text-xs text-theme-text-muted">
            Delete the <span className="font-bold text-theme-text">{isBankDeposit(deleteTarget) ? 'bank deposit' : deleteTarget.method}</span> of{' '}
            <span className="font-mono font-bold text-violet-400">{ksh(deleteTarget.amount)}</span>? This is logged in the audit trail.
          </p>
        </FuelModal>
      )}
    </FuelPageShell>
  );
}
