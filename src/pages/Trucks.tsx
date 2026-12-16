import React, { useEffect, useMemo, useState } from 'react';
import { useTrucks, createTruck, updateTruck, deleteTruck } from '../lib/db';
import {
  createProcRecord,
  updateProcRecord,
  useProcDrivers,
  useProcTransporters,
  useProcTrucks,
} from '../lib/procurementDb';
import { PROC_COLLECTIONS } from '../lib/procurementLogic';
import { useAuth } from '../lib/auth';
import {
  Truck as TruckIcon,
  Search,
  Plus,
  Trash2,
  Pencil,
  AlertTriangle,
  X,
  CheckCircle2,
  LineChart,
  Building2,
  Users,
  UserPlus,
  Phone,
  Mail,
} from 'lucide-react';
import { ProcDriver, ProcTransporter, Truck as TruckType } from '../types';
import { format } from 'date-fns';
import {
  findDriver,
  findTransporter,
  matchProcTruck,
  normalizeTruckReg,
  resolveTruckAssignment,
} from '../lib/truckLifecycle';

interface TrucksProps {
  onNavigateToTruck: (reg: string) => void;
}

interface NoticeState {
  tone: 'emerald' | 'rose';
  text: string;
}

function nextTransporterCode(transporters: ProcTransporter[]): string {
  let max = 0;
  for (const t of transporters) {
    const match = /^TRP-(\d+)$/i.exec(t.code || '');
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `TRP-${String(max + 1).padStart(3, '0')}`;
}

function driverLicence(driver?: ProcDriver): string {
  return driver?.licenseNumber || '';
}

export default function Trucks({ onNavigateToTruck }: TrucksProps) {
  const { user } = useAuth();
  const { trucks, loading } = useTrucks();
  const { transporters, loading: loadingTransporters, refresh: refreshTransporters } = useProcTransporters();
  const { drivers, loading: loadingDrivers, refresh: refreshDrivers } = useProcDrivers();
  const { trucks: procTrucks, loading: loadingProcTrucks, refresh: refreshProcTrucks } = useProcTrucks();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [notice, setNotice] = useState<NoticeState | null>(null);

  // Seed default trucks if database is empty on load
  useEffect(() => {
    if (loading) return;
    if (trucks.length === 0) {
      const defaultTrucks = [
        { registration: 'KDE 179Y', status: 'active' },
        { registration: 'KDL 019S', status: 'active' },
        { registration: 'KCY 842Y', status: 'active' },
        { registration: 'KCF 119R', status: 'active' },
        { registration: 'KDW 028Y', status: 'active' },
      ];
      defaultTrucks.forEach(t => {
        createTruck(t as any).catch(console.error);
      });
    }
  }, [trucks.length, loading]);

  // Modals state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTruck, setEditingTruck] = useState<TruckType | null>(null);
  const [deletingTruck, setDeletingTruck] = useState<TruckType | null>(null);

  // Truck form fields
  const [registration, setRegistration] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [transporterId, setTransporterId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [driverLicenceValue, setDriverLicenceValue] = useState('');
  const [insuranceExpiry, setInsuranceExpiry] = useState('');
  const [nextServiceDate, setNextServiceDate] = useState('');
  const [odometer, setOdometer] = useState('');
  const [capacityLitres, setCapacityLitres] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Transporter modal state
  const [isTransporterOpen, setIsTransporterOpen] = useState(false);
  const [editingTransporter, setEditingTransporter] = useState<ProcTransporter | null>(null);
  const [transporterForm, setTransporterForm] = useState({
    code: '',
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    status: 'Active' as 'Active' | 'Inactive',
    notes: '',
  });
  const [transporterError, setTransporterError] = useState<string | null>(null);
  const [transporterSaving, setTransporterSaving] = useState(false);

  // Driver modal state
  const [isDriverOpen, setIsDriverOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<ProcDriver | null>(null);
  const [driverForm, setDriverForm] = useState({
    name: '',
    phone: '',
    licenseNumber: '',
    licenseExpiry: '',
    transporterId: '',
    status: 'Active' as 'Active' | 'Inactive',
    notes: '',
  });
  const [driverError, setDriverError] = useState<string | null>(null);
  const [driverSaving, setDriverSaving] = useState(false);

  // Opens truck form for adding
  const handleAddClick = (prefillTransporterId = '') => {
    setEditingTruck(null);
    setRegistration('');
    setStatus('active');
    setTransporterId(prefillTransporterId);
    setDriverId('');
    setDriverName('');
    setDriverPhone('');
    setDriverLicenceValue('');
    setInsuranceExpiry('');
    setNextServiceDate('');
    setOdometer('');
    setCapacityLitres('');
    setNotes('');
    setFormError(null);
    setIsFormOpen(true);
  };

  // Opens truck form for editing
  const handleEditClick = (truck: TruckType) => {
    const assignment = resolveTruckAssignment(truck, procTrucks);
    const assignedDriver = findDriver(assignment.driverId, drivers);
    const assignedTransporter = findTransporter(assignment.transporterId, transporters);
    setEditingTruck(truck);
    setRegistration(truck.registration || '');
    setStatus(truck.status || 'active');
    setTransporterId(assignedTransporter?.id || '');
    setDriverId(assignedDriver?.id || '');
    setDriverName(assignedDriver?.name || truck.driverName || '');
    setDriverPhone(assignedDriver?.phone || truck.driverPhone || '');
    setDriverLicenceValue(driverLicence(assignedDriver) || truck.driverLicence || '');
    setInsuranceExpiry(truck.insuranceExpiry ? format(new Date(truck.insuranceExpiry), 'yyyy-MM-dd') : '');
    setNextServiceDate(truck.nextServiceDate ? format(new Date(truck.nextServiceDate), 'yyyy-MM-dd') : '');
    setOdometer(truck.odometer != null ? String(truck.odometer) : '');
    setCapacityLitres(truck.capacityLitres != null ? String(truck.capacityLitres) : '');
    setNotes(truck.notes || '');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openTransporterForm = (transporter: ProcTransporter | null) => {
    setEditingTransporter(transporter);
    setTransporterError(null);
    setTransporterForm(
      transporter
        ? {
            code: transporter.code || '',
            name: transporter.name || '',
            contactPerson: transporter.contactPerson || '',
            phone: transporter.phone || '',
            email: transporter.email || '',
            status: transporter.status || 'Active',
            notes: transporter.notes || '',
          }
        : { code: '', name: '', contactPerson: '', phone: '', email: '', status: 'Active', notes: '' }
    );
    setIsTransporterOpen(true);
  };

  const saveTransporter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transporterForm.name.trim()) {
      setTransporterError('Transporter name is required.');
      return;
    }
    setTransporterSaving(true);
    setTransporterError(null);
    try {
      const payload = {
        code:
          transporterForm.code.trim() ||
          editingTransporter?.code ||
          nextTransporterCode(transporters),
        name: transporterForm.name.trim(),
        contactPerson: transporterForm.contactPerson.trim(),
        phone: transporterForm.phone.trim(),
        email: transporterForm.email.trim(),
        status: transporterForm.status,
        notes: transporterForm.notes.trim(),
        createdBy: user?.email || 'system',
      };
      if (editingTransporter?.id) {
        await updateProcRecord(PROC_COLLECTIONS.transporters, editingTransporter.id, payload);
      } else {
        await createProcRecord(PROC_COLLECTIONS.transporters, payload);
      }
      refreshTransporters();
      setNotice({ tone: 'emerald', text: editingTransporter ? 'Transporter updated.' : 'Transporter added.' });
      setIsTransporterOpen(false);
      setEditingTransporter(null);
    } catch (err: any) {
      console.error(err);
      setTransporterError(err?.message || 'Failed to save transporter.');
    } finally {
      setTransporterSaving(false);
    }
  };

  const openDriverForm = (driver: ProcDriver | null, prefillTransporterId = '') => {
    setEditingDriver(driver);
    setDriverError(null);
    setDriverForm(
      driver
        ? {
            name: driver.name || '',
            phone: driver.phone || '',
            licenseNumber: driver.licenseNumber || '',
            licenseExpiry: driver.licenseExpiry || '',
            transporterId: driver.transporterId || '',
            status: driver.status || 'Active',
            notes: driver.notes || '',
          }
        : {
            name: '',
            phone: '',
            licenseNumber: '',
            licenseExpiry: '',
            transporterId: prefillTransporterId,
            status: 'Active',
            notes: '',
          }
    );
    setIsDriverOpen(true);
  };

  const saveDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driverForm.name.trim()) {
      setDriverError('Driver name is required.');
      return;
    }
    if (!driverForm.transporterId) {
      setDriverError('Assign this driver to a transporter.');
      return;
    }
    setDriverSaving(true);
    setDriverError(null);
    try {
      const payload = {
        name: driverForm.name.trim(),
        phone: driverForm.phone.trim(),
        licenseNumber: driverForm.licenseNumber.trim(),
        licenseExpiry: driverForm.licenseExpiry,
        transporterId: driverForm.transporterId,
        status: driverForm.status,
        notes: driverForm.notes.trim(),
        createdBy: user?.email || 'system',
      };
      if (editingDriver?.id) {
        await updateProcRecord(PROC_COLLECTIONS.drivers, editingDriver.id, payload);
      } else {
        await createProcRecord(PROC_COLLECTIONS.drivers, payload);
      }
      refreshDrivers();
      setNotice({ tone: 'emerald', text: editingDriver ? 'Driver updated.' : 'Driver added.' });
      setIsDriverOpen(false);
      setEditingDriver(null);
    } catch (err: any) {
      console.error(err);
      setDriverError(err?.message || 'Failed to save driver.');
    } finally {
      setDriverSaving(false);
    }
  };

  // Handles submitting add/edit truck, keeping the procurement truck record in sync
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registration.trim()) {
      setFormError('Truck Registration Number is required.');
      return;
    }
    if (loadingProcTrucks) {
      setFormError('Still loading linked procurement data. Please try again in a moment.');
      return;
    }

    const cleanReg = registration.trim().toUpperCase();
    const isDuplicate = trucks.some(
      t =>
        t.registration.toUpperCase().replace(/\s+/g, '') === cleanReg.replace(/\s+/g, '') &&
        (!editingTruck || t.id !== editingTruck.id)
    );
    if (isDuplicate) {
      setFormError(`Truck with registration "${cleanReg}" already exists.`);
      return;
    }

    setIsSubmitting(true);
    setFormError(null);

    try {
      const selectedDriver = driverId ? findDriver(driverId, drivers) : undefined;
      const finalDriverName = selectedDriver?.name || driverName.trim();
      const finalDriverPhone = selectedDriver?.phone || driverPhone.trim();
      const finalDriverLicence = driverLicence(selectedDriver) || driverLicenceValue.trim();

      // Sync the procurement truck record first so loading records can find this truck.
      const matchedProc = editingTruck
        ? matchProcTruck(editingTruck, procTrucks)
        : procTrucks.find(pt => normalizeTruckReg(pt.registration) === normalizeTruckReg(cleanReg));
      const procPayload = {
        registration: cleanReg,
        transporterId: transporterId || '',
        driverId: driverId || '',
        capacityLitres: capacityLitres !== '' ? Number(capacityLitres) : 0,
        status:
          status === 'inactive'
            ? 'Inactive'
            : matchedProc?.status === 'Maintenance'
              ? 'Maintenance'
              : 'Active',
        createdBy: user?.email || 'system',
      };
      let procTruckId: string | undefined = matchedProc?.id;
      if (matchedProc?.id) {
        await updateProcRecord(PROC_COLLECTIONS.trucks, matchedProc.id, procPayload);
      } else {
        const createdProc = await createProcRecord(PROC_COLLECTIONS.trucks, procPayload);
        procTruckId = createdProc?.id;
      }

      const payload: Partial<TruckType> = {
        registration: cleanReg,
        status,
        transporterId: transporterId || '',
        driverId: driverId || '',
        procTruckId,
        driverName: finalDriverName,
        driverPhone: finalDriverPhone,
        driverLicence: finalDriverLicence,
        insuranceExpiry: insuranceExpiry ? new Date(insuranceExpiry).getTime() : undefined,
        nextServiceDate: nextServiceDate ? new Date(nextServiceDate).getTime() : undefined,
        odometer: odometer !== '' ? Number(odometer) : undefined,
        capacityLitres: capacityLitres !== '' ? Number(capacityLitres) : undefined,
        notes: notes.trim(),
      };

      if (editingTruck) {
        await updateTruck(editingTruck.id!, payload);
      } else {
        await createTruck(payload as Omit<TruckType, 'id' | 'createdAt'>);
      }
      refreshProcTrucks();
      setNotice({
        tone: 'emerald',
        text: editingTruck ? `Truck ${cleanReg} updated.` : `Truck ${cleanReg} added.`,
      });
      setIsFormOpen(false);
    } catch (err: any) {
      console.error(err);
      setFormError(err.message || 'An error occurred while saving the truck.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handles delete
  const handleDeleteConfirm = async () => {
    if (!deletingTruck) return;
    setIsDeleting(true);
    try {
      await deleteTruck(deletingTruck.id!);
      setDeletingTruck(null);
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Failed to delete truck.');
    } finally {
      setIsDeleting(false);
    }
  };

  const totalTrucks = trucks.length;
  const activeTrucks = trucks.filter(t => t.status === 'active').length;
  const inactiveTrucks = trucks.filter(t => t.status === 'inactive').length;

  const filteredTrucks = useMemo(() => {
    const term = search.trim().toLowerCase();
    return trucks.filter(t => {
      const assignment = resolveTruckAssignment(t, procTrucks);
      const transporter = findTransporter(assignment.transporterId, transporters);
      const assignedDriver = findDriver(assignment.driverId, drivers);
      const haystack = [
        t.registration,
        assignedDriver?.name || t.driverName || '',
        assignedDriver?.phone || t.driverPhone || '',
        transporter?.name || '',
        transporter?.code || '',
        transporter?.contactPerson || '',
        transporter?.phone || '',
      ]
        .join(' ')
        .toLowerCase();
      const textMatch = !term || haystack.includes(term);
      const statusMatch = statusFilter === 'all' || t.status === statusFilter;
      return textMatch && statusMatch;
    });
  }, [trucks, procTrucks, transporters, drivers, search, statusFilter]);

  const searchTerm = search.trim().toLowerCase();

  const transporterGroups = useMemo(() => {
    return transporters.map(transporter => {
      const groupTrucks = filteredTrucks.filter(truck => {
        const assignment = resolveTruckAssignment(truck, procTrucks);
        return assignment.transporterId === transporter.id;
      });
      const groupDrivers = drivers.filter(d => d.transporterId === transporter.id);
      const transporterMatches =
        !searchTerm ||
        `${transporter.name} ${transporter.code} ${transporter.contactPerson || ''} ${transporter.phone || ''}`
          .toLowerCase()
          .includes(searchTerm);
      const visible =
        groupTrucks.length > 0 ||
        (statusFilter === 'all' && (transporterMatches || !searchTerm));
      return { transporter, groupTrucks, groupDrivers, visible };
    }).filter(g => g.visible);
  }, [transporters, drivers, filteredTrucks, procTrucks, searchTerm, statusFilter]);

  const unassignedTrucks = useMemo(
    () =>
      filteredTrucks.filter(truck => {
        const assignment = resolveTruckAssignment(truck, procTrucks);
        return !assignment.transporterId || !transporters.some(t => t.id === assignment.transporterId);
      }),
    [filteredTrucks, procTrucks, transporters]
  );

  const availableFormDrivers = useMemo(
    () =>
      drivers.filter(
        d =>
          !transporterId ||
          !d.transporterId ||
          d.transporterId === transporterId
      ),
    [drivers, transporterId]
  );

  const selectedFormDriver = driverId ? findDriver(driverId, drivers) : undefined;

  const renderTruckTable = (groupTrucks: TruckType[]) => (
    <div className="overflow-x-auto">
      <table className="modern-table">
        <thead>
          <tr className="modern-tr">
            <th className="modern-th text-left">Registration Plate</th>
            <th className="modern-th text-left">Driver</th>
            <th className="modern-th text-left">Insurance</th>
            <th className="modern-th text-left">Next Service</th>
            <th className="modern-th text-left">Status</th>
            <th className="modern-th text-left">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-blue-900/30 text-sm font-medium">
          {groupTrucks.map(truck => {
            const assignment = resolveTruckAssignment(truck, procTrucks);
            const assignedDriver = findDriver(assignment.driverId, drivers);
            const displayDriverName = assignedDriver?.name || truck.driverName || '—';
            const displayDriverPhone = assignedDriver?.phone || truck.driverPhone || '';
            return (
              <tr key={truck.id} className="hover:bg-white/5 transition-colors">
                <td className="modern-td">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onNavigateToTruck(truck.registration)}
                      className="px-3 py-1.5 bg-indigo-500/15 hover:bg-indigo-500/25 text-[#4F46E5] hover:text-indigo-300 rounded-lg font-mono text-base font-extrabold border border-indigo-500/40 shadow-sm inline-block select-all cursor-pointer hover:underline hover:scale-105 transition-all"
                      title={`View Dashboard for ${truck.registration}`}
                    >
                      {truck.registration}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateToTruck(truck.registration)}
                      className="text-[#4F46E5] hover:text-indigo-300 font-bold hover:underline cursor-pointer text-sm hidden sm:inline"
                    >
                      View Dashboard &rarr;
                    </button>
                  </div>
                </td>
                <td className="modern-td">
                  <div className="text-sm font-semibold text-theme-text">{displayDriverName}</div>
                  <div className="text-[10px] text-theme-text-muted">{displayDriverPhone}</div>
                </td>
                <td className="modern-td text-xs">
                  {truck.insuranceExpiry ? format(truck.insuranceExpiry, 'dd MMM yyyy') : '—'}
                </td>
                <td className="modern-td text-xs">
                  {truck.nextServiceDate ? format(truck.nextServiceDate, 'dd MMM yyyy') : '—'}
                </td>
                <td className="modern-td">
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-2xs font-extrabold ${
                      truck.status === 'active'
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-white/5 text-gray-400 border border-white/10'
                    }`}
                  >
                    {truck.status === 'active' ? '● ACTIVE' : 'INACTIVE'}
                  </span>
                </td>
                <td className="modern-td">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onNavigateToTruck(truck.registration)}
                      className="p-1.5 text-[#4F46E5] hover:text-indigo-300 hover:bg-indigo-500/10 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                      title="View Dashboard"
                    >
                      <LineChart className="w-4 h-4" />
                      <span className="text-xs font-semibold hidden md:inline">Dashboard</span>
                    </button>
                    <button
                      onClick={() => handleEditClick(truck)}
                      className="p-1.5 text-gray-400 hover:text-emerald-400 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                      title="Edit Truck & Assignment"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setDeletingTruck(truck)}
                      className="p-1.5 text-gray-400 hover:text-indigo-300 hover:bg-indigo-500/10 rounded-lg transition-colors cursor-pointer"
                      title="Delete Truck"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6" id="trucks-page-container">
      {notice && (
        <div
          className={`p-3 rounded-xl text-sm font-medium flex items-center justify-between gap-3 border ${
            notice.tone === 'emerald'
              ? 'bg-emerald-950/20 text-emerald-400 border-emerald-900/30'
              : 'bg-red-950/20 text-red-400 border-red-900/30'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.tone === 'emerald' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            {notice.text}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 hover:bg-white/10 rounded transition-colors cursor-pointer"
            title="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" id="trucks-overview-cards">
        <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-50 dark:bg-white/5 rounded-lg flex items-center justify-center text-blue-400">
            <TruckIcon className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block font-medium">Total Trucks</span>
            <span className="text-2xl font-bold dark:text-white">{loading ? '...' : totalTrucks}</span>
            <span className="text-[10px] text-theme-text-muted block">{inactiveTrucks} inactive</span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/30 rounded-lg flex items-center justify-center text-emerald-500">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block font-medium">Active Fleet</span>
            <span className="text-2xl font-bold text-emerald-500">{loading ? '...' : activeTrucks}</span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 bg-indigo-50 dark:bg-indigo-950/30 rounded-lg flex items-center justify-center text-indigo-400">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block font-medium">Transporters</span>
            <span className="text-2xl font-bold text-indigo-400">
              {loadingTransporters ? '...' : transporters.length}
            </span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-xl border border-theme-border shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/30 rounded-lg flex items-center justify-center text-amber-500">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block font-medium">Registered Drivers</span>
            <span className="text-2xl font-bold text-amber-500">{loadingDrivers ? '...' : drivers.length}</span>
          </div>
        </div>
      </div>

      {/* Control Tools */}
      <div
        className="flex flex-col lg:flex-row gap-3 justify-between items-stretch lg:items-center glass-panel p-4 rounded-xl border border-theme-border"
        id="trucks-controls"
      >
        <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4.5 w-4.5 text-gray-400" />
            <input
              type="text"
              placeholder="Search truck, transporter or driver..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 text-slate-200"
            />
          </div>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 min-w-[140px] text-slate-200"
          >
            <option className="bg-white dark:bg-[#09090B] dark:text-slate-200 text-gray-900" value="all">
              All Statuses
            </option>
            <option className="bg-white dark:bg-[#09090B] dark:text-slate-200 text-gray-900" value="active">
              Active Only
            </option>
            <option className="bg-white dark:bg-[#09090B] dark:text-slate-200 text-gray-900" value="inactive">
              Inactive Only
            </option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openTransporterForm(null)}
            className="flex items-center justify-center gap-2 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 hover:border-indigo-400 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer"
          >
            <Building2 className="w-4 h-4" />
            Add Transporter
          </button>
          <button
            type="button"
            onClick={() => openDriverForm(null)}
            className="flex items-center justify-center gap-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 hover:border-amber-400 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Add Driver
          </button>
          <button
            onClick={() => handleAddClick()}
            className="flex items-center justify-center gap-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:border-emerald-400 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Truck
          </button>
        </div>
      </div>

      {/* Transporters Grouped Trucks */}
      {loading ? (
        <div className="glass-panel border border-theme-border rounded-xl flex flex-col items-center justify-center py-24 text-gray-400 gap-3">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-theme-border"></div>
          <p className="text-sm font-medium">Loading trucks fleet...</p>
        </div>
      ) : (
        <div className="space-y-5" id="trucks-groups-container">
          {transporterGroups.length === 0 && unassignedTrucks.length === 0 ? (
            <div className="glass-panel border border-theme-border rounded-xl text-center py-20 text-gray-500 space-y-3 dark:text-gray-400">
              <TruckIcon className="w-12 h-12 text-gray-300 dark:text-blue-900/40 mx-auto" />
              <h3 className="text-lg font-bold">No Trucks Found</h3>
              <p className="text-xs max-w-md mx-auto text-gray-400">
                {search || statusFilter !== 'all'
                  ? 'Try adjusting your search criteria or filter options.'
                  : 'Add a transporter, then add trucks and assign drivers to them.'}
              </p>
            </div>
          ) : (
            transporterGroups.map(({ transporter, groupTrucks, groupDrivers }) => (
              <div
                key={transporter.id || transporter.code}
                className="glass-panel border border-theme-border rounded-xl overflow-hidden shadow-xs"
              >
                <div className="px-4 py-3 border-b border-theme-border bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-indigo-500/15 text-indigo-400 border border-indigo-500/25 flex items-center justify-center shrink-0">
                      <Building2 className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-theme-text truncate">{transporter.name}</h3>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-theme-text-muted">
                          {transporter.code}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            transporter.status === 'Active'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-gray-500/15 text-gray-400'
                          }`}
                        >
                          {transporter.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-theme-text-muted mt-1">
                        {transporter.contactPerson && <span>Contact: {transporter.contactPerson}</span>}
                        {transporter.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3" /> {transporter.phone}
                          </span>
                        )}
                        {transporter.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3 h-3" /> {transporter.email}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-theme-text-muted">
                      {groupTrucks.length} {groupTrucks.length === 1 ? 'truck' : 'trucks'}
                    </span>
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-theme-text-muted">
                      {groupDrivers.length} {groupDrivers.length === 1 ? 'driver' : 'drivers'}
                    </span>
                    <button
                      type="button"
                      onClick={() => openDriverForm(null, transporter.id || '')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 cursor-pointer transition-colors"
                      title={`Add driver to ${transporter.name}`}
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Driver
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddClick(transporter.id || '')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 cursor-pointer transition-colors"
                      title={`Add truck to ${transporter.name}`}
                    >
                      <Plus className="w-3.5 h-3.5" /> Truck
                    </button>
                    <button
                      type="button"
                      onClick={() => openTransporterForm(transporter)}
                      className="p-1.5 text-gray-400 hover:text-emerald-400 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                      title="Edit Transporter"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {groupDrivers.length > 0 && (
                  <div className="px-4 py-2.5 border-b border-theme-border/70 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-theme-text-muted">
                      Drivers
                    </span>
                    {groupDrivers.map(driver => {
                      const assignedCount = trucks.filter(
                        t => resolveTruckAssignment(t, procTrucks).driverId === driver.id
                      ).length;
                      return (
                        <button
                          key={driver.id}
                          type="button"
                          onClick={() => openDriverForm(driver)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 cursor-pointer transition-colors"
                          title="Edit driver"
                        >
                          <span>{driver.name}</span>
                          {driver.phone && <span className="text-amber-400/70">· {driver.phone}</span>}
                          <span className="text-[10px] text-amber-400/80">
                            ({assignedCount} {assignedCount === 1 ? 'truck' : 'trucks'})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {groupTrucks.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-theme-text-muted">
                    No trucks assigned to this transporter yet.
                    <button
                      type="button"
                      onClick={() => handleAddClick(transporter.id || '')}
                      className="ml-2 text-emerald-400 hover:text-emerald-300 font-semibold underline cursor-pointer"
                    >
                      Add a truck
                    </button>
                  </div>
                ) : (
                  renderTruckTable(groupTrucks)
                )}
              </div>
            ))
          )}

          {unassignedTrucks.length > 0 && (
            <div className="glass-panel border border-theme-border rounded-xl overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-theme-border bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-white/5 text-gray-400 border border-white/10 flex items-center justify-center">
                    <TruckIcon className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-theme-text">Unassigned / Own Fleet</h3>
                    <p className="text-[11px] text-theme-text-muted">
                      Trucks not yet assigned to a transporter
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-theme-text-muted">
                    {unassignedTrucks.length} {unassignedTrucks.length === 1 ? 'truck' : 'trucks'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddClick('')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> Truck
                  </button>
                </div>
              </div>
              {renderTruckTable(unassignedTrucks)}
            </div>
          )}
        </div>
      )}

      {/* Truck Form Dialog Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55" id="truck-form-modal">
          <div className="glass-panel rounded-xl overflow-hidden border border-theme-border shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center px-6 py-4 border-b border-theme-border bg-white/5">
              <h3 className="font-bold text-lg text-white">
                {editingTruck ? 'Edit Truck & Assignment' : 'Register New Truck'}
              </h3>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-200 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-red-950/20 text-red-400 rounded-lg text-sm font-medium flex items-center gap-2 border border-red-900/30">
                  <AlertTriangle className="w-4.5 h-4.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Registration Number *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. KDE 179Y"
                    value={registration}
                    onChange={e => setRegistration(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 uppercase text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Fleet Status
                  </label>
                  <select
                    value={status}
                    onChange={e => setStatus(e.target.value as any)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-white"
                  >
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="active">
                      Active
                    </option>
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="inactive">
                      Inactive
                    </option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Transporter
                  </label>
                  <select
                    value={transporterId}
                    onChange={e => {
                      const nextId = e.target.value;
                      setTransporterId(nextId);
                      if (driverId) {
                        const current = findDriver(driverId, drivers);
                        if (current?.transporterId && current.transporterId !== nextId) {
                          setDriverId('');
                          setDriverName('');
                          setDriverPhone('');
                          setDriverLicenceValue('');
                        }
                      }
                    }}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="">
                      Unassigned / Own Fleet
                    </option>
                    {transporters.map(t => (
                      <option
                        key={t.id}
                        value={t.id}
                        className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900"
                      >
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Registered Driver
                  </label>
                  <select
                    value={driverId}
                    onChange={e => {
                      const nextId = e.target.value;
                      setDriverId(nextId);
                      const d = findDriver(nextId, drivers);
                      if (d) {
                        setDriverName(d.name);
                        setDriverPhone(d.phone || '');
                        setDriverLicenceValue(d.licenseNumber || '');
                      }
                    }}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="">
                      No registered driver
                    </option>
                    {availableFormDrivers.map(d => {
                      const owner = findTransporter(d.transporterId, transporters);
                      return (
                        <option
                          key={d.id}
                          value={d.id}
                          className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900"
                        >
                          {d.name}
                          {d.phone ? ` · ${d.phone}` : ''}
                          {!transporterId && owner ? ` — ${owner.name}` : ''}
                        </option>
                      );
                    })}
                  </select>
                  {transporterId && availableFormDrivers.length === 0 && (
                    <p className="text-[10px] text-amber-400/80">
                      No drivers registered for this transporter yet. Use the + Driver button on the transporter card.
                    </p>
                  )}
                </div>
              </div>

              {selectedFormDriver ? (
                <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.04] px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                  <span className="font-bold text-amber-300">{selectedFormDriver.name}</span>
                  {selectedFormDriver.phone && <span className="text-theme-text-muted">Phone: {selectedFormDriver.phone}</span>}
                  {selectedFormDriver.licenseNumber && (
                    <span className="text-theme-text-muted">Licence: {selectedFormDriver.licenseNumber}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => openDriverForm(selectedFormDriver)}
                    className="ml-auto text-amber-400 hover:text-amber-300 font-semibold underline cursor-pointer"
                  >
                    Edit driver details
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-theme-border/70 bg-white/[0.02] p-3">
                  <div className="space-y-1 sm:col-span-3">
                    <p className="text-[10px] text-theme-text-muted">
                      No registered driver selected — these legacy driver details are stored directly on the truck.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                      Driver Name
                    </label>
                    <input
                      type="text"
                      value={driverName}
                      onChange={e => setDriverName(e.target.value)}
                      className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      placeholder="Driver"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                      Driver Phone
                    </label>
                    <input
                      type="text"
                      value={driverPhone}
                      onChange={e => setDriverPhone(e.target.value)}
                      className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      placeholder="07xx xxx xxx"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                      Driver Licence
                    </label>
                    <input
                      type="text"
                      value={driverLicenceValue}
                      onChange={e => setDriverLicenceValue(e.target.value)}
                      className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      placeholder="Licence no."
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Odometer (KM)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={odometer}
                    onChange={e => setOdometer(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="0"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Insurance Expiry
                  </label>
                  <input
                    type="date"
                    value={insuranceExpiry}
                    onChange={e => setInsuranceExpiry(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Next Service
                  </label>
                  <input
                    type="date"
                    value={nextServiceDate}
                    onChange={e => setNextServiceDate(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Capacity (L)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={capacityLitres}
                    onChange={e => setCapacityLitres(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="0"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Notes
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Optional"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-theme-border">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 border border-theme-border text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30 text-sm font-semibold rounded-lg transition-colors flex items-center justify-center min-w-[80px] disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transporter Modal */}
      {isTransporterOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55" id="transporter-form-modal">
          <div className="glass-panel rounded-xl overflow-hidden border border-theme-border shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center px-6 py-4 border-b border-theme-border bg-white/5">
              <h3 className="font-bold text-lg text-white">
                {editingTransporter ? 'Edit Transporter' : 'Add Transporter'}
              </h3>
              <button
                onClick={() => setIsTransporterOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-200 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={saveTransporter} className="p-6 space-y-4">
              {transporterError && (
                <div className="p-3 bg-red-950/20 text-red-400 rounded-lg text-sm font-medium flex items-center gap-2 border border-red-900/30">
                  <AlertTriangle className="w-4.5 h-4.5 shrink-0" />
                  <span>{transporterError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Transporter Name *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={transporterForm.name}
                    onChange={e => setTransporterForm(p => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="e.g. Rift Valley Logistics"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">Code</label>
                  <input
                    type="text"
                    value={transporterForm.code}
                    onChange={e => setTransporterForm(p => ({ ...p, code: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder={editingTransporter?.code || 'Auto (TRP-001)'}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">Status</label>
                  <select
                    value={transporterForm.status}
                    onChange={e =>
                      setTransporterForm(p => ({ ...p, status: e.target.value as 'Active' | 'Inactive' }))
                    }
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="Active">
                      Active
                    </option>
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="Inactive">
                      Inactive
                    </option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    value={transporterForm.contactPerson}
                    onChange={e => setTransporterForm(p => ({ ...p, contactPerson: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="Contact name"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">Phone</label>
                  <input
                    type="text"
                    value={transporterForm.phone}
                    onChange={e => setTransporterForm(p => ({ ...p, phone: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="07xx xxx xxx"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">Email</label>
                  <input
                    type="email"
                    value={transporterForm.email}
                    onChange={e => setTransporterForm(p => ({ ...p, email: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="Optional"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">Notes</label>
                  <input
                    type="text"
                    value={transporterForm.notes}
                    onChange={e => setTransporterForm(p => ({ ...p, notes: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="Optional"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-theme-border">
                <button
                  type="button"
                  onClick={() => setIsTransporterOpen(false)}
                  className="px-4 py-2 border border-theme-border text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={transporterSaving}
                  className="px-4 py-2 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {transporterSaving ? 'Saving...' : editingTransporter ? 'Save Changes' : 'Add Transporter'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Driver Modal */}
      {isDriverOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55" id="driver-form-modal">
          <div className="glass-panel rounded-xl overflow-hidden border border-theme-border shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center px-6 py-4 border-b border-theme-border bg-white/5">
              <h3 className="font-bold text-lg text-white">{editingDriver ? 'Edit Driver' : 'Add Driver'}</h3>
              <button
                onClick={() => setIsDriverOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-200 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={saveDriver} className="p-6 space-y-4">
              {driverError && (
                <div className="p-3 bg-red-950/20 text-red-400 rounded-lg text-sm font-medium flex items-center gap-2 border border-red-900/30">
                  <AlertTriangle className="w-4.5 h-4.5 shrink-0" />
                  <span>{driverError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Driver Name *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={driverForm.name}
                    onChange={e => setDriverForm(p => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    placeholder="Full name"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Transporter *
                  </label>
                  <select
                    required
                    value={driverForm.transporterId}
                    onChange={e => setDriverForm(p => ({ ...p, transporterId: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="">
                      Select transporter
                    </option>
                    {transporters.map(t => (
                      <option
                        key={t.id}
                        value={t.id}
                        className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900"
                      >
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                  {transporters.length === 0 && (
                    <p className="text-[10px] text-amber-400/80">
                      Add a transporter first, then assign drivers to it.
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">Phone</label>
                  <input
                    type="text"
                    value={driverForm.phone}
                    onChange={e => setDriverForm(p => ({ ...p, phone: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    placeholder="07xx xxx xxx"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Licence Number
                  </label>
                  <input
                    type="text"
                    value={driverForm.licenseNumber}
                    onChange={e => setDriverForm(p => ({ ...p, licenseNumber: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    placeholder="Licence no."
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
                    Licence Expiry
                  </label>
                  <input
                    type="date"
                    value={driverForm.licenseExpiry}
                    onChange={e => setDriverForm(p => ({ ...p, licenseExpiry: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">Status</label>
                  <select
                    value={driverForm.status}
                    onChange={e =>
                      setDriverForm(p => ({ ...p, status: e.target.value as 'Active' | 'Inactive' }))
                    }
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="Active">
                      Active
                    </option>
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="Inactive">
                      Inactive
                    </option>
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">Notes</label>
                  <input
                    type="text"
                    value={driverForm.notes}
                    onChange={e => setDriverForm(p => ({ ...p, notes: e.target.value }))}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    placeholder="Optional"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-theme-border">
                <button
                  type="button"
                  onClick={() => setIsDriverOpen(false)}
                  className="px-4 py-2 border border-theme-border text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={driverSaving}
                  className="px-4 py-2 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {driverSaving ? 'Saving...' : editingDriver ? 'Save Changes' : 'Add Driver'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingTruck && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55" id="delete-truck-confirm">
          <div className="glass-panel rounded-xl overflow-hidden border border-theme-border shadow-2xl w-full max-w-sm animate-in fade-in zoom-in duration-200">
            <div className="p-6 text-center space-y-4">
              <div className="w-12 h-12 bg-red-950/50 rounded-full flex items-center justify-center text-red-500 mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h3 className="font-bold text-lg text-white">Delete Truck?</h3>
                <p className="text-xs text-gray-400 max-w-xs mx-auto">
                  Are you absolutely sure you want to delete{' '}
                  <strong className="text-yellow-400">{deletingTruck.registration}</strong>? This will remove it from
                  the fleet list. Historic fuelling and procurement records are kept.
                </p>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => setDeletingTruck(null)}
                  disabled={isDeleting}
                  className="flex-1 py-2 border border-theme-border text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteConfirm}
                  disabled={isDeleting}
                  className="flex-1 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isDeleting ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
