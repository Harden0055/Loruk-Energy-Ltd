import React, { useState, useEffect, useMemo } from 'react';
import { useStations, addStation, updateStation, deleteStation } from '../lib/operationsDb';
import {
  useCustomerStations,
  createCustomerStation,
  updateCustomerStation,
  deleteCustomerStation,
  useFleetExpenses,
  useDeliveries,
  updateFleetExpense,
  updateDelivery,
  useCustomers,
  createCustomer,
  updateCustomer
} from '../lib/db';
import {
  Search,
  Plus,
  Trash2,
  Pencil,
  MapPin,
  AlertTriangle,
  X,
  Building2,
  CheckCircle2,
  ShieldAlert,
  ExternalLink,
  BarChart3,
  Merge,
  UserPlus,
  Percent
} from 'lucide-react';
import { StationInfo, CustomerStation, Delivery } from '../types';
import { stationKey } from '../lib/stationSeed';

interface StationsProps {
  onNavigateToStation?: (id: string, name: string) => void;
  onNavigateToCustomerStation?: (id: string, name: string) => void;
  initialAction?: string;
}

/** A station as shown in the directory: the operations record and/or the
 *  customer-station record that describe the same physical station. */
interface UnifiedStation {
  key: string;
  name: string;
  code: string;
  location: string;
  status: 'active' | 'inactive';
  margin: number;
  profitable: boolean;
  customerId?: string;
  ownerName?: string;
  deliveredLitres: number;
  truckLitres: number;
  truckExpense: number;
  ops?: StationInfo;
  cust?: CustomerStation;
}

const nextSequentialCode = (prefix: string, existing: string[]): string => {
  let max = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const value of existing) {
    const match = (value || '').trim().match(re);
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
};

