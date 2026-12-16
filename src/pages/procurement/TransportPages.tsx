import React, { useMemo, useState } from 'react';
import {
  CarFront,
  CheckCircle2,
  Download,
  FileText,
  MapPin,
  Package,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ProcDriver,
  ProcLineItem,
  ProcLoadingRecord,
  ProcTransporter,
  ProcTruck,
} from '../../types';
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
} from '../../components/procurement/ProcUi';
import { ProcNavigate } from '../../components/procurement/procNav';
import {
  PROC_COLLECTIONS,
  downloadCsv,
  formatProcDate,
  historyEntry,
  nextDocumentNumber,
  num,
  safeId,
  todayIso,
} from '../../lib/procurementLogic';
import { createProcRecord, deleteProcRecord, updateProcRecord } from '../../lib/procurementDb';

function nextCode(prefix: string, codes: Array<string | undefined>): string {
  let max = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const code of codes) {
    const m = re.exec(code || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

// ============================================================================
// TRANSPORTERS
// ============================================================================

interface TransporterFormState {
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  status: 'Active' | 'Inactive';
  notes: string;
}

export function TransportersPage() {
  const { transporters, trucks, drivers, loadingRecords } = useProcurementData();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProcTransporter | null>(null);
  const [form, setForm] = useState<TransporterFormState>({
    code: '',
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    status: 'Active',
    notes: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProcTransporter | null>(null);
  const [busy, setBusy] = useState(false);

  const openForm = (t: ProcTransporter | null) => {
    setEditing(t);
    setError('');
    setForm(
      t
        ? {
            code: t.code || '',
            name: t.name || '',
            contactPerson: t.contactPerson || '',
            phone: t.phone || '',
            email: t.email || '',
            status: t.status || 'Active',
            notes: t.notes || '',
          }
        : { code: '', name: '', contactPerson: '', phone: '', email: '', status: 'Active', notes: '' }
    );
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) {
      setError('Transporter name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        code: form.code.trim() || editing?.code || nextCode('TRP', transporters.map(t => t.code)),
        name: form.name.trim(),
        contactPerson: form.contactPerson.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        status: form.status,
        notes: form.notes.trim(),
        createdBy: user?.email || 'system',
      };
      if (editing?.id) await updateProcRecord(PROC_COLLECTIONS.transporters, editing.id, payload);
      else await createProcRecord(PROC_COLLECTIONS.transporters, payload);
      setNotice({ tone: 'emerald', text: editing ? 'Transporter updated.' : 'Transporter created.' });
      setOpen(false);
      setEditing(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to save transporter.');
    } finally {
      setSaving(false);
    }
  };

  const requestDelete = (t: ProcTransporter) => {
    const linked =
      trucks.some(x => x.transporterId === t.id) ||
      drivers.some(x => x.transporterId === t.id) ||
      loadingRecords.some(x => x.transporterId === t.id);
    if (linked) {
      setNotice({ tone: 'rose', text: `${t.name} has linked trucks, drivers or dispatches and cannot be deleted.` });
      return;
    }
    setDeleteTarget(t);
  };

  const confirmDelete = async () => {
    if (!deleteTarget?.id) return;
    setBusy(true);
    try {
      await deleteProcRecord(PROC_COLLECTIONS.transporters, deleteTarget.id);
      setNotice({ tone: 'emerald', text: 'Transporter deleted.' });
      setDeleteTarget(null);
    } catch (err: any) {
      setNotice({ tone: 'rose', text: err?.message || 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        icon={Truck}
        title="Transporters"
        subtitle="Third-party and in-house transport companies used for loading and dispatch"
        actions={
          <button type="button" className="proc-btn proc-btn-primary" onClick={() => openForm(null)}>
            <Plus className="w-4 h-4" />
            Add Transporter
          </button>
        }
      />
      {notice && (
        <div className="mb-4">
          <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>
        </div>
      )}
      <SectionCard padded>
        <DataTable
          rows={[...transporters].sort((a, b) => (a.name || '').localeCompare(b.name || ''))}
          rowKey={t => t.id || t.code}
          searchPlaceholder="Search transporters…"
          searchText={t => `${t.code} ${t.name} ${t.contactPerson || ''} ${t.phone || ''} ${t.email || ''}`}
          emptyTitle="No transporters yet"
          emptyMessage="Add a transporter to assign trucks, drivers and dispatch records."
          emptyAction={
            <button type="button" className="proc-btn proc-btn-primary" onClick={() => openForm(null)}>
              <Plus className="w-4 h-4" />
              Add Transporter
            </button>
          }
          columns={[
            { key: 'code', header: 'Code', render: t => <span className="font-mono text-xs">{t.code}</span>, sortValue: t => t.code || '' },
            {
              key: 'name',
              header: 'Transporter',
              render: t => (
                <div>
                  <p className="font-bold proc-text">{t.name}</p>
                  <p className="text-[11px] proc-muted">{t.contactPerson || 'No contact person'}</p>
                </div>
              ),
              sortValue: t => t.name || '',
            },
            {
              key: 'contact',
              header: 'Contact',
              render: t => (
                <div>
                  <p className="text-xs">{t.phone || '—'}</p>
                  <p className="text-[11px] proc-muted">{t.email || ''}</p>
                </div>
              ),
              sortValue: t => t.phone || '',
            },
            { key: 'trucks', header: 'Trucks', align: 'right', render: t => trucks.filter(x => x.transporterId === t.id).length, sortValue: t => trucks.filter(x => x.transporterId === t.id).length },
            { key: 'drivers', header: 'Drivers', align: 'right', render: t => drivers.filter(x => x.transporterId === t.id).length, sortValue: t => drivers.filter(x => x.transporterId === t.id).length },
            { key: 'status', header: 'Status', render: t => <StatusBadge status={t.status} />, sortValue: t => t.status },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: t => (
                <div className="flex items-center justify-end gap-1.5">
                  <button type="button" className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)]" onClick={() => openForm(t)} title="Edit">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button type="button" className="p-1.5 rounded-lg proc-muted hover:text-rose-500" onClick={() => requestDelete(t)} title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? `Edit Transporter — ${editing.name}` : 'New Transporter'}
        footer={
          <>
            <button type="button" className="proc-btn proc-btn-ghost" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="proc-btn proc-btn-primary" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Transporter'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <AlertBanner tone="rose">{error}</AlertBanner>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Transporter Name" required className="sm:col-span-2">
              <TextInput value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} autoFocus />
            </Field>
            <Field label="Code" hint="Leave blank to auto-generate">
              <TextInput value={form.code} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} placeholder="TRP-001" />
            </Field>
            <Field label="Contact Person">
              <TextInput value={form.contactPerson} onChange={e => setForm(p => ({ ...p, contactPerson: e.target.value }))} />
            </Field>
            <Field label="Phone">
              <TextInput value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} />
            </Field>
            <Field label="Email">
              <TextInput type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} />
            </Field>
            <Field label="Status">
              <SelectInput value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as 'Active' | 'Inactive' }))}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </SelectInput>
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <TextArea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} />
            </Field>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        title="Delete Transporter"
        tone="danger"
        confirmLabel="Delete"
        busy={busy}
        message={`Delete ${deleteTarget?.name}? This cannot be undone.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

// ============================================================================
// TRUCKS
// ============================================================================

interface TruckFormState {
  registration: string;
  transporterId: string;
  truckType: string;
  capacityLitres: number;
  driverId: string;
  status: 'Active' | 'Maintenance' | 'Inactive';
  notes: string;
}

export function TrucksPage() {
  const { trucks, transporters, drivers, loadingRecords } = useProcurementData();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProcTruck | null>(null);
  const [form, setForm] = useState<TruckFormState>({
    registration: '',
    transporterId: '',
    truckType: '',
    capacityLitres: 0,
    driverId: '',
    status: 'Active',
    notes: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProcTruck | null>(null);
  const [busy, setBusy] = useState(false);

  const openForm = (t: ProcTruck | null) => {
    setEditing(t);
    setError('');
    setForm(
      t
        ? {
            registration: t.registration || '',
            transporterId: t.transporterId || '',
            truckType: t.truckType || '',
            capacityLitres: num(t.capacityLitres),
            driverId: t.driverId || '',
            status: t.status || 'Active',
            notes: t.notes || '',
          }
        : { registration: '', transporterId: '', truckType: '', capacityLitres: 0, driverId: '', status: 'Active', notes: '' }
    );
    setOpen(true);
  };

  const save = async () => {
    const reg = form.registration.trim().toUpperCase();
    if (!reg) {
      setError('Truck registration is required.');
      return;
    }
    if (trucks.some(t => t.id !== editing?.id && (t.registration || '').toUpperCase().trim() === reg)) {
      setError('A truck with this registration already exists.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        registration: reg,
        transporterId: form.transporterId,
        truckType: form.truckType.trim(),
        capacityLitres: num(form.capacityLitres),
        driverId: form.driverId,
        status: form.status,
        notes: form.notes.trim(),
        createdBy: user?.email || 'system',
      };
      if (editing?.id) await updateProcRecord(PROC_COLLECTIONS.trucks, editing.id, payload);
      else await createProcRecord(PROC_COLLECTIONS.trucks, payload);
      setNotice({ tone: 'emerald', text: editing ? 'Truck updated.' : 'Truck added.' });
      setOpen(false);
      setEditing(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to save truck.');
    } finally {
      setSaving(false);
    }
  };

  const requestDelete = (t: ProcTruck) => {
    if (loadingRecords.some(l => l.truckId === t.id)) {
      setNotice({ tone: 'rose', text: `${t.registration} is referenced by loading records and cannot be deleted.` });
      return;
    }
    setDeleteTarget(t);
  };

  const confirmDelete = async () => {
    if (!deleteTarget?.id) return;
    setBusy(true);
    try {
      await deleteProcRecord(PROC_COLLECTIONS.trucks, deleteTarget.id);
      setNotice({ tone: 'emerald', text: 'Truck deleted.' });
      setDeleteTarget(null);
    } catch (err: any) {
      setNotice({ tone: 'rose', text: err?.message || 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const transporterName = (id?: string) => transporters.find(t => t.id === id)?.name || '—';
  const driverName = (id?: string) => drivers.find(d => d.id === id)?.name || '—';

  return (
    <div>
      <PageHeader
        icon={CarFront}
        title="Trucks"
        subtitle="Fleet and third-party trucks available for procurement dispatches"
        actions={
          <button type="button" className="proc-btn proc-btn-primary" onClick={() => openForm(null)}>
            <Plus className="w-4 h-4" />
            Add Truck
          </button>
        }
      />
      {notice && (
        <div className="mb-4">
          <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>
        </div>
      )}
      <SectionCard padded>
        <DataTable
          rows={[...trucks].sort((a, b) => (a.registration || '').localeCompare(b.registration || ''))}
          rowKey={t => t.id || t.registration}
          searchPlaceholder="Search trucks by registration, type or transporter…"
          searchText={t => `${t.registration} ${t.truckType || ''} ${transporterName(t.transporterId)} ${driverName(t.driverId)} ${t.status}`}
          emptyTitle="No trucks yet"
          emptyMessage="Add trucks to assign them to loading and dispatch records."
          emptyAction={
            <button type="button" className="proc-btn proc-btn-primary" onClick={() => openForm(null)}>
              <Plus className="w-4 h-4" />
              Add Truck
            </button>
          }
          columns={[
            { key: 'registration', header: 'Registration', render: t => <span className="font-bold font-mono">{t.registration}</span>, sortValue: t => t.registration || '' },
            { key: 'transporter', header: 'Transporter', render: t => transporterName(t.transporterId), sortValue: t => transporterName(t.transporterId) },
            { key: 'truckType', header: 'Type', render: t => t.truckType || '—', sortValue: t => t.truckType || '' },
            { key: 'capacity', header: 'Capacity (L)', align: 'right', render: t => num(t.capacityLitres).toLocaleString(), sortValue: t => num(t.capacityLitres) },
            { key: 'driver', header: 'Assigned Driver', render: t => driverName(t.driverId), sortValue: t => driverName(t.driverId) },
            { key: 'status', header: 'Status', render: t => <StatusBadge status={t.status} />, sortValue: t => t.status },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: t => (
                <div className="flex items-center justify-end gap-1.5">
                  <button type="button" className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)]" onClick={() => openForm(t)} title="Edit">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button type="button" className="p-1.5 rounded-lg proc-muted hover:text-rose-500" onClick={() => requestDelete(t)} title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? `Edit Truck — ${editing.registration}` : 'New Truck'}
        footer={
          <>
            <button type="button" className="proc-btn proc-btn-ghost" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="proc-btn proc-btn-primary" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Truck'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <AlertBanner tone="rose">{error}</AlertBanner>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Registration Number" required>
              <TextInput
                value={form.registration}
                onChange={e => setForm(p => ({ ...p, registration: e.target.value.toUpperCase() }))}
                placeholder="e.g. KDA 123X"
                autoFocus
              />
            </Field>
            <Field label="Transporter">
              <SelectInput value={form.transporterId} onChange={e => setForm(p => ({ ...p, transporterId: e.target.value }))}>
                <option value="">Unassigned / Own fleet</option>
                {transporters.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Truck Type">
              <TextInput
                value={form.truckType}
                onChange={e => setForm(p => ({ ...p, truckType: e.target.value }))}
                placeholder="e.g. Tanker, Flatbed, Pickup"
              />
            </Field>
            <Field label="Capacity (Litres)">
              <NumberInput value={form.capacityLitres} onChange={e => setForm(p => ({ ...p, capacityLitres: Number(e.target.value) }))} />
            </Field>
            <Field label="Assigned Driver">
              <SelectInput value={form.driverId} onChange={e => setForm(p => ({ ...p, driverId: e.target.value }))}>
                <option value="">No driver assigned</option>
                {drivers.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Status">
              <SelectInput
                value={form.status}
                onChange={e => setForm(p => ({ ...p, status: e.target.value as TruckFormState['status'] }))}
              >
                <option value="Active">Active</option>
                <option value="Maintenance">Maintenance</option>
                <option value="Inactive">Inactive</option>
              </SelectInput>
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <TextArea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} />
            </Field>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        title="Delete Truck"
        tone="danger"
        confirmLabel="Delete"
        busy={busy}
        message={`Delete truck ${deleteTarget?.registration}?`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

// ============================================================================
// DRIVERS
// ============================================================================

interface DriverFormState {
  name: string;
  phone: string;
  licenseNumber: string;
  licenseExpiry: string;
  transporterId: string;
  status: 'Active' | 'Inactive';
  notes: string;
}

export function DriversPage() {
  const { drivers, transporters, loadingRecords } = useProcurementData();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProcDriver | null>(null);
  const [form, setForm] = useState<DriverFormState>({
    name: '',
    phone: '',
    licenseNumber: '',
    licenseExpiry: '',
    transporterId: '',
    status: 'Active',
    notes: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProcDriver | null>(null);
  const [busy, setBusy] = useState(false);

  const openForm = (d: ProcDriver | null) => {
    setEditing(d);
    setError('');
    setForm(
      d
        ? {
            name: d.name || '',
            phone: d.phone || '',
            licenseNumber: d.licenseNumber || '',
            licenseExpiry: d.licenseExpiry || '',
            transporterId: d.transporterId || '',
            status: d.status || 'Active',
            notes: d.notes || '',
          }
        : { name: '', phone: '', licenseNumber: '', licenseExpiry: '', transporterId: '', status: 'Active', notes: '' }
    );
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) {
      setError('Driver name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        licenseNumber: form.licenseNumber.trim(),
        licenseExpiry: form.licenseExpiry || '',
        transporterId: form.transporterId,
        status: form.status,
        notes: form.notes.trim(),
        createdBy: user?.email || 'system',
      };
      if (editing?.id) await updateProcRecord(PROC_COLLECTIONS.drivers, editing.id, payload);
      else await createProcRecord(PROC_COLLECTIONS.drivers, payload);
      setNotice({ tone: 'emerald', text: editing ? 'Driver updated.' : 'Driver added.' });
      setOpen(false);
      setEditing(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to save driver.');
    } finally {
      setSaving(false);
    }
  };

  const requestDelete = (d: ProcDriver) => {
    if (loadingRecords.some(l => l.driverId === d.id)) {
      setNotice({ tone: 'rose', text: `${d.name} is referenced by loading records and cannot be deleted.` });
      return;
    }
    setDeleteTarget(d);
  };

  const confirmDelete = async () => {
    if (!deleteTarget?.id) return;
    setBusy(true);
    try {
      await deleteProcRecord(PROC_COLLECTIONS.drivers, deleteTarget.id);
      setNotice({ tone: 'emerald', text: 'Driver deleted.' });
      setDeleteTarget(null);
    } catch (err: any) {
      setNotice({ tone: 'rose', text: err?.message || 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const transporterName = (id?: string) => transporters.find(t => t.id === id)?.name || '—';

  return (
    <div>
      <PageHeader
        icon={Users}
        title="Drivers"
        subtitle="Drivers assigned to procurement trucks and dispatch records"
        actions={
          <button type="button" className="proc-btn proc-btn-primary" onClick={() => openForm(null)}>
            <Plus className="w-4 h-4" />
            Add Driver
          </button>
        }
      />
      {notice && (
        <div className="mb-4">
          <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>
        </div>
      )}
      <SectionCard padded>
        <DataTable
          rows={[...drivers].sort((a, b) => (a.name || '').localeCompare(b.name || ''))}
          rowKey={d => d.id || d.name}
          searchPlaceholder="Search drivers by name, phone or licence…"
          searchText={d => `${d.name} ${d.phone || ''} ${d.licenseNumber || ''} ${transporterName(d.transporterId)}`}
          emptyTitle="No drivers yet"
          emptyMessage="Add drivers so they can be assigned to trucks and loading records."
          emptyAction={
            <button type="button" className="proc-btn proc-btn-primary" onClick={() => openForm(null)}>
              <Plus className="w-4 h-4" />
              Add Driver
            </button>
          }
          columns={[
            { key: 'name', header: 'Driver', render: d => <span className="font-bold">{d.name}</span>, sortValue: d => d.name || '' },
            { key: 'phone', header: 'Phone', render: d => d.phone || '—', sortValue: d => d.phone || '' },
            {
              key: 'license',
              header: 'Licence',
              render: d => (
                <div>
                  <p className="text-xs">{d.licenseNumber || '—'}</p>
                  <p className="text-[11px] proc-muted">{d.licenseExpiry ? `Expires ${formatProcDate(d.licenseExpiry)}` : ''}</p>
                </div>
              ),
              sortValue: d => d.licenseNumber || '',
            },
            { key: 'transporter', header: 'Transporter', render: d => transporterName(d.transporterId), sortValue: d => transporterName(d.transporterId) },
            { key: 'status', header: 'Status', render: d => <StatusBadge status={d.status} />, sortValue: d => d.status },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: d => (
                <div className="flex items-center justify-end gap-1.5">
                  <button type="button" className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)]" onClick={() => openForm(d)} title="Edit">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button type="button" className="p-1.5 rounded-lg proc-muted hover:text-rose-500" onClick={() => requestDelete(d)} title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? `Edit Driver — ${editing.name}` : 'New Driver'}
        footer={
          <>
            <button type="button" className="proc-btn proc-btn-ghost" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="proc-btn proc-btn-primary" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Driver'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <AlertBanner tone="rose">{error}</AlertBanner>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Driver Name" required className="sm:col-span-2">
              <TextInput value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} autoFocus />
            </Field>
            <Field label="Phone">
              <TextInput value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} />
            </Field>
            <Field label="Transporter">
              <SelectInput value={form.transporterId} onChange={e => setForm(p => ({ ...p, transporterId: e.target.value }))}>
                <option value="">Unassigned / Own fleet</option>
                {transporters.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Driving Licence Number">
              <TextInput value={form.licenseNumber} onChange={e => setForm(p => ({ ...p, licenseNumber: e.target.value }))} />
            </Field>
            <Field label="Licence Expiry">
              <TextInput type="date" value={form.licenseExpiry} onChange={e => setForm(p => ({ ...p, licenseExpiry: e.target.value }))} />
            </Field>
            <Field label="Status">
              <SelectInput value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as 'Active' | 'Inactive' }))}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </SelectInput>
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <TextArea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} />
            </Field>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        title="Delete Driver"
        tone="danger"
        confirmLabel="Delete"
        busy={busy}
        message={`Delete driver ${deleteTarget?.name}?`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

// ============================================================================
// LOADING & DISPATCH
// ============================================================================

function buildLoadingItemsFromOrder(order: any, receipt: any): ProcLineItem[] {
  if (receipt) {
    return (receipt.items || []).map((item: ProcLineItem) => ({
      id: safeId('litem'),
      productId: item.productId || '',
      productName: item.productName || '',
      description: item.description || '',
      quantity: num(item.quantity),
      unit: item.unit || 'Units',
      unitPrice: 0,
      purchaseOrderItemId: item.purchaseOrderItemId,
    }));
  }
  return (order?.items || []).map((item: ProcLineItem) => ({
    id: safeId('litem'),
    productId: item.productId || '',
    productName: item.productName || '',
    description: item.description || '',
    quantity: num(item.quantity),
    unit: item.unit || 'Units',
    unitPrice: 0,
    purchaseOrderItemId: item.id,
  }));
}

interface LoadingFormState {
  date: string;
  vendorId: string;
  purchaseOrderId: string;
  purchaseReceiptId: string;
  transporterId: string;
  truckId: string;
  driverId: string;
  origin: string;
  destination: string;
  sealNumber: string;
  notes: string;
  items: ProcLineItem[];
}

function LoadingFormModal({
  open,
  editing,
  presetOrderId,
  presetReceiptId,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: ProcLoadingRecord | null;
  presetOrderId?: string;
  presetReceiptId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { vendors, orders, receipts, transporters, trucks, drivers, loadingRecords, products, settings } =
    useProcurementData();
  const { user } = useAuth();
  const [form, setForm] = useState<LoadingFormState>(() => ({
    date: todayIso(),
    vendorId: '',
    purchaseOrderId: '',
    purchaseReceiptId: '',
    transporterId: '',
    truckId: '',
    driverId: '',
    origin: '',
    destination: '',
    sealNumber: '',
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
        date: editing.date || todayIso(),
        vendorId: editing.vendorId || '',
        purchaseOrderId: editing.purchaseOrderId || '',
        purchaseReceiptId: editing.purchaseReceiptId || '',
        transporterId: editing.transporterId || '',
        truckId: editing.truckId || '',
        driverId: editing.driverId || '',
        origin: editing.origin || '',
        destination: editing.destination || '',
        sealNumber: editing.sealNumber || '',
        notes: editing.notes || '',
        items: (editing.items || []).map(i => ({ ...i })),
      });
      return;
    }
    const rec = presetReceiptId ? receipts.find(r => r.id === presetReceiptId) : undefined;
    const orderId = rec?.purchaseOrderId || presetOrderId;
    const order = orderId ? orders.find(o => o.id === orderId) : undefined;
    setForm({
      date: todayIso(),
      vendorId: rec?.vendorId || order?.vendorId || '',
      purchaseOrderId: order?.id || '',
      purchaseReceiptId: rec?.id || '',
      transporterId: '',
      truckId: '',
      driverId: '',
      origin: '',
      destination: order?.deliveryLocation || rec?.location || '',
      sealNumber: '',
      notes: '',
      items: rec || order ? buildLoadingItemsFromOrder(order, rec) : [],
    });
  }, [open, editing?.id, presetOrderId, presetReceiptId]);

  const set = <K extends keyof LoadingFormState>(key: K, value: LoadingFormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const handleOrderChange = (orderId: string) => {
    const order = orders.find(o => o.id === orderId);
    if (!order) {
      set('purchaseOrderId', '');
      return;
    }
    setForm(prev => ({
      ...prev,
      purchaseOrderId: orderId,
      vendorId: order.vendorId,
      ...(prev.purchaseReceiptId &&
      receipts.find(r => r.id === prev.purchaseReceiptId)?.purchaseOrderId !== orderId
        ? { purchaseReceiptId: '' }
        : {}),
      destination: prev.destination || order.deliveryLocation || '',
      items: buildLoadingItemsFromOrder(order, undefined),
    }));
  };

  const handleReceiptChange = (receiptId: string) => {
    const rec = receipts.find(r => r.id === receiptId);
    if (!rec) {
      set('purchaseReceiptId', '');
      return;
    }
    const order = orders.find(o => o.id === rec.purchaseOrderId);
    setForm(prev => ({
      ...prev,
      purchaseReceiptId: receiptId,
      vendorId: rec.vendorId,
      purchaseOrderId: rec.purchaseOrderId || prev.purchaseOrderId,
      destination: prev.destination || rec.location || '',
      items: buildLoadingItemsFromOrder(order, rec),
    }));
  };

  const nextNumber = editing?.number || nextDocumentNumber(settings.loadingPrefix, loadingRecords.map(l => l.number));

  const save = async () => {
    if (!form.date) {
      setError('Loading date is required.');
      return;
    }
    const items = form.items
      .filter(i => i.productName.trim() || num(i.quantity) > 0)
      .map(i => ({
        ...i,
        productName: i.productName.trim(),
        unit: i.unit || 'Units',
        quantity: num(i.quantity),
        description: (i.description || '').trim(),
      }));
    if (items.length === 0) {
      setError('Add at least one loaded item.');
      return;
    }
    if (items.some(i => !i.productName)) {
      setError('Every loaded item needs a product name.');
      return;
    }
    if (items.some(i => num(i.quantity) <= 0)) {
      setError('Loaded quantities must be greater than zero.');
      return;
    }
    if (form.truckId && !form.transporterId) {
      // allowed: own fleet
    }
    setSaving(true);
    setError('');
    try {
      const by = user?.email || 'system';
      const base = {
        date: form.date,
        vendorId: form.vendorId || '',
        purchaseOrderId: form.purchaseOrderId || '',
        purchaseReceiptId: form.purchaseReceiptId || '',
        transporterId: form.transporterId || '',
        truckId: form.truckId || '',
        driverId: form.driverId || '',
        origin: form.origin.trim(),
        destination: form.destination.trim(),
        sealNumber: form.sealNumber.trim(),
        notes: form.notes.trim(),
        items,
      };
      if (editing?.id) {
        await updateProcRecord(PROC_COLLECTIONS.loading, editing.id, {
          ...base,
          history: [...(editing.history || []), historyEntry('Updated', by, 'Loading record revised')],
        });
        onSaved('Loading record updated.');
      } else {
        await createProcRecord(PROC_COLLECTIONS.loading, {
          ...base,
          number: nextNumber,
          status: 'Draft',
          history: [historyEntry('Created', by, 'Loading record created as Draft')],
          createdBy: by,
        });
        onSaved('Loading record created as Draft.');
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save loading record.');
    } finally {
      setSaving(false);
    }
  };

  const availableTrucks = form.transporterId
    ? trucks.filter(t => !t.transporterId || t.transporterId === form.transporterId)
    : trucks;
  const availableDrivers = form.transporterId
    ? drivers.filter(d => !d.transporterId || d.transporterId === form.transporterId)
    : drivers;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit Loading Record — ${editing.number}` : 'New Loading Record'}
      subtitle={`Loading & Dispatch · ${nextNumber}`}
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
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Dispatch Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Loading Date" required>
              <TextInput type="date" value={form.date} onChange={e => set('date', e.target.value)} />
            </Field>
            <Field label="Purchase Order" hint="Optional — pull items to load">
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
            <Field label="Goods Receipt" hint="Optional — pull received items">
              <SelectInput value={form.purchaseReceiptId} onChange={e => handleReceiptChange(e.target.value)}>
                <option value="">No linked receipt</option>
                {receipts
                  .filter(
                    r =>
                      (!form.vendorId || r.vendorId === form.vendorId) &&
                      (!form.purchaseOrderId || r.purchaseOrderId === form.purchaseOrderId)
                  )
                  .map(r => (
                    <option key={r.id} value={r.id}>
                      {r.number} ({r.status})
                    </option>
                  ))}
              </SelectInput>
            </Field>
            <Field label="Vendor">
              <SelectInput value={form.vendorId} onChange={e => set('vendorId', e.target.value)}>
                <option value="">No vendor</option>
                {vendors.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Transporter">
              <SelectInput value={form.transporterId} onChange={e => set('transporterId', e.target.value)}>
                <option value="">Own fleet / not assigned</option>
                {transporters.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Truck">
              <SelectInput value={form.truckId} onChange={e => set('truckId', e.target.value)}>
                <option value="">Select truck…</option>
                {availableTrucks.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.registration}
                    {t.truckType ? ` — ${t.truckType}` : ''}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Driver">
              <SelectInput value={form.driverId} onChange={e => set('driverId', e.target.value)}>
                <option value="">Select driver…</option>
                {availableDrivers.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Origin">
              <TextInput value={form.origin} onChange={e => set('origin', e.target.value)} placeholder="Loading point" />
            </Field>
            <Field label="Destination">
              <TextInput value={form.destination} onChange={e => set('destination', e.target.value)} placeholder="Delivery point" />
            </Field>
            <Field label="Seal Number">
              <TextInput value={form.sealNumber} onChange={e => set('sealNumber', e.target.value)} />
            </Field>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider proc-muted mb-3">Loaded Items</h3>
          <ItemsEditor
            items={form.items}
            onChange={items => set('items', items)}
            products={products}
            units={settings.units}
            showPrice={false}
            qtyLabel="Loaded Qty"
          />
        </div>

        <Field label="Notes">
          <TextArea value={form.notes} onChange={e => set('notes', e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

export function LoadingListPage({
  navigate,
  params,
}: {
  navigate: ProcNavigate;
  params?: Record<string, any>;
}) {
  const { vendors, orders, receipts, transporters, trucks, drivers, loadingRecords, settings } =
    useProcurementData();
  const [formOpen, setFormOpen] = useState(params?.action === 'new');
  const [editing, setEditing] = useState<ProcLoadingRecord | null>(null);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [transporterFilter, setTransporterFilter] = useState('all');

  const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || '—';
  const orderNumber = (id?: string) => orders.find(o => o.id === id)?.number || '—';
  const transporterName = (id?: string) => transporters.find(t => t.id === id)?.name || '—';
  const truckReg = (id?: string) => trucks.find(t => t.id === id)?.registration || '—';
  const driverName = (id?: string) => drivers.find(d => d.id === id)?.name || '—';

  const rows = useMemo(
    () =>
      loadingRecords
        .filter(l => statusFilter === 'all' || l.status === statusFilter)
        .filter(l => transporterFilter === 'all' || l.transporterId === transporterFilter)
        .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0)),
    [loadingRecords, statusFilter, transporterFilter]
  );

  const exportCsv = () => {
    downloadCsv(
      'loading-dispatch.csv',
      rows.map(l => ({
        Number: l.number,
        Date: l.date,
        Vendor: vendorName(l.vendorId),
        'Purchase Order': orderNumber(l.purchaseOrderId),
        Transporter: transporterName(l.transporterId),
        Truck: truckReg(l.truckId),
        Driver: driverName(l.driverId),
        Origin: l.origin || '',
        Destination: l.destination || '',
        Status: l.status,
        Items: (l.items || []).map(i => `${i.productName} (${i.quantity} ${i.unit})`).join('; '),
      }))
    );
  };

  return (
    <div>
      <PageHeader
        icon={Package}
        title="Loading and Dispatch"
        subtitle="Plan loadings, assign transporters, trucks and drivers, and track dispatch through delivery"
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
              New Loading Record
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
          Total records: <strong className="proc-text">{loadingRecords.length}</strong>
        </span>
        <span className="proc-muted">
          In progress: <strong className="proc-text">{loadingRecords.filter(l => ['Loading', 'Dispatched'].includes(l.status)).length}</strong>
        </span>
        <span className="proc-muted">
          Delivered: <strong className="proc-text">{loadingRecords.filter(l => l.status === 'Delivered').length}</strong>
        </span>
        <span className="proc-muted">
          Prefix: <strong className="proc-text">{settings.loadingPrefix}</strong>
        </span>
      </div>

      <SectionCard padded>
        <DataTable
          rows={rows}
          rowKey={l => l.id || l.number}
          searchPlaceholder="Search loading records by number, PO, destination or truck…"
          searchText={l =>
            `${l.number} ${orderNumber(l.purchaseOrderId)} ${vendorName(l.vendorId)} ${transporterName(l.transporterId)} ${truckReg(l.truckId)} ${driverName(l.driverId)} ${l.origin || ''} ${l.destination || ''} ${l.sealNumber || ''} ${l.status}`
          }
          onRowClick={l => navigate('loadingDetail', { id: l.id })}
          initialSortKey="date"
          initialSortDir="desc"
          emptyTitle="No loading records found"
          emptyMessage="Create a loading record to plan dispatch and assign transport."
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
              New Loading Record
            </button>
          }
          filters={
            <>
              <SelectInput className="!w-auto" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="all">All statuses</option>
                {['Draft', 'Loading', 'Dispatched', 'Delivered', 'Cancelled'].map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </SelectInput>
              <SelectInput className="!w-auto" value={transporterFilter} onChange={e => setTransporterFilter(e.target.value)}>
                <option value="all">All transporters</option>
                {transporters.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </SelectInput>
            </>
          }
          columns={[
            { key: 'number', header: 'Record No.', render: l => <span className="font-bold">{l.number}</span>, sortValue: l => l.number },
            { key: 'date', header: 'Date', render: l => formatProcDate(l.date), sortValue: l => l.date || '' },
            {
              key: 'route',
              header: 'Route / PO',
              render: l => (
                <div>
                  <p className="text-xs font-semibold proc-text">
                    {l.origin || '—'} → {l.destination || '—'}
                  </p>
                  <p className="text-[11px] proc-muted">
                    {orderNumber(l.purchaseOrderId) !== '—' ? orderNumber(l.purchaseOrderId) : vendorName(l.vendorId)}
                  </p>
                </div>
              ),
              sortValue: l => l.destination || '',
            },
            {
              key: 'transport',
              header: 'Transport',
              render: l => (
                <div>
                  <p className="text-xs">{truckReg(l.truckId)}</p>
                  <p className="text-[11px] proc-muted">
                    {transporterName(l.transporterId)}
                    {driverName(l.driverId) !== '—' ? ` · ${driverName(l.driverId)}` : ''}
                  </p>
                </div>
              ),
              sortValue: l => truckReg(l.truckId),
            },
            {
              key: 'items',
              header: 'Loaded Items',
              render: l => (
                <div className="text-xs">
                  {(l.items || []).slice(0, 2).map(i => (
                    <p key={i.id} className="truncate max-w-[200px]">
                      {i.productName}: {num(i.quantity)} {i.unit}
                    </p>
                  ))}
                  {(l.items || []).length > 2 && (
                    <p className="text-[11px] proc-muted">+{(l.items || []).length - 2} more</p>
                  )}
                  {(l.items || []).length === 0 && <span className="proc-muted">—</span>}
                </div>
              ),
              sortValue: l => l.items?.length || 0,
            },
            { key: 'status', header: 'Status', render: l => <StatusBadge status={l.status} />, sortValue: l => l.status },
            {
              key: 'actions',
              header: '',
              align: 'right',
              sortable: false,
              render: l => (
                <div className="flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
                  {l.status === 'Draft' && (
                    <button
                      type="button"
                      className="p-1.5 rounded-lg proc-muted hover:text-[var(--proc-accent)]"
                      title="Edit draft"
                      onClick={() => {
                        setEditing(l);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="proc-btn proc-btn-ghost !px-2 !py-1 !text-[11px]"
                    onClick={() => navigate('loadingDetail', { id: l.id })}
                  >
                    Open
                  </button>
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <LoadingFormModal
        open={formOpen}
        editing={editing}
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

export function LoadingDetailPage({
  loadingId,
  navigate,
}: {
  loadingId?: string;
  navigate: ProcNavigate;
}) {
  const { vendors, orders, receipts, invoices, transporters, trucks, drivers, loadingRecords, loading, refreshAll } =
    useProcurementData();
  const { user } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [confirm, setConfirm] = useState<{
    title: string;
    message: React.ReactNode;
    confirmLabel: string;
    tone?: 'primary' | 'danger';
    action: () => Promise<void>;
  } | null>(null);

  const record = loadingRecords.find(l => l.id === loadingId);
  const vendor = vendors.find(v => v.id === record?.vendorId);
  const order = orders.find(o => o.id === record?.purchaseOrderId);
  const receipt = receipts.find(r => r.id === record?.purchaseReceiptId);
  const invoice = invoices.find(i => i.id === record?.purchaseInvoiceId || (!!order && i.purchaseOrderId === order.id));
  const transporter = transporters.find(t => t.id === record?.transporterId);
  const truck = trucks.find(t => t.id === record?.truckId);
  const driver = drivers.find(d => d.id === record?.driverId);

  if (!record) {
    return (
      <div>
        <BackButton onClick={() => navigate('loading')} label="Back to Loading & Dispatch" />
        <div className="proc-panel p-8 mt-4 text-center text-sm proc-muted">
          {loading ? 'Loading record…' : 'Loading record not found.'}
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

  const transition = async (action: string, patch: Partial<ProcLoadingRecord>, note?: string, success?: string) => {
    if (!record.id) return;
    await updateProcRecord(PROC_COLLECTIONS.loading, record.id, {
      ...patch,
      history: [...(record.history || []), historyEntry(action, actor, note)],
    });
    await refreshAll();
    setNotice({ tone: 'emerald', text: success || `${action} completed.` });
  };

  return (
    <div className="space-y-4">
      <BackButton onClick={() => navigate('loading')} label="Back to Loading & Dispatch" />

      {notice && <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>}

      <PageHeader
        icon={Package}
        title={record.number}
        subtitle={`Loading & Dispatch · ${formatProcDate(record.date)}${
          record.destination ? ` · ${record.origin || 'Origin'} → ${record.destination}` : ''
        }`}
        actions={
          <>
            <StatusBadge status={record.status} />
            {record.status === 'Draft' && (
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
                      'Delete Draft Loading Record',
                      `Delete draft loading record ${record.number}?`,
                      'Delete Record',
                      async () => {
                        if (!record.id) return;
                        await deleteProcRecord(PROC_COLLECTIONS.loading, record.id);
                        navigate('loading');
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
                      'Start Loading',
                      `Move ${record.number} to Loading status?`,
                      'Start Loading',
                      () => transition('Loading', { status: 'Loading' }, 'Loading commenced')
                    )
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Start Loading
                </button>
              </>
            )}
            {record.status === 'Loading' && (
              <button
                type="button"
                className="proc-btn proc-btn-primary"
                disabled={busy}
                onClick={() =>
                  askConfirm(
                    'Mark Dispatched',
                    `Confirm ${truck?.registration || 'the truck'} has been dispatched?`,
                    'Mark Dispatched',
                    () =>
                      transition(
                        'Dispatched',
                        { status: 'Dispatched', dispatchDate: record.dispatchDate || todayIso() },
                        'Goods dispatched',
                        'Dispatch recorded.'
                      )
                  )
                }
              >
                <Truck className="w-4 h-4" />
                Mark Dispatched
              </button>
            )}
            {record.status === 'Dispatched' && (
              <>
                {(record.vendorId || record.purchaseOrderId) && (
                  <button
                    type="button"
                    className="proc-btn proc-btn-soft"
                    onClick={() =>
                      navigate('purchaseInvoices', {
                        action: 'new',
                        vendorId: record.vendorId,
                        orderId: record.purchaseOrderId,
                      })
                    }
                  >
                    <Receipt className="w-4 h-4" />
                    Create Invoice
                  </button>
                )}
                <button
                  type="button"
                  className="proc-btn proc-btn-primary"
                  disabled={busy}
                  onClick={() =>
                    askConfirm(
                      'Mark Delivered',
                      `Confirm delivery of ${record.number} to ${record.destination || 'the destination'}?`,
                      'Mark Delivered',
                      () =>
                        transition(
                          'Delivered',
                          { status: 'Delivered', deliveryDate: record.deliveryDate || todayIso() },
                          'Goods delivered',
                          'Delivery recorded.'
                        )
                    )
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Mark Delivered
                </button>
              </>
            )}
            {['Draft', 'Loading', 'Dispatched'].includes(record.status) && (
              <button
                type="button"
                className="proc-btn proc-btn-ghost !text-rose-500"
                disabled={busy}
                onClick={() =>
                  askConfirm(
                    'Cancel Loading Record',
                    `Cancel ${record.number}?`,
                    'Cancel Record',
                    () => transition('Cancelled', { status: 'Cancelled' }, 'Loading record cancelled'),
                    'danger'
                  )
                }
              >
                <XCircle className="w-4 h-4" />
                Cancel
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard title="Dispatch Information" icon={MapPin}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            <InfoRow label="Loading Date">{formatProcDate(record.date)}</InfoRow>
            <InfoRow label="Seal Number">{record.sealNumber || '—'}</InfoRow>
            <InfoRow label="Vendor">
              {vendor ? (
                <button
                  type="button"
                  className="proc-accent font-semibold hover:underline"
                  onClick={() => navigate('vendorDetail', { id: vendor.id })}
                >
                  {vendor.name}
                </button>
              ) : (
                '—'
              )}
            </InfoRow>
            <InfoRow label="Purchase Order">
              {order ? (
                <button
                  type="button"
                  className="proc-accent font-semibold hover:underline"
                  onClick={() => navigate('purchaseOrderDetail', { id: order.id })}
                >
                  {order.number}
                </button>
              ) : (
                '—'
              )}
            </InfoRow>
            <InfoRow label="Goods Receipt">
              {receipt ? (
                <button
                  type="button"
                  className="proc-accent font-semibold hover:underline"
                  onClick={() => navigate('purchaseReceiptDetail', { id: receipt.id })}
                >
                  {receipt.number}
                </button>
              ) : (
                '—'
              )}
            </InfoRow>
            <InfoRow label="Supplier Invoice">
              {invoice ? (
                <button
                  type="button"
                  className="proc-accent font-semibold hover:underline"
                  onClick={() => navigate('purchaseInvoiceDetail', { id: invoice.id })}
                >
                  {invoice.number}
                </button>
              ) : (
                '—'
              )}
            </InfoRow>
            <InfoRow label="Transporter">{transporter?.name || '—'}</InfoRow>
            <InfoRow label="Truck">{truck?.registration || '—'}</InfoRow>
            <InfoRow label="Driver">{driver?.name || '—'}</InfoRow>
            <InfoRow label="Origin">{record.origin || '—'}</InfoRow>
            <InfoRow label="Destination">{record.destination || '—'}</InfoRow>
            <InfoRow label="Dispatch Date">{formatProcDate(record.dispatchDate)}</InfoRow>
            <InfoRow label="Delivery Date">{formatProcDate(record.deliveryDate)}</InfoRow>
            <InfoRow label="Created By">{record.createdBy || '—'}</InfoRow>
          </div>
          {record.notes && (
            <div className="mt-3 pt-3 border-t proc-divider text-xs proc-muted whitespace-pre-wrap">{record.notes}</div>
          )}
        </SectionCard>

        <SectionCard title="Loaded Items" icon={Package} className="xl:col-span-2" padded>
          <div className="proc-table-wrap">
            <table className="proc-table min-w-[520px]">
              <thead>
                <tr>
                  <th className="proc-th">Item</th>
                  <th className="proc-th text-right">Loaded Qty</th>
                  <th className="proc-th">Unit</th>
                </tr>
              </thead>
              <tbody>
                {(record.items || []).map(item => (
                  <tr key={item.id} className="proc-tr">
                    <td className="proc-td">
                      <p className="font-semibold proc-text">{item.productName || '—'}</p>
                      {item.description && <p className="text-[11px] proc-muted">{item.description}</p>}
                    </td>
                    <td className="proc-td text-right tabular-nums font-bold">{num(item.quantity)}</td>
                    <td className="proc-td">{item.unit || 'Units'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>

      <SectionCard title="Transaction History" icon={CheckCircle2}>
        <HistoryTimeline entries={record.history || []} />
      </SectionCard>

      <LoadingFormModal
        open={formOpen}
        editing={record}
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
