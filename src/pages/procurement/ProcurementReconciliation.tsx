import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { ProcBankReconciliation } from '../../types';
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
  QtyReconRow,
  bankReconFigures,
  compactMoney,
  downloadCsv,
  formatProcDate,
  formatProcDateTime,
  getQuantityReconciliation,
  historyEntry,
  money,
  nextDocumentNumber,
  num,
  reconClearedTotal,
  sumBy,
  todayIso,
} from '../../lib/procurementLogic';
import {
  createProcRecord,
  deleteProcRecord,
  submitBankReconciliation,
  updateProcRecord,
} from '../../lib/procurementDb';

// ============================================================================
// QUANTITY RECONCILIATION
// ============================================================================

export function QtyReconPage({ navigate }: { navigate: ProcNavigate }) {
  const { orders, receipts, invoices, vendors, settings } = useProcurementData();
  const [vendorFilter, setVendorFilter] = useState('all');
  const [discrepancyFilter, setDiscrepancyFilter] = useState('all');

  const allRows = useMemo(
    () => getQuantityReconciliation(orders, receipts, invoices, vendors),
    [orders, receipts, invoices, vendors]
  );

  const rows = useMemo(
    () =>
      allRows
        .filter(r => vendorFilter === 'all' || r.vendorId === vendorFilter)
        .filter(r =>
          discrepancyFilter === 'all'
            ? true
            : discrepancyFilter === 'discrepancy'
              ? r.hasDiscrepancy
              : !r.hasDiscrepancy
        ),
    [allRows, vendorFilter, discrepancyFilter]
  );

  const discrepancyCount = allRows.filter(r => r.hasDiscrepancy).length;
  const matchedCount = allRows.length - discrepancyCount;
  const pendingReceiptQty = sumBy(allRows, r => r.pendingReceipt);

  const exportCsv = () => {
    downloadCsv(
      'quantity-reconciliation.csv',
      rows.map(r => ({
        'Purchase Order': r.orderNumber,
        'Order Status': r.orderStatus,
        Vendor: r.vendorName,
        Product: r.productName,
        Unit: r.unit,
        Ordered: r.orderedQty,
        Received: r.receivedQty,
        Invoiced: r.invoicedQty,
        'Pending Receipt': r.pendingReceipt,
        'Receipt Variance': r.receiptVariance,
        'Billing Variance': r.billingVariance,
        Result: r.hasDiscrepancy ? 'Discrepancy' : 'Matched',
      }))
    );
  };

  return (
    <div>
      <PageHeader
        icon={CheckCircle2}
        title="Quantity Reconciliation"
        subtitle="Compare ordered quantities against goods received and supplier invoices to catch shortfalls, over-receipts and billing variances"
        actions={
          <button type="button" className="proc-btn proc-btn-ghost" onClick={exportCsv}>
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        }
      />

      {discrepancyCount > 0 && (
        <div className="mb-4">
          <AlertBanner tone="amber">
            {discrepancyCount} line item{discrepancyCount === 1 ? '' : 's'} show a variance between ordered, received
            and invoiced quantities. Review the highlighted rows before paying the linked invoices.
          </AlertBanner>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 mb-5">
        <StatCard
          label="Order Lines Checked"
          value={allRows.length}
          sub={`${orders.filter(o => o.status !== 'Cancelled').length} active/cancelled-excluded order(s)`}
          icon={FileText}
          tone="indigo"
        />
        <StatCard label="Matched Lines" value={matchedCount} sub="Ordered = received = invoiced" icon={CheckCircle2} tone="accent" />
        <StatCard
          label="Discrepancies"
          value={discrepancyCount}
          sub={discrepancyCount ? 'Requires follow-up' : 'All quantities aligned'}
          icon={AlertTriangle}
          tone={discrepancyCount ? 'rose' : 'accent'}
        />
        <StatCard
          label="Pending Receipt Qty"
          value={pendingReceiptQty.toLocaleString('en-KE', { maximumFractionDigits: 2 })}
          sub={`${money(sumBy(allRows, r => r.orderedQty - r.receivedQty))} basis ordered qty`}
          icon={Banknote}
          tone="sky"
        />
      </div>

      <SectionCard padded>
        <DataTable<QtyReconRow>
          rows={rows}
          rowKey={r => r.key}
          searchPlaceholder="Search by order number, vendor, product or status…"
          searchText={r =>
            `${r.orderNumber} ${r.vendorName} ${r.productName} ${r.unit} ${r.orderStatus} ${
              r.hasDiscrepancy ? 'discrepancy' : 'matched'
            }`
          }
          onRowClick={r => r.orderId && navigate('purchaseOrderDetail', { id: r.orderId })}
          pageSize={10}
          emptyTitle="Nothing to reconcile yet"
          emptyMessage="Create purchase orders, post goods receipts and submit supplier invoices to populate this reconciliation."
          filters={
            <>
              <SelectInput className="!w-auto" value={vendorFilter} onChange={e => setVendorFilter(e.target.value)}>
                <option value="all">All vendors</option>
                {vendors.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </SelectInput>
              <SelectInput
                className="!w-auto"
                value={discrepancyFilter}
                onChange={e => setDiscrepancyFilter(e.target.value)}
              >
                <option value="all">All lines</option>
                <option value="discrepancy">Only discrepancies</option>
                <option value="matched">Only matched</option>
              </SelectInput>
            </>
          }
          columns={[
            {
              key: 'orderNumber',
              header: 'Purchase Order',
              render: r => (
                <div>
                  <p className="font-bold proc-text">{r.orderNumber}</p>
                  <p className="text-[11px] proc-muted">{r.orderStatus}</p>
                </div>
              ),
              sortValue: r => r.orderNumber,
            },
            {
              key: 'vendorName',
              header: 'Vendor',
              render: r => r.vendorName,
              sortValue: r => r.vendorName,
            },
            {
              key: 'productName',
              header: 'Product',
              render: r => (
                <div>
                  <p className="font-semibold proc-text">{r.productName}</p>
                  <p className="text-[11px] proc-muted">{r.unit}</p>
                </div>
              ),
              sortValue: r => r.productName,
            },
            {
              key: 'orderedQty',
              header: 'Ordered',
              align: 'right',
              render: r => <span className="tabular-nums">{r.orderedQty.toLocaleString()}</span>,
              sortValue: r => r.orderedQty,
            },
            {
              key: 'receivedQty',
              header: 'Received',
              align: 'right',
              render: r => (
                <span
                  className={`tabular-nums font-semibold ${
                    Math.abs(r.receiptVariance) > 0.001 ? 'text-amber-600 dark:text-amber-300' : ''
                  }`}
                >
                  {r.receivedQty.toLocaleString()}
                </span>
              ),
              sortValue: r => r.receivedQty,
            },
            {
              key: 'invoicedQty',
              header: 'Invoiced',
              align: 'right',
              render: r => (
                <span
                  className={`tabular-nums font-semibold ${
                    Math.abs(r.billingVariance) > 0.001 ? 'text-rose-500' : ''
                  }`}
                >
                  {r.invoicedQty.toLocaleString()}
                </span>
              ),
              sortValue: r => r.invoicedQty,
            },
            {
              key: 'pendingReceipt',
              header: 'Pending Receipt',
              align: 'right',
              render: r => <span className="tabular-nums">{r.pendingReceipt.toLocaleString()}</span>,
              sortValue: r => r.pendingReceipt,
            },
            {
              key: 'variances',
              header: 'Variance (Rec / Bill)',
              align: 'right',
              render: r => (
                <span className="tabular-nums text-xs whitespace-nowrap">
                  {r.receiptVariance > 0 ? '+' : ''}
                  {r.receiptVariance} / {r.billingVariance > 0 ? '+' : ''}
                  {r.billingVariance}
                </span>
              ),
              sortValue: r => Math.abs(r.receiptVariance) + Math.abs(r.billingVariance),
            },
            {
              key: 'result',
              header: 'Result',
              render: r =>
                r.hasDiscrepancy ? (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300 whitespace-nowrap">
                    <AlertTriangle className="w-3 h-3" /> Discrepancy
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                    <CheckCircle2 className="w-3 h-3" /> Matched
                  </span>
                ),
              sortValue: r => (r.hasDiscrepancy ? 1 : 0),
            },
          ]}
        />
      </SectionCard>
    </div>
  );
}

// ============================================================================
// BANK RECONCILIATION
// ============================================================================

interface ReconFormState {
  bankAccount: string;
  statementDate: string;
  openingBalance: number;
  statementBalance: number;
  notes: string;
  clearedPaymentIds: string[];
}

function BankReconFormModal({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: ProcBankReconciliation | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { recons, payments, vendors, settings } = useProcurementData();
  const { user } = useAuth();
  const [form, setForm] = useState<ReconFormState>(() => ({
    bankAccount: settings.bankAccounts[0] || 'Bank Account',
    statementDate: todayIso(),
    openingBalance: 0,
    statementBalance: 0,
    notes: '',
    clearedPaymentIds: [],
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setForm({
        bankAccount: editing.bankAccount || settings.bankAccounts[0] || 'Bank Account',
        statementDate: editing.statementDate || todayIso(),
        openingBalance: num(editing.openingBalance),
        statementBalance: num(editing.statementBalance),
        notes: editing.notes || '',
        clearedPaymentIds: [...(editing.clearedPaymentIds || [])],
      });
    } else {
      setForm({
        bankAccount: settings.bankAccounts[0] || 'Bank Account',
        statementDate: todayIso(),
        openingBalance: 0,
        statementBalance: 0,
        notes: '',
        clearedPaymentIds: [],
      });
    }
  }, [open, editing?.id]);

  const set = <K extends keyof ReconFormState>(key: K, value: ReconFormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const submittedPayments = useMemo(
    () =>
      payments
        .filter(p => p.status === 'Submitted')
        .sort((a, b) => (a.paymentDate || '').localeCompare(b.paymentDate || '')),
    [payments]
  );

  const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || 'Unknown vendor';

  const togglePayment = (id: string) => {
    setForm(prev => ({
      ...prev,
      clearedPaymentIds: prev.clearedPaymentIds.includes(id)
        ? prev.clearedPaymentIds.filter(x => x !== id)
        : [...prev.clearedPaymentIds, id],
    }));
  };

  const figures = bankReconFigures(
    form.openingBalance,
    form.statementBalance,
    form.clearedPaymentIds,
    payments
  );

  const nextNumber =
    editing?.number || nextDocumentNumber(settings.reconPrefix, recons.map(r => r.number));

  const save = async () => {
    if (!form.bankAccount) {
      setError('Select a bank account.');
      return;
    }
    if (!form.statementDate) {
      setError('Statement date is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const by = user?.email || 'system';
      const payload = {
        number: nextNumber,
        bankAccount: form.bankAccount,
        statementDate: form.statementDate,
        openingBalance: num(form.openingBalance),
        statementBalance: num(form.statementBalance),
        bookBalance: figures.bookBalance,
        difference: figures.difference,
        clearedPaymentIds: form.clearedPaymentIds,
        notes: form.notes.trim(),
      };
      if (editing?.id) {
        await updateProcRecord(PROC_COLLECTIONS.recons, editing.id, {
          ...payload,
          history: [...(editing.history || []), historyEntry('Updated', by, 'Reconciliation draft revised')],
        });
        onSaved('Bank reconciliation updated.');
      } else {
        await createProcRecord(PROC_COLLECTIONS.recons, {
          ...payload,
          status: 'Draft',
          history: [historyEntry('Created', by, 'Bank reconciliation created as Draft')],
          createdBy: by,
        });
        onSaved('Bank reconciliation created as Draft.');
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save reconciliation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit Bank Reconciliation — ${editing.number}` : 'New Bank Reconciliation'}
      subtitle={`Reconciliation · ${nextNumber}`}
      footer={
        <>
          <span className="mr-auto text-xs proc-muted">
            {form.clearedPaymentIds.length} payment(s) selected to clear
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
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Statement Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Field label="Bank Account" required>
              <SelectInput value={form.bankAccount} onChange={e => set('bankAccount', e.target.value)}>
                {settings.bankAccounts.map(a => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Statement Date" required>
              <TextInput
                type="date"
                value={form.statementDate}
                onChange={e => set('statementDate', e.target.value)}
              />
            </Field>
            <Field label={`Opening Book Balance (${settings.currency})`}>
              <NumberInput
                value={form.openingBalance}
                onChange={e => set('openingBalance', Number(e.target.value))}
              />
            </Field>
            <Field label={`Statement Balance (${settings.currency})`}>
              <NumberInput
                value={form.statementBalance}
                onChange={e => set('statementBalance', Number(e.target.value))}
              />
            </Field>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="proc-panel-soft p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider proc-muted">Cleared Payments</p>
            <p className="text-sm font-extrabold proc-text tabular-nums mt-1">{money(figures.clearedTotal)}</p>
          </div>
          <div className="proc-panel-soft p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider proc-muted">Book Balance</p>
            <p className="text-sm font-extrabold proc-text tabular-nums mt-1">{money(figures.bookBalance)}</p>
          </div>
          <div className="proc-panel-soft p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider proc-muted">Statement Balance</p>
            <p className="text-sm font-extrabold proc-text tabular-nums mt-1">{money(form.statementBalance)}</p>
          </div>
          <div className="proc-panel-soft p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider proc-muted">Difference</p>
            <p
              className={`text-sm font-extrabold tabular-nums mt-1 ${
                Math.abs(figures.difference) < 0.01 ? 'text-emerald-500' : 'text-amber-500'
              }`}
            >
              {money(figures.difference)}
            </p>
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted">
              Submitted Payments to Clear
            </h3>
            <span className="text-[11px] proc-muted">
              {submittedPayments.length} submitted payment(s) awaiting bank clearance
            </span>
          </div>
          <div className="proc-table-wrap">
            <table className="proc-table min-w-[680px]">
              <thead>
                <tr>
                  <th className="proc-th w-10" />
                  <th className="proc-th">Payment</th>
                  <th className="proc-th">Vendor</th>
                  <th className="proc-th">Date</th>
                  <th className="proc-th">Method / Ref</th>
                  <th className="proc-th text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {submittedPayments.length === 0 && (
                  <tr>
                    <td colSpan={6} className="proc-td text-center py-8 proc-muted">
                      No submitted payments available to clear. Submit a draft vendor payment first.
                    </td>
                  </tr>
                )}
                {submittedPayments.map(p => {
                  const checked = p.id ? form.clearedPaymentIds.includes(p.id) : false;
                  return (
                    <tr
                      key={p.id || p.number}
                      className="proc-tr proc-tr-clickable"
                      onClick={() => p.id && togglePayment(p.id)}
                    >
                      <td className="proc-td" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => p.id && togglePayment(p.id)}
                          className="w-4 h-4 accent-[var(--proc-accent)] cursor-pointer"
                          aria-label={`Clear payment ${p.number}`}
                        />
                      </td>
                      <td className="proc-td font-bold">{p.number}</td>
                      <td className="proc-td">{vendorName(p.vendorId)}</td>
                      <td className="proc-td whitespace-nowrap">{formatProcDate(p.paymentDate)}</td>
                      <td className="proc-td text-xs">
                        {p.method}
                        {p.reference ? ` — ${p.reference}` : ''}
                        {p.bankAccount ? ` · ${p.bankAccount}` : ''}
                      </td>
                      <td className="proc-td text-right tabular-nums font-semibold">{money(num(p.amount))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <Field label="Notes">
          <TextArea value={form.notes} onChange={e => set('notes', e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

export function BankReconPage() {
  const { recons, payments, vendors, refreshAll } = useProcurementData();
  const { user } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProcBankReconciliation | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{
    title: string;
    message: React.ReactNode;
    confirmLabel: string;
    tone?: 'primary' | 'danger';
    action: () => Promise<void>;
  } | null>(null);

  const viewing = recons.find(r => r.id === viewingId) || null;
  const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || 'Unknown vendor';
  const paymentLabel = (id: string) => payments.find(p => p.id === id);

  const rows = useMemo(
    () =>
      [...recons].sort(
        (a, b) =>
          (b.statementDate || '').localeCompare(a.statementDate || '') ||
          (b.createdAt || 0) - (a.createdAt || 0)
      ),
    [recons]
  );

  const draftCount = recons.filter(r => r.status === 'Draft').length;
  const submittedCount = recons.filter(r => r.status === 'Submitted').length;
  const clearedValue = sumBy(
    recons.filter(r => r.status === 'Submitted'),
    r => reconClearedTotal(r, payments)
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

  const submitRecon = (recon: ProcBankReconciliation) => {
    askConfirm(
      'Submit Bank Reconciliation',
      <>
        Submit <strong>{recon.number}</strong>?{' '}
        {recon.clearedPaymentIds?.length || 0} payment(s) totalling {money(reconClearedTotal(recon, payments))}{' '}
        will be marked as Cleared.
      </>,
      'Submit Reconciliation',
      async () => {
        const actor = user?.email || 'system';
        const result = await submitBankReconciliation(recon, payments, actor);
        await refreshAll();
        setNotice({
          tone: 'emerald',
          text: `Reconciliation ${recon.number} submitted — difference ${money(result.difference)}.`,
        });
      }
    );
  };

  const deleteRecon = (recon: ProcBankReconciliation) => {
    askConfirm(
      'Delete Draft Reconciliation',
      <>
        Delete draft bank reconciliation <strong>{recon.number}</strong>? This cannot be undone.
      </>,
      'Delete Reconciliation',
      async () => {
        if (!recon.id) return;
        await deleteProcRecord(PROC_COLLECTIONS.recons, recon.id);
        setNotice({ tone: 'emerald', text: `Reconciliation ${recon.number} deleted.` });
      },
      'danger'
    );
  };

  const exportCsv = () => {
    downloadCsv(
      'bank-reconciliations.csv',
      rows.map(r => ({
        Number: r.number,
        'Bank Account': r.bankAccount,
        'Statement Date': r.statementDate,
        'Opening Balance': r.openingBalance,
        'Cleared Total': reconClearedTotal(r, payments),
        'Book Balance': r.bookBalance,
        'Statement Balance': r.statementBalance,
        Difference: r.difference,
        Status: r.status,
        'Payments Cleared': (r.clearedPaymentIds || []).length,
      }))
    );
  };

  return (
    <div>
      <PageHeader
        icon={CreditCard}
        title="Bank Reconciliation"
        subtitle="Match submitted vendor payments against bank statements, clear payments and track book-to-bank differences"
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
              New Reconciliation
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
        <StatCard label="Reconciliations" value={recons.length} sub={`${submittedCount} submitted`} icon={CreditCard} tone="indigo" />
        <StatCard label="Draft Reconciliations" value={draftCount} sub="Awaiting completion" icon={FileText} tone={draftCount ? 'amber' : 'accent'} />
        <StatCard label="Cleared via Recons" value={compactMoney(clearedValue)} sub="Submitted reconciliations only" icon={Banknote} tone="accent" />
        <StatCard
          label="Awaiting Clearance"
          value={payments.filter(p => p.status === 'Submitted').length}
          sub={money(sumBy(payments.filter(p => p.status === 'Submitted'), p => num(p.amount)))}
          icon={CheckCircle2}
          tone="sky"
        />
      </div>

      <SectionCard padded>
        <DataTable<ProcBankReconciliation>
          rows={rows}
          rowKey={r => r.id || r.number}
          searchPlaceholder="Search reconciliations by number, bank account or notes…"
          searchText={r => `${r.number} ${r.bankAccount} ${r.statementDate} ${r.status} ${r.notes || ''}`}
          onRowClick={r => {
            if (r.status === 'Draft') {
              setEditing(r);
              setFormOpen(true);
            } else if (r.id) {
              setViewingId(r.id);
            }
          }}
          initialSortKey="statementDate"
          initialSortDir="desc"
          emptyTitle="No bank reconciliations yet"
          emptyMessage="Create a reconciliation, select the submitted payments shown on your bank statement and submit to clear them."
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
              New Reconciliation
            </button>
          }
          columns={[
            {
              key: 'number',
              header: 'Recon No.',
              render: r => <span className="font-bold">{r.number}</span>,
              sortValue: r => r.number,
            },
            { key: 'bankAccount', header: 'Bank Account', render: r => r.bankAccount, sortValue: r => r.bankAccount },
            {
              key: 'statementDate',
              header: 'Statement Date',
              render: r => formatProcDate(r.statementDate),
              sortValue: r => r.statementDate || '',
            },
            {
              key: 'clearedCount',
              header: 'Payments',
              align: 'right',
              render: r => `${(r.clearedPaymentIds || []).length} cleared`,
              sortValue: r => (r.clearedPaymentIds || []).length,
            },
            {
              key: 'clearedTotal',
              header: 'Cleared Total',
              align: 'right',
              render: r => <span className="tabular-nums">{money(reconClearedTotal(r, payments))}</span>,
              sortValue: r => reconClearedTotal(r, payments),
            },
            {
              key: 'bookBalance',
              header: 'Book Balance',
              align: 'right',
              render: r => <span className="tabular-nums">{money(num(r.bookBalance))}</span>,
              sortValue: r => num(r.bookBalance),
            },
            {
              key: 'difference',
              header: 'Difference',
              align: 'right',
              render: r => (
                <span
                  className={`tabular-nums font-semibold ${
                    Math.abs(num(r.difference)) < 0.01 ? 'text-emerald-500' : 'text-amber-500'
                  }`}
                >
                  {money(num(r.difference))}
                </span>
              ),
              sortValue: r => num(r.difference),
            },
            { key: 'status', header: 'Status', render: r => <StatusBadge status={r.status} />, sortValue: r => r.status },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: r => (
                <div className="flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
                  {r.status === 'Draft' && (
                    <>
                      <button
                        type="button"
                        className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)] hover:bg-[var(--proc-hover)]"
                        title="Edit draft reconciliation"
                        onClick={() => {
                          setEditing(r);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        className="p-1.5 rounded-lg proc-muted hover:text-rose-500 hover:bg-rose-500/10"
                        title="Delete draft reconciliation"
                        onClick={() => deleteRecon(r)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        className="proc-btn proc-btn-primary !px-2.5 !py-1 !text-[11px]"
                        onClick={() => submitRecon(r)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Submit
                      </button>
                    </>
                  )}
                  {r.status === 'Submitted' && (
                    <button
                      type="button"
                      className="proc-btn proc-btn-ghost !px-2.5 !py-1 !text-[11px]"
                      onClick={() => r.id && setViewingId(r.id)}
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

      <BankReconFormModal
        open={formOpen}
        editing={editing}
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
        title={viewing ? `Bank Reconciliation — ${viewing.number}` : 'Bank Reconciliation'}
        subtitle={viewing ? `${viewing.bankAccount} · Statement ${formatProcDate(viewing.statementDate)}` : undefined}
        footer={
          <button type="button" className="proc-btn proc-btn-ghost" onClick={() => setViewingId(null)}>
            Close
          </button>
        }
      >
        {viewing && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
              <InfoRow label="Status">
                <StatusBadge status={viewing.status} />
              </InfoRow>
              <InfoRow label="Bank Account">{viewing.bankAccount}</InfoRow>
              <InfoRow label="Statement Date">{formatProcDate(viewing.statementDate)}</InfoRow>
              <InfoRow label="Opening Balance">{money(num(viewing.openingBalance))}</InfoRow>
              <InfoRow label="Cleared Payments">
                {money(reconClearedTotal(viewing, payments))}
              </InfoRow>
              <InfoRow label="Book Balance">{money(num(viewing.bookBalance))}</InfoRow>
              <InfoRow label="Statement Balance">{money(num(viewing.statementBalance))}</InfoRow>
              <InfoRow label="Difference">
                <span
                  className={
                    Math.abs(num(viewing.difference)) < 0.01 ? 'text-emerald-500 font-bold' : 'text-amber-500 font-bold'
                  }
                >
                  {money(num(viewing.difference))}
                </span>
              </InfoRow>
              <InfoRow label="Submitted At">
                {viewing.history?.find(h => h.action === 'Submitted')?.at
                  ? formatProcDateTime(viewing.history.find(h => h.action === 'Submitted')!.at)
                  : '—'}
              </InfoRow>
            </div>

            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-2">
                Cleared Payments ({(viewing.clearedPaymentIds || []).length})
              </h3>
              <div className="proc-table-wrap">
                <table className="proc-table">
                  <thead>
                    <tr>
                      <th className="proc-th">Payment</th>
                      <th className="proc-th">Vendor</th>
                      <th className="proc-th">Date</th>
                      <th className="proc-th text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(viewing.clearedPaymentIds || []).length === 0 && (
                      <tr>
                        <td colSpan={4} className="proc-td text-center py-6 proc-muted">
                          No payments cleared in this reconciliation.
                        </td>
                      </tr>
                    )}
                    {(viewing.clearedPaymentIds || []).map(id => {
                      const p = paymentLabel(id);
                      if (!p) return null;
                      return (
                        <tr key={id} className="proc-tr">
                          <td className="proc-td font-bold">{p.number}</td>
                          <td className="proc-td">{vendorName(p.vendorId)}</td>
                          <td className="proc-td">{formatProcDate(p.paymentDate)}</td>
                          <td className="proc-td text-right tabular-nums font-semibold">{money(num(p.amount))}</td>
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
