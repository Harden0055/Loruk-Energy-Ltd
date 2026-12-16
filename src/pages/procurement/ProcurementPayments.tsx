import React, { useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  HandCoins,
  Pencil,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ProcPurchaseInvoice, ProcVendorPayment } from '../../types';
import { useAuth } from '../../lib/auth';
import { useProcurementData } from '../../components/procurement/ProcurementContext';
import {
  AlertBanner,
  ConfirmModal,
  DataTable,
  Field,
  HistoryTimeline,
  InfoRow,
  Modal,
  NumberInput,
  PageHeader,
  SectionCard,
  SelectInput,
  StatCard,
  StatusBadge,
  TextArea,
  TextInput,
} from '../../components/procurement/ProcUi';
import { ProcNavigate } from '../../components/procurement/procNav';
import {
  PROC_COLLECTIONS,
  TAXABLE_INVOICE_STATUSES,
  compactMoney,
  downloadCsv,
  formatProcDate,
  formatProcDateTime,
  getOutstandingForInvoice,
  historyEntry,
  money,
  nextDocumentNumber,
  num,
  sumBy,
  todayIso,
} from '../../lib/procurementLogic';
import {
  cancelVendorPayment,
  createProcRecord,
  deleteProcRecord,
  submitVendorPayment,
  updateProcRecord,
} from '../../lib/procurementDb';

const PAYMENT_METHODS: Array<ProcVendorPayment['method']> = [
  'Bank Transfer',
  'Cheque',
  'Cash',
  'Mobile Money',
];

interface PaymentFormState {
  vendorId: string;
  invoiceId: string;
  paymentDate: string;
  amount: number;
  method: ProcVendorPayment['method'];
  reference: string;
  bankAccount: string;
  notes: string;
}

