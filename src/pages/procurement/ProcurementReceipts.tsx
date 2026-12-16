import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Package,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { ProcLineItem, ProcPurchaseReceipt } from '../../types';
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
  PageHeader,
  SectionCard,
  SelectInput,
  StatusBadge,
  TextArea,
  TextInput,
} from '../../components/procurement/ProcUi';
import { ProcNavigate } from '../../components/procurement/procNav';
import {
  PROC_COLLECTIONS,
  downloadCsv,
  formatProcDate,
  formatProcDateTime,
  historyEntry,
  nextDocumentNumber,
  num,
  safeId,
  todayIso,
} from '../../lib/procurementLogic';
import {
  cancelPurchaseReceipt,
  createProcRecord,
  deleteProcRecord,
  submitPurchaseReceipt,
  updateProcRecord,
} from '../../lib/procurementDb';

function buildReceiptItemsFromOrder(order: any): ProcLineItem[] {
  return (order?.items || []).map((poItem: ProcLineItem) => ({
    id: safeId('ritem'),
    productId: poItem.productId || '',
    productName: poItem.productName || '',
    description: poItem.description || '',
    quantity: Math.max(0, num(poItem.quantity) - num(poItem.receivedQuantity)),
    unit: poItem.unit || 'Units',
    unitPrice: num(poItem.unitPrice),
    purchaseOrderItemId: poItem.id,
    orderedQuantity: num(poItem.quantity),
  }));
}

interface ReceiptFormState {
  vendorId: string;
  purchaseOrderId: string;
  receiptDate: string;
  receivedBy: string;
  location: string;
  notes: string;
  items: ProcLineItem[];
}