export default function Stations({ onNavigateToStation, onNavigateToCustomerStation, initialAction }: StationsProps) {
  const { stations, loading } = useStations();
  const { stations: customerStations, refresh: refreshCustomerStations } = useCustomerStations();
  const { customers } = useCustomers();
  const { expenses } = useFleetExpenses();
  const { deliveries } = useDeliveries();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  useEffect(() => {
    if (loading) return;
    if (stations.length === 0) {
      const defaultStations = [
        { name: 'Loruk Energy Ltd', code: 'LRK-001', location: 'Loruk', status: 'active', tradingAs: 'T/A Loruk Energy Ltd', poBox: 'P.O BOX 342' },
        { name: 'Ndalu Station', code: 'ST-001', location: 'Ndalu', status: 'active', tradingAs: 'T/A Ndalu Station', poBox: 'P.O BOX 342' },
        { name: 'Junction Station', code: 'ST-002', location: 'Junction', status: 'active', tradingAs: 'T/A Junction Station', poBox: 'P.O BOX 342' }
      ];
      defaultStations.forEach((ds) => {
        addStation(ds as any).catch(console.error);
      });
    }
  }, [stations.length, loading]);

  // ---------------- Unified list ----------------
  const unifiedStations = useMemo<UnifiedStation[]>(() => {
    const map = new Map<string, UnifiedStation>();
    const ownerName = (id?: string) => customers.find(c => c.id === id)?.name;

    for (const s of stations) {
      const key = stationKey(s.name) || s.id || s.code;
      if (!key) continue;
      map.set(key, {
        key,
        name: s.name,
        code: s.code || '',
        location: s.location || '',
        status: (s.status as 'active' | 'inactive') || 'active',
        margin: s.margin || 0,
        profitable: s.profitable !== false,
        customerId: s.customerId,
        ownerName: ownerName(s.customerId) || (s.tradingAs || '').replace(/^T\/A\s*/i, ''),
        deliveredLitres: 0,
        truckLitres: 0,
        truckExpense: 0,
        ops: s
      });
    }

    for (const cs of customerStations) {
      const key = stationKey(cs.name);
      if (!key) continue;
      const existing = map.get(key);
      if (existing) {
        existing.cust = cs;
        if (!existing.customerId) existing.customerId = cs.customerId;
        if (!existing.ownerName) existing.ownerName = ownerName(cs.customerId);
        if (!existing.margin) existing.margin = cs.profitMargin || 0;
        if (cs.profitable === false) existing.profitable = false;
        if (!existing.location) existing.location = cs.location || '';
      } else {
        map.set(key, {
          key,
          name: cs.name,
          code: '',
          location: cs.location || '',
          status: 'active',
          margin: cs.profitMargin || 0,
          profitable: cs.profitable !== false,
          customerId: cs.customerId,
          ownerName: ownerName(cs.customerId),
          deliveredLitres: 0,
          truckLitres: 0,
          truckExpense: 0,
          cust: cs
        });
      }
    }

    const rows = Array.from(map.values());

    // Attach both sides of the station ledger: customer deliveries and the
    // fleet's own fuel consumption at the same station.
    for (const row of rows) {
      for (const d of deliveries) {
        const idMatch = (row.ops?.id && d.stationId === row.ops.id) || (row.cust?.id && d.stationId === row.cust.id);
        const nameMatch = d.stationName ? stationKey(d.stationName) === row.key : false;
        const entryLitres = (d.stationEntries || [])
          .filter(e =>
            (row.ops?.id && e.stationId === row.ops.id) ||
            (row.cust?.id && e.stationId === row.cust.id) ||
            (e.stationName ? stationKey(e.stationName) === row.key : false)
          )
          .reduce((sum, e) => sum + (e.litres || 0), 0);

        if (entryLitres > 0) {
          row.deliveredLitres += entryLitres;
        } else if (idMatch || nameMatch) {
          row.deliveredLitres += d.litres || 0;
        }
      }
      for (const e of expenses) {
        if (stationKey(e.station) === row.key) {
          row.truckExpense += e.amount || 0;
          row.truckLitres += e.litres || 0;
        }
      }
    }

    return rows;
  }, [stations, customerStations, customers, deliveries, expenses]);

  const nextStationCode = () => nextSequentialCode('ST', stations.map(s => s.code).filter(Boolean) as string[]);
  const nextCustomerCode = () => nextSequentialCode('CUST', customers.map(c => c.customerId).filter(Boolean));

  // ---------------- Form state ----------------
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<UnifiedStation | null>(null);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [tradingAs, setTradingAs] = useState('');
  const [poBox, setPoBox] = useState('P.O BOX 342');
  const [margin, setMargin] = useState('0');
  const [profitable, setProfitable] = useState(true);

  const [customerId, setCustomerId] = useState('');
  const [custCode, setCustCode] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [creditLimit, setCreditLimit] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [openingType, setOpeningType] = useState<'arrears' | 'advance'>('arrears');

  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isNewCustomer = customerId === '__NEW__';

  const applyCustomerFields = (id: string) => {
    const c = customers.find(x => x.id === id);
    const balance = c?.balance ?? 0;
    setCreditLimit(c?.creditLimit != null ? String(c.creditLimit) : '');
    setOpeningBalance(String(c?.openingBalance != null ? c.openingBalance : Math.abs(balance)));
    setOpeningType(
      (c?.openingBalanceType as 'arrears' | 'advance') || (balance < 0 ? 'advance' : 'arrears')
    );
    if (c && !customerName) setCustomerName(c.name);
  };

  const handleAddClick = () => {
    setEditingRow(null);
    setName('');
    setCode(nextStationCode());
    setLocation('');
    setStatus('active');
    setTradingAs('');
    setPoBox('P.O BOX 342');
    setMargin('0');
    setProfitable(true);
    setCustomerId('');
    setCustCode('');
    setCustomerName('');
    setCreditLimit('');
    setOpeningBalance('');
    setOpeningType('arrears');
    setFormError(null);
    setIsFormOpen(true);
  };

  useEffect(() => {
    if (initialAction === 'add') handleAddClick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction]);

  const handleEditClick = (row: UnifiedStation) => {
    setEditingRow(row);
    setName(row.name || '');
    setCode(row.ops?.code || row.code || nextStationCode());
    setLocation(row.location || '');
    setStatus(row.status || 'active');
    setTradingAs(row.ops?.tradingAs || '');
    setPoBox(row.ops?.poBox || 'P.O BOX 342');
    setMargin(String(row.margin || 0));
    setProfitable(row.profitable !== false);
    setCustomerId(row.customerId || '');
    setCustCode('');
    setCustomerName(row.ownerName || '');
    setCreditLimit('');
    setOpeningBalance('');
    setOpeningType('arrears');
    if (row.customerId) applyCustomerFields(row.customerId);
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleStartNewCustomer = () => {
    setCustomerId('__NEW__');
    setCustCode(nextCustomerCode());
    setCustomerName(name.trim() || '');
    setCreditLimit('');
    setOpeningBalance('');
    setOpeningType('arrears');
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Station name is required.');
      return;
    }
    if (!code.trim()) {
      setFormError('Station code is required.');
      return;
    }

    setIsSubmitting(true);
    setFormError(null);

    try {
      let finalCustomerId = customerId === '__NEW__' ? '' : customerId;
      const marginValue = Number(margin) || 0;
      const opening = Math.abs(Number(openingBalance) || 0);

      if (isNewCustomer) {
        const created = await createCustomer({
          customerId: custCode || nextCustomerCode(),
          name: (customerName || name).trim(),
          creditLimit: Number(creditLimit) || 0,
          balance: openingType === 'advance' ? -opening : opening,
          totalPurchases: 0,
          status: 'active',
          openingBalance: opening,
          openingBalanceType: openingType,
          profitMargin: marginValue,
          updatedBy: 'system',
          actionType: 'create'
        } as any);
        finalCustomerId = (created as any)?.id || '';
      } else if (finalCustomerId) {
        await updateCustomer(finalCustomerId, {
          creditLimit: Number(creditLimit) || 0,
          openingBalance: opening,
          openingBalanceType: openingType
        });
      }

      const owner = customers.find(c => c.id === finalCustomerId);
      const effectiveOwnerName = isNewCustomer ? (customerName || name).trim() : owner?.name;
      const stationPayload: Omit<StationInfo, 'id'> = {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        location: location.trim(),
        status,
        tradingAs: effectiveOwnerName ? `T/A ${effectiveOwnerName}` : tradingAs.trim(),
        poBox: poBox.trim(),
        margin: marginValue,
        profitable,
        customerId: finalCustomerId,
        createdAt: editingRow?.ops?.createdAt || Date.now(),
        updatedAt: Date.now()
      };

      let primaryOpsId = editingRow?.ops?.id;
      if (editingRow?.ops) {
        await updateStation(editingRow.ops.id!, stationPayload);
      } else {
        await addStation(stationPayload);
      }

      // Keep the customer-station record in sync so the same physical station
      // appears once in delivery forms, fleet fueling and customer dashboards.
      if (finalCustomerId) {
        if (editingRow?.cust) {
          await updateCustomerStation(editingRow.cust.id, {
            customerId: finalCustomerId,
            name: name.trim(),
            location: location.trim(),
            profitMargin: marginValue,
            profitable
          });
        } else {
          await createCustomerStation({
            customerId: finalCustomerId,
            name: name.trim(),
            location: location.trim(),
            profitMargin: marginValue,
            profitable
          });
        }
      }

      setIsFormOpen(false);
      refreshCustomerStations();
    } catch (err: any) {
      console.error(err);
      setFormError(err.message || 'An error occurred while saving the station.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------------- Delete ----------------
  const [deletingStation, setDeletingStation] = useState<UnifiedStation | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteConfirm = async () => {
    if (!deletingStation) return;
    setIsDeleting(true);
    try {
      if (deletingStation.ops?.id) await deleteStation(deletingStation.ops.id);
      if (deletingStation.cust?.id) await deleteCustomerStation(deletingStation.cust.id);
      setDeletingStation(null);
      refreshCustomerStations();
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Failed to delete station.');
    } finally {
      setIsDeleting(false);
    }
  };

  // ---------------- Merge ----------------
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeId1, setMergeId1] = useState('');
  const [mergeId2, setMergeId2] = useState('');
  const [mergeName, setMergeName] = useState('');
  const [mergeLocation, setMergeLocation] = useState('');
  const [mergeCustomerId, setMergeCustomerId] = useState('');
  const [mergeMargin, setMergeMargin] = useState('0');
  const [mergeProfitable, setMergeProfitable] = useState(true);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [isMerging, setIsMerging] = useState(false);

  const handleMergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMergeError(null);

    const primary = unifiedStations.find(s => s.key === mergeId1);
    const secondary = unifiedStations.find(s => s.key === mergeId2);

    if (!primary || !secondary) {
      setMergeError('Please select two stations to merge.');
      return;
    }
    if (primary.key === secondary.key) {
      setMergeError('Cannot merge a station with itself.');
      return;
    }

    setIsMerging(true);
    try {
      const finalName = mergeName.trim() || primary.name;
      const finalLocation = mergeLocation.trim() || primary.location;
      const finalCustomerId = mergeCustomerId || primary.customerId || '';
      const finalMargin = Number(mergeMargin) || primary.margin || 0;
      const owner = customers.find(c => c.id === finalCustomerId);

      // 1. Update (or create) the primary operations station.
      let primaryOpsId = primary.ops?.id;
      const payload: Omit<StationInfo, 'id'> = {
        name: finalName,
        code: primary.code || nextStationCode(),
        location: finalLocation,
        status: primary.status,
        tradingAs: owner ? `T/A ${owner.name}` : primary.ops?.tradingAs || '',
        poBox: primary.ops?.poBox || 'P.O BOX 342',
        margin: finalMargin,
        profitable: mergeProfitable,
        customerId: finalCustomerId,
        createdAt: primary.ops?.createdAt || Date.now(),
        updatedAt: Date.now()
      };
      if (primary.ops?.id) {
        await updateStation(primary.ops.id, payload);
      } else {
        await addStation(payload);
      }

      // 2. Update (or create) the primary customer-station record.
      if (finalCustomerId) {
        if (primary.cust?.id) {
          await updateCustomerStation(primary.cust.id, {
            customerId: finalCustomerId,
            name: finalName,
            location: finalLocation,
            profitMargin: finalMargin,
            profitable: mergeProfitable
          });
        } else {
          await createCustomerStation({
            customerId: finalCustomerId,
            name: finalName,
            location: finalLocation,
            profitMargin: finalMargin,
            profitable: mergeProfitable
          });
        }
      }

      // 3. Re-point fleet fueling logs from the secondary name to the primary.
      const secondaryKey = secondary.key;
      for (const expense of expenses) {
        if (expense.id && stationKey(expense.station) === secondaryKey) {
          await updateFleetExpense(expense.id, { station: finalName });
        }
      }

      // 4. Re-point deliveries so historical ledgers follow the merge.
      for (const delivery of deliveries) {
        const idMatches = secondary.ops?.id && delivery.stationId === secondary.ops.id;
        const nameMatches = delivery.stationName && stationKey(delivery.stationName) === secondaryKey;
        const entryMatches = (delivery.stationEntries || []).some(
          e => (secondary.ops?.id && e.stationId === secondary.ops.id) || stationKey(e.stationName) === secondaryKey
        );

        if (idMatches || nameMatches || entryMatches) {
          const patch: Partial<Delivery> = {};
          if (nameMatches || idMatches) {
            patch.stationName = finalName;
            patch.stationId = primaryOpsId || delivery.stationId;
          }
          if (entryMatches) {
            patch.stationEntries = (delivery.stationEntries || []).map(e => {
              const match = (secondary.ops?.id && e.stationId === secondary.ops.id) || stationKey(e.stationName) === secondaryKey;
              return match
                ? { ...e, stationName: finalName, stationId: primaryOpsId || e.stationId }
                : e;
            });
          }
          await updateDelivery(delivery.id, patch);
        }
      }

      // 5. Remove the duplicate station records.
      if (secondary.ops?.id) await deleteStation(secondary.ops.id);
      if (secondary.cust?.id) await deleteCustomerStation(secondary.cust.id);

      refreshCustomerStations();
      setMergeModalOpen(false);
      setMergeId1('');
      setMergeId2('');
      setMergeName('');
      setMergeLocation('');
      setMergeCustomerId('');
      setMergeMargin('0');
      setMergeProfitable(true);
    } catch (err: any) {
      console.error(err);
      setMergeError(err.message || 'An error occurred while merging stations.');
    } finally {
      setIsMerging(false);
    }
  };

  // ---------------- Filtering ----------------
  const filteredStations = unifiedStations
    .filter(s => {
      const term = search.toLowerCase();
      const nameMatch = (s.name || '').toLowerCase().includes(term);
      const codeMatch = (s.code || '').toLowerCase().includes(term);
      const locationMatch = (s.location || '').toLowerCase().includes(term);
      const ownerMatch = (s.ownerName || '').toLowerCase().includes(term);
      const statusMatch = statusFilter === 'all' || s.status === statusFilter;
      return (nameMatch || codeMatch || locationMatch || ownerMatch) && statusMatch;
    })
    .sort((a, b) => (a.code || a.name).localeCompare(b.code || b.name));

  const totalStations = unifiedStations.length;
  const activeStations = unifiedStations.filter(s => s.status === 'active').length;
  const inactiveStations = unifiedStations.filter(s => s.status === 'inactive').length;

  const shownTotals = filteredStations.reduce(
    (acc, s) => {
      acc.delivered += s.deliveredLitres;
      acc.truckExpense += s.truckExpense;
      if (s.profitable) acc.profit += s.deliveredLitres * (s.margin || 0);
      return acc;
    },
    { delivered: 0, truckExpense: 0, profit: 0 }
  );

  const openDashboard = (row: UnifiedStation) => {
    // Every station opens the same unified dashboard: it merges customer
    // deliveries with the fleet's own consumption at that station.
    if (onNavigateToStation) {
      onNavigateToStation(row.ops?.id || row.cust?.id || '', row.name);
    } else if (row.cust?.id && onNavigateToCustomerStation) {
      onNavigateToCustomerStation(row.cust.id, row.name);
    }
  };

  return (
    <div className="space-y-6" id="stations-page-container">
      {/* Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4" id="stations-overview-cards">
        <div className="glass-panel p-5 rounded-xl border border-gray-150 border-theme-border shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-50 dark:bg-white/5 rounded-lg flex items-center justify-center text-blue-500">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block font-medium">Total Stations</span>
            <span className="text-2xl font-bold dark:text-white">{loading ? '...' : totalStations}</span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-xl border border-gray-150 border-theme-border shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-900/30 rounded-lg flex items-center justify-center text-emerald-600">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block font-medium">Active</span>
            <span className="text-2xl font-bold text-emerald-600">{loading ? '...' : activeStations}</span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-xl border border-gray-150 border-theme-border shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 bg-amber-50 dark:bg-amber-900/30 rounded-lg flex items-center justify-center text-amber-600">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block font-medium">Inactive</span>
            <span className="text-2xl font-bold text-amber-500">{loading ? '...' : inactiveStations}</span>
          </div>
        </div>
      </div>

      {/* Control Tools */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between items-stretch sm:items-center glass-panel p-4 rounded-xl border border-gray-150 border-theme-border" id="stations-controls">
        <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4.5 w-4.5 text-gray-400" />
            <input
              type="text"
              placeholder="Search station, code, location or owner..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 min-w-[140px]"
          >
            <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="all">All Statuses</option>
            <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="active">Active Only</option>
            <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="inactive">Inactive Only</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleAddClick}
            className="flex items-center justify-center gap-2 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30 hover:shadow-[0_0_15px_rgba(59,130,246,0.15)] px-4 py-2 rounded-lg text-sm font-semibold transition-colors shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Station
          </button>
          <button
            onClick={() => setMergeModalOpen(true)}
            className="flex items-center justify-center gap-2 bg-purple-500/10 hover:bg-purple-500/20 text-purple-400 border border-purple-500/30 hover:shadow-[0_0_15px_rgba(139,92,246,0.15)] px-4 py-2 rounded-lg text-sm font-semibold transition-colors shadow-xs cursor-pointer"
          >
            <Merge className="w-4 h-4" />Merge Stations
          </button>
        </div>
      </div>

      {/* Stations Table */}
      <div className="glass-panel border border-gray-150 border-theme-border rounded-xl overflow-hidden shadow-xs" id="stations-table-container">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 text-gray-400 gap-3">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-theme-border"></div>
            <p className="text-sm font-medium">Loading stations...</p>
          </div>
        ) : filteredStations.length === 0 ? (
          <div className="text-center py-20 text-gray-500 space-y-3 dark:text-gray-400">
            <MapPin className="w-12 h-12 text-gray-300 dark:text-blue-900/40 mx-auto" />
            <h3 className="text-lg font-bold">No Stations Found</h3>
            <p className="text-xs max-w-md mx-auto text-gray-400">
              {search || statusFilter !== 'all'
                ? 'Try adjusting your search criteria or status filter.'
                : 'Get started by clicking "Add Station" to create a new station and assign its owner.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="modern-table">
              <thead>
                <tr className="modern-tr">
                  <th className="modern-th">Station Name &amp; Code</th>
                  <th className="modern-th">Owner (Customer)</th>
                  <th className="modern-th">Location</th>
                  <th className="modern-th text-right">Delivered (L)</th>
                  <th className="modern-th text-right">Truck Fuel (KES)</th>
                  <th className="modern-th text-right">Est. Profit (KES)</th>
                  <th className="modern-th">Margin / L</th>
                  <th className="modern-th">Status</th>
                  <th className="modern-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-blue-900/30 text-sm font-medium">
                {filteredStations.map((station) => (
                  <tr key={station.key} className="hover:bg-white/5/50 dark:hover:bg-blue-900/5 transition-colors">
                    <td className="modern-td">
                      <button
                        type="button"
                        onClick={() => openDashboard(station)}
                        className="text-left group cursor-pointer focus:outline-none"
                        title={`Open ${station.name} Dashboard`}
                      >
                        <div className="flex items-center gap-1.5 font-bold text-[#4F46E5] group-hover:text-indigo-300 group-hover:underline text-base transition-colors">
                          <span>{station.name}</span>
                          <ExternalLink className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition-opacity" />
                        </div>
                        <div className="font-mono text-2xs text-gray-400 mt-0.5 uppercase tracking-wider">
                          {station.code || 'No station code'}
                        </div>
                      </button>
                    </td>
                    <td className="modern-td">
                      {station.ownerName ? (
                        <span className="text-theme-text">{station.ownerName}</span>
                      ) : (
                        <span className="text-amber-500 text-xs font-semibold">Unassigned</span>
                      )}
                    </td>
                    <td className="modern-td">
                      <span className="inline-flex items-center gap-1.5 glass-panel px-2 py-1 rounded-md text-xs text-theme-text-muted">
                        <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                        {station.location || 'N/A'}
                      </span>
                    </td>
                    <td className="modern-td text-right font-mono text-xs text-theme-text">
                      {station.deliveredLitres.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="modern-td text-right font-mono text-xs text-theme-text-muted">
                      {station.truckExpense.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                    </td>
                    <td className="modern-td text-right font-mono text-xs font-bold text-emerald-400">
                      {station.profitable
                        ? (station.deliveredLitres * (station.margin || 0)).toLocaleString('en-US', {
                            maximumFractionDigits: 0
                          })
                        : <span className="text-gray-500 font-normal">Excluded</span>}
                    </td>
                    <td className="modern-td font-mono text-xs">
                      <span className={`inline-flex items-center gap-1 ${station.profitable ? 'text-emerald-400' : 'text-gray-500'}`}>
                        <Percent className="w-3 h-3" />
                        {Number(station.margin || 0).toFixed(2)}
                      </span>
                    </td>
                    <td className="modern-td">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-2xs font-bold ${
                        station.status === 'active'
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-[#4338CA]/15 text-[#4338CA] border border-[#4338CA]/30'
                      }`}>
                        {station.status === 'active' ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </td>
                    <td className="modern-td">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => openDashboard(station)}
                          className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold bg-[#4338CA]/15 hover:bg-[#4338CA]/25 text-slate-100 border border-[#4338CA]/30 hover:border-[#4338CA]/50 rounded-lg transition-all cursor-pointer shadow-sm"
                          title="Open Station Dashboard"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          <span>Dashboard</span>
                        </button>
                        <button
                          onClick={() => handleEditClick(station)}
                          className="p-1.5 text-gray-400 hover:text-emerald-400 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                          title="Edit Station"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setDeletingStation(station)}
                          className="p-1.5 text-gray-400 hover:text-[#4338CA] hover:bg-[#4338CA]/15 rounded-lg transition-colors cursor-pointer"
                          title="Delete Station"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-theme-border bg-white/[0.02] font-bold text-xs">
                  <td className="px-4 py-3" colSpan={3}>
                    Showing {filteredStations.length} of {unifiedStations.length} stations
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-theme-text">
                    {shownTotals.delivered.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-theme-text-muted">
                    {shownTotals.truckExpense.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-400">
                    {shownTotals.profit.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                  </td>
                  <td className="px-4 py-3" colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Station Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55" id="station-form-modal">
          <div className="glass-panel rounded-xl overflow-hidden border border-theme-border shadow-2xl w-full max-w-2xl animate-in fade-in zoom-in duration-200 max-h-[90vh] flex flex-col">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150 dark:border-blue-950 bg-gray-50/50 dark:bg-white/5 shrink-0">
              <h3 className="font-bold text-lg text-gray-900 dark:text-white">
                {editingRow ? 'Edit Station Details' : 'Add New Station'}
              </h3>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-white/10 dark:hover:bg-blue-900/60 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 rounded-lg text-sm font-medium flex items-center gap-2 border border-red-200/50">
                  <AlertTriangle className="w-4.5 h-4.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Station Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Gel - Bungoma"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Station Code *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. ST-003"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <p className="text-4xs text-gray-400">Auto-generated (ST-001, ST-002…), editable.</p>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Location</label>
                  <input
                    type="text"
                    placeholder="e.g. Bungoma"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Profit Margin (KES / Litre)</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="e.g. 15"
                    value={margin}
                    onChange={(e) => setMargin(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="flex items-start gap-2.5 p-3 rounded-lg border border-theme-border bg-white/[0.02] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={profitable}
                      onChange={(e) => setProfitable(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-theme-text">This station contributes to profit</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        Untick for depots or stations that should be left out of profit calculations.
                      </span>
                    </span>
                  </label>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Operational Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="active">Active</option>
                    <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="inactive">Inactive</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">P.O. Box Address</label>
                  <input
                    type="text"
                    placeholder="e.g. P.O BOX 342"
                    value={poBox}
                    onChange={(e) => setPoBox(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Owner customer block */}
              <div className="pt-2 border-t border-theme-border space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Owner Customer</h4>
                  <button
                    type="button"
                    onClick={handleStartNewCustomer}
                    className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Add Customer
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Customer</label>
                    <select
                      value={customerId}
                      onChange={(e) => {
                        const value = e.target.value;
                        setCustomerId(value);
                        if (value === '__NEW__') {
                          handleStartNewCustomer();
                        } else if (value) {
                          applyCustomerFields(value);
                          setCustomerName(customers.find(c => c.id === value)?.name || '');
                        } else {
                          setCustomerName('');
                          setCreditLimit('');
                          setOpeningBalance('');
                        }
                      }}
                      className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">No customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.customerId})
                        </option>
                      ))}
                      <option value="__NEW__">+ Add New Customer</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Customer ID</label>
                    <input
                      type="text"
                      value={isNewCustomer ? custCode : (customers.find(c => c.id === customerId)?.customerId || '')}
                      onChange={(e) => setCustCode(e.target.value)}
                      disabled={!isNewCustomer}
                      placeholder={isNewCustomer ? 'CUST-001' : 'Auto from customer'}
                      className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                    />
                  </div>
                </div>

                {isNewCustomer && (
                  <div className="space-y-1">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">New Customer Name</label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Defaults to station name"
                      className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                )}

                {(customerId || isNewCustomer) && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Credit Limit (KES)</label>
                      <input
                        type="number"
                        value={creditLimit}
                        onChange={(e) => setCreditLimit(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Opening Balance (KES)</label>
                      <input
                        type="number"
                        value={openingBalance}
                        onChange={(e) => setOpeningBalance(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Balance Type</label>
                      <select
                        value={openingType}
                        onChange={(e) => setOpeningType(e.target.value as 'arrears' | 'advance')}
                        className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="arrears">Arrears (owed)</option>
                        <option className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900" value="advance">Advance (credit)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-theme-border">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 border border-theme-border text-gray-700 dark:text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 dark:hover:bg-blue-900/50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30 hover:shadow-[0_0_15px_rgba(59,130,246,0.15)] text-sm font-semibold rounded-lg transition-colors flex items-center justify-center min-w-[80px] disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingStation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55" id="delete-station-confirm">
          <div className="glass-panel rounded-xl overflow-hidden border border-theme-border shadow-2xl w-full max-w-sm animate-in fade-in zoom-in duration-200">
            <div className="p-6 text-center space-y-4">
              <div className="w-12 h-12 bg-red-100 dark:bg-red-950/50 rounded-full flex items-center justify-center text-red-600 mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h3 className="font-bold text-lg text-gray-900 dark:text-white">Delete Station?</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 max-w-xs mx-auto">
                  Are you absolutely sure you want to delete <strong className="text-gray-800 dark:text-gray-200">{deletingStation.name}</strong>? This removes the station from delivery, fleet expenses and customer records. This action cannot be undone.
                </p>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => setDeletingStation(null)}
                  disabled={isDeleting}
                  className="flex-1 py-2 border border-theme-border text-gray-700 dark:text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 dark:hover:bg-blue-900/50 transition-colors cursor-pointer"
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

      {/* Merge Stations Modal */}
      {mergeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55" id="merge-station-modal">
          <div className="glass-panel rounded-xl overflow-hidden border border-theme-border shadow-2xl w-full max-w-md animate-in fade-in zoom-in duration-200 max-h-[90vh] flex flex-col">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150 dark:border-blue-950 bg-gray-50/50 dark:bg-white/5 shrink-0">
              <h3 className="font-bold text-lg text-gray-900 dark:text-white">Merge Stations</h3>
              <button
                onClick={() => setMergeModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-blue-900/60 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleMergeSubmit} className="p-6 space-y-4 overflow-y-auto">
              {mergeError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 rounded-lg text-sm font-medium flex items-center gap-2 border border-red-200/50">
                  <AlertTriangle className="w-4.5 h-4.5 shrink-0" /> {mergeError}
                </div>
              )}

              <p className="text-xs text-gray-500 dark:text-gray-400">
                Pick the station to keep, then the duplicate to absorb. Fleet expense logs and deliveries from the duplicate are moved to the kept station.
              </p>

              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Station to keep
                </label>
                <select
                  value={mergeId1}
                  onChange={(e) => {
                    setMergeId1(e.target.value);
                    const row = unifiedStations.find(s => s.key === e.target.value);
                    if (row) {
                      setMergeName(row.name);
                      setMergeLocation(row.location);
                      setMergeCustomerId(row.customerId || '');
                      setMergeMargin(String(row.margin || 0));
                      setMergeProfitable(row.profitable !== false);
                    }
                  }}
                  className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Select station</option>
                  {unifiedStations.map((s) => (
                    <option key={`merge-1-${s.key}`} value={s.key}>
                      {s.name}{s.code ? ` (${s.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Duplicate to merge into it
                </label>
                <select
                  value={mergeId2}
                  onChange={(e) => setMergeId2(e.target.value)}
                  className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Select duplicate</option>
                  {unifiedStations.filter(s => s.key !== mergeId1).map((s) => (
                    <option key={`merge-2-${s.key}`} value={s.key}>
                      {s.name}{s.code ? ` (${s.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Merged Station Name
                  </label>
                  <input
                    type="text"
                    value={mergeName}
                    onChange={(e) => setMergeName(e.target.value)}
                    placeholder="e.g. Bendera filling station"
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Merged Location
                  </label>
                  <input
                    type="text"
                    value={mergeLocation}
                    onChange={(e) => setMergeLocation(e.target.value)}
                    placeholder="e.g. Bungoma"
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Owner Customer
                  </label>
                  <select
                    value={mergeCustomerId}
                    onChange={(e) => setMergeCustomerId(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">No customer</option>
                    {customers.map((c) => (
                      <option key={`merge-cust-${c.id}`} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Margin / Litre (KES)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={mergeMargin}
                    onChange={(e) => setMergeMargin(e.target.value)}
                    className="w-full px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Profit Calculation
                  </label>
                  <label className="flex items-center gap-2.5 px-3 py-2 glass-panel border border-theme-border rounded-lg text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mergeProfitable}
                      onChange={(e) => setMergeProfitable(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                    <span className="text-theme-text">Contributes to profit</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-theme-border">
                <button
                  type="button"
                  onClick={() => setMergeModalOpen(false)}
                  className="px-4 py-2 border border-theme-border text-gray-700 dark:text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 dark:hover:bg-blue-900/50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!mergeId1 || !mergeId2 || isMerging}
                  className="px-4 py-2 bg-purple-500/10 hover:bg-purple-500/20 text-purple-400 border border-purple-500/30 hover:shadow-[0_0_15px_rgba(139,92,246,0.15)] text-sm font-semibold rounded-lg transition-colors flex items-center justify-center min-w-[80px] disabled:opacity-50 cursor-pointer"
                >
                  {isMerging ? 'Merging...' : 'Merge Stations'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
