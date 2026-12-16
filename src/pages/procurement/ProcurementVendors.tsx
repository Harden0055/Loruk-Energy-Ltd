import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  FileText,
  HandCoins,
  Pencil,
  Plus,
  Receipt,
  ShoppingCart,
  Trash2,
  Wallet,
} from 'lucide-react';
import { ProcVendor } from '../../types';
import { useAuth } from '../../lib/auth';
import { useProcurementData } from '../../components/procurement/ProcurementContext';
import {
  AlertBanner,
  BackButton,
  ConfirmModal,
  DataTable,
  Field,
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
  compactMoney,
  formatProcDate,
  getVendorLedger,
  money,
  nextVendorCode,
  num,
  safeId,
  sumBy,
} from '../../lib/procurementLogic';
import { createProcRecord, deleteProcRecord, updateProcRecord } from '../../lib/procurementDb';

const VENDOR_CATEGORIES = ['Fuel Supplier', 'Lubricants', 'Spare Parts', 'Logistics', 'Services', 'Equipment', 'Other'];

interface VendorFormState {
  code: string;
  name: string;
  category: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  kraPin: string;
  paymentTerms: number;
  creditLimit: number;
  openingBalance: number;
  status: 'Active' | 'Inactive';
  notes: string;
}

function blankVendorForm(defaultTerms: number): VendorFormState {
  return {
    code: '',
    name: '',
    category: VENDOR_CATEGORIES[0],
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
    kraPin: '',
    paymentTerms: defaultTerms,
    creditLimit: 0,
    openingBalance: 0,
    status: 'Active',
    notes: '',
  };
}