function ReceiptFormModal({
  open,
  editing,
  presetOrderId,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: ProcPurchaseReceipt | null;
  presetOrderId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { vendors, orders, receipts, products, settings } = useProcurementData();
  const { user } = useAuth();
  const [form, setForm] = useState<ReceiptFormState>(() => ({
    vendorId: '',
    purchaseOrderId: '',
    receiptDate: todayIso(),
    receivedBy: '',
    location: '',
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
        receiptDate: editing.receiptDate || todayIso(),
        receivedBy: editing.receivedBy || '',
        location: editing.location || '',
        notes: editing.notes || '',
        items: (editing.items || []).map(i => ({ ...i })),
      });
    } else {
      const presetOrder = presetOrderId ? orders.find(o => o.id === presetOrderId) : undefined;
      const activeVendor = vendors.find(v => v.status === 'Active');
      setForm({
        vendorId: presetOrder?.vendorId || activeVendor?.id || '',
        purchaseOrderId: presetOrder?.id || '',
        receiptDate: todayIso(),
        receivedBy: user?.displayName || user?.email || '',
        location: presetOrder?.deliveryLocation || '',
        notes: '',
        items: presetOrder ? buildReceiptItemsFromOrder(presetOrder) : [],
      });
    }
  }, [open, editing?.id, presetOrderId]);

  const set = <K extends keyof ReceiptFormState>(key: K, value: ReceiptFormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const handleOrderChange = (orderId: string) => {
    const po = orders.find(o => o.id === orderId);
    if (po) {
      setForm(prev => ({
        ...prev,
        purchaseOrderId: orderId,
        vendorId: po.vendorId,
        location: prev.location || po.deliveryLocation || '',
        items: buildReceiptItemsFromOrder(po),
      }));
    } else {
      set('purchaseOrderId', '');
    }
  };

  const nextNumber = editing?.number || nextDocumentNumber(settings.receiptPrefix, receipts.map(r => r.number));

  const save = async () => {
    if (!form.vendorId) {
      setError('Select the vendor delivering these goods.');
      return;
    }
    if (!form.receiptDate) {
      setError('Receipt date is required.');
      return;
    }
    const items = form.items
      .filter(i => num(i.quantity) > 0 || i.productName.trim())
      .map(i => ({
        ...i,
        productName: i.productName.trim(),
        unit: i.unit || 'Units',
        quantity: num(i.quantity),
        unitPrice: num(i.unitPrice),
        description: (i.description || '').trim(),
      }));
    if (items.length === 0) {
      setError('Add at least one received item.');
      return;
    }
    if (items.some(i => !i.productName)) {
      setError('Every received item needs a product name.');
      return;
    }
    if (items.some(i => num(i.quantity) <= 0)) {
      setError('Received quantities must be greater than zero.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const by = user?.email || 'system';
      const base = {
        vendorId: form.vendorId,
        purchaseOrderId: form.purchaseOrderId || '',
        receiptDate: form.receiptDate,
        receivedBy: form.receivedBy.trim(),
        location: form.location.trim(),
        notes: form.notes.trim(),
        items,
      };
      if (editing?.id) {
        await updateProcRecord(PROC_COLLECTIONS.receipts, editing.id, {
          ...base,
          history: [...(editing.history || []), historyEntry('Updated', by, 'Receipt details revised')],
        });
        onSaved('Purchase receipt updated.');
      } else {
        await createProcRecord(PROC_COLLECTIONS.receipts, {
          ...base,
          number: nextNumber,
          status: 'Draft',
          history: [historyEntry('Created', by, 'Goods received note created as Draft')],
          createdBy: by,
        });
        onSaved('Purchase receipt created as Draft.');
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save receipt.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit Purchase Receipt — ${editing.number}` : 'New Purchase Receipt'}
      subtitle={`Goods Received Note · ${nextNumber}`}
      footer={
        <>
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
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Receipt Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Purchase Order" hint="Optional — link to pull ordered items and update fulfilment">
              <SelectInput value={form.purchaseOrderId} onChange={e => handleOrderChange(e.target.value)}>
                <option value="">No linked purchase order</option>
                {orders
                  .filter(o => ['Approved', 'Submitted', 'Partially Received', 'Completed'].includes(o.status))
                  .map(o => {
                    const v = vendors.find(x => x.id === o.vendorId);
                    return (
                      <option key={o.id} value={o.id}>
                        {o.number} — {v?.name || 'Unknown vendor'}
                      </option>
                    );
                  })}
              </SelectInput>
            </Field>
            <Field label="Vendor" required>
              <SelectInput
                value={form.vendorId}
                onChange={e => {
                  const newVendor = e.target.value;
                  const po = orders.find(o => o.id === form.purchaseOrderId);
                  setForm(prev => ({
                    ...prev,
                    vendorId: newVendor,
                    ...(po && po.vendorId !== newVendor ? { purchaseOrderId: '', items: [] } : {}),
                  }));
                }}
              >
                <option value="">Select vendor…</option>
                {vendors.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.code})
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Receipt Date" required>
              <TextInput type="date" value={form.receiptDate} onChange={e => set('receiptDate', e.target.value)} />
            </Field>
            <Field label="Received By">
              <TextInput value={form.receivedBy} onChange={e => set('receivedBy', e.target.value)} />
            </Field>
            <Field label="Receiving Location / Store">
              <TextInput
                value={form.location}
                onChange={e => set('location', e.target.value)}
                placeholder="e.g. Ndalu Depot"
              />
            </Field>
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted">Received Items</h3>
            <span className="text-[11px] proc-muted">
              {form.purchaseOrderId
                ? 'Quantities default to the outstanding balance on the linked order.'
                : 'No purchase order linked — add items manually.'}
            </span>
          </div>
          <ItemsEditor
            items={form.items}
            onChange={items => set('items', items)}
            products={products}
            units={settings.units}
            showPrice={false}
            qtyLabel="Received Qty"
          />
        </div>

        <Field label="Notes / Remarks">
          <TextArea value={form.notes} onChange={e => set('notes', e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

export default function ProcurementReceipts({
  navigate,
  params,
}: {
  navigate: ProcNavigate;
  params?: Record<string, any>;
}) {
  const { vendors, orders, receipts, settings } = useProcurementData();
  const [formOpen, setFormOpen] = useState(params?.action === 'new');
  const [editing, setEditing] = useState<ProcPurchaseReceipt | null>(null);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [orderFilter, setOrderFilter] = useState(params?.orderId || 'all');

  const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || 'Unknown vendor';
  const orderNumber = (id?: string) => orders.find(o => o.id === id)?.number || '—';

  const rows = useMemo(
    () =>
      receipts
        .filter(r => statusFilter === 'all' || r.status === statusFilter)
        .filter(r => vendorFilter === 'all' || r.vendorId === vendorFilter)
        .filter(r => orderFilter === 'all' || r.purchaseOrderId === orderFilter)
        .sort((a, b) => (b.receiptDate || '').localeCompare(a.receiptDate || '') || (b.createdAt || 0) - (a.createdAt || 0)),
    [receipts, statusFilter, vendorFilter, orderFilter]
  );

  const exportCsv = () => {
    downloadCsv(
      'purchase-receipts.csv',
      rows.map(r => ({
        Number: r.number,
        Vendor: vendorName(r.vendorId),
        'Purchase Order': orderNumber(r.purchaseOrderId),
        'Receipt Date': r.receiptDate,
        Lines: r.items?.length || 0,
        Status: r.status,
        'Received By': r.receivedBy || '',
        Location: r.location || '',
      }))
    );
  };

  return (
    <div>
      <PageHeader
        icon={Package}
        title="Purchase Receipts"
        subtitle="Goods Received Notes (GRNs) — record deliveries against purchase orders and update received quantities"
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
              New Receipt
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
          Total receipts: <strong className="proc-text">{receipts.length}</strong>
        </span>
        <span className="proc-muted">
          Submitted: <strong className="proc-text">{receipts.filter(r => r.status === 'Submitted').length}</strong>
        </span>
        <span className="proc-muted">
          Drafts: <strong className="proc-text">{receipts.filter(r => r.status === 'Draft').length}</strong>
        </span>
        <span className="proc-muted">
          Receipt prefix: <strong className="proc-text">{settings.receiptPrefix}</strong>
        </span>
      </div>

      <SectionCard padded>
        <DataTable
          rows={rows}
          rowKey={r => r.id || r.number}
          searchPlaceholder="Search receipts by number, vendor, PO or location…"
          searchText={r =>
            `${r.number} ${vendorName(r.vendorId)} ${orderNumber(r.purchaseOrderId)} ${r.status} ${r.location || ''} ${r.receivedBy || ''}`
          }
          onRowClick={r => navigate('purchaseReceiptDetail', { id: r.id })}
          initialSortKey="receiptDate"
          initialSortDir="desc"
          emptyTitle="No purchase receipts found"
          emptyMessage="Record a goods received note when stock arrives from a vendor."
          emptyAction={
            <button type="button" className="proc-btn proc-btn-primary" onClick={() => setFormOpen(true)}>
              <Plus className="w-4 h-4" />
              New Receipt
            </button>
          }
          filters={
            <>
              <SelectInput className="!w-auto" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="all">All statuses</option>
                <option value="Draft">Draft</option>
                <option value="Submitted">Submitted</option>
                <option value="Cancelled">Cancelled</option>
              </SelectInput>
              <SelectInput className="!w-auto" value={vendorFilter} onChange={e => setVendorFilter(e.target.value)}>
                <option value="all">All vendors</option>
                {vendors.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </SelectInput>
              <SelectInput className="!w-auto" value={orderFilter} onChange={e => setOrderFilter(e.target.value)}>
                <option value="all">All purchase orders</option>
                {orders.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.number}
                  </option>
                ))}
              </SelectInput>
            </>
          }
          columns={[
            { key: 'number', header: 'Receipt No.', render: r => <span className="font-bold">{r.number}</span>, sortValue: r => r.number },
            {
              key: 'order',
              header: 'Purchase Order',
              render: r =>
                r.purchaseOrderId ? (
                  <button
                    type="button"
                    className="proc-accent font-semibold hover:underline"
                    onClick={e => {
                      e.stopPropagation();
                      navigate('purchaseOrderDetail', { id: r.purchaseOrderId });
                    }}
                  >
                    {orderNumber(r.purchaseOrderId)}
                  </button>
                ) : (
                  <span className="proc-muted">—</span>
                ),
              sortValue: r => orderNumber(r.purchaseOrderId),
            },
            { key: 'vendor', header: 'Vendor', render: r => vendorName(r.vendorId), sortValue: r => vendorName(r.vendorId) },
            { key: 'receiptDate', header: 'Receipt Date', render: r => formatProcDate(r.receiptDate), sortValue: r => r.receiptDate || '' },
            {
              key: 'items',
              header: 'Lines',
              align: 'right',
              render: r => r.items?.length || 0,
              sortValue: r => r.items?.length || 0,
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
                    <button
                      type="button"
                      className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)] hover:bg-[var(--proc-hover)]"
                      title="Edit draft receipt"
                      onClick={() => {
                        setEditing(r);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="proc-btn proc-btn-ghost !px-2 !py-1 !text-[11px]"
                    onClick={() => navigate('purchaseReceiptDetail', { id: r.id })}
                  >
                    Open
                  </button>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <ReceiptFormModal
        open={formOpen}
        editing={editing}
        presetOrderId={params?.orderId}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={message => setNotice({ tone: 'emerald', text: message })}
      />
    </div>
  );
}

export function ProcurementReceiptDetail({
  receiptId,
  navigate,
}: {
  receiptId?: string;
  navigate: ProcNavigate;
}) {
  const { vendors, orders, receipts, invoices, loadingRecords, loading, refreshAll } = useProcurementData();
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

  const receipt = receipts.find(r => r.id === receiptId);
  const vendor = vendors.find(v => v.id === receipt?.vendorId);
  const linkedOrder = orders.find(o => o.id === receipt?.purchaseOrderId);
  const relatedInvoices = invoices.filter(
    i =>
      i.receiptId === receiptId ||
      (!!receipt?.purchaseOrderId && i.purchaseOrderId === receipt.purchaseOrderId && !i.receiptId)
  );
  const relatedLoading = loadingRecords.filter(
    l => l.purchaseReceiptId === receiptId || (!!receipt?.purchaseOrderId && l.purchaseOrderId === receipt.purchaseOrderId)
  );

  if (!receipt) {
    return (
      <div>
        <BackButton onClick={() => navigate('purchaseReceipts')} label="Back to Purchase Receipts" />
        <div className="proc-panel p-8 mt-4 text-center text-sm proc-muted">
          {loading ? 'Loading receipt…' : 'Purchase receipt not found.'}
        </div>
      </div>
    );
  }

  const actor = user?.email || 'system';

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

  const orderItemMap = new Map((linkedOrder?.items || []).map(i => [i.id, i]));

  return (
    <div className="space-y-4">
      <BackButton onClick={() => navigate('purchaseReceipts')} label="Back to Purchase Receipts" />

      {notice && <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>}

      <PageHeader
        icon={Package}
        title={receipt.number}
        subtitle={`Goods Received Note · ${vendor?.name || 'Unknown vendor'} · ${formatProcDate(receipt.receiptDate)}`}
        actions={
          <>
            <StatusBadge status={receipt.status} />
            {receipt.status === 'Draft' && (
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
                      'Delete Draft Receipt',
                      `Delete draft receipt ${receipt.number}?`,
                      'Delete Receipt',
                      async () => {
                        if (!receipt.id) return;
                        await deleteProcRecord(PROC_COLLECTIONS.receipts, receipt.id);
                        navigate('purchaseReceipts');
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
                  onClick={() =>
                    askConfirm(
                      'Submit Purchase Receipt',
                      linkedOrder
                        ? `Post this receipt and update ${linkedOrder.number}'s received quantities?`
                        : 'Submit this goods received note? It will no longer be editable.',
                      'Submit Receipt',
                      async () => {
                        await submitPurchaseReceipt(receipt, linkedOrder, actor);
                        await refreshAll();
                        setNotice({
                          tone: 'emerald',
                          text: linkedOrder
                            ? `Receipt submitted. ${linkedOrder.number} fulfilment updated.`
                            : 'Receipt submitted.',
                        });
                      }
                    )
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Submit Receipt
                </button>
              </>
            )}
            {receipt.status === 'Submitted' && (
              <>
                <button
                  type="button"
                  className="proc-btn proc-btn-ghost !text-rose-500"
                  disabled={busy}
                  onClick={() =>
                    askConfirm(
                      'Cancel Submitted Receipt',
                      linkedOrder
                        ? `Cancel ${receipt.number}? Received quantities on ${linkedOrder.number} will be reversed.`
                        : `Cancel ${receipt.number}?`,
                      'Cancel Receipt',
                      async () => {
                        await cancelPurchaseReceipt(receipt, linkedOrder, actor);
                        await refreshAll();
                        setNotice({ tone: 'emerald', text: 'Receipt cancelled and order quantities reversed.' });
                      },
                      'danger'
                    )
                  }
                >
                  <XCircle className="w-4 h-4" />
                  Cancel Receipt
                </button>
                <button
                  type="button"
                  className="proc-btn proc-btn-soft"
                  onClick={() => navigate('loading', { action: 'new', receiptId: receipt.id, orderId: receipt.purchaseOrderId })}
                >
                  <Truck className="w-4 h-4" />
                  Create Loading Record
                </button>
                <button
                  type="button"
                  className="proc-btn proc-btn-primary"
                  onClick={() =>
                    navigate('purchaseInvoices', {
                      action: 'new',
                      receiptId: receipt.id,
                      orderId: receipt.purchaseOrderId,
                    })
                  }
                >
                  <Receipt className="w-4 h-4" />
                  Create Invoice
                </button>
              </>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard title="Receipt Information" icon={FileText}>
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
            <InfoRow label="Receipt Date">{formatProcDate(receipt.receiptDate)}</InfoRow>
            <InfoRow label="Received By">{receipt.receivedBy || '—'}</InfoRow>
            <InfoRow label="Location">{receipt.location || '—'}</InfoRow>
            <InfoRow label="Submitted At">{receipt.submittedAt ? formatProcDateTime(receipt.submittedAt) : '—'}</InfoRow>
            <InfoRow label="Created By">{receipt.createdBy || '—'}</InfoRow>
          </div>
          {receipt.notes && (
            <div className="mt-3 pt-3 border-t proc-divider text-xs proc-muted whitespace-pre-wrap">{receipt.notes}</div>
          )}
        </SectionCard>

        <SectionCard title="Received Items" icon={Package} className="xl:col-span-2" padded>
          <div className="proc-table-wrap">
            <table className="proc-table min-w-[600px]">
              <thead>
                <tr>
                  <th className="proc-th">Item</th>
                  <th className="proc-th text-right">Ordered Qty</th>
                  <th className="proc-th text-right">Received Qty</th>
                  <th className="proc-th">Unit</th>
                </tr>
              </thead>
              <tbody>
                {(receipt.items || []).map(item => {
                  const poItem = item.purchaseOrderItemId ? orderItemMap.get(item.purchaseOrderItemId) : undefined;
                  return (
                    <tr key={item.id} className="proc-tr">
                      <td className="proc-td">
                        <p className="font-semibold proc-text">{item.productName || '—'}</p>
                        {item.description && <p className="text-[11px] proc-muted">{item.description}</p>}
                      </td>
                      <td className="proc-td text-right tabular-nums">
                        {poItem ? num(poItem.quantity) : num(item.orderedQuantity) || '—'}
                      </td>
                      <td className="proc-td text-right tabular-nums font-bold">{num(item.quantity)}</td>
                      <td className="proc-td">{item.unit || 'Units'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard title="Related Documents" icon={FileText} className="xl:col-span-2">
          <div className="space-y-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider proc-muted mb-2">Purchase Order</p>
              {linkedOrder ? (
                <button
                  type="button"
                  onClick={() => navigate('purchaseOrderDetail', { id: linkedOrder.id })}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg proc-panel-soft hover:border-[var(--proc-accent)] text-left"
                >
                  <span className="text-xs font-bold proc-text">{linkedOrder.number}</span>
                  <StatusBadge status={linkedOrder.status} />
                </button>
              ) : (
                <p className="text-xs proc-muted">No purchase order linked.</p>
              )}
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider proc-muted mb-2">
                Purchase Invoices ({relatedInvoices.length})
              </p>
              {relatedInvoices.length === 0 ? (
                <p className="text-xs proc-muted">No invoices linked yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {relatedInvoices.map(inv => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => navigate('purchaseInvoiceDetail', { id: inv.id })}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg proc-panel-soft hover:border-[var(--proc-accent)] text-left"
                    >
                      <span className="text-xs font-bold proc-text">{inv.number}</span>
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
                <p className="text-xs proc-muted">No loading records linked.</p>
              ) : (
                <div className="space-y-1.5">
                  {relatedLoading.map(l => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => navigate('loadingDetail', { id: l.id })}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg proc-panel-soft hover:border-[var(--proc-accent)] text-left"
                    >
                      <span className="text-xs font-bold proc-text">{l.number}</span>
                      <StatusBadge status={l.status} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Transaction History" icon={CheckCircle2}>
          <HistoryTimeline entries={receipt.history || []} />
        </SectionCard>
      </div>

      <ReceiptFormModal
        open={formOpen}
        editing={receipt}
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