function PaymentFormModal({
  open,
  editing,
  presetVendorId,
  presetInvoiceId,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: ProcVendorPayment | null;
  presetVendorId?: string;
  presetInvoiceId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { vendors, invoices, payments, settings } = useProcurementData();
  const { user } = useAuth();
  const [form, setForm] = useState<PaymentFormState>(() => ({
    vendorId: presetVendorId || '',
    invoiceId: presetInvoiceId || '',
    paymentDate: todayIso(),
    amount: 0,
    method: 'Bank Transfer',
    reference: '',
    bankAccount: settings.bankAccounts[0] || '',
    notes: '',
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setForm({
        vendorId: editing.vendorId || '',
        invoiceId: editing.invoiceId || '',
        paymentDate: editing.paymentDate || todayIso(),
        amount: num(editing.amount),
        method: editing.method || 'Bank Transfer',
        reference: editing.reference || '',
        bankAccount: editing.bankAccount || '',
        notes: editing.notes || '',
      });
      return;
    }
    const presetInvoice = presetInvoiceId ? invoices.find(i => i.id === presetInvoiceId) : undefined;
    const vendor = vendors.find(v => v.id === (presetVendorId || presetInvoice?.vendorId));
    setForm({
      vendorId: vendor?.id || '',
      invoiceId: presetInvoice?.id || '',
      paymentDate: todayIso(),
      amount: presetInvoice ? getOutstandingForInvoice(presetInvoice) : 0,
      method: 'Bank Transfer',
      reference: '',
      bankAccount: settings.bankAccounts[0] || '',
      notes: '',
    });
  }, [open, editing?.id, presetVendorId, presetInvoiceId]);

  const set = <K extends keyof PaymentFormState>(key: K, value: PaymentFormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const eligibleInvoices = useMemo(
    () =>
      invoices
        .filter(
          i =>
            i.vendorId === form.vendorId &&
            TAXABLE_INVOICE_STATUSES.includes(i.status) &&
            i.status !== 'Paid' &&
            getOutstandingForInvoice(i) > 0.009
        )
        .sort((a, b) => (a.invoiceDate || '').localeCompare(b.invoiceDate || '')),
    [invoices, form.vendorId]
  );

  const selectedVendor = vendors.find(v => v.id === form.vendorId);
  const totalOutstanding = sumBy(eligibleInvoices, i => getOutstandingForInvoice(i));

  const handleVendorChange = (vendorId: string) => {
    setForm(prev => ({
      ...prev,
      vendorId,
      invoiceId: prev.invoiceId && invoices.find(i => i.id === prev.invoiceId)?.vendorId !== vendorId ? '' : prev.invoiceId,
    }));
  };

  const handleInvoiceChange = (invoiceId: string) => {
    const inv = invoices.find(i => i.id === invoiceId);
    setForm(prev => ({
      ...prev,
      invoiceId,
      ...(inv ? { vendorId: inv.vendorId, amount: getOutstandingForInvoice(inv) } : {}),
    }));
  };

  const nextNumber =
    editing?.number ||
    nextDocumentNumber(
      settings.paymentPrefix,
      payments.map(p => p.number)
    );

  const save = async () => {
    if (!form.vendorId) {
      setError('Select the vendor being paid.');
      return;
    }
    if (!form.paymentDate) {
      setError('Payment date is required.');
      return;
    }
    if (num(form.amount) <= 0) {
      setError('Payment amount must be greater than zero.');
      return;
    }
    if (editing?.status && editing.status !== 'Draft') {
      setError('Only draft payments can be edited.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const by = user?.email || 'system';
      const base = {
        vendorId: form.vendorId,
        invoiceId: form.invoiceId || '',
        paymentDate: form.paymentDate,
        amount: num(form.amount),
        method: form.method,
        reference: form.reference.trim(),
        bankAccount: form.bankAccount,
        notes: form.notes.trim(),
      };
      if (editing?.id) {
        await updateProcRecord(PROC_COLLECTIONS.payments, editing.id, {
          ...base,
          history: [...(editing.history || []), historyEntry('Updated', by, 'Payment draft revised')],
        });
        onSaved('Vendor payment updated.');
      } else {
        await createProcRecord(PROC_COLLECTIONS.payments, {
          ...base,
          number: nextNumber,
          status: 'Draft',
          allocations: [],
          history: [historyEntry('Created', by, 'Vendor payment created as Draft')],
          createdBy: by,
        });
        onSaved('Vendor payment created as Draft.');
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `Edit Vendor Payment — ${editing.number}` : 'New Vendor Payment'}
      subtitle={`Payment voucher · ${nextNumber}`}
      footer={
        <>
          <span className="mr-auto text-xs proc-muted">
            {form.invoiceId
              ? 'Selected invoice is allocated first when submitted.'
              : 'Submitted payments auto-allocate oldest invoices first (FIFO).'}
          </span>
          <button type="button" className="proc-btn proc-btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="proc-btn proc-btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save Changes' : 'Save as Draft'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {error && <AlertBanner tone="rose">{error}</AlertBanner>}

        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Payment Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Vendor" required>
              <SelectInput value={form.vendorId} onChange={e => handleVendorChange(e.target.value)}>
                <option value="">Select vendor…</option>
                {vendors.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.code})
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Payment Date" required>
              <TextInput
                type="date"
                value={form.paymentDate}
                onChange={e => set('paymentDate', e.target.value)}
              />
            </Field>
            <Field label={`Amount (${settings.currency})`} required>
              <NumberInput value={form.amount} onChange={e => set('amount', Number(e.target.value))} />
            </Field>
            <Field label="Apply to Invoice" hint="Optional — prefer this invoice when allocating">
              <SelectInput value={form.invoiceId} onChange={e => handleInvoiceChange(e.target.value)}>
                <option value="">Auto-allocate FIFO</option>
                {eligibleInvoices.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.number} — outstanding {money(getOutstandingForInvoice(i))}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Payment Method">
              <SelectInput
                value={form.method}
                onChange={e => set('method', e.target.value as PaymentFormState['method'])}
              >
                {PAYMENT_METHODS.map(m => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Bank Account">
              <SelectInput value={form.bankAccount} onChange={e => set('bankAccount', e.target.value)}>
                <option value="">Not specified</option>
                {settings.bankAccounts.map(a => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Reference / Transaction No.">
              <TextInput
                value={form.reference}
                onChange={e => set('reference', e.target.value)}
                placeholder="Bank ref, cheque no. or M-Pesa code"
              />
            </Field>
          </div>
        </div>

        {form.vendorId && (
          <div className="proc-panel-soft p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="proc-muted">
                Outstanding for <strong className="proc-text">{selectedVendor?.name || 'vendor'}</strong>:{' '}
                <strong className="proc-text">{money(totalOutstanding)}</strong> across {eligibleInvoices.length}{' '}
                invoice(s)
              </span>
              <span className="proc-muted">
                Terms: <strong className="proc-text">{num(selectedVendor?.paymentTerms)} days</strong>
              </span>
            </div>
            {eligibleInvoices.length > 0 ? (
              <div className="mt-2.5 space-y-1 max-h-40 overflow-y-auto proc-scroll">
                {eligibleInvoices.map(i => (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => handleInvoiceChange(i.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg text-xs text-left transition-colors ${
                      form.invoiceId === i.id
                        ? 'proc-accent-soft font-semibold'
                        : 'hover:bg-[var(--proc-hover)] proc-muted'
                    }`}
                  >
                    <span>
                      <span className="font-semibold proc-text">{i.number}</span> ·{' '}
                      {i.invoiceDate ? formatProcDate(i.invoiceDate) : '—'}
                      {i.dueDate ? ` · due ${formatProcDate(i.dueDate)}` : ''}
                    </span>
                    <span className="tabular-nums font-semibold">{money(getOutstandingForInvoice(i))}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] proc-muted mt-2">
                No outstanding submitted invoices. This payment will be recorded as an advance on account.
              </p>
            )}
          </div>
        )}

        <Field label="Notes">
          <TextArea value={form.notes} onChange={e => set('notes', e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

export default function ProcurementPayments({
  params,
}: {
  navigate: ProcNavigate;
  params?: Record<string, any>;
}) {
  const { vendors, invoices, payments, settings, refreshAll } = useProcurementData();
  const { user } = useAuth();
  const [formOpen, setFormOpen] = useState(params?.action === 'new');
  const [editing, setEditing] = useState<ProcVendorPayment | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(params?.id || null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState(params?.vendorId || 'all');
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{
    title: string;
    message: React.ReactNode;
    confirmLabel: string;
    tone?: 'primary' | 'danger';
    action: () => Promise<void>;
  } | null>(null);

  const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || 'Unknown vendor';
  const viewing = payments.find(p => p.id === viewingId) || null;

  const rows = useMemo(
    () =>
      payments
        .filter(p => statusFilter === 'all' || p.status === statusFilter)
        .filter(p => vendorFilter === 'all' || p.vendorId === vendorFilter)
        .sort(
          (a, b) =>
            (b.paymentDate || '').localeCompare(a.paymentDate || '') ||
            (b.createdAt || 0) - (a.createdAt || 0)
        ),
    [payments, statusFilter, vendorFilter]
  );

  const askConfirm = (
    title: string,
    message: React.ReactNode,
    confirmLabel: string,
    action: () => Promise<void>,
    tone: 'primary' | 'danger' = 'primary'
  ) => setConfirm({ title, message, confirmLabel, action, tone });

  const executeConfirm = async () => {
    if (!confirm) return;
    setBusy(true);
    setNotice(null);
    try {
      await confirm.action();
      setConfirm(null);
    } catch (err: any) {
      setNotice({ tone: 'rose', text: err?.message || 'Action failed.' });
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const submitPayment = (payment: ProcVendorPayment) => {
    askConfirm(
      'Submit Vendor Payment',
      <>
        Submit <strong>{payment.number}</strong> for {money(num(payment.amount))}? The amount will be automatically
        allocated against outstanding invoices and cleared in the next bank reconciliation.
      </>,
      'Submit Payment',
      async () => {
        const actor = user?.email || 'system';
        const allocations = await submitVendorPayment(payment, invoices, actor);
        await refreshAll();
        setNotice({
          tone: 'emerald',
          text:
            allocations.length > 0
              ? `${payment.number} submitted and allocated to ${allocations.length} invoice(s).`
              : `${payment.number} submitted as an advance on account.`,
        });
      }
    );
  };

  const cancelPayment = (payment: ProcVendorPayment) => {
    askConfirm(
      'Cancel Vendor Payment',
      <>
        Cancel <strong>{payment.number}</strong>? Any invoice allocations applied by this payment will be reversed.
      </>,
      'Cancel Payment',
      async () => {
        await cancelVendorPayment(payment, invoices, user?.email || 'system');
        await refreshAll();
        setNotice({ tone: 'emerald', text: `${payment.number} cancelled and allocations reversed.` });
      },
      'danger'
    );
  };

  const deletePayment = (payment: ProcVendorPayment) => {
    askConfirm(
      'Delete Draft Payment',
      <>
        Delete draft payment <strong>{payment.number}</strong>? This cannot be undone.
      </>,
      'Delete Payment',
      async () => {
        if (!payment.id) return;
        await deleteProcRecord(PROC_COLLECTIONS.payments, payment.id);
        setNotice({ tone: 'emerald', text: `${payment.number} deleted.` });
      },
      'danger'
    );
  };

  const exportCsv = () => {
    downloadCsv(
      'vendor-payments.csv',
      rows.map(p => ({
        Number: p.number,
        Vendor: vendorName(p.vendorId),
        Date: p.paymentDate,
        Method: p.method,
        Reference: p.reference || '',
        'Bank Account': p.bankAccount || '',
        Amount: num(p.amount),
        Status: p.status,
        Allocated: sumBy(p.allocations || [], a => num(a.amount)),
        Notes: p.notes || '',
      }))
    );
  };

  const submittedValue = sumBy(
    payments.filter(p => p.status === 'Submitted'),
    p => num(p.amount)
  );
  const clearedValue = sumBy(
    payments.filter(p => p.status === 'Cleared'),
    p => num(p.amount)
  );

  const statuses = ['Draft', 'Submitted', 'Cleared', 'Cancelled'];

  return (
    <div>
      <PageHeader
        icon={HandCoins}
        title="Payments"
        subtitle="Record vendor payment vouchers, allocate them to outstanding supplier invoices and track bank clearance"
        actions={
          <>
            <button type="button" className="proc-btn proc-btn-ghost" onClick={exportCsv}>
              <Download className="w-4 h-4" />
              Export CSV
            </button>
            <button
              type="button"
              className="proc-btn proc-btn-primary"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="w-4 h-4" />
              New Payment
            </button>
          </>
        }
      />

      {notice && (
        <div className="mb-4">
          <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 mb-5">
        <StatCard
          label="Total Payments"
          value={payments.length}
          sub={`${money(sumBy(payments.filter(p => p.status !== 'Cancelled'), p => num(p.amount)))} recorded`}
          icon={HandCoins}
          tone="indigo"
        />
        <StatCard label="Draft Payments" value={payments.filter(p => p.status === 'Draft').length} sub="Awaiting submission" icon={FileText} tone={payments.some(p => p.status === 'Draft') ? 'amber' : 'accent'} />
        <StatCard label="Awaiting Bank Clearance" value={compactMoney(submittedValue)} sub={`${payments.filter(p => p.status === 'Submitted').length} submitted payment(s)`} icon={Clock} tone="sky" />
        <StatCard label="Cleared Payments" value={compactMoney(clearedValue)} sub={`${payments.filter(p => p.status === 'Cleared').length} cleared via reconciliation`} icon={Banknote} tone="accent" />
      </div>

      <SectionCard padded>
        <DataTable<ProcVendorPayment>
          rows={rows}
          rowKey={p => p.id || p.number}
          searchPlaceholder="Search payments by number, vendor, reference or bank account…"
          searchText={p =>
            `${p.number} ${vendorName(p.vendorId)} ${p.method} ${p.reference || ''} ${p.bankAccount || ''} ${
              p.status
            } ${p.notes || ''}`
          }
          onRowClick={p => p.id && setViewingId(p.id)}
          initialSortKey="paymentDate"
          initialSortDir="desc"
          emptyTitle="No vendor payments found"
          emptyMessage="Record a payment voucher when settling a supplier or paying an advance."
          emptyAction={
            <button
              type="button"
              className="proc-btn proc-btn-primary"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="w-4 h-4" />
              New Payment
            </button>
          }
          filters={
            <>
              <SelectInput className="!w-auto" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="all">All statuses</option>
                {statuses.map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </SelectInput>
              <SelectInput className="!w-auto" value={vendorFilter} onChange={e => setVendorFilter(e.target.value)}>
                <option value="all">All vendors</option>
                {vendors.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </SelectInput>
            </>
          }
          columns={[
            {
              key: 'number',
              header: 'Payment No.',
              render: p => <span className="font-bold">{p.number}</span>,
              sortValue: p => p.number,
            },
            {
              key: 'vendor',
              header: 'Vendor',
              render: p => vendorName(p.vendorId),
              sortValue: p => vendorName(p.vendorId),
            },
            {
              key: 'paymentDate',
              header: 'Date',
              render: p => formatProcDate(p.paymentDate),
              sortValue: p => p.paymentDate || '',
            },
            {
              key: 'method',
              header: 'Method / Reference',
              render: p => (
                <div>
                  <p className="text-xs">{p.method}</p>
                  <p className="text-[11px] proc-muted">
                    {p.reference || p.bankAccount || '—'}
                  </p>
                </div>
              ),
              sortValue: p => p.method || '',
            },
            {
              key: 'amount',
              header: 'Amount',
              align: 'right',
              render: p => <span className="font-bold tabular-nums">{money(num(p.amount))}</span>,
              sortValue: p => num(p.amount),
            },
            {
              key: 'allocations',
              header: 'Allocations',
              render: p =>
                p.status === 'Draft' ? (
                  <span className="text-[11px] proc-muted">Pending submit</span>
                ) : (p.allocations || []).length > 0 ? (
                  <span className="text-[11px] proc-muted">
                    {(p.allocations || []).length} invoice(s) ·{' '}
                    {money(sumBy(p.allocations || [], a => num(a.amount)))}
                  </span>
                ) : (
                  <span className="text-[11px] proc-muted">Advance on account</span>
                ),
              sortValue: p => (p.allocations || []).length,
            },
            { key: 'status', header: 'Status', render: p => <StatusBadge status={p.status} />, sortValue: p => p.status },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: p => (
                <div className="flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
                  {p.status === 'Draft' && (
                    <>
                      <button
                        type="button"
                        className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)] hover:bg-[var(--proc-hover)]"
                        title="Edit draft payment"
                        onClick={() => {
                          setEditing(p);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        className="p-1.5 rounded-lg proc-muted hover:text-rose-500 hover:bg-rose-500/10"
                        title="Delete draft payment"
                        onClick={() => deletePayment(p)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        className="proc-btn proc-btn-primary !px-2.5 !py-1 !text-[11px]"
                        onClick={() => submitPayment(p)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Submit
                      </button>
                    </>
                  )}
                  {p.status === 'Submitted' && (
                    <>
                      <button
                        type="button"
                        className="p-1.5 rounded-lg proc-muted hover:text-rose-500 hover:bg-rose-500/10"
                        title="Cancel submitted payment"
                        onClick={() => cancelPayment(p)}
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        className="proc-btn proc-btn-ghost !px-2.5 !py-1 !text-[11px]"
                        onClick={() => p.id && setViewingId(p.id)}
                      >
                        View
                      </button>
                    </>
                  )}
                  {['Cleared', 'Cancelled'].includes(p.status) && (
                    <button
                      type="button"
                      className="proc-btn proc-btn-ghost !px-2.5 !py-1 !text-[11px]"
                      onClick={() => p.id && setViewingId(p.id)}
                    >
                      View
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <PaymentFormModal
        open={formOpen}
        editing={editing}
        presetVendorId={params?.vendorId}
        presetInvoiceId={params?.invoiceId}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={message => setNotice({ tone: 'emerald', text: message })}
      />

      <Modal
        open={!!viewing}
        onClose={() => setViewingId(null)}
        size="lg"
        title={viewing ? `Vendor Payment — ${viewing.number}` : 'Vendor Payment'}
        subtitle={viewing ? `${vendorName(viewing.vendorId)} · ${formatProcDate(viewing.paymentDate)}` : undefined}
        footer={
          <>
            {viewing?.status === 'Draft' && (
              <>
                <button
                  type="button"
                  className="proc-btn proc-btn-ghost !text-rose-500"
                  onClick={() => {
                    const target = viewing;
                    setViewingId(null);
                    deletePayment(target);
                  }}
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
                <button
                  type="button"
                  className="proc-btn proc-btn-ghost"
                  onClick={() => {
                    const target = viewing;
                    setViewingId(null);
                    setEditing(target);
                    setFormOpen(true);
                  }}
                >
                  <Pencil className="w-4 h-4" />
                  Edit
                </button>
                <button
                  type="button"
                  className="proc-btn proc-btn-primary"
                  onClick={() => {
                    const target = viewing;
                    setViewingId(null);
                    submitPayment(target);
                  }}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Submit Payment
                </button>
              </>
            )}
            {viewing?.status === 'Submitted' && (
              <button
                type="button"
                className="proc-btn proc-btn-ghost !text-rose-500"
                onClick={() => {
                  const target = viewing;
                  setViewingId(null);
                  cancelPayment(target);
                }}
              >
                <XCircle className="w-4 h-4" />
                Cancel Payment
              </button>
            )}
            <button type="button" className="proc-btn proc-btn-ghost" onClick={() => setViewingId(null)}>
              Close
            </button>
          </>
        }
      >
        {viewing && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2">
              <InfoRow label="Status">
                <StatusBadge status={viewing.status} />
              </InfoRow>
              <InfoRow label="Amount">
                <span className="font-extrabold">{money(num(viewing.amount))}</span>
              </InfoRow>
              <InfoRow label="Payment Date">{formatProcDate(viewing.paymentDate)}</InfoRow>
              <InfoRow label="Vendor">{vendorName(viewing.vendorId)}</InfoRow>
              <InfoRow label="Method">{viewing.method}</InfoRow>
              <InfoRow label="Reference">{viewing.reference || '—'}</InfoRow>
              <InfoRow label="Bank Account">{viewing.bankAccount || '—'}</InfoRow>
              <InfoRow label="Submitted At">
                {viewing.submittedAt ? formatProcDateTime(viewing.submittedAt) : '—'}
              </InfoRow>
              <InfoRow label="Cleared At">
                {viewing.clearedAt ? formatProcDateTime(viewing.clearedAt) : '—'}
              </InfoRow>
              <InfoRow label="Created By">{viewing.createdBy || '—'}</InfoRow>
              <InfoRow label="Currency">{settings.currency}</InfoRow>
              <InfoRow label="Allocated">
                {money(sumBy(viewing.allocations || [], a => num(a.amount)))}
              </InfoRow>
            </div>

            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-2">
                Invoice Allocations ({(viewing.allocations || []).length})
              </h3>
              <div className="proc-table-wrap">
                <table className="proc-table">
                  <thead>
                    <tr>
                      <th className="proc-th">Invoice</th>
                      <th className="proc-th">Invoice No.</th>
                      <th className="proc-th text-right">Allocated Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(viewing.allocations || []).length === 0 && (
                      <tr>
                        <td colSpan={3} className="proc-td text-center py-6 proc-muted">
                          No invoice allocations — payment is held as an advance on account.
                        </td>
                      </tr>
                    )}
                    {(viewing.allocations || []).map((a, idx) => {
                      const inv: ProcPurchaseInvoice | undefined = invoices.find(i => i.id === a.invoiceId);
                      return (
                        <tr key={`${a.invoiceId}-${idx}`} className="proc-tr">
                          <td className="proc-td font-semibold">{a.invoiceNumber || inv?.number || a.invoiceId}</td>
                          <td className="proc-td text-xs proc-muted">
                            {inv ? formatProcDate(inv.invoiceDate) : '—'}
                          </td>
                          <td className="proc-td text-right tabular-nums font-semibold">{money(num(a.amount))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {viewing.notes && (
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-2">Notes</h3>
                <p className="text-xs proc-muted whitespace-pre-wrap">{viewing.notes}</p>
              </div>
            )}

            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-2">History</h3>
              <HistoryTimeline entries={viewing.history || []} />
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!confirm}
        title={confirm?.title || ''}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        tone={confirm?.tone || 'primary'}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={executeConfirm}
      />
    </div>
  );
}