function VendorFormModal({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: ProcVendor | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { vendors, settings } = useProcurementData();
  const { user } = useAuth();
  const [form, setForm] = useState<VendorFormState>(() => blankVendorForm(settings.defaultPaymentTerms));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  // Re-initialise whenever the modal opens for a different vendor.
  React.useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setForm({
        code: editing.code || '',
        name: editing.name || '',
        category: editing.category || VENDOR_CATEGORIES[0],
        contactPerson: editing.contactPerson || '',
        phone: editing.phone || '',
        email: editing.email || '',
        address: editing.address || '',
        kraPin: editing.kraPin || '',
        paymentTerms: num(editing.paymentTerms),
        creditLimit: num(editing.creditLimit),
        openingBalance: num(editing.openingBalance),
        status: editing.status || 'Active',
        notes: editing.notes || '',
      });
    } else {
      setForm(blankVendorForm(settings.defaultPaymentTerms));
    }
    setFormKey(k => k + 1);
  }, [open, editing?.id]);

  const set = <K extends keyof VendorFormState>(key: K, value: VendorFormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const save = async () => {
    if (!form.name.trim()) {
      setError('Vendor name is required.');
      return;
    }
    const duplicate = vendors.find(
      v => v.id !== editing?.id && v.name.trim().toLowerCase() === form.name.trim().toLowerCase()
    );
    if (duplicate) {
      setError('A vendor with this name already exists.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        code: form.code.trim() || editing?.code || nextVendorCode(vendors),
        name: form.name.trim(),
        category: form.category,
        contactPerson: form.contactPerson.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        kraPin: form.kraPin.trim(),
        paymentTerms: num(form.paymentTerms),
        creditLimit: num(form.creditLimit),
        openingBalance: num(form.openingBalance),
        status: form.status,
        notes: form.notes.trim(),
        createdBy: user?.email || 'system',
      };
      if (editing?.id) {
        await updateProcRecord(PROC_COLLECTIONS.vendors, editing.id, payload);
      } else {
        await createProcRecord(PROC_COLLECTIONS.vendors, payload);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save vendor.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `Edit Vendor — ${editing.name}` : 'New Vendor'}
      subtitle="Maintain supplier master data used across purchase orders, invoices and payments"
      footer={
        <>
          <button type="button" className="proc-btn proc-btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="proc-btn proc-btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Vendor'}
          </button>
        </>
      }
    >
      <div className={`space-y-5 ${formKey === -1 ? 'hidden' : ''}`}>
        {error && <AlertBanner tone="rose">{error}</AlertBanner>}
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Identity & Contact</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Vendor Name" required className="sm:col-span-2">
              <TextInput
                value={form.name}
                onChange={e => set('name', e.target.value)}
                placeholder="e.g. Vivo Energy Kenya"
                autoFocus
              />
            </Field>
            <Field label="Vendor Code" hint="Leave blank to auto-generate">
              <TextInput value={form.code} onChange={e => set('code', e.target.value)} placeholder="VEN-001" />
            </Field>
            <Field label="Category">
              <SelectInput value={form.category} onChange={e => set('category', e.target.value)}>
                {VENDOR_CATEGORIES.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Contact Person">
              <TextInput value={form.contactPerson} onChange={e => set('contactPerson', e.target.value)} />
            </Field>
            <Field label="Phone">
              <TextInput value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+254 …" />
            </Field>
            <Field label="Email">
              <TextInput type="email" value={form.email} onChange={e => set('email', e.target.value)} />
            </Field>
            <Field label="KRA PIN">
              <TextInput value={form.kraPin} onChange={e => set('kraPin', e.target.value)} placeholder="P051234567X" />
            </Field>
            <Field label="Status">
              <SelectInput value={form.status} onChange={e => set('status', e.target.value as 'Active' | 'Inactive')}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </SelectInput>
            </Field>
            <Field label="Address" className="sm:col-span-2 lg:col-span-3">
              <TextInput value={form.address} onChange={e => set('address', e.target.value)} />
            </Field>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Commercial Terms</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Payment Terms (days)">
              <NumberInput value={form.paymentTerms} onChange={e => set('paymentTerms', Number(e.target.value))} />
            </Field>
            <Field label={`Credit Limit (${settings.currency})`}>
              <NumberInput value={form.creditLimit} onChange={e => set('creditLimit', Number(e.target.value))} />
            </Field>
            <Field label={`Opening Balance Payable (${settings.currency})`} hint="Positive = amount owed to vendor">
              <NumberInput
                value={form.openingBalance}
                onChange={e => set('openingBalance', Number(e.target.value))}
              />
            </Field>
            <Field label="Notes" className="sm:col-span-3">
              <TextArea value={form.notes} onChange={e => set('notes', e.target.value)} />
            </Field>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function ProcurementVendors({
  navigate,
  params,
}: {
  navigate: ProcNavigate;
  params?: Record<string, any>;
}) {
  const { vendors, orders, receipts, invoices, payments, loading } = useProcurementData();
  const [formOpen, setFormOpen] = useState(params?.action === 'new');
  const [editing, setEditing] = useState<ProcVendor | null>(null);
  const [notice, setNotice] = useState<{ tone: 'rose' | 'emerald'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProcVendor | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const payableByVendor = useMemo(() => {
    const map = new Map<string, number>();
    vendors.forEach(v => {
      if (!v.id) return;
      map.set(v.id, getVendorLedger(v, invoices, payments).balance);
    });
    return map;
  }, [vendors, invoices, payments]);

  const rows = useMemo(
    () =>
      [...vendors]
        .filter(v => categoryFilter === 'all' || v.category === categoryFilter)
        .filter(v => statusFilter === 'all' || v.status === statusFilter)
        .sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [vendors, categoryFilter, statusFilter]
  );

  const requestDelete = (vendor: ProcVendor) => {
    const linked =
      orders.some(o => o.vendorId === vendor.id) ||
      receipts.some(r => r.vendorId === vendor.id) ||
      invoices.some(i => i.vendorId === vendor.id) ||
      payments.some(p => p.vendorId === vendor.id);
    if (linked) {
      setNotice({
        tone: 'rose',
        text: `${vendor.name} has linked procurement documents and cannot be deleted. Set the vendor to Inactive instead.`,
      });
      return;
    }
    setDeleteTarget(vendor);
  };

  const confirmDelete = async () => {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    try {
      await deleteProcRecord(PROC_COLLECTIONS.vendors, deleteTarget.id);
      setNotice({ tone: 'emerald', text: `${deleteTarget.name} was deleted.` });
      setDeleteTarget(null);
    } catch (err: any) {
      setNotice({ tone: 'rose', text: err?.message || 'Failed to delete vendor.' });
    } finally {
      setDeleting(false);
    }
  };

  const totalPayable = sumBy(vendors, v => (v.id ? payableByVendor.get(v.id) || 0 : 0));

  return (
    <div>
      <PageHeader
        icon={Building2}
        title="Vendors"
        subtitle="Supplier directory with contact details, commercial terms and payable positions"
        actions={
          <button
            type="button"
            className="proc-btn proc-btn-primary"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Add Vendor
          </button>
        }
      />

      {notice && (
        <div className="mb-4">
          <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-5">
        <StatCard label="Total Vendors" value={vendors.length} sub={`${vendors.filter(v => v.status === 'Active').length} active`} icon={Building2} />
        <StatCard label="Total Payable" value={compactMoney(totalPayable)} sub="Invoices less payments" icon={Wallet} tone="amber" />
        <StatCard
          label="With Balance"
          value={vendors.filter(v => v.id && Math.abs(payableByVendor.get(v.id) || 0) > 0.01).length}
          sub="Vendors with open balances"
          icon={FileText}
          tone="indigo"
        />
      </div>

      <SectionCard padded>
        <DataTable
          rows={rows}
          rowKey={v => v.id || v.code}
          searchPlaceholder="Search vendors by name, code, contact or phone…"
          searchText={v => `${v.name} ${v.code} ${v.category} ${v.contactPerson || ''} ${v.phone || ''} ${v.email || ''} ${v.kraPin || ''}`}
          onRowClick={v => v.id && navigate('vendorDetail', { id: v.id })}
          initialSortKey="name"
          emptyTitle="No vendors yet"
          emptyMessage="Add your first supplier to start raising purchase orders and recording invoices."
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
              Add Vendor
            </button>
          }
          filters={
            <>
              <select
                className="proc-input !w-auto"
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
              >
                <option value="all">All categories</option>
                {VENDOR_CATEGORIES.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                className="proc-input !w-auto"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="all">All statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </>
          }
          columns={[
            {
              key: 'code',
              header: 'Code',
              render: v => <span className="font-mono text-xs proc-muted">{v.code}</span>,
              sortValue: v => v.code || '',
            },
            {
              key: 'name',
              header: 'Vendor',
              render: v => (
                <div>
                  <p className="font-bold proc-text">{v.name}</p>
                  <p className="text-[11px] proc-muted">{v.category}</p>
                </div>
              ),
              sortValue: v => v.name || '',
            },
            {
              key: 'contactPerson',
              header: 'Contact',
              render: v => (
                <div>
                  <p className="text-xs proc-text">{v.contactPerson || '—'}</p>
                  <p className="text-[11px] proc-muted">{v.phone || v.email || ''}</p>
                </div>
              ),
              sortValue: v => v.contactPerson || '',
            },
            {
              key: 'paymentTerms',
              header: 'Terms',
              align: 'right',
              render: v => <span>{num(v.paymentTerms)} days</span>,
              sortValue: v => num(v.paymentTerms),
            },
            {
              key: 'balance',
              header: 'Payable Balance',
              align: 'right',
              render: v => (
                <span className="tabular-nums font-semibold">{money(v.id ? payableByVendor.get(v.id) || 0 : 0)}</span>
              ),
              sortValue: v => (v.id ? payableByVendor.get(v.id) || 0 : 0),
            },
            {
              key: 'status',
              header: 'Status',
              render: v => <StatusBadge status={v.status} />,
              sortValue: v => v.status,
            },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: v => (
                <div className="flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
                  <button
                    type="button"
                    className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)] hover:bg-[var(--proc-hover)]"
                    title="Edit vendor"
                    onClick={() => {
                      setEditing(v);
                      setFormOpen(true);
                    }}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    className="p-1.5 rounded-lg proc-muted hover:text-rose-500 hover:bg-rose-500/10"
                    title="Delete vendor"
                    onClick={() => requestDelete(v)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <VendorFormModal
        open={formOpen}
        editing={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={() => {
          setNotice({ tone: 'emerald', text: editing ? 'Vendor updated.' : 'Vendor created.' });
        }}
      />

      <ConfirmModal
        open={!!deleteTarget}
        title="Delete Vendor"
        tone="danger"
        confirmLabel="Delete Vendor"
        busy={deleting}
        message={
          <span>
            Delete <strong>{deleteTarget?.name}</strong>? This cannot be undone.
          </span>
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

export function ProcurementVendorDetail({
  vendorId,
  navigate,
}: {
  vendorId?: string;
  navigate: ProcNavigate;
}) {
  const { vendors, orders, receipts, invoices, payments, loadingRecords, loading } = useProcurementData();
  const [formOpen, setFormOpen] = useState(false);

  const vendor = vendors.find(v => v.id === vendorId);
  const vendorLedger = vendor ? getVendorLedger(vendor, invoices, payments) : null;
  const vendorOrders = orders.filter(o => o.vendorId === vendorId);
  const vendorInvoices = invoices.filter(i => i.vendorId === vendorId);
  const vendorPayments = payments.filter(p => p.vendorId === vendorId);
  const vendorReceipts = receipts.filter(r => r.vendorId === vendorId);
  const vendorLoading = loadingRecords.filter(l => l.vendorId === vendorId);

  if (!vendor) {
    return (
      <div>
        <BackButton onClick={() => navigate('vendors')} label="Back to Vendors" />
        <div className="proc-panel p-8 mt-4 text-center">
          <p className="text-sm proc-muted">{loading ? 'Loading vendor…' : 'Vendor not found.'}</p>
        </div>
      </div>
    );
  }

  const openOrders = vendorOrders.filter(o =>
    ['Draft', 'Pending Approval', 'Approved', 'Submitted', 'Partially Received'].includes(o.status)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton onClick={() => navigate('vendors')} label="Back to Vendors" />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="proc-btn proc-btn-ghost" onClick={() => setFormOpen(true)}>
            <Pencil className="w-4 h-4" />
            Edit Vendor
          </button>
          <button type="button" className="proc-btn proc-btn-ghost" onClick={() => navigate('vendorLedgers', { vendorId: vendor.id })}>
            <Wallet className="w-4 h-4" />
            Vendor Ledger
          </button>
          <button type="button" className="proc-btn proc-btn-ghost" onClick={() => navigate('vendorStatements', { vendorId: vendor.id })}>
            <FileText className="w-4 h-4" />
            Statement
          </button>
        </div>
      </div>

      <PageHeader
        icon={Building2}
        title={vendor.name}
        subtitle={`${vendor.code} · ${vendor.category} · Payment terms ${num(vendor.paymentTerms)} days`}
        actions={
          <>
            <StatusBadge status={vendor.status} />
            <button
              type="button"
              className="proc-btn proc-btn-soft"
              onClick={() => navigate('purchaseOrders', { action: 'new', vendorId: vendor.id })}
            >
              <ShoppingCart className="w-4 h-4" />
              New Purchase Order
            </button>
            <button
              type="button"
              className="proc-btn proc-btn-soft"
              onClick={() => navigate('purchaseInvoices', { action: 'new', vendorId: vendor.id })}
            >
              <Receipt className="w-4 h-4" />
              New Invoice
            </button>
            <button
              type="button"
              className="proc-btn proc-btn-primary"
              onClick={() => navigate('payments', { action: 'new', vendorId: vendor.id })}
            >
              <HandCoins className="w-4 h-4" />
              Record Payment
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <StatCard
          label="Payable Balance"
          value={money(vendorLedger?.balance || 0)}
          sub={`Opening ${money(num(vendor.openingBalance))}`}
          icon={Wallet}
          tone={(vendorLedger?.balance || 0) > 0 ? 'amber' : 'accent'}
        />
        <StatCard label="Total Invoiced" value={compactMoney(vendorLedger?.totalInvoiced || 0)} sub={`${vendorInvoices.length} invoice(s)`} icon={Receipt} tone="indigo" />
        <StatCard label="Total Paid" value={compactMoney(vendorLedger?.totalPaid || 0)} sub={`${vendorPayments.length} payment(s)`} icon={HandCoins} tone="sky" />
        <StatCard
          label="Open Orders"
          value={openOrders.length}
          sub={`${money(sumBy(openOrders, o => Number(o.total || 0)))} value`}
          icon={ShoppingCart}
          tone="accent"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard title="Vendor Information" icon={Building2}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            <InfoRow label="Vendor Code">{vendor.code}</InfoRow>
            <InfoRow label="Category">{vendor.category}</InfoRow>
            <InfoRow label="Contact Person">{vendor.contactPerson || '—'}</InfoRow>
            <InfoRow label="Phone">{vendor.phone || '—'}</InfoRow>
            <InfoRow label="Email">{vendor.email || '—'}</InfoRow>
            <InfoRow label="KRA PIN">{vendor.kraPin || '—'}</InfoRow>
            <InfoRow label="Credit Limit">{money(num(vendor.creditLimit))}</InfoRow>
            <InfoRow label="Payment Terms">{num(vendor.paymentTerms)} days</InfoRow>
            <InfoRow label="Address">{vendor.address || '—'}</InfoRow>
            <InfoRow label="Added">{formatProcDate(vendor.createdAt)}</InfoRow>
          </div>
          {vendor.notes && (
            <div className="mt-3 pt-3 border-t proc-divider text-xs proc-muted whitespace-pre-wrap">{vendor.notes}</div>
          )}
        </SectionCard>

        <SectionCard
          title="Recent Purchase Orders"
          description={`${vendorOrders.length} order(s)`}
          icon={ShoppingCart}
          className="xl:col-span-2"
          padded
        >
          <DataTable
            rows={vendorOrders}
            rowKey={o => o.id || o.number}
            pageSize={5}
            searchPlaceholder="Search purchase orders…"
            searchText={o => `${o.number} ${o.status} ${o.reference || ''}`}
            onRowClick={o => navigate('purchaseOrderDetail', { id: o.id })}
            emptyTitle="No purchase orders"
            emptyMessage="Purchase orders raised with this vendor will appear here."
            columns={[
              { key: 'number', header: 'Order', render: o => <span className="font-bold">{o.number}</span>, sortValue: o => o.number },
              { key: 'orderDate', header: 'Date', render: o => formatProcDate(o.orderDate), sortValue: o => o.orderDate || '' },
              { key: 'status', header: 'Status', render: o => <StatusBadge status={o.status} />, sortValue: o => o.status },
              { key: 'total', header: 'Total', align: 'right', render: o => money(num(o.total)), sortValue: o => num(o.total) },
            ]}
          />
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <SectionCard title="Purchase Invoices" description={`${vendorInvoices.length} invoice(s)`} icon={Receipt}>
          <DataTable
            rows={vendorInvoices}
            rowKey={i => i.id || i.number}
            pageSize={5}
            searchPlaceholder="Search invoices…"
            searchText={i => `${i.number} ${i.supplierInvoiceNumber || ''} ${i.status}`}
            onRowClick={i => navigate('purchaseInvoiceDetail', { id: i.id })}
            emptyTitle="No invoices"
            emptyMessage="Supplier invoices for this vendor will appear here."
            columns={[
              { key: 'number', header: 'Invoice', render: i => <span className="font-bold">{i.number}</span>, sortValue: i => i.number },
              { key: 'invoiceDate', header: 'Date', render: i => formatProcDate(i.invoiceDate), sortValue: i => i.invoiceDate || '' },
              { key: 'status', header: 'Status', render: i => <StatusBadge status={i.status} />, sortValue: i => i.status },
              { key: 'total', header: 'Total', align: 'right', render: i => money(num(i.total)), sortValue: i => num(i.total) },
            ]}
          />
        </SectionCard>

        <SectionCard title="Payments & Receipts" description="Vendor payments and goods received" icon={HandCoins}>
          <DataTable
            rows={vendorPayments}
            rowKey={p => p.id || p.number}
            pageSize={5}
            searchPlaceholder="Search payments…"
            searchText={p => `${p.number} ${p.method} ${p.reference || ''} ${p.status}`}
            onRowClick={() => navigate('payments')}
            emptyTitle="No payments yet"
            emptyMessage="Payments made to this vendor will appear here."
            columns={[
              { key: 'number', header: 'Payment', render: p => <span className="font-bold">{p.number}</span>, sortValue: p => p.number },
              { key: 'paymentDate', header: 'Date', render: p => formatProcDate(p.paymentDate), sortValue: p => p.paymentDate || '' },
              { key: 'status', header: 'Status', render: p => <StatusBadge status={p.status} />, sortValue: p => p.status },
              { key: 'amount', header: 'Amount', align: 'right', render: p => money(num(p.amount)), sortValue: p => num(p.amount) },
            ]}
          />
          <div className="flex flex-wrap items-center gap-4 mt-3 text-xs proc-muted">
            <span>
              Receipts logged: <strong className="proc-text">{vendorReceipts.length}</strong>
            </span>
            <span>
              Loading records: <strong className="proc-text">{vendorLoading.length}</strong>
            </span>
          </div>
        </SectionCard>
      </div>

      <VendorFormModal
        open={formOpen}
        editing={vendor}
        onClose={() => setFormOpen(false)}
        onSaved={() => undefined}
      />
    </div>
  );
}
