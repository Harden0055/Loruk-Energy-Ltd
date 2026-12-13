import React, { useMemo, useState } from 'react';
import {
  useCustomerInvoices,
  usePaymentAccounts,
  useCustomers,
  createPaymentAccount,
  updatePaymentAccount,
  deletePaymentAccount
} from '../lib/db';
import { generateInvoicePdf } from '../lib/invoicePdf';
import { formatCurrency } from '../lib/utils';
import { format } from 'date-fns';
import {
  FileText,
  Download,
  Plus,
  Pencil,
  Trash2,
  X,
  Search,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  Star,
  Building2,
  Layers
} from 'lucide-react';
import { CustomerInvoice, PaymentAccount } from '../types';
import { formatInvoiceNumber } from '../lib/documents';
import { formatProductLabel } from '../lib/productCatalog';

interface InvoicesProps {
  initialTab?: string;
}

export default function Invoices({ initialTab }: InvoicesProps) {
  const { invoices, loading } = useCustomerInvoices();
  const { accounts, loading: accountsLoading } = usePaymentAccounts();
  const { customers } = useCustomers();

  const [tab, setTab] = useState<'invoices' | 'accounts'>(initialTab === 'accounts' ? 'accounts' : 'invoices');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'PAID' | 'PARTIAL' | 'UNPAID'>('all');
  const [isAccountFormOpen, setIsAccountFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<PaymentAccount | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<PaymentAccount | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  React.useEffect(() => {
    if (initialTab === 'accounts') setTab('accounts');
  }, [initialTab]);

  const defaultAccount = accounts.find(a => a.isDefault) || accounts[0];

  const customerById = useMemo(() => new Map(customers.map(c => [c.id, c])), [customers]);

  const sortedInvoices = useMemo(() => {
    return [...invoices].sort(
      (a, b) => (b.invoiceDate || 0) - (a.invoiceDate || 0) || b.invoiceNumber - a.invoiceNumber
    );
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sortedInvoices.filter(inv => {
      const matchesTerm =
        !term ||
        String(inv.invoiceNumber).includes(term) ||
        (inv.customerName || '').toLowerCase().includes(term) ||
        (inv.stationName || '').toLowerCase().includes(term) ||
        (inv.deliveryNoteNumber || '').toLowerCase().includes(term) ||
        (inv.productType || '').toLowerCase().includes(term);
      const matchesStatus = statusFilter === 'all' || inv.status === statusFilter;
      return matchesTerm && matchesStatus;
    });
  }, [sortedInvoices, search, statusFilter]);

  const totals = useMemo(
    () => {
      const acc = filteredInvoices.reduce(
        (totals, inv) => {
          totals.invoiced += inv.amount || 0;
          totals.paid += inv.paidAmount || 0;
          totals.outstanding += inv.balance || 0;
          if (inv.status === 'PAID') totals.paidCount += 1;
          else if (inv.status === 'PARTIAL') totals.partialCount += 1;
          else totals.unpaidCount += 1;
          return totals;
        },
        {
          invoiced: 0,
          paid: 0,
          outstanding: 0,
          paidCount: 0,
          partialCount: 0,
          unpaidCount: 0,
          coverage: 0
        }
      );
      acc.coverage = acc.invoiced > 0 ? (acc.paid / acc.invoiced) * 100 : 0;
      return acc;
    },
    [filteredInvoices]
  );

  const downloadInvoice = async (invoice: CustomerInvoice) => {
    const account =
      accounts.find(a => a.id === invoice.paymentAccountId) || defaultAccount || null;
    try {
      await generateInvoicePdf(invoice, account);
    } catch (err: any) {
      console.error(err);
      alert(err?.message || 'Could not generate the invoice PDF.');
    }
  };

  const handleAccountSave = async (payload: Omit<PaymentAccount, 'id' | 'createdAt' | 'updatedAt'>) => {
    if (payload.isDefault) {
      const others = accounts.filter(a => a.id && a.isDefault && a.id !== editingAccount?.id);
      for (const other of others) {
        await updatePaymentAccount(other.id!, { isDefault: false });
      }
    }
    if (editingAccount?.id) {
      await updatePaymentAccount(editingAccount.id, payload);
    } else {
      await createPaymentAccount(payload);
    }
    setIsAccountFormOpen(false);
    setEditingAccount(null);
  };

  const makeDefault = async (account: PaymentAccount) => {
    if (!account.id || busyId) return;
    setBusyId(account.id);
    try {
      for (const other of accounts) {
        if (other.id && other.isDefault && other.id !== account.id) {
          await updatePaymentAccount(other.id, { isDefault: false });
        }
      }
      await updatePaymentAccount(account.id, { isDefault: true });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletingAccount?.id) return;
    setBusyId(deletingAccount.id);
    try {
      await deletePaymentAccount(deletingAccount.id);
      setDeletingAccount(null);
    } finally {
      setBusyId(null);
    }
  };

  const accountLabelFor = (invoice: CustomerInvoice) => {
    const account = accounts.find(a => a.id === invoice.paymentAccountId) || defaultAccount;
    return account?.label || 'Default account';
  };

  return (
    <div className="space-y-6" id="invoices-page-container">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-theme-text flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#4F46E5]" />
            Invoices &amp; Payment Accounts
          </h2>
          <p className="text-xs text-theme-text-muted mt-1">
            Every delivery gets its own invoice and delivery note. Payments settle the oldest invoice first.
          </p>
        </div>
        <div className="flex items-center gap-2 bg-white/[0.02] border border-theme-border rounded-xl p-1">
          <button
            onClick={() => setTab('invoices')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              tab === 'invoices' ? 'bg-[#4338CA]/20 text-[#818CF8]' : 'text-theme-text-muted hover:text-theme-text'
            }`}
          >
            All Invoices
          </button>
          <button
            onClick={() => setTab('accounts')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              tab === 'accounts' ? 'bg-[#4338CA]/20 text-[#818CF8]' : 'text-theme-text-muted hover:text-theme-text'
            }`}
          >
            Payment Accounts
          </button>
        </div>
      </div>

      {tab === 'invoices' ? (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
            <SummaryCard
              label="Total Invoiced"
              value={formatCurrency(totals.invoiced)}
              icon={FileText}
              tone="text-indigo-300"
              borderClass="border-indigo-500/30"
              subtitle={`${filteredInvoices.length} invoice${filteredInvoices.length === 1 ? '' : 's'}`}
            />
            <SummaryCard
              label="Total Paid"
              value={formatCurrency(totals.paid)}
              icon={CheckCircle2}
              tone="text-emerald-400"
              borderClass="border-emerald-500/30"
              subtitle={`${totals.coverage.toFixed(0)}% collected`}
            />
            <SummaryCard
              label="Outstanding"
              value={formatCurrency(totals.outstanding)}
              icon={AlertTriangle}
              tone="text-amber-400"
              borderClass="border-amber-500/30"
              subtitle={`${totals.unpaidCount} unpaid • ${totals.partialCount} partial`}
            />
            <SummaryCard
              label="Settled"
              value={`${totals.paidCount}`}
              icon={Layers}
              tone="text-violet-300"
              borderClass="border-violet-500/30"
              subtitle={`of ${filteredInvoices.length} fully paid`}
            />
          </div>

          <div className="glass-panel rounded-xl border border-theme-border p-4">
            {filteredInvoices.length > 0 ? (
              <>
                <div className="flex justify-between text-[11px] font-bold mb-2">
                  <span className="text-emerald-400">Paid {totals.coverage.toFixed(0)}%</span>
                  <span className="text-violet-300">Outstanding {(100 - totals.coverage).toFixed(0)}%</span>
                </div>
                <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden flex">
                  <div className="h-full bg-emerald-500" style={{ width: `${totals.coverage}%` }} />
                  <div className="h-full bg-violet-500/70" style={{ width: `${100 - totals.coverage}%` }} />
                </div>
                <p className="text-[10px] text-theme-text-muted mt-2">
                  Search and status filters update these totals. Payments settle each customer's oldest invoice first.
                </p>
              </>
            ) : (
              <p className="text-[11px] text-theme-text-muted text-center py-1">
                No invoices match this filter.
              </p>
            )}
          </div>

          <div className="glass-panel rounded-xl border border-theme-border p-4 flex flex-col sm:flex-row gap-3 justify-between sm:items-center">
            <div className="relative max-w-sm w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                placeholder="Search invoice, customer, delivery note..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-[#000000] border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 text-theme-text placeholder:text-gray-400"
              />
            </div>
            <div className="flex items-center gap-2">
              {(['all', 'UNPAID', 'PARTIAL', 'PAID'] as const).map(status => (
                <button
                  key={status}
                  onClick={() => setStatusFilter(status)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    statusFilter === status
                      ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                      : 'text-theme-text-muted border-theme-border hover:text-theme-text'
                  }`}
                >
                  {status === 'all' ? 'All' : status}
                </button>
              ))}
            </div>
          </div>

          <div className="table-colored glass-panel rounded-xl border border-theme-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="modern-table">
                <thead>
                  <tr className="modern-tr">
                    <th className="modern-th">Invoice</th>
                    <th className="modern-th">Date</th>
                    <th className="modern-th">Customer</th>
                    <th className="modern-th">Delivery Note</th>
                    <th className="modern-th">Product</th>
                    <th className="modern-th text-right">Litres</th>
                    <th className="modern-th text-right">Amount</th>
                    <th className="modern-th text-right">Paid</th>
                    <th className="modern-th text-right">Balance</th>
                    <th className="modern-th">Status</th>
                    <th className="modern-th text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-blue-900/30 text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-8 text-center text-theme-text-muted">
                        Loading invoices...
                      </td>
                    </tr>
                  ) : filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-8 text-center text-theme-text-muted">
                        No invoices found. Invoices are generated automatically for every delivery.
                      </td>
                    </tr>
                  ) : (
                    filteredInvoices.map(invoice => (
                      <tr key={invoice.id} className="hover:bg-white/5 transition-colors">
                        <td className="modern-td font-mono font-bold text-[#818CF8]">
                          {formatInvoiceNumber(invoice.invoiceNumber)}
                        </td>
                        <td className="modern-td text-xs text-theme-text-muted">
                          {invoice.invoiceDate ? format(invoice.invoiceDate, 'dd MMM yyyy') : '—'}
                        </td>
                        <td className="modern-td font-semibold">
                          <div>{invoice.customerName}</div>
                          <div className="text-2xs text-theme-text-muted">{invoice.stationName || ''}</div>
                        </td>
                        <td className="modern-td font-mono text-xs">{invoice.deliveryNoteNumber || '—'}</td>
                        <td className="modern-td text-xs">{formatProductLabel(invoice.productType)}</td>
                        <td className="modern-td text-right font-mono text-xs">
                          {Number(invoice.litres || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                        </td>
                        <td className="modern-td text-right font-mono text-xs font-bold">
                          {formatCurrency(invoice.amount)}
                        </td>
                        <td className="modern-td text-right font-mono text-xs text-emerald-400">
                          {formatCurrency(invoice.paidAmount || 0)}
                        </td>
                        <td className="modern-td text-right font-mono text-xs text-amber-400">
                          {formatCurrency(invoice.balance || 0)}
                        </td>
                        <td className="modern-td">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-2xs font-bold border ${
                              invoice.status === 'PAID'
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                : invoice.status === 'PARTIAL'
                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                : 'bg-red-500/15 text-red-400 border-red-500/30'
                            }`}
                          >
                            {invoice.status}
                          </span>
                          <div className="text-3xs text-theme-text-muted mt-1">
                            {accountLabelFor(invoice)}
                          </div>
                        </td>
                        <td className="modern-td text-right">
                          <button
                            onClick={() => downloadInvoice(invoice)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 rounded-lg transition-colors cursor-pointer"
                            title={`Download invoice ${invoice.invoiceNumber}`}
                          >
                            <Download className="w-3.5 h-3.5" />
                            PDF
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <p className="text-xs text-theme-text-muted max-w-xl">
              These accounts provide the payment details printed on invoices and delivery notes, and can be
              selected when recording a payment. One account is marked default for new documents.
            </p>
            <button
              onClick={() => {
                setEditingAccount(null);
                setIsAccountFormOpen(true);
              }}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-lg text-sm font-bold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Payment Account
            </button>
          </div>

          {accountsLoading ? (
            <div className="glass-panel p-8 rounded-xl border border-theme-border text-center text-theme-text-muted">
              Loading payment accounts...
            </div>
          ) : accounts.length === 0 ? (
            <div className="glass-panel p-10 rounded-xl border border-theme-border text-center space-y-3">
              <CreditCard className="w-10 h-10 text-theme-text-muted mx-auto" />
              <h3 className="text-lg font-bold text-theme-text">No payment accounts yet</h3>
              <p className="text-xs text-theme-text-muted">
                Add a bank, M-Pesa or cash account so invoices can show the right payment details.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {[...accounts]
                .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.label.localeCompare(b.label))
                .map(account => (
                  <div
                    key={account.id}
                    className={`glass-panel rounded-xl border p-5 space-y-3 ${
                      account.isDefault ? 'border-emerald-500/40' : 'border-theme-border'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <CreditCard className="w-4 h-4 text-[#818CF8]" />
                          <h3 className="font-bold text-theme-text">{account.label}</h3>
                        </div>
                        <p className="text-xs text-theme-text-muted mt-0.5">{account.accountName}</p>
                      </div>
                      {account.isDefault && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-2xs font-bold shrink-0">
                          <Star className="w-3 h-3" /> DEFAULT
                        </span>
                      )}
                    </div>

                    <div className="text-xs space-y-1 text-theme-text-muted font-mono">
                      {account.bankName && <div>{account.bankName}</div>}
                      {account.branch && <div>{account.branch}</div>}
                      {account.currency && <div>{account.currency}</div>}
                      {account.swiftCode && <div>SWIFT: {account.swiftCode}</div>}
                      {account.accountNumber && (
                        <div className="text-theme-text font-bold">A/C: {account.accountNumber}</div>
                      )}
                      {account.mpesaNumber && (
                        <div className="text-theme-text font-bold">M-PESA: {account.mpesaNumber}</div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-theme-border">
                      {!account.isDefault && (
                        <button
                          onClick={() => makeDefault(account)}
                          disabled={busyId === account.id}
                          className="flex items-center gap-1 px-2 py-1 text-2xs font-bold text-emerald-400 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/10 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Star className="w-3 h-3" /> Make Default
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setEditingAccount(account);
                          setIsAccountFormOpen(true);
                        }}
                        className="ml-auto p-1.5 text-gray-400 hover:text-emerald-400 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                        title="Edit account"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setDeletingAccount(account)}
                        className="p-1.5 text-gray-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                        title="Delete account"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </>
      )}

      {isAccountFormOpen && (
        <PaymentAccountModal
          account={editingAccount}
          onClose={() => {
            setIsAccountFormOpen(false);
            setEditingAccount(null);
          }}
          onSave={handleAccountSave}
        />
      )}

      {deletingAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="glass-panel rounded-xl border border-theme-border p-6 max-w-sm w-full space-y-4">
            <div className="flex items-center gap-3 text-red-400">
              <AlertTriangle className="w-7 h-7" />
              <h3 className="text-lg font-bold">Delete payment account?</h3>
            </div>
            <p className="text-sm text-theme-text-muted">
              Invoices already issued with this account keep their details, but new invoices will fall back to
              the default account.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeletingAccount(null)}
                className="px-3 py-2 text-sm font-semibold text-theme-text-muted hover:text-theme-text cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteAccount}
                disabled={busyId === deletingAccount.id}
                className="px-3 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-sm font-bold disabled:opacity-50 cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  tone,
  subtitle,
  borderClass
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
  subtitle?: string;
  borderClass?: string;
}) {
  return (
    <div className={`glass-panel p-4 rounded-xl border ${borderClass || 'border-theme-border'}`}>
      <div className="flex justify-between items-start">
        <span className="text-[11px] font-extrabold text-theme-text-muted uppercase tracking-wider">{label}</span>
        <Icon className={`w-4 h-4 ${tone}`} />
      </div>
      <div className={`mt-2 text-xl sm:text-2xl font-black font-mono truncate ${tone}`}>{value}</div>
      <p className="text-[10px] text-theme-text-muted mt-0.5">{subtitle || '\u00A0'}</p>
    </div>
  );
}

function PaymentAccountModal({
  account,
  onClose,
  onSave
}: {
  account: PaymentAccount | null;
  onClose: () => void;
  onSave: (payload: Omit<PaymentAccount, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
}) {
  const [form, setForm] = useState({
    label: account?.label || '',
    accountName: account?.accountName || '',
    bankName: account?.bankName || '',
    branch: account?.branch || '',
    accountNumber: account?.accountNumber || '',
    swiftCode: account?.swiftCode || '',
    currency: account?.currency || 'KENYA SHILLINGS ACCOUNT',
    mpesaNumber: account?.mpesaNumber || '',
    isDefault: account?.isDefault ?? false
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (key: keyof typeof form, value: string | boolean) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.label.trim()) {
      setError('Account label is required.');
      return;
    }
    if (!form.accountName.trim()) {
      setError('Account name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        label: form.label.trim(),
        accountName: form.accountName.trim(),
        bankName: form.bankName.trim(),
        branch: form.branch.trim(),
        accountNumber: form.accountNumber.trim(),
        swiftCode: form.swiftCode.trim(),
        currency: form.currency.trim(),
        mpesaNumber: form.mpesaNumber.trim(),
        isDefault: form.isDefault
      });
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Could not save the payment account.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
      <div className="glass-panel rounded-xl border border-theme-border w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-theme-border shrink-0">
          <h3 className="font-bold text-lg text-theme-text flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#818CF8]" />
            {account ? 'Edit Payment Account' : 'Add Payment Account'}
          </h3>
          <button onClick={onClose} className="text-theme-text-muted hover:text-theme-text cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3 overflow-y-auto">
          {error && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Account Label *">
              <input
                value={form.label}
                onChange={e => update('label', e.target.value)}
                placeholder="e.g. KCB — Kenya Shillings"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </Field>
            <Field label="Account Name *">
              <input
                value={form.accountName}
                onChange={e => update('accountName', e.target.value)}
                placeholder="e.g. LORUK ENERGY LTD KENYA"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </Field>
            <Field label="Bank Name">
              <input
                value={form.bankName}
                onChange={e => update('bankName', e.target.value)}
                placeholder="e.g. KENYA COMMERCIAL BANK"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </Field>
            <Field label="Branch">
              <input
                value={form.branch}
                onChange={e => update('branch', e.target.value)}
                placeholder="e.g. ELDORET WEST BRANCH"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </Field>
            <Field label="Account Number">
              <input
                value={form.accountNumber}
                onChange={e => update('accountNumber', e.target.value)}
                placeholder="e.g. 1283535475"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </Field>
            <Field label="Swift Code">
              <input
                value={form.swiftCode}
                onChange={e => update('swiftCode', e.target.value)}
                placeholder="e.g. KCBLKENX"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </Field>
            <Field label="Currency / Account Type">
              <input
                value={form.currency}
                onChange={e => update('currency', e.target.value)}
                placeholder="e.g. KENYA SHILLINGS ACCOUNT"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </Field>
            <Field label="M-Pesa Number">
              <input
                value={form.mpesaNumber}
                onChange={e => update('mpesaNumber', e.target.value)}
                placeholder="e.g. 0726 962 226"
                className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-theme-text font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </Field>
          </div>

          <label className="flex items-center gap-2 text-sm font-semibold text-theme-text cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={e => update('isDefault', e.target.checked)}
              className="w-4 h-4 accent-emerald-500 cursor-pointer"
            />
            Use as the default account for new invoices
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-theme-border">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-theme-text-muted hover:text-theme-text cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-lg text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="block text-2xs font-bold uppercase tracking-wider text-theme-text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}
