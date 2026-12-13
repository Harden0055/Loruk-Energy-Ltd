import React, { useMemo, useState } from 'react';
import { usePayments, createPayment, useCustomers, updateCustomer, deletePayment, updatePayment, usePaymentAccounts, useCustomerInvoices } from '../lib/db';
import { formatCurrency, parseDateToTimestamp, formatDateToInput, parseCleanNumber, buildPaymentReferences, formatReportDate } from '../lib/utils';
import { useAuth } from '../lib/auth';
import { Search, Plus, Bot, Trash2, AlertTriangle, Pencil, X, CreditCard, Wallet, CheckCircle2, Layers } from 'lucide-react';
import { format } from 'date-fns';
import { Payment } from '../types';
import AIInputModal from '../components/AIInputModal';
import { QuickAddCustomerModal } from '../components/QuickAddModal';
import { rebuildCustomerInvoiceAllocations, rebuildInvoiceAllocationsFromSnapshot } from '../lib/documents';

export default function Payments({ onViewCustomer, initialAction }: { onViewCustomer?: (id: string) => void; initialAction?: string }) {
  const { user } = useAuth();
  const isAdmin = (user as any)?.role === 'admin' || user?.email?.includes('admin');
  const { payments, loading } = usePayments();
  const { customers } = useCustomers();
  const { invoices } = useCustomerInvoices();
  const [settling, setSettling] = useState(false);
  const [settleNotice, setSettleNotice] = useState<string | null>(null);

  /**
   * Manual re-settle: replays every payment oldest-first against the invoices
   * generated from the same customer's deliveries. The background sweep does
   * this automatically, but the button lets an admin force a pass (and shows
   * how many customer ledgers were replayed).
   */
  const handleSettleInvoices = async () => {
    if (settling) return;
    setSettling(true);
    setSettleNotice(null);
    try {
      const count = await rebuildInvoiceAllocationsFromSnapshot(invoices, payments, customers);
      setSettleNotice(
        `Settled ${count} customer ledger${count === 1 ? '' : 's'} — invoices paid oldest first.`
      );
    } catch (error) {
      console.error(error);
      setSettleNotice('Could not settle invoices. Check the connection and retry.');
    } finally {
      setSettling(false);
    }
  };
  const paymentReferences = React.useMemo(() => {
    // Receipt references are numbered per customer, matching the customer
    // statement, so each customer's receipts start at PAY-0001.
    const byCustomer = new Map<string, Payment[]>();
    payments.forEach(p => {
      const list = byCustomer.get(p.customerId);
      if (list) list.push(p);
      else byCustomer.set(p.customerId, [p]);
    });
    const references = new Map<string, string>();
    byCustomer.forEach(list => {
      buildPaymentReferences(list).forEach((reference, id) => references.set(id, reference));
    });
    return references;
  }, [payments]);
  const { accounts } = usePaymentAccounts();
  const [search, setSearch] = useState('');
  const [isAdding, setIsAdding] = useState(initialAction === 'add');
  const [showAIModal, setShowAIModal] = useState(false);
  const [initialForm, setInitialForm] = useState<any>(null);

  React.useEffect(() => {
    if (initialAction === 'add') {
      setIsAdding(true);
    }
  }, [initialAction]);
  const [deletingPayment, setDeletingPayment] = useState<Payment | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const confirmDelete = async () => {
    if (!deletingPayment) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const customer = customers.find(c => c.id === deletingPayment.customerId);
      if (customer) {
        await updateCustomer(customer.id, {}, { balance: deletingPayment.amount }, user?.email || 'system');
      }
      await deletePayment(deletingPayment.id);
      await rebuildCustomerInvoiceAllocations(deletingPayment.customerId);
      setDeletingPayment(null);
    } catch (err: any) {
      console.error(err);
      setDeleteError(err?.message || 'An error occurred while deleting the payment.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAIResult = (data: any) => {
    if (data.extractedFields) {
      setInitialForm(data.extractedFields);
      setIsAdding(true);
    }
  };

  const filtered = useMemo(
    () =>
      payments
        .filter(p => {
          const name = customers.find(c => c.id === p.customerId)?.name || 'Unknown';
          return name.toLowerCase().includes(search.toLowerCase());
        })
        .sort((a, b) => b.date - a.date),
    [payments, customers, search]
  );

  const summary = useMemo(() => {
    let total = 0;
    let allocated = 0;
    let fullySettled = 0;
    let partial = 0;
    let manual = 0;
    const accountTotals = new Map<string, number>();

    for (const payment of filtered) {
      const amount = Number(payment.amount) || 0;
      const applied = Math.min(
        amount,
        (payment.allocations || []).reduce((sum, allocation) => sum + (Number(allocation.amount) || 0), 0)
      );
      total += amount;
      allocated += applied;
      if (!payment.allocations || payment.allocations.length === 0) manual += 1;
      else if (applied + 0.005 < amount) partial += 1;
      else fullySettled += 1;
      const accountKey = payment.paymentAccountId || 'default';
      accountTotals.set(accountKey, (accountTotals.get(accountKey) || 0) + amount);
    }

    const unallocated = Math.max(0, total - allocated);
    return {
      total,
      allocated,
      unallocated,
      count: filtered.length,
      fullySettled,
      partial,
      manual,
      accountCount: accountTotals.size,
      coverage: total > 0 ? (allocated / total) * 100 : 0
    };
  }, [filtered]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="relative max-w-sm w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input 
            type="text" 
            placeholder="Search payments..." 
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-transparent border border-theme-border dark:border-theme-border rounded-lg text-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-shadow text-theme-text placeholder:text-gray-400"
          />
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto p-2 bg-gradient-to-r from-emerald-900/20 to-teal-900/10 border border-emerald-800/30 rounded-xl shadow-inner">
          <button 
            onClick={() => setShowAIModal(true)}
            className="w-full sm:w-auto bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:shadow-[0_0_15px_rgba(16,185,129,0.15)] px-4 py-2 rounded-lg text-lg font-medium flex items-center justify-center gap-2 transition-colors"
          >
            <Bot className="w-4 h-4" />
            AI Auto-Fill
          </button>
          <button 
            onClick={() => {
              setInitialForm(null);
              setIsAdding(true);
            }}
            className="w-full sm:w-auto bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-4 py-2 rounded-lg text-lg font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Record Payment
          </button>
        </div>
      </div>

      {isAdding && <AddPaymentModal onClose={() => setIsAdding(false)} customers={customers} accounts={accounts} initialData={initialForm} />}
      {showAIModal && <AIInputModal onClose={() => setShowAIModal(false)} onResult={handleAIResult} />}

      {deletingPayment && (
        <DeletePaymentConfirmModal
          payment={deletingPayment}
          customerName={customers.find(c => c.id === deletingPayment.customerId)?.name || 'Unknown'}
          isDeleting={isDeleting}
          error={deleteError}
          onConfirm={confirmDelete}
          onClose={() => {
            setDeletingPayment(null);
            setDeleteError(null);
          }}
        />
      )}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-xl p-4 border border-emerald-500/30 bg-emerald-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Received</p>
            <Wallet className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black font-mono text-emerald-400 truncate">
            {formatCurrency(summary.total)}
          </div>
          <p className="text-[10px] text-theme-text-muted">
            {summary.count} payment{summary.count === 1 ? '' : 's'}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-4 border border-violet-500/30 bg-violet-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Allocated</p>
            <CheckCircle2 className="w-4 h-4 text-violet-400" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black font-mono text-violet-300 truncate">
            {formatCurrency(summary.allocated)}
          </div>
          <p className="text-[10px] text-theme-text-muted">{summary.coverage.toFixed(0)}% of received</p>
        </div>

        <div className="glass-panel rounded-xl p-4 border border-amber-500/30 bg-amber-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Unallocated</p>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black font-mono text-amber-300 truncate">
            {formatCurrency(summary.unallocated)}
          </div>
          <p className="text-[10px] text-theme-text-muted">
            {summary.manual + summary.partial} payment{summary.manual + summary.partial === 1 ? '' : 's'} pending
          </p>
        </div>

        <div className="glass-panel rounded-xl p-4 border border-indigo-500/30 bg-indigo-500/[0.03]">
          <div className="flex justify-between items-start">
            <p className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">Settled</p>
            <Layers className="w-4 h-4 text-indigo-300" />
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black font-mono text-indigo-300">
            {summary.fullySettled}
          </div>
          <p className="text-[10px] text-theme-text-muted">
            fully applied • {summary.accountCount} account{summary.accountCount === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      <div className="glass-panel rounded-xl border border-theme-border p-4">
        {summary.total > 0 ? (
          <>
            <div className="flex justify-between text-[11px] font-bold mb-2">
              <span className="text-emerald-400">Allocated {summary.coverage.toFixed(0)}%</span>
              <span className="text-violet-300">Unallocated {(100 - summary.coverage).toFixed(0)}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden flex">
              <div className="h-full bg-emerald-500" style={{ width: `${summary.coverage}%` }} />
              <div className="h-full bg-violet-500/70" style={{ width: `${100 - summary.coverage}%` }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
              <p className="text-[10px] text-theme-text-muted">
                Payments settle the oldest invoice first. Search filters these totals.
              </p>
              <button
                type="button"
                onClick={handleSettleInvoices}
                disabled={settling}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 disabled:opacity-50 border border-indigo-500/30 text-indigo-300 text-[11px] font-semibold transition-colors cursor-pointer"
                title="Replay every payment against the invoices created from each customer's deliveries"
              >
                <Layers className="w-3 h-3" />
                {settling ? 'Settling…' : 'Settle Invoices'}
              </button>
            </div>
            {settleNotice && (
              <p className="text-[10px] font-semibold text-indigo-300 mt-1.5">{settleNotice}</p>
            )}
          </>
        ) : (
          <p className="text-[11px] text-theme-text-muted text-center py-1">
            No payments match this filter.
          </p>
        )}
      </div>

      <div className="table-colored glass-panel rounded border border-theme-border overflow-hidden shadow-sm transition-colors">
        <div className="overflow-x-auto">
          <table className="modern-table">
            <thead className="dark:bg-transparent border-b border-theme-border transition-colors">
              <tr className="modern-tr">
                <th className="modern-th">Date</th>
                <th className="modern-th">Reference</th>
                <th className="modern-th">Customer</th>
                <th className="modern-th">Amount</th>
                <th className="modern-th">Account</th>
                <th className="modern-th">Settled Invoices</th>
                <th className="modern-th">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-blue-900">
              {loading ? (
                <tr className="modern-tr"><td colSpan={7} className="px-4 py-8 text-center text-gray-500 text-base">Loading payments...</td></tr>
              ) : filtered.length === 0 ? (
                <tr className="modern-tr"><td colSpan={7} className="px-4 py-8 text-center text-gray-500 text-base">No payments found.</td></tr>
              ) : filtered.map(p => (
                <tr key={p.id} className="hover:bg-white/5 dark:hover:bg-blue-900/50 transition-colors">
                  <td className="modern-td">{formatReportDate(p.date)}</td>
                  <td className="modern-td font-mono text-xs text-theme-text-muted">{paymentReferences.get(p.id) || p.referenceNumber || '—'}</td>
                  <td className="modern-td"><button className="hover:underline text-[#4F46E5] hover:text-indigo-300 cursor-pointer font-bold transition-colors" onClick={() => onViewCustomer?.(p.customerId)}>{customers.find(c => c.id === p.customerId)?.name || 'Unknown'}</button></td>
                  <td className="modern-td !text-[#059669] font-bold font-mono text-base">
                    {formatCurrency(p.amount)}
                  </td>
                  <td className="modern-td text-xs text-theme-text-muted">
                    {accounts.find(a => a.id === p.paymentAccountId)?.label ||
                      accounts.find(a => a.isDefault)?.label ||
                      'Default account'}
                  </td>
                  <td className="modern-td text-xs font-mono">
                    <PaymentAllocationBadges payment={p} />
                  </td>
                  <td className="modern-td">
                    <button 
                      onClick={() => {
                        setInitialForm({
                          id: p.id,
                          customerId: p.customerId,
                          amount: p.amount,
                          date: p.date,
                          paymentAccountId: p.paymentAccountId
                        });
                        setIsAdding(true);
                      }}
                      className="p-2 text-gray-400 dark:text-emerald-400/80 hover:text-emerald-300 hover:bg-emerald-500/10 transition-colors rounded-md inline-flex items-center justify-center cursor-pointer"
                      title="Edit Payment"
                      id={`btn-edit-payment-${p.id}`}
                    >
                      <Pencil className="w-5 h-5" />
                    </button>
                    <button 
                      onClick={() => setDeletingPayment(p)}
                      className="p-2 text-gray-400 dark:text-blue-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors rounded-md inline-flex items-center justify-center cursor-pointer"
                      title="Delete Payment"
                      id={`btn-delete-payment-${p.id}`}
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AddPaymentModal({ onClose, customers, accounts = [], initialData }: { onClose: () => void, customers: any[], accounts?: any[], initialData?: any }) {
  const { user } = useAuth();
  const isAdmin = (user as any)?.role === 'admin' || user?.email?.includes('admin');
  const [loading, setLoading] = useState(false);
  const isEditing = !!initialData?.id;

  // find CustomerId by name if AI gave us a customerId or name that matches
  let matchedCustomerId = '';
  if (isEditing) {
    matchedCustomerId = initialData.customerId;
  } else if (initialData?.customerId) {
    const custNameLower = initialData.customerId.toLowerCase();
    const match = customers.find(c => c.name.toLowerCase().includes(custNameLower));
    if (match) matchedCustomerId = match.id;
  }

  const initialDateStr = initialData?.date 
    ? (typeof initialData.date === 'number' 
        ? format(initialData.date, 'yyyy-MM-dd') 
        : initialData.date)
    : (localStorage.getItem('last_static_date') || localStorage.getItem('payment_last_entered_date') || format(new Date(), 'yyyy-MM-dd'));

  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const defaultAccount = accounts.find((a: any) => a.isDefault) || accounts[0];

  const [form, setForm] = useState({
    customerId: matchedCustomerId || '',
    amount: (initialData?.amount !== undefined) ? String(initialData.amount) : '',
    date: initialDateStr,
    paymentAccountId: initialData?.paymentAccountId || defaultAccount?.id || ''
  });

  React.useEffect(() => {
    if (!form.paymentAccountId && defaultAccount?.id) {
      setForm(prev => ({ ...prev, paymentAccountId: defaultAccount.id }));
    }
  }, [defaultAccount?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.customerId || !form.amount) return;
    setLoading(true);
    try {
      const amountVal = parseCleanNumber(form.amount);
      const newTimestamp = parseDateToTimestamp(form.date);
      localStorage.setItem('last_static_date', form.date);
      localStorage.setItem('payment_last_entered_date', form.date);

      if (isEditing) {
        const oldAmount = parseFloat(initialData.amount);
        
        if (initialData.customerId === form.customerId) {
            // Same customer, update the difference
            const difference = amountVal - oldAmount;
            if (difference !== 0) {
               await updateCustomer(form.customerId, {}, { balance: -difference });
            }
        } else {
             // Revert from old customer
             const oldCust = customers.find(c => c.id === initialData.customerId);
             if (oldCust) {
               await updateCustomer(oldCust.id, {}, { balance: oldAmount });
             }

             // Apply to new customer
             const currentCust = customers.find(c => c.id === form.customerId);
             if (currentCust) {
               await updateCustomer(currentCust.id, {}, { balance: -amountVal });
             }
        }

        // 2. Update payment document
        const updatePayload: Partial<Payment> = {
          customerId: form.customerId,
          date: newTimestamp,
          amount: amountVal,
          paymentAccountId: form.paymentAccountId || undefined
        };

        await updatePayment(initialData.id, updatePayload);
        await rebuildCustomerInvoiceAllocations(initialData.customerId);
        if (initialData.customerId !== form.customerId) {
          await rebuildCustomerInvoiceAllocations(form.customerId);
        }
      } else {
        // Normal Create Mode
        const createPayload: Omit<Payment, 'id' | 'updatedBy' | 'actionType'> = { 
          customerId: form.customerId, 
          date: newTimestamp,
          amount: amountVal,
          createdBy: user?.uid || user?.email || 'unknown',
          paymentAccountId: form.paymentAccountId || undefined
        };

        await createPayment(createPayload, user?.email || 'system');
        const customer = customers.find(c => c.id === form.customerId);
        if (customer) {
          await updateCustomer(customer.id, {}, { balance: -amountVal });
        }
      }
      onClose();
    } catch (err: any) {
      console.error('Payment submit error:', err);
      alert(isEditing ? `Failed to update payment: ${err?.message || ''}` : `Failed to record payment: ${err?.message || ''}`);
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/45 flex items-center justify-center p-4 z-50">
      <div className="bg-[#0E0E12] rounded-xl shadow-2xl border border-theme-border w-full max-w-md overflow-hidden transition-colors">
        <form onSubmit={handleSubmit}>
          <div className="px-6 py-5 border-b border-theme-border bg-emerald-500/5 dark:bg-emerald-500/5 flex justify-between items-center">
            <h3 className="text-xl font-bold text-emerald-400">{isEditing ? 'Edit Payment' : 'Record Payment'}</h3>
            <button type="button" onClick={onClose} className="text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"><X className="w-5 h-5"/></button>
          </div>
          <div className="p-6 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Customer</label>
              <div className="flex items-center gap-2">
                <select 
                  required
                  value={form.customerId}
                  onChange={e => {
                    if (e.target.value === '__ADD_NEW_CUSTOMER__') {
                      setShowAddCustomerModal(true);
                    } else {
                      setForm({...form, customerId: e.target.value});
                    }
                  }}
                  className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-slate-200 font-semibold cursor-pointer outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 shadow-sm transition-colors text-base customer-select"
                >
                  <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="" disabled>Select a customer...</option>
                  <option value="__ADD_NEW_CUSTOMER__" className="bg-[#062c1b] text-emerald-300 font-bold">+ Add New Customer...</option>
                  {customers.map(c => <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(true)}
                  className="p-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-lg shrink-0 cursor-pointer flex items-center justify-center transition-colors shadow-sm"
                  title="Add new customer shortcut"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Payment Date</label>
              <input 
                type="date"
                required
                value={form.date}
                onChange={e => {
                  setForm({...form, date: e.target.value});
                  localStorage.setItem('last_static_date', e.target.value);
                  localStorage.setItem('payment_last_entered_date', e.target.value);
                }}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-slate-200 text-base shadow-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Amount (KES)</label>
              <input 
                type="number" step="0.01" required
                value={form.amount} onChange={e => setForm({...form, amount: e.target.value})}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-slate-200 text-base shadow-sm font-mono font-bold"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Payment Account</label>
              <select
                value={form.paymentAccountId}
                onChange={e => setForm({ ...form, paymentAccountId: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-slate-200 text-base shadow-sm cursor-pointer"
              >
                <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="">
                  Use default account
                </option>
                {accounts.map((account: any) => (
                  <option
                    className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900"
                    key={account.id}
                    value={account.id}
                  >
                    {account.label}
                    {account.isDefault ? ' (default)' : ''}
                  </option>
                ))}
              </select>
              <p className="text-2xs text-gray-500 mt-1">
                <CreditCard className="w-3 h-3 inline mr-1" />
                The payment first settles the customer's oldest unpaid invoices.
              </p>
            </div>
          </div>
          <div className="px-6 py-4 bg-[#000000] border-t border-white/10 flex justify-end gap-3">
             <button type="button" onClick={onClose} disabled={loading} className="px-4 py-2 text-base font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer">Cancel</button>
             <button type="submit" disabled={loading} className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-black font-bold rounded-lg text-base transition-colors cursor-pointer shadow-md shadow-emerald-500/25">Record Payment</button>
          </div>
        </form>
      </div>

      <QuickAddCustomerModal
        isOpen={showAddCustomerModal}
        onClose={() => setShowAddCustomerModal(false)}
        onSuccess={(newCustId) => {
          setForm(prev => ({ ...prev, customerId: newCustId }));
        }}
      />
    </div>
  );
}

interface DeletePaymentProps {
  payment: Payment;
  customerName: string;
  isDeleting: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

function PaymentAllocationBadges({ payment }: { payment: Payment }) {
  const allocations = payment.allocations || [];
  const applied = allocations.reduce((sum, allocation) => sum + (Number(allocation.amount) || 0), 0);
  const unapplied = Math.max(0, (Number(payment.amount) || 0) - applied);

  if (allocations.length === 0) {
    return <span className="text-amber-400/80">Unallocated</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {allocations.map(allocation => (
        <span
          key={`${payment.id}-${allocation.invoiceId}`}
          className="inline-flex px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20"
          title={`Invoice ${allocation.invoiceNumber}: ${formatCurrency(allocation.amount)}`}
        >
          #{allocation.invoiceNumber}
        </span>
      ))}
      {unapplied > 0.005 && (
        <span
          className="inline-flex px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20"
          title="Amount not applied to an open invoice"
        >
          +{formatCurrency(unapplied)}
        </span>
      )}
    </div>
  );
}

function DeletePaymentConfirmModal({
  payment,
  customerName,
  isDeleting,
  error,
  onConfirm,
  onClose
}: DeletePaymentProps) {
  return (
    <div className="fixed inset-0 bg-black/45  flex items-center justify-center p-4 z-50 animate-fade-in">
      <div className="glass-panel rounded-xl shadow-2xl border border-theme-border w-full max-w-md overflow-hidden transform transition-all duration-300 scale-100">
        <div className="p-6">
          <div className="flex items-center gap-3.5 text-red-600 dark:text-red-400 mb-4 bg-red-50 dark:bg-red-950/30 p-4 rounded-xl border border-red-100 dark:border-red-900/50">
            <AlertTriangle className="w-8 h-8 shrink-0" />
            <div>
              <h3 className="text-lg font-bold text-gray-950 dark:text-blue-50">Confirm Deletion</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">This will reverse the payment impact on customer balance</p>
            </div>
          </div>
          
          <div className="space-y-4">
            <p className="text-base text-gray-700 dark:text-gray-300 font-normal leading-relaxed">
              Are you sure you want to permanently delete this payment? This will add the payment amount back to the customer's outstanding balance and remove the transaction from all ledger entries.
            </p>
            <div className="glass-panel p-4 rounded-lg space-y-2 border border-theme-border text-sm font-medium">
              <div className="flex justify-between items-center py-1 border-b border-theme-border">
                <span className="text-gray-500 dark:text-gray-400">Customer:</span> 
                <span className="text-gray-950 dark:text-blue-50 font-bold">{customerName}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-theme-border">
                <span className="text-gray-500 dark:text-gray-400">Date:</span> 
                <span className="text-gray-950 dark:text-blue-50 font-semibold">{formatReportDate(payment.date)}</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-gray-500 dark:text-gray-400">Payment Amount:</span> 
                <span className="text-emerald-600 dark:text-emerald-400 font-mono font-bold">{formatCurrency(payment.amount)}</span>
              </div>
            </div>

            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 rounded-lg flex gap-2 items-start text-red-700 dark:text-red-400 text-sm font-semibold">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 glass-panel border-t border-theme-border flex justify-end gap-3">
          <button 
            type="button" 
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2 border border-theme-border rounded-lg text-sm font-semibold text-gray-700 dark:text-gray-300 glass-panel hover:bg-white/5 dark:hover:bg-blue-900 transition-colors"
          >
            Cancel
          </button>
          <button 
            type="button" 
            onClick={async () => await onConfirm()}
            disabled={isDeleting}
            className="px-4 py-2 bg-red-605 hover:bg-red-600 disabled:opacity-50 text-white rounded-lg text-sm font-semibold transition-colors flex items-center gap-1.5"
            style={{ backgroundColor: '#dc2626' }}
            id="btn-confirm-delete-payment"
          >
            {isDeleting ? 'Deleting...' : 'Delete Payment'}
          </button>
        </div>
      </div>
    </div>
  );
}
