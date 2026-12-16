import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Pencil,
  Plus,
  Receipt,
  RefreshCcw,
  ShoppingCart,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { ProcLineItem, ProcPurchaseOrder } from '../../types';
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
  StatusBadge,
  TextArea,
  TextInput,
  TotalsSummary,
} from '../../components/procurement/ProcUi';
import { ProcNavigate } from '../../components/procurement/procNav';
import {
  PROC_COLLECTIONS,
  addDaysIso,
  computeTotals,
  downloadCsv,
  formatProcDate,
  formatProcDateTime,
  historyEntry,
  money,
  nextDocumentNumber,
  num,
  sumBy,
  todayIso,
} from '../../lib/procurementLogic';
import { createProcRecord, deleteProcRecord, updateProcRecord } from '../../lib/procurementDb';

interface OrderFormState {
  vendorId: string;
  orderDate: string;
  expectedDate: string;
  reference: string;
  deliveryLocation: string;
  taxRate: number;
  notes: string;
  items: ProcLineItem[];
}

function OrderFormModal({
  open,
  editing,
  presetVendorId,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: ProcPurchaseOrder | null;
  presetVendorId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { vendors, orders, products, settings } = useProcurementData();
  const { user } = useAuth();
  const [form, setForm] = useState<OrderFormState>(() => ({
    vendorId: presetVendorId || '',
    orderDate: todayIso(),
    expectedDate: addDaysIso(todayIso(), 7),
    reference: '',
    deliveryLocation: '',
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
        orderDate: editing.orderDate || todayIso(),
        expectedDate: editing.expectedDate || '',
        reference: editing.reference || '',
        deliveryLocation: editing.deliveryLocation || '',
        taxRate: num(editing.taxRate),
        notes: editing.notes || '',
        items: (editing.items || []).map(i => ({ ...i })),
      });
    } else {
      const activeVendor = vendors.find(v => v.status === 'Active');
      setForm({
        vendorId: presetVendorId || activeVendor?.id || '',
        orderDate: todayIso(),
        expectedDate: addDaysIso(todayIso(), 7),
        reference: '',
        deliveryLocation: '',
        taxRate: settings.defaultTaxRate,
        notes: '',
        items: [],
      });
    }
  }, [open, editing?.id, presetVendorId]);

  const set = <K extends keyof OrderFormState>(key: K, value: OrderFormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const totals = computeTotals(form.items, form.taxRate);
  const nextNumber = editing?.number || nextDocumentNumber(settings.poPrefix, orders.map(o => o.number));
  const requiresApproval = totals.total >= num(settings.approvalThreshold);

  const save = async () => {
    if (!form.vendorId) {
      setError('Select a vendor for this purchase order.');
      return;
    }
    if (!form.orderDate) {
      setError('Order date is required.');
      return;
    }
    if (form.items.length === 0) {
      setError('Add at least one item to the purchase order.');
      return;
    }
    if (form.items.some(i => !i.productName.trim())) {
      setError('Every item needs a product or item name.');
      return;
    }
    if (form.items.some(i => num(i.quantity) <= 0)) {
      setError('Item quantities must be greater than zero.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const by = user?.email || 'system';
      const items = form.items.map(i => ({
        ...i,
        productName: i.productName.trim(),
        unit: i.unit || 'Units',
        quantity: num(i.quantity),
        unitPrice: num(i.unitPrice),
        description: (i.description || '').trim(),
      }));
      const t = computeTotals(items, form.taxRate);
      const base = {
        vendorId: form.vendorId,
        orderDate: form.orderDate,
        expectedDate: form.expectedDate,
        reference: form.reference.trim(),
        deliveryLocation: form.deliveryLocation.trim(),
        taxRate: num(form.taxRate),
        items,
        subtotal: t.subtotal,
        taxAmount: t.taxAmount,
        total: t.total,
        notes: form.notes.trim(),
      };
      if (editing?.id) {
        await updateProcRecord(PROC_COLLECTIONS.orders, editing.id, {
          ...base,
          history: [...(editing.history || []), historyEntry('Updated', by, 'Purchase order details revised')],
        });
        onSaved('Purchase order updated.');
      } else {
        await createProcRecord(PROC_COLLECTIONS.orders, {
          ...base,
          number: nextNumber,
          status: 'Draft',
          history: [historyEntry('Created', by, 'Purchase order created as Draft')],
          createdBy: by,
        });
        onSaved('Purchase order created.');
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save purchase order.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit Purchase Order — ${editing.number}` : 'New Purchase Order'}
      subtitle={`Document number: ${nextNumber}`}
      footer={
        <>
          <span className="mr-auto text-xs proc-muted">
            {requiresApproval
              ? `Total meets approval threshold (${money(num(settings.approvalThreshold))}) — will need approval`
              : 'Saving creates a Draft order'}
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
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Order Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Vendor" required className="sm:col-span-2 lg:col-span-1">
              <SelectInput value={form.vendorId} onChange={e => set('vendorId', e.target.value)}>
                <option value="">Select vendor…</option>
                {vendors.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.code}){v.status === 'Inactive' ? ' — Inactive' : ''}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Order Date" required>
              <TextInput type="date" value={form.orderDate} onChange={e => set('orderDate', e.target.value)} />
            </Field>
            <Field label="Expected Delivery Date">
              <TextInput type="date" value={form.expectedDate} onChange={e => set('expectedDate', e.target.value)} />
            </Field>
            <Field label="Vendor Reference">
              <TextInput
                value={form.reference}
                onChange={e => set('reference', e.target.value)}
                placeholder="Quotation / contract reference"
              />
            </Field>
            <Field label="Delivery Location">
              <TextInput
                value={form.deliveryLocation}
                onChange={e => set('deliveryLocation', e.target.value)}
                placeholder="e.g. Ndalu Depot"
              />
            </Field>
            <Field label={`Tax Rate (%)`}>
              <NumberInput value={form.taxRate} onChange={e => set('taxRate', Number(e.target.value))} />
            </Field>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Items</h3>
          <ItemsEditor
            items={form.items}
            onChange={items => set('items', items)}
            products={products}
            units={settings.units}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Field label="Notes / Terms">
            <TextArea
              value={form.notes}
              onChange={e => set('notes', e.target.value)}
              placeholder="Delivery instructions, payment terms or internal notes"
            />
          </Field>
          <TotalsSummary items={form.items} taxRate={form.taxRate} />
        </div>
      </div>
    </Modal>
  );
}

export default function ProcurementOrders({
  navigate,
  params,
}: {
  navigate: ProcNavigate;
  params?: Record<string, any>;
}) {
  const { vendors, orders, settings } = useProcurementData();
  const [formOpen, setFormOpen] = useState(params?.action === 'new');
  const [editing, setEditing] = useState<ProcPurchaseOrder | null>(null);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState(params?.vendorId || 'all');

  const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || 'Unknown vendor';

  const rows = useMemo(
    () =>
      orders
        .filter(o => statusFilter === 'all' || o.status === statusFilter)
        .filter(o => vendorFilter === 'all' || o.vendorId === vendorFilter)
        .sort((a, b) => (b.orderDate || '').localeCompare(a.orderDate || '') || (b.createdAt || 0) - (a.createdAt || 0)),
    [orders, statusFilter, vendorFilter]
  );

  const statuses = ['Draft', 'Pending Approval', 'Approved', 'Submitted', 'Partially Received', 'Completed', 'Cancelled'];

  const exportCsv = () => {
    downloadCsv(
      'purchase-orders.csv',
      rows.map(o => ({
        Number: o.number,
        Vendor: vendorName(o.vendorId),
        'Order Date': o.orderDate,
        'Expected Date': o.expectedDate || '',
        Status: o.status,
        Subtotal: o.subtotal,
        Tax: o.taxAmount,
        Total: o.total,
        Reference: o.reference || '',
      }))
    );
  };

  const openNew = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openOrders = orders.filter(o =>
    ['Draft', 'Pending Approval', 'Approved', 'Submitted', 'Partially Received'].includes(o.status)
  );
  const pendingCount = orders.filter(o => o.status === 'Pending Approval').length;

  return (
    <div>
      <PageHeader
        icon={ShoppingCart}
        title="Purchase Orders"
        subtitle="Raise orders to vendors, route high-value purchases for approval and track fulfilment"
        actions={
          <>
            <button type="button" className="proc-btn proc-btn-ghost" onClick={exportCsv}>
              <Download className="w-4 h-4" />
              Export CSV
            </button>
            <button type="button" className="proc-btn proc-btn-primary" onClick={openNew}>
              <Plus className="w-4 h-4" />
              New Purchase Order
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
          Total orders: <strong className="proc-text">{orders.length}</strong>
        </span>
        <span className="proc-muted">
          Open orders: <strong className="proc-text">{openOrders.length}</strong>
        </span>
        <span className="proc-muted">
          Open value: <strong className="proc-text">{money(sumBy(openOrders, o => num(o.total)))}</strong>
        </span>
        <span className="proc-muted">
          Pending approval: <strong className={pendingCount ? 'text-amber-500' : 'proc-text'}>{pendingCount}</strong>
        </span>
        <span className="proc-muted">
          Approval threshold: <strong className="proc-text">{money(num(settings.approvalThreshold))}</strong>
        </span>
      </div>

      <SectionCard padded>
        <DataTable
          rows={rows}
          rowKey={o => o.id || o.number}
          searchPlaceholder="Search purchase orders by number, vendor or reference…"
          searchText={o => `${o.number} ${vendorName(o.vendorId)} ${o.reference || ''} ${o.status} ${o.deliveryLocation || ''}`}
          onRowClick={o => navigate('purchaseOrderDetail', { id: o.id })}
          initialSortKey="orderDate"
          initialSortDir="desc"
          emptyTitle="No purchase orders found"
          emptyMessage="Create a purchase order to begin the buying cycle."
          emptyAction={
            <button type="button" className="proc-btn proc-btn-primary" onClick={openNew}>
              <Plus className="w-4 h-4" />
              New Purchase Order
            </button>
          }
          filters={
            <>
              <SelectInput
                className="!w-auto"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="all">All statuses</option>
                {statuses.map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </SelectInput>
              <SelectInput
                className="!w-auto"
                value={vendorFilter}
                onChange={e => setVendorFilter(e.target.value)}
                aria-label="Filter by vendor"
              >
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
              header: 'Order No.',
              render: o => (
                <div>
                  <p className="font-bold proc-text">{o.number}</p>
                  {o.reference && <p className="text-[11px] proc-muted">Ref: {o.reference}</p>}
                </div>
              ),
              sortValue: o => o.number,
            },
            {
              key: 'vendor',
              header: 'Vendor',
              render: o => vendorName(o.vendorId),
              sortValue: o => vendorName(o.vendorId),
            },
            {
              key: 'orderDate',
              header: 'Order Date',
              render: o => formatProcDate(o.orderDate),
              sortValue: o => o.orderDate || '',
            },
            {
              key: 'expectedDate',
              header: 'Expected',
              render: o => formatProcDate(o.expectedDate),
              sortValue: o => o.expectedDate || '',
            },
            {
              key: 'status',
              header: 'Status',
              render: o => <StatusBadge status={o.status} />,
              sortValue: o => o.status,
            },
            {
              key: 'total',
              header: 'Total',
              align: 'right',
              render: o => <span className="font-bold tabular-nums">{money(num(o.total))}</span>,
              sortValue: o => num(o.total),
            },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: o => (
                <div className="flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
                  {o.status === 'Draft' && (
                    <button
                      type="button"
                      className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)] hover:bg-[var(--proc-hover)]"
                      title="Edit draft"
                      onClick={() => {
                        setEditing(o);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="proc-btn proc-btn-ghost !px-2 !py-1 !text-[11px]"
                    onClick={() => navigate('purchaseOrderDetail', { id: o.id })}
                  >
                    Open
                  </button>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <OrderFormModal
        open={formOpen}
        editing={editing}
        presetVendorId={params?.vendorId}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={message => setNotice({ tone: 'emerald', text: message })}
      />
    </div>
  );
}

export function ProcurementOrderDetail({
  orderId,
  navigate,
}: {
  orderId?: string;
  navigate: ProcNavigate;
}) {
  const { vendors, orders, receipts, invoices, loadingRecords, products, settings, loading } =
    useProcurementData();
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

  const order = orders.find(o => o.id === orderId);
  const vendor = vendors.find(v => v.id === order?.vendorId);
  const relatedReceipts = receipts.filter(r => r.purchaseOrderId === orderId);
  const relatedInvoices = invoices.filter(i => i.purchaseOrderId === orderId);
  const relatedLoading = loadingRecords.filter(l => l.purchaseOrderId === orderId);

  const receivedByItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const rec of receipts.filter(r => r.purchaseOrderId === orderId && r.status === 'Submitted')) {
      for (const item of rec.items || []) {
        if (!item.purchaseOrderItemId) continue;
        map.set(item.purchaseOrderItemId, (map.get(item.purchaseOrderItemId) || 0) + num(item.quantity));
      }
    }
    return map;
  }, [receipts, orderId]);

  if (!order) {
    return (
      <div>
        <BackButton onClick={() => navigate('purchaseOrders')} label="Back to Purchase Orders" />
        <div className="proc-panel p-8 mt-4 text-center text-sm proc-muted">
          {loading ? 'Loading purchase order…' : 'Purchase order not found.'}
        </div>
      </div>
    );
  }

  const actor = user?.email || 'system';

  const runTransition = async (
    action: string,
    patch: Partial<ProcPurchaseOrder>,
    note?: string
  ): Promise<void> => {
    if (!order.id) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateProcRecord(PROC_COLLECTIONS.orders, order.id, {
        ...patch,
        history: [...(order.history || []), historyEntry(action, actor, note)],
      });
      setNotice({ tone: 'emerald', text: `${action} completed.` });
    } catch (err: any) {
      setNotice({ tone: 'rose', text: err?.message || `Failed to ${action.toLowerCase()}.` });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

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

  const submitForApproval = () => {
    if (num(order.total) >= num(settings.approvalThreshold)) {
      askConfirm(
        'Submit for Approval',
        `This order totals ${money(num(order.total))}, which meets the approval threshold of ${money(
          num(settings.approvalThreshold)
        )}. Route it for approval?`,
        'Submit for Approval',
        () => runTransition('Submitted for approval', { status: 'Pending Approval' }, 'Order routed for approval')
      );
    } else {
      askConfirm(
        'Approve & Submit',
        `This order is below the approval threshold (${money(
          num(settings.approvalThreshold)
        )}) and can be approved immediately.`,
        'Approve Order',
        () =>
          runTransition(
            'Approved',
            { status: 'Approved', approvedBy: actor, approvedAt: Date.now() },
            'Auto-approved — below approval threshold'
          )
      );
    }
  };

  const actionButtons = (
    <>
      {order.status === 'Draft' && (
        <>
          <button type="button" className="proc-btn proc-btn-ghost" onClick={() => setFormOpen(true)} disabled={busy}>
            <Pencil className="w-4 h-4" />
            Edit
          </button>
          <button
            type="button"
            className="proc-btn proc-btn-ghost !text-rose-500"
            onClick={() =>
              askConfirm(
                'Delete Draft Order',
                `Delete draft purchase order ${order.number}? This cannot be undone.`,
                'Delete Order',
                async () => {
                  if (!order.id) return;
                  await deleteProcRecord(PROC_COLLECTIONS.orders, order.id);
                  navigate('purchaseOrders');
                },
                'danger'
              )
            }
            disabled={busy}
          >
            <Trash2 className="w-4 h-4" />
            Delete
          </button>
          <button type="button" className="proc-btn proc-btn-primary" onClick={submitForApproval} disabled={busy}>
            <CheckCircle2 className="w-4 h-4" />
            {num(order.total) >= num(settings.approvalThreshold) ? 'Submit for Approval' : 'Approve Order'}
          </button>
        </>
      )}

      {order.status === 'Pending Approval' && (
        <>
          <button
            type="button"
            className="proc-btn proc-btn-ghost"
            onClick={() =>
              askConfirm(
                'Return to Draft',
                `Return ${order.number} to Draft for revision?`,
                'Return to Draft',
                () => runTransition('Returned to draft', { status: 'Draft' }, 'Sent back for revision')
              )
            }
            disabled={busy}
          >
            <RefreshCcw className="w-4 h-4" />
            Return to Draft
          </button>
          <button
            type="button"
            className="proc-btn proc-btn-primary"
            onClick={() =>
              askConfirm(
                'Approve Purchase Order',
                `Approve ${order.number} for ${money(num(order.total))}?`,
                'Approve Order',
                () =>
                  runTransition(
                    'Approved',
                    { status: 'Approved', approvedBy: actor, approvedAt: Date.now() },
                    'Order approved'
                  )
              )
            }
            disabled={busy}
          >
            <CheckCircle2 className="w-4 h-4" />
            Approve
          </button>
        </>
      )}

      {order.status === 'Approved' && (
        <>
          <button
            type="button"
            className="proc-btn proc-btn-ghost !text-rose-500"
            onClick={() =>
              askConfirm(
                'Cancel Purchase Order',
                `Cancel ${order.number}? It will no longer be available for receiving or invoicing.`,
                'Cancel Order',
                () => runTransition('Cancelled', { status: 'Cancelled' }, 'Order cancelled'),
                'danger'
              )
            }
            disabled={busy}
          >
            <XCircle className="w-4 h-4" />
            Cancel
          </button>
          <button
            type="button"
            className="proc-btn proc-btn-primary"
            onClick={() =>
              askConfirm(
                'Submit Purchase Order',
                `Submit ${order.number} to the vendor and open it for receiving?`,
                'Submit Order',
                () =>
                  runTransition(
                    'Submitted',
                    { status: 'Submitted', submittedAt: Date.now() },
                    'Order issued to vendor'
                  )
              )
            }
            disabled={busy}
          >
            <CheckCircle2 className="w-4 h-4" />
            Submit Order
          </button>
        </>
      )}

      {['Submitted', 'Partially Received', 'Completed'].includes(order.status) && (
        <>
          {order.status !== 'Completed' && (
            <button
              type="button"
              className="proc-btn proc-btn-soft"
              onClick={() => navigate('purchaseReceipts', { action: 'new', orderId: order.id })}
              disabled={busy}
            >
              <Receipt className="w-4 h-4" />
              Create Receipt
            </button>
          )}
          <button
            type="button"
            className="proc-btn proc-btn-soft"
            onClick={() => navigate('loading', { action: 'new', orderId: order.id })}
            disabled={busy}
          >
            <Truck className="w-4 h-4" />
            New Loading Record
          </button>
          <button
            type="button"
            className="proc-btn proc-btn-primary"
            onClick={() => navigate('purchaseInvoices', { action: 'new', orderId: order.id })}
            disabled={busy}
          >
            <Receipt className="w-4 h-4" />
            Create Invoice
          </button>
        </>
      )}

      {order.status === 'Submitted' &&
        !(order.items || []).some(i => num(i.receivedQuantity) > 0) &&
        relatedReceipts.every(r => r.status !== 'Submitted') && (
          <button
            type="button"
            className="proc-btn proc-btn-ghost !text-rose-500"
            onClick={() =>
              askConfirm(
                'Cancel Purchase Order',
                `No goods have been received against ${order.number}. Cancel it?`,
                'Cancel Order',
                () => runTransition('Cancelled', { status: 'Cancelled' }, 'Order cancelled before receipt'),
                'danger'
              )
            }
            disabled={busy}
          >
            <XCircle className="w-4 h-4" />
            Cancel
          </button>
        )}
    </>
  );

  return (
    <div className="space-y-4">
      <BackButton onClick={() => navigate('purchaseOrders')} label="Back to Purchase Orders" />

      {notice && <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>}

      <PageHeader
        icon={ShoppingCart}
        title={order.number}
        subtitle={`${vendor?.name || 'Unknown vendor'} · Ordered ${formatProcDate(order.orderDate)}${
          order.expectedDate ? ` · Expected ${formatProcDate(order.expectedDate)}` : ''
        }`}
        actions={
          <>
            <StatusBadge status={order.status} />
            {actionButtons}
          </>
        }
      />

      {order.status === 'Pending Approval' && (
        <AlertBanner tone="amber">
          This order is awaiting approval. Total {money(num(order.total))} meets the configured threshold of{' '}
          {money(num(settings.approvalThreshold))}.
        </AlertBanner>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard title="Order Information" icon={FileText}>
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
            <InfoRow label="Reference">{order.reference || '—'}</InfoRow>
            <InfoRow label="Order Date">{formatProcDate(order.orderDate)}</InfoRow>
            <InfoRow label="Expected Delivery">{formatProcDate(order.expectedDate)}</InfoRow>
            <InfoRow label="Delivery Location">{order.deliveryLocation || '—'}</InfoRow>
            <InfoRow label="Created By">{order.createdBy || '—'}</InfoRow>
            <InfoRow label="Approved By">{order.approvedBy || '—'}</InfoRow>
            <InfoRow label="Approved At">{order.approvedAt ? formatProcDateTime(order.approvedAt) : '—'}</InfoRow>
            <InfoRow label="Submitted At">{order.submittedAt ? formatProcDateTime(order.submittedAt) : '—'}</InfoRow>
          </div>
          {order.notes && (
            <div className="mt-3 pt-3 border-t proc-divider text-xs proc-muted whitespace-pre-wrap">{order.notes}</div>
          )}
        </SectionCard>

        <SectionCard title="Order Items & Receipt Status" icon={ShoppingCart} className="xl:col-span-2" padded>
          <div className="proc-table-wrap">
            <table className="proc-table min-w-[680px]">
              <thead>
                <tr>
                  <th className="proc-th">Item</th>
                  <th className="proc-th text-right">Ordered</th>
                  <th className="proc-th text-right">Received</th>
                  <th className="proc-th text-right">Pending</th>
                  <th className="proc-th text-right">Unit Price</th>
                  <th className="proc-th text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(order.items || []).map(item => {
                  const received =
                    receivedByItem.get(item.id) ?? num(item.receivedQuantity);
                  const ordered = num(item.quantity);
                  const pending = Math.max(0, ordered - received);
                  const over = received > ordered + 0.001;
                  return (
                    <tr key={item.id} className="proc-tr">
                      <td className="proc-td">
                        <p className="font-semibold proc-text">{item.productName || '—'}</p>
                        {item.description && <p className="text-[11px] proc-muted">{item.description}</p>}
                      </td>
                      <td className="proc-td text-right tabular-nums">
                        {ordered} {item.unit}
                      </td>
                      <td className={`proc-td text-right tabular-nums font-semibold ${over ? 'text-rose-500' : received >= ordered && ordered > 0 ? 'text-emerald-500' : ''}`}>
                        {received}
                      </td>
                      <td className="proc-td text-right tabular-nums">{pending}</td>
                      <td className="proc-td text-right tabular-nums">{money(num(item.unitPrice))}</td>
                      <td className="proc-td text-right tabular-nums font-semibold">
                        {money(num(item.quantity) * num(item.unitPrice))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="proc-panel-soft p-4 mt-4 w-full sm:w-80 ml-auto space-y-1.5 text-sm">
            <div className="flex justify-between proc-muted">
              <span>Subtotal</span>
              <span className="tabular-nums">{money(num(order.subtotal))}</span>
            </div>
            <div className="flex justify-between proc-muted">
              <span>Tax ({num(order.taxRate)}%)</span>
              <span className="tabular-nums">{money(num(order.taxAmount))}</span>
            </div>
            <div className="flex justify-between border-t proc-divider pt-2 font-extrabold proc-text">
              <span>Grand Total</span>
              <span className="tabular-nums">{money(num(order.total))}</span>
            </div>
          </div>
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard title="Related Documents" icon={FileText} className="xl:col-span-2">
          <div className="space-y-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider proc-muted mb-2">
                Goods Received Notes ({relatedReceipts.length})
              </p>
              {relatedReceipts.length === 0 ? (
                <p className="text-xs proc-muted">No receipts recorded against this order.</p>
              ) : (
                <div className="space-y-1.5">
                  {relatedReceipts.map(r => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => navigate('purchaseReceiptDetail', { id: r.id })}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg proc-panel-soft hover:border-[var(--proc-accent)] text-left"
                    >
                      <span className="text-xs">
                        <span className="font-bold proc-text">{r.number}</span>
                        <span className="proc-muted"> · {formatProcDate(r.receiptDate)}</span>
                      </span>
                      <StatusBadge status={r.status} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider proc-muted mb-2">
                Purchase Invoices ({relatedInvoices.length})
              </p>
              {relatedInvoices.length === 0 ? (
                <p className="text-xs proc-muted">No invoices linked to this order.</p>
              ) : (
                <div className="space-y-1.5">
                  {relatedInvoices.map(inv => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => navigate('purchaseInvoiceDetail', { id: inv.id })}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg proc-panel-soft hover:border-[var(--proc-accent)] text-left"
                    >
                      <span className="text-xs">
                        <span className="font-bold proc-text">{inv.number}</span>
                        <span className="proc-muted"> · {money(num(inv.total))}</span>
                      </span>
                      <StatusBadge status={inv.status} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider proc-muted mb-2">
                Loading & Dispatch ({relatedLoading.length})
              </p>
              {relatedLoading.length === 0 ? (
                <p className="text-xs proc-muted">No loading records linked to this order.</p>
              ) : (
                <div className="space-y-1.5">
                  {relatedLoading.map(l => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => navigate('loadingDetail', { id: l.id })}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg proc-panel-soft hover:border-[var(--proc-accent)] text-left"
                    >
                      <span className="text-xs">
                        <span className="font-bold proc-text">{l.number}</span>
                        <span className="proc-muted"> · {l.destination || 'No destination'}</span>
                      </span>
                      <StatusBadge status={l.status} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Transaction History" icon={CheckCircle2}>
          <HistoryTimeline entries={order.history || []} />
        </SectionCard>
      </div>

      <OrderFormModal
        open={formOpen}
        editing={order}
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
