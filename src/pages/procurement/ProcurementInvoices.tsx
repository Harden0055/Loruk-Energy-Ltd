import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  HandCoins,
  Pencil,
  Plus,
  Receipt,
  RefreshCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ProcLineItem, ProcPurchaseInvoice } from '../../types';
import { useAuth } from '../../lib/auth';
import { useProcurementData } from '../../components/procurement/ProcurementContext';
import {
  AlertBanner,
  BackButton,
  ConfirmModal,
  DataTable,
  Field,
  HistoryTimeline,
  InfoRow,
  ItemsEditor,
  Modal,
  NumberInput,
  PageHeader,
  SectionCard,
  SelectInput,
  StatCard,
  StatusBadge,
  TextArea,
  TextInput,
  TotalsSummary,
} from '../../components/procurement/ProcUi';
import { ProcNavigate } from '../../components/procurement/procNav';
import {
  PROC_COLLECTIONS,
  TAXABLE_INVOICE_STATUSES,
  addDaysIso,
  computeTotals,
  downloadCsv,
  formatProcDate,
  formatProcDateTime,
  historyEntry,
  money,
  nextDocumentNumber,
  num,
  safeId,
  todayIso,
} from '../../lib/procurementLogic';
import { createProcRecord, deleteProcRecord, updateProcRecord } from '../../lib/procurementDb';

function buildInvoiceItemsFromOrder(order: any, invoices: ProcPurchaseInvoice[]): ProcLineItem[] {
  const billedByPoItem = new Map<string, number>();
  for (const inv of invoices) {
    if (!TAXABLE_INVOICE_STATUSES.includes(inv.status)) continue;
    for (const item of inv.items || []) {
      if (!item.purchaseOrderItemId) continue;
      billedByPoItem.set(
        item.purchaseOrderItemId,
        (billedByPoItem.get(item.purchaseOrderItemId) || 0) + num(item.quantity)
      );
    }
  }
  return (order?.items || []).map((poItem: ProcLineItem) => ({
    id: safeId('invitem'),
    productId: poItem.productId || '',
    productName: poItem.productName || '',
    description: poItem.description || '',
    quantity: Math.max(0, num(poItem.quantity) - (billedByPoItem.get(poItem.id) || 0)),
    unit: poItem.unit || 'Units',
    unitPrice: num(poItem.unitPrice),
    purchaseOrderItemId: poItem.id,
    orderedQuantity: num(poItem.quantity),
  }));
}

function buildInvoiceItemsFromReceipt(receipt: any, order: any): ProcLineItem[] {
  const orderItems = new Map<string, ProcLineItem>((order?.items || []).map((i: ProcLineItem) => [i.id, i]));
  return (receipt?.items || []).map((rItem: ProcLineItem) => {
    const poItem = rItem.purchaseOrderItemId ? orderItems.get(rItem.purchaseOrderItemId) : undefined;
    return {
      id: safeId('invitem'),
      productId: rItem.productId || poItem?.productId || '',
      productName: rItem.productName || poItem?.productName || '',
      description: rItem.description || poItem?.description || '',
      quantity: num(rItem.quantity),
      unit: rItem.unit || poItem?.unit || 'Units',
      unitPrice: num(poItem?.unitPrice ?? rItem.unitPrice),
      purchaseOrderItemId: rItem.purchaseOrderItemId || poItem?.id,
      orderedQuantity: num(poItem?.quantity ?? rItem.orderedQuantity),
    };
  });
}

interface InvoiceFormState {
  vendorId: string;
  purchaseOrderId: string;
  receiptId: string;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  taxRate: number;
  notes: string;
  items: ProcLineItem[];
}

