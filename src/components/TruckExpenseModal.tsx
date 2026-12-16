import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { AlertTriangle, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useCustomers, useCustomerStations, useFleetExpenses } from '../lib/db';
import { useStations } from '../lib/operationsDb';
import {
  customerFleetMode,
  createFleetExpenseWithLedger,
  FLEET_EXPENSE_CATEGORIES,
  fleetExpenseCreditsCustomer,
  resolveFleetLedgerTarget,
} from '../lib/fleetLedger';
import { buildFleetStationOptions } from '../lib/truckLifecycle';
import { FleetExpense, FleetExpenseCategory, FleetProduct } from '../types';

const FLEET_PRODUCTS: FleetProduct[] = ['Diesel', 'Premium', 'Engine Oil', 'Brake Fluid', 'Greasing'];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export default function TruckExpenseModal({
  truckReg,
  onClose,
  onSaved,
}: {
  truckReg: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const { customers } = useCustomers();
  const { stations: customerStations } = useCustomerStations();
  const { stations } = useStations();
  const { expenses } = useFleetExpenses();

  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [category, setCategory] = useState<FleetExpenseCategory>('fuel');
  const [station, setStation] = useState('');
  const [product, setProduct] = useState<FleetProduct>('Diesel');
  const [litres, setLitres] = useState('');
  const [rate, setRate] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const stationOptions = useMemo(
    () => buildFleetStationOptions(stations, customerStations, expenses),
    [stations, customerStations, expenses]
  );

  // Default to where this truck last fuelled, otherwise the first active station.
  useEffect(() => {
    if (station || stationOptions.length === 0) return;
    const recent = [...expenses]
      .filter(e => e.carRegistration === truckReg && e.station)
      .sort((a, b) => b.date - a.date)[0];
    const match = recent && stationOptions.find(o => o.value.toLowerCase() === recent.station.toLowerCase());
    setStation(match?.value || stationOptions[0].value);
  }, [expenses, station, stationOptions, truckReg]);

  const ledgerContext = useMemo(
    () => ({ customers, customerStations, stations }),
    [customers, customerStations, stations]
  );

  const ledgerTarget = useMemo(
    () => resolveFleetLedgerTarget(station, ledgerContext),
    [station, ledgerContext]
  );

  const willCredit = useMemo(() => {
    if (!ledgerTarget || customerFleetMode(ledgerTarget.customer) !== 'ledger') return false;
    return fleetExpenseCreditsCustomer(
      { category, carRegistration: truckReg, notes, date: new Date(`${date}T12:00:00`).getTime() },
      ledgerTarget.customer
    );
  }, [category, date, ledgerTarget, notes, truckReg]);

  const isFuel = category === 'fuel';

  const handleLitresChange = (value: string) => {
    setLitres(value);
    if (!isFuel) return;
    const l = parseFloat(value);
    const r = parseFloat(rate);
    const a = parseFloat(amount);
    if (l > 0 && r > 0) {
      setAmount(String(round2(l * r)));
    } else if (l > 0 && a > 0) {
      setRate(String(round2(a / l)));
    }
  };

  const handleRateChange = (value: string) => {
    setRate(value);
    const l = parseFloat(litres);
    const r = parseFloat(value);
    const a = parseFloat(amount);
    if (!isFuel) return;
    if (r > 0 && l > 0) {
      setAmount(String(round2(l * r)));
    } else if (r > 0 && a > 0) {
      setLitres(String(round2(a / r)));
    }
  };

  const handleAmountChange = (value: string) => {
    setAmount(value);
    const l = parseFloat(litres);
    const r = parseFloat(rate);
    const a = parseFloat(value);
    if (a > 0 && l > 0) {
      setRate(String(round2(a / l)));
    } else if (a > 0 && r > 0) {
      setLitres(String(round2(a / r)));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!station) {
      setError('Please select a station.');
      return;
    }
    const numericAmount = Number(amount);
    if (!amount || Number.isNaN(numericAmount) || numericAmount <= 0) {
      setError('Enter a valid expense amount greater than 0.');
      return;
    }
    if (!date) {
      setError('Please select an expense date.');
      return;
    }

    setSaving(true);
    try {
      const userEmail = user?.email || 'Unknown';
      const payload: Omit<FleetExpense, 'id'> = {
        carRegistration: truckReg,
        station,
        amount: numericAmount,
        date: new Date(`${date}T12:00:00`).getTime(),
        createdBy: userEmail,
        category,
        notes: notes.trim() || undefined,
      };
      if (isFuel) {
        payload.product = product;
        const numericLitres = Number(litres);
        const numericRate = Number(rate);
        if (litres && !Number.isNaN(numericLitres) && numericLitres > 0) payload.litres = numericLitres;
        if (rate && !Number.isNaN(numericRate) && numericRate > 0) {
          payload.rate = numericRate;
        } else if (payload.litres && payload.litres > 0) {
          payload.rate = round2(numericAmount / payload.litres);
        }
      }
      await createFleetExpenseWithLedger(payload, userEmail, ledgerContext);
      onSaved();
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Failed to save truck expense.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" id="truck-expense-modal">
      <div className="glass-panel border border-theme-border rounded-xl w-full max-w-xl max-h-[92vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-theme-border bg-white/[0.02]">
          <div>
            <h3 className="text-base font-bold text-theme-text">Add Truck Expense</h3>
            <p className="text-xs text-theme-text-muted mt-0.5">
              Logging against <span className="font-mono font-bold text-[#818CF8]">{truckReg}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 bg-red-950/20 text-red-400 rounded-lg text-sm font-medium flex items-center gap-2 border border-red-900/30">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">Date *</label>
              <input
                type="date"
                required
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">Expense Type *</label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value as FleetExpenseCategory)}
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-semibold text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50 cursor-pointer"
              >
                {FLEET_EXPENSE_CATEGORIES.map(c => (
                  <option key={c.value} value={c.value} className="bg-white dark:bg-[#09090B] dark:text-slate-200 text-gray-900">
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">Station *</label>
            <select
              required
              value={station}
              onChange={e => setStation(e.target.value)}
              className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-semibold text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50 cursor-pointer"
            >
              <option value="" disabled className="bg-white dark:bg-[#09090B] dark:text-slate-200 text-gray-900">
                Select station
              </option>
              {stationOptions.map(o => (
                <option key={o.value} value={o.value} className="bg-white dark:bg-[#09090B] dark:text-slate-200 text-gray-900">
                  {o.label}
                </option>
              ))}
            </select>
            {ledgerTarget && (
              <p className="mt-1.5 text-[11px] text-theme-text-muted">
                Customer: <span className="font-semibold text-theme-text">{ledgerTarget.customer.name}</span>
                <span className={`ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${willCredit ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'}`}>
                  {willCredit ? 'Credited to customer ledger' : 'Internal fleet expense (no customer credit)'}
                </span>
              </p>
            )}
          </div>

          {isFuel && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-lg border border-theme-border bg-white/[0.02] p-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">Product</label>
                <select
                  value={product}
                  onChange={e => setProduct(e.target.value as FleetProduct)}
                  className="w-full px-2.5 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50 cursor-pointer"
                >
                  {FLEET_PRODUCTS.map(p => (
                    <option key={p} value={p} className="bg-white dark:bg-[#09090B] dark:text-slate-200 text-gray-900">
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                  {product === 'Greasing' ? 'Qty / Serv' : 'Litres (L)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={litres}
                  onChange={e => handleLitresChange(e.target.value)}
                  placeholder={product === 'Greasing' ? 'Optional' : 'Litres'}
                  className="w-full px-2.5 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#818CF8] mb-1">
                  {product === 'Greasing' ? 'Rate / Unit' : 'Rate (KES/L)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={rate}
                  onChange={e => handleRateChange(e.target.value)}
                  placeholder="Auto"
                  className="w-full px-2.5 py-2 glass-panel border border-[#4338CA]/40 rounded-lg text-sm font-mono text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">Amount (KES) *</label>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={e => handleAmountChange(e.target.value)}
                  placeholder="Amount"
                  className="w-full px-2.5 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50"
                />
              </div>
              <p className="col-span-full text-[10px] text-theme-text-muted">
                Rate × Litres = Amount. Enter any two values and the third fills in automatically.
              </p>
            </div>
          )}

          {!isFuel && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">Amount (KES) *</label>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder="Expense amount"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">Description / Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="e.g. full service, tyre replacement, premium insurance, driver salary for November"
              className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50 resize-y"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t border-theme-border">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 border border-theme-border text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer min-w-[120px]"
            >
              {saving ? 'Saving...' : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