function InvoiceFormModal({
  open,
  editing,
  presetVendorId,
  presetOrderId,
  presetReceiptId,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: ProcPurchaseInvoice | null;
  presetVendorId?: string;
  presetOrderId?: string;
  presetReceiptId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { vendors, orders, receipts, invoices, products, settings } = useProcurementData();
  const { user } = useAuth();
  const [form, setForm] = useState<InvoiceFormState>(() => ({
    vendorId: '',
    purchaseOrderId: '',
    receiptId: '',
    supplierInvoiceNumber: '',
    invoiceDate: todayIso(),
    dueDate: addDaysIso(todayIso(), settings.defaultPaymentTerms),
    taxRate: settings.defaultTaxRate,
    notes: '',
    items: [],
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setForm({
        vendorId: editing.vendorId || '',
        purchaseOrderId: editing.purchaseOrderId || '',
        receiptId: editing.receiptId || '',
        supplierInvoiceNumber: editing.supplierInvoiceNumber || '',
        invoiceDate: editing.invoiceDate || todayIso(),
        dueDate: editing.dueDate || '',
        taxRate: num(editing.taxRate),
        notes: editing.notes || '',
        items: (editing.items || []).map(i => ({ ...i })),
      });
      return;
    }
    const today = todayIso();
    if (presetReceiptId) {
      const rec = receipts.find(r => r.id === presetReceiptId);
      const linkedOrder = orders.find(o => o.id === rec?.purchaseOrderId);
      const vendor = vendors.find(v => v.id === rec?.vendorId);
      const terms = num(vendor?.paymentTerms) || num(settings.defaultPaymentTerms);
      setForm({
        vendorId: rec?.vendorId || '',
        purchaseOrderId: rec?.purchaseOrderId || '',
        receiptId: rec?.id || '',
        supplierInvoiceNumber: '',
        invoiceDate: today,
        dueDate: addDaysIso(today, terms),
        taxRate: settings.defaultTaxRate,
        notes: '',
        items: rec ? buildInvoiceItemsFromReceipt(rec, linkedOrder) : [],
      });
      return;
    }
    if (presetOrderId) {
      const order = orders.find(o => o.id === presetOrderId);
      const vendor = vendors.find(v => v.id === order?.vendorId);
      const terms = num(vendor?.paymentTerms) || num(settings.defaultPaymentTerms);
      setForm({
        vendorId: order?.vendorId || presetVendorId || '',
        purchaseOrderId: order?.id || '',
        receiptId: '',
        supplierInvoiceNumber: '',
        invoiceDate: today,
        dueDate: addDaysIso(today, terms),
        taxRate: settings.defaultTaxRate,
        notes: '',
        items: order ? buildInvoiceItemsFromOrder(order, invoices) : [],
      });
      return;
    }
    const vendor = vendors.find(v => v.id === presetVendorId) || vendors.find(v => v.status === 'Active');
    const terms = num(vendor?.paymentTerms) || num(settings.defaultPaymentTerms);
    setForm({
      vendorId: vendor?.id || '',
      purchaseOrderId: '',
      receiptId: '',
      supplierInvoiceNumber: '',
      invoiceDate: today,
      dueDate: addDaysIso(today, terms),
      taxRate: settings.defaultTaxRate,
      notes: '',
      items: [],
    });
  }, [open, editing?.id, presetOrderId, presetReceiptId, presetVendorId]);

  const set = <K extends keyof InvoiceFormState>(key: K, value: InvoiceFormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const handleVendorChange = (vendorId: string) => {
    const vendor = vendors.find(v => v.id === vendorId);
    const po = orders.find(o => o.id === form.purchaseOrderId);
    const rec = receipts.find(r => r.id === form.receiptId);
    setForm(prev => ({
      ...prev,
      vendorId,
      ...(po && po.vendorId !== vendorId ? { purchaseOrderId: '', receiptId: '', items: [] } : {}),
      ...(!po && rec && rec.vendorId !== vendorId ? { receiptId: '', items: [] } : {}),
      ...(editing
        ? {}
        : {
            dueDate: addDaysIso(
              prev.invoiceDate || todayIso(),
              num(vendor?.paymentTerms) || num(settings.defaultPaymentTerms)
            ),
          }),
    }));
  };

  const handleOrderChange = (orderId: string) => {
    const order = orders.find(o => o.id === orderId);
    if (!order) {
      set('purchaseOrderId', '');
      return;
    }
    const vendor = vendors.find(v => v.id === order.vendorId);
    setForm(prev => ({
      ...prev,
      purchaseOrderId: orderId,
      vendorId: order.vendorId,
      ...(prev.receiptId && receipts.find(r => r.id === prev.receiptId)?.purchaseOrderId !== orderId
        ? { receiptId: '' }
        : {}),
      dueDate: prev.dueDate || addDaysIso(prev.invoiceDate, num(vendor?.paymentTerms) || num(settings.defaultPaymentTerms)),
      items: buildInvoiceItemsFromOrder(order, invoices),
    }));
  };

  const handleReceiptChange = (receiptId: string) => {
    const rec = receipts.find(r => r.id === receiptId);
    if (!rec) {
      set('receiptId', '');
      return;
    }
    const order = orders.find(o => o.id === rec.purchaseOrderId);
    setForm(prev => ({
      ...prev,
      receiptId,
      vendorId: rec.vendorId,
      purchaseOrderId: rec.purchaseOrderId || prev.purchaseOrderId,
      items: buildInvoiceItemsFromReceipt(rec, order),
    }));
  };

  const nextNumber = editing?.number || nextDocumentNumber(settings.invoicePrefix, invoices.map(i => i.number));

  const save = async () => {
    if (!form.vendorId) {
      setError('Select a vendor for this invoice.');
      return;
    }
    if (!form.invoiceDate) {
      setError('Invoice date is required.');
      return;
    }
    const items = form.items
      .filter(i => i.productName.trim() || num(i.quantity) > 0)
      .map(i => ({
        ...i,
        productName: i.productName.trim(),
        unit: i.unit || 'Units',
        quantity: num(i.quantity),
        unitPrice: num(i.unitPrice),
        description: (i.description || '').trim(),
      }));
    if (items.length === 0) {
      setError('Add at least one invoice item.');
      return;
    }
    if (items.some(i => !i.productName)) {
      setError('Every invoice item needs a product name.');
      return;
    }
    if (items.some(i => num(i.quantity) <= 0)) {
      setError('Invoice quantities must be greater than zero.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const by = user?.email || 'system';
      const totals = computeTotals(items, form.taxRate);
      const base = {
        vendorId: form.vendorId,
        purchaseOrderId: form.purchaseOrderId || '',
        receiptId: form.receiptId || '',
        supplierInvoiceNumber: form.supplierInvoiceNumber.trim(),
        invoiceDate: form.invoiceDate,
        dueDate: form.dueDate || '',
        taxRate: num(form.taxRate),
        items,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        total: totals.total,
        notes: form.notes.trim(),
      };
      if (editing?.id) {
        await updateProcRecord(PROC_COLLECTIONS.invoices, editing.id, {
          ...base,
          history: [...(editing.history || []), historyEntry('Updated', by, 'Invoice details revised')],
        });
        onSaved('Purchase invoice updated.');
      } else {
        await createProcRecord(PROC_COLLECTIONS.invoices, {
          ...base,
          number: nextNumber,
          status: 'Draft',
          paidAmount: 0,
          history: [historyEntry('Created', by, 'Purchase invoice created as Draft')],
          createdBy: by,
        });
        onSaved('Purchase invoice created as Draft.');
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save invoice.');
    } finally {
      setSaving(false);
    }
  };

  const totals = computeTotals(form.items, form.taxRate);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit Purchase Invoice — ${editing.number}` : 'New Purchase Invoice'}
      subtitle={`Supplier invoice · ${nextNumber}`}
      footer={
        <>
          <span className="mr-auto text-xs proc-muted">
            {totals.total >= num(settings.approvalThreshold)
              ? `Total meets approval threshold (${money(num(settings.approvalThreshold))})`
              : `Total ${money(totals.total)}`}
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
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Invoice Details</h3>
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
            <Field label="Purchase Order" hint="Optional — pull ordered items">
              <SelectInput value={form.purchaseOrderId} onChange={e => handleOrderChange(e.target.value)}>
                <option value="">No linked purchase order</option>
                {orders
                  .filter(o => o.status !== 'Cancelled' && (!form.vendorId || o.vendorId === form.vendorId))
                  .map(o => (
                    <option key={o.id} value={o.id}>
                      {o.number} ({o.status})
                    </option>
                  ))}
              </SelectInput>
            </Field>
            <Field label="Goods Receipt" hint="Optional — invoice a received delivery">
              <SelectInput value={form.receiptId} onChange={e => handleReceiptChange(e.target.value)}>
                <option value="">No linked receipt</option>
                {receipts
                  .filter(
                    r =>
                      r.status === 'Submitted' &&
                      (!form.vendorId || r.vendorId === form.vendorId) &&
                      (!form.purchaseOrderId || r.purchaseOrderId === form.purchaseOrderId)
                  )
                  .map(r => (
                    <option key={r.id} value={r.id}>
                      {r.number} — {formatProcDate(r.receiptDate)}
                    </option>
                  ))}
              </SelectInput>
            </Field>
            <Field label="Supplier Invoice Number">
              <TextInput
                value={form.supplierInvoiceNumber}
                onChange={e => set('supplierInvoiceNumber', e.target.value)}
                placeholder="Vendor's invoice no."
              />
            </Field>
            <Field label="Invoice Date" required>
              <TextInput type="date" value={form.invoiceDate} onChange={e => set('invoiceDate', e.target.value)} />
            </Field>
            <Field label="Due Date">
              <TextInput type="date" value={form.dueDate} onChange={e => set('dueDate', e.target.value)} />
            </Field>
            <Field label="Tax Rate (%)">
              <NumberInput value={form.taxRate} onChange={e => set('taxRate', Number(e.target.value))} />
            </Field>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Invoice Items</h3>
          <ItemsEditor
            items={form.items}
            onChange={items => set('items', items)}
            products={products}
            units={settings.units}
            priceLabel="Unit Price"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Field label="Notes">
            <TextArea value={form.notes} onChange={e => set('notes', e.target.value)} />
          </Field>
          <TotalsSummary items={form.items} taxRate={form.taxRate} totalLabel="Invoice Total" />
        </div>
      </div>
    </Modal>
  );
}

export default function ProcurementInvoices({
  navigate,
  params,
}: {
  navigate: ProcNavigate;
  params?: Record<string, any>;
}) {
  const { vendors, orders, invoices } = useProcurementData();
  const [formOpen, setFormOpen] = useState(params?.action === 'new');
  const [editing, setEditing] = useState<ProcPurchaseInvoice | null>(null);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState(params?.vendorId || 'all');

  const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || 'Unknown vendor';
  const orderNumber = (id?: string) => orders.find(o => o.id === id)?.number || '—';

  const rows = useMemo(
    () =>
      invoices
        .filter(i => statusFilter === 'all' || i.status === statusFilter)
        .filter(i => vendorFilter === 'all' || i.vendorId === vendorFilter)
        .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || '') || (b.createdAt || 0) - (a.createdAt || 0)),
    [invoices, statusFilter, vendorFilter]
  );

  const statuses = ['Draft', 'Pending Approval', 'Approved', 'Submitted', 'Partially Paid', 'Paid', 'Cancelled'];

  const exportCsv = () => {
    downloadCsv(
      'purchase-invoices.csv',
      rows.map(i => ({
        Number: i.number,
        'Supplier Invoice No': i.supplierInvoiceNumber || '',
        Vendor: vendorName(i.vendorId),
        'Purchase Order': orderNumber(i.purchaseOrderId),
        'Invoice Date': i.invoiceDate,
        'Due Date': i.dueDate || '',
        Status: i.status,
        Subtotal: i.subtotal,
        Tax: i.taxAmount,
        Total: i.total,
        Paid: i.paidAmount,
        Outstanding: Math.max(0, num(i.total) - num(i.paidAmount)),
      }))
    );
  };

  const totalOutstanding = rows
    .filter(i => TAXABLE_INVOICE_STATUSES.includes(i.status))
    .reduce((s, i) => s + Math.max(0, num(i.total) - num(i.paidAmount)), 0);

  return (
    <div>
      <PageHeader
        icon={Receipt}
        title="Purchase Invoices"
        subtitle="Capture supplier invoices, route for approval, post to vendor ledgers and track payments"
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
              New Invoice
            </button>
          </>
        }
      />

      {notice && (
        <div className="mb-4">
          <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>
        </div>
      )}

      <div className="proc-panel p-4 mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
        <span className="proc-muted">
          Total invoices: <strong className="proc-text">{invoices.length}</strong>
        </span>
        <span className="proc-muted">
          Awaiting approval: <strong className="proc-text">{invoices.filter(i => i.status === 'Pending Approval').length}</strong>
        </span>
        <span className="proc-muted">
          Unpaid: <strong className="proc-text">{money(totalOutstanding)}</strong>
        </span>
        <span className="proc-muted">
          Paid invoices: <strong className="proc-text">{invoices.filter(i => i.status === 'Paid').length}</strong>
        </span>
      </div>

      <SectionCard padded>
        <DataTable
          rows={rows}
          rowKey={i => i.id || i.number}
          searchPlaceholder="Search invoices by number, vendor, PO or supplier reference…"
          searchText={i =>
            `${i.number} ${i.supplierInvoiceNumber || ''} ${vendorName(i.vendorId)} ${orderNumber(i.purchaseOrderId)} ${i.status}`
          }
          onRowClick={i => navigate('purchaseInvoiceDetail', { id: i.id })}
          initialSortKey="invoiceDate"
          initialSortDir="desc"
          emptyTitle="No purchase invoices found"
          emptyMessage="Record a supplier invoice to recognise a payable and track settlement."
          emptyAction={
            <button type="button" className="proc-btn proc-btn-primary" onClick={() => setFormOpen(true)}>
              <Plus className="w-4 h-4" />
              New Invoice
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
              header: 'Invoice No.',
              render: i => (
                <div>
                  <p className="font-bold proc-text">{i.number}</p>
                  {i.supplierInvoiceNumber && (
                    <p className="text-[11px] proc-muted">Supplier: {i.supplierInvoiceNumber}</p>
                  )}
                </div>
              ),
              sortValue: i => i.number,
            },
            { key: 'vendor', header: 'Vendor', render: i => vendorName(i.vendorId), sortValue: i => vendorName(i.vendorId) },
            {
              key: 'order',
              header: 'PO / GRN',
              render: i => (
                <span className="text-xs">
                  <span className="proc-muted">{orderNumber(i.purchaseOrderId)}</span>
                </span>
              ),
              sortValue: i => orderNumber(i.purchaseOrderId),
            },
            { key: 'invoiceDate', header: 'Invoice Date', render: i => formatProcDate(i.invoiceDate), sortValue: i => i.invoiceDate || '' },
            { key: 'dueDate', header: 'Due Date', render: i => formatProcDate(i.dueDate), sortValue: i => i.dueDate || '' },
            {
              key: 'total',
              header: 'Total',
              align: 'right',
              render: i => <span className="font-bold tabular-nums">{money(num(i.total))}</span>,
              sortValue: i => num(i.total),
            },
            {
              key: 'outstanding',
              header: 'Outstanding',
              align: 'right',
              render: i => {
                const out = Math.max(0, num(i.total) - num(i.paidAmount));
                return <span className={`tabular-nums ${out > 0.01 ? 'text-amber-600 dark:text-amber-300 font-semibold' : 'proc-muted'}`}>{money(out)}</span>;
              },
              sortValue: i => Math.max(0, num(i.total) - num(i.paidAmount)),
            },
            { key: 'status', header: 'Status', render: i => <StatusBadge status={i.status} />, sortValue: i => i.status },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: i => (
                <div className="flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
                  {i.status === 'Draft' && (
                    <button
                      type="button"
                      className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)] hover:bg-[var(--proc-hover)]"
                      title="Edit draft invoice"
                      onClick={() => {
                        setEditing(i);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="proc-btn proc-btn-ghost !px-2 !py-1 !text-[11px]"
                    onClick={() => navigate('purchaseInvoiceDetail', { id: i.id })}
                  >
                    Open
                  </button>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <InvoiceFormModal
        open={formOpen}
        editing={editing}
        presetVendorId={params?.vendorId}
        presetOrderId={params?.orderId}
        presetReceiptId={params?.receiptId}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={message => setNotice({ tone: 'emerald', text: message })}
      />
    </div>
  );
}

export function ProcurementInvoiceDetail({
  invoiceId,
  navigate,
}: {
  invoiceId?: string;
  navigate: ProcNavigate;
}) {
  const { vendors, orders, receipts, invoices, payments, settings, loading, refreshAll } = useProcurementData();
  const { user } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose' | 'amber'; text: string } | null>(null);
  const [confirm, setConfirm] = useState<{
    title: string;
    message: React.ReactNode;
    confirmLabel: string;
    tone?: 'primary' | 'danger';
    action: () => Promise<void>;
  } | null>(null);

  const invoice = invoices.find(i => i.id === invoiceId);
  const vendor = vendors.find(v => v.id === invoice?.vendorId);
  const linkedOrder = orders.find(o => o.id === invoice?.purchaseOrderId);
  const linkedReceipt = receipts.find(r => r.id === invoice?.receiptId);
  const relatedPayments = payments.filter(
    p => p.invoiceId === invoiceId || (p.allocations || []).some(a => a.invoiceId === invoiceId)
  );

  if (!invoice) {
    return (
      <div>
        <BackButton onClick={() => navigate('purchaseInvoices')} label="Back to Purchase Invoices" />
        <div className="proc-panel p-8 mt-4 text-center text-sm proc-muted">
          {loading ? 'Loading invoice…' : 'Purchase invoice not found.'}
        </div>
      </div>
    );
  }

  const actor = user?.email || 'system';
  const outstanding = Math.max(0, num(invoice.total) - num(invoice.paidAmount));
  const isOverdue =
    ['Submitted', 'Partially Paid'].includes(invoice.status) &&
    !!invoice.dueDate &&
    invoice.dueDate < todayIso() &&
    outstanding > 0.01;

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

  const askConfirm = (
    title: string,
    message: React.ReactNode,
    confirmLabel: string,
    action: () => Promise<void>,
    tone: 'primary' | 'danger' = 'primary'
  ) => setConfirm({ title, message, confirmLabel, action, tone });

  const transition = async (
    action: string,
    patch: Partial<ProcPurchaseInvoice>,
    note?: string,
    successMessage?: string
  ) => {
    if (!invoice.id) return;
    await updateProcRecord(PROC_COLLECTIONS.invoices, invoice.id, {
      ...patch,
      history: [...(invoice.history || []), historyEntry(action, actor, note)],
    });
    await refreshAll();
    setNotice({ tone: 'emerald', text: successMessage || `${action} completed.` });
  };

  return (
    <div className="space-y-4">
      <BackButton onClick={() => navigate('purchaseInvoices')} label="Back to Purchase Invoices" />

      {notice && <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>}
      {isOverdue && (
        <AlertBanner tone="rose">
          This invoice is overdue — due {formatProcDate(invoice.dueDate)} with {money(outstanding)} outstanding.
        </AlertBanner>
      )}

      <PageHeader
        icon={Receipt}
        title={invoice.number}
        subtitle={`${vendor?.name || 'Unknown vendor'} · Invoice date ${formatProcDate(invoice.invoiceDate)}${
          invoice.supplierInvoiceNumber ? ` · Supplier ref ${invoice.supplierInvoiceNumber}` : ''
        }`}
        actions={
          <>
            <StatusBadge status={invoice.status} />
            {invoice.status === 'Draft' && (
              <>
                <button type="button" className="proc-btn proc-btn-ghost" onClick={() => setFormOpen(true)} disabled={busy}>
                  <Pencil className="w-4 h-4" />
                  Edit
                </button>
                <button
                  type="button"
                  className="proc-btn proc-btn-ghost !text-rose-500"
                  disabled={busy}
                  onClick={() =>
                    askConfirm(
                      'Delete Draft Invoice',
                      `Delete draft invoice ${invoice.number}?`,
                      'Delete Invoice',
                      async () => {
                        if (!invoice.id) return;
                        await deleteProcRecord(PROC_COLLECTIONS.invoices, invoice.id);
                        navigate('purchaseInvoices');
                      },
                      'danger'
                    )
                  }
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
                <button
                  type="button"
                  className="proc-btn proc-btn-primary"
                  disabled={busy}
                  onClick={() => {
                    const needsApproval = num(invoice.total) >= num(settings.approvalThreshold);
                    if (needsApproval) {
                      askConfirm(
                        'Submit for Approval',
                        `Invoice total ${money(num(invoice.total))} meets the approval threshold of ${money(
                          num(settings.approvalThreshold)
                        )}. Route it for approval?`,
                        'Submit for Approval',
                        () =>
                          transition(
                            'Submitted for approval',
                            { status: 'Pending Approval' },
                            'Invoice routed for approval'
                          )
                      );
                    } else {
                      askConfirm(
                        'Approve Invoice',
                        `This invoice is below the approval threshold and can be approved immediately.`,
                        'Approve Invoice',
                        () =>
                          transition(
                            'Approved',
                            { status: 'Approved', approvedBy: actor, approvedAt: Date.now() },
                            'Auto-approved — below approval threshold'
                          )
                      );
                    }
                  }}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {num(invoice.total) >= num(settings.approvalThreshold) ? 'Submit for Approval' : 'Approve Invoice'}
                </button>
              </>
            )}

            {invoice.status === 'Pending Approval' && (
              <>
                <button
                  type="button"
                  className="proc-btn proc-btn-ghost"
                  disabled={busy}
                  onClick={() =>
                    askConfirm(
                      'Return to Draft',
                      `Return ${invoice.number} to Draft for revision?`,
                      'Return to Draft',
                      () => transition('Returned to draft', { status: 'Draft' }, 'Sent back for revision')
                    )
                  }
                >
                  <RefreshCcw className="w-4 h-4" />
                  Return to Draft
                </button>
                <button
                  type="button"
                  className="proc-btn proc-btn-primary"
                  disabled={busy}
                  onClick={() =>
                    askConfirm(
                      'Approve Purchase Invoice',
                      `Approve invoice ${invoice.number} for ${money(num(invoice.total))}?`,
                      'Approve Invoice',
                      () =>
                        transition(
                          'Approved',
                          { status: 'Approved', approvedBy: actor, approvedAt: Date.now() },
                          'Invoice approved'
                        )
                    )
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Approve
                </button>
              </>
            )}

            {invoice.status === 'Approved' && (
              <>
                <button
                  type="button"
                  className="proc-btn proc-btn-ghost !text-rose-500"
                  disabled={busy}
                  onClick={() =>
                    askConfirm(
                      'Cancel Invoice',
                      `Cancel invoice ${invoice.number}? It will not post to the vendor ledger.`,
                      'Cancel Invoice',
                      () => transition('Cancelled', { status: 'Cancelled' }, 'Invoice cancelled'),
                      'danger'
                    )
                  }
                >
                  <XCircle className="w-4 h-4" />
                  Cancel
                </button>
                <button
                  type="button"
                  className="proc-btn proc-btn-primary"
                  disabled={busy}
                  onClick={() =>
                    askConfirm(
                      'Submit Purchase Invoice',
                      `Post ${invoice.number} to the vendor ledger as a payable of ${money(num(invoice.total))}?`,
                      'Submit Invoice',
                      () =>
                        transition(
                          'Submitted',
                          { status: 'Submitted', submittedAt: Date.now() },
                          'Invoice posted to vendor ledger'
                        )
                    )
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Submit Invoice
                </button>
              </>
            )}

            {['Submitted', 'Partially Paid'].includes(invoice.status) && (
              <>
                {invoice.status === 'Submitted' && (
                  <button
                    type="button"
                    className="proc-btn proc-btn-ghost !text-rose-500"
                    disabled={busy}
                    onClick={() =>
                      askConfirm(
                        'Cancel Submitted Invoice',
                        `Cancel ${invoice.number}? It will be removed from the vendor ledger.`,
                        'Cancel Invoice',
                        () =>
                          transition(
                            'Cancelled',
                            { status: 'Cancelled' },
                            'Invoice cancelled before payment'
                          ),
                        'danger'
                      )
                    }
                  >
                    <XCircle className="w-4 h-4" />
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  className="proc-btn proc-btn-primary"
                  onClick={() =>
                    navigate('payments', {
                      action: 'new',
                      vendorId: invoice.vendorId,
                      invoiceId: invoice.id,
                    })
                  }
                >
                  <HandCoins className="w-4 h-4" />
                  Record Payment
                </button>
              </>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <StatCard label="Invoice Total" value={money(num(invoice.total))} sub={`Subtotal ${money(num(invoice.subtotal))}`} icon={Receipt} tone="indigo" />
        <StatCard label="Amount Paid" value={money(num(invoice.paidAmount))} sub={`${relatedPayments.length} payment(s)`} icon={HandCoins} tone="accent" />
        <StatCard
          label="Outstanding"
          value={money(outstanding)}
          sub={outstanding > 0.01 ? 'Balance still payable' : 'Fully settled'}
          icon={FileText}
          tone={outstanding > 0.01 ? 'amber' : 'accent'}
        />
        <StatCard
          label="Due Date"
          value={formatProcDate(invoice.dueDate)}
          sub={isOverdue ? 'Overdue' : invoice.status}
          icon={AlertTriangle}
          tone={isOverdue ? 'rose' : 'sky'}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard title="Invoice Information" icon={FileText}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            <InfoRow label="Vendor">
              <button
                type="button"
                className="proc-accent font-semibold hover:underline"
                onClick={() => vendor?.id && navigate('vendorDetail', { id: vendor.id })}
              >
                {vendor?.name || 'Unknown vendor'}
              </button>
            </InfoRow>
            <InfoRow label="Supplier Invoice No.">{invoice.supplierInvoiceNumber || '—'}</InfoRow>
            <InfoRow label="Invoice Date">{formatProcDate(invoice.invoiceDate)}</InfoRow>
            <InfoRow label="Due Date">{formatProcDate(invoice.dueDate)}</InfoRow>
            <InfoRow label="Purchase Order">
              {linkedOrder ? (
                <button
                  type="button"
                  className="proc-accent font-semibold hover:underline"
                  onClick={() => navigate('purchaseOrderDetail', { id: linkedOrder.id })}
                >
                  {linkedOrder.number}
                </button>
              ) : (
                '—'
              )}
            </InfoRow>
            <InfoRow label="Goods Receipt">
              {linkedReceipt ? (
                <button
                  type="button"
                  className="proc-accent font-semibold hover:underline"
                  onClick={() => navigate('purchaseReceiptDetail', { id: linkedReceipt.id })}
                >
                  {linkedReceipt.number}
                </button>
              ) : (
                '—'
              )}
            </InfoRow>
            <InfoRow label="Approved By">{invoice.approvedBy || '—'}</InfoRow>
            <InfoRow label="Approved At">{invoice.approvedAt ? formatProcDateTime(invoice.approvedAt) : '—'}</InfoRow>
            <InfoRow label="Submitted At">{invoice.submittedAt ? formatProcDateTime(invoice.submittedAt) : '—'}</InfoRow>
            <InfoRow label="Created By">{invoice.createdBy || '—'}</InfoRow>
          </div>
          {invoice.notes && (
            <div className="mt-3 pt-3 border-t proc-divider text-xs proc-muted whitespace-pre-wrap">{invoice.notes}</div>
          )}
        </SectionCard>

        <SectionCard title="Invoice Items" icon={Receipt} className="xl:col-span-2" padded>
          <div className="proc-table-wrap">
            <table className="proc-table min-w-[640px]">
              <thead>
                <tr>
                  <th className="proc-th">Item</th>
                  <th className="proc-th text-right">Qty</th>
                  <th className="proc-th">Unit</th>
                  <th className="proc-th text-right">Unit Price</th>
                  <th className="proc-th text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(invoice.items || []).map(item => (
                  <tr key={item.id} className="proc-tr">
                    <td className="proc-td">
                      <p className="font-semibold proc-text">{item.productName || '—'}</p>
                      {item.description && <p className="text-[11px] proc-muted">{item.description}</p>}
                    </td>
                    <td className="proc-td text-right tabular-nums">{num(item.quantity)}</td>
                    <td className="proc-td">{item.unit || 'Units'}</td>
                    <td className="proc-td text-right tabular-nums">{money(num(item.unitPrice))}</td>
                    <td className="proc-td text-right tabular-nums font-semibold">
                      {money(num(item.quantity) * num(item.unitPrice))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="proc-panel-soft p-4 mt-4 w-full sm:w-80 ml-auto space-y-1.5 text-sm">
            <div className="flex justify-between proc-muted">
              <span>Subtotal</span>
              <span className="tabular-nums">{money(num(invoice.subtotal))}</span>
            </div>
            <div className="flex justify-between proc-muted">
              <span>Tax ({num(invoice.taxRate)}%)</span>
              <span className="tabular-nums">{money(num(invoice.taxAmount))}</span>
            </div>
            <div className="flex justify-between border-t proc-divider pt-2 font-extrabold proc-text">
              <span>Invoice Total</span>
              <span className="tabular-nums">{money(num(invoice.total))}</span>
            </div>
            <div className="flex justify-between proc-muted">
              <span>Paid</span>
              <span className="tabular-nums">{money(num(invoice.paidAmount))}</span>
            </div>
            <div className="flex justify-between font-bold proc-text">
              <span>Outstanding</span>
              <span className="tabular-nums">{money(outstanding)}</span>
            </div>
          </div>
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard title="Related Payments & Documents" icon={FileText} className="xl:col-span-2">
          <p className="text-xs font-bold uppercase tracking-wider proc-muted mb-2">
            Payments ({relatedPayments.length})
          </p>
          {relatedPayments.length === 0 ? (
            <p className="text-xs proc-muted">No payments recorded against this invoice yet.</p>
          ) : (
            <div className="space-y-1.5">
              {relatedPayments.map(p => {
                const allocated = (p.allocations || []).find(a => a.invoiceId === invoice.id)?.amount;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigate('payments', { id: p.id })}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg proc-panel-soft hover:border-[var(--proc-accent)] text-left"
                  >
                    <span className="text-xs">
                      <span className="font-bold proc-text">{p.number}</span>
                      <span className="proc-muted">
                        {' '}
                        · {formatProcDate(p.paymentDate)} · {allocated ? money(num(allocated)) : money(num(p.amount))}
                      </span>
                    </span>
                    <StatusBadge status={p.status} />
                  </button>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Transaction History" icon={CheckCircle2}>
          <HistoryTimeline entries={invoice.history || []} />
        </SectionCard>
      </div>

      <InvoiceFormModal
        open={formOpen}
        editing={invoice}
        onClose={() => setFormOpen(false)}
        onSaved={message => setNotice({ tone: 'emerald', text: message })}
      />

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
