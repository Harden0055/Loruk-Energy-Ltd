import React, { useState, useMemo, useEffect } from 'react';
import { 
  Building2, 
  Plus, 
  Edit2, 
  Trash2, 
  MapPin, 
  DollarSign, 
  ChevronLeft,
  Search,
  Filter,
  X
} from 'lucide-react';
import { useCustomerStations, createCustomerStation, updateCustomerStation, deleteCustomerStation, useDeliveries, useCustomers } from '../lib/db';
import { CustomerStation, Customer } from '../types';
import { stationNameMatches } from '../lib/stationSeed';
import { formatReportDate } from '../lib/utils';

interface CustomerStationsProps {
  initialAction?: string;
  onNavigate?: (page: string) => void;
  onNavigateToStation?: (id: string, name: string) => void;
}

export default function CustomerStations({ initialAction, onNavigate, onNavigateToStation }: CustomerStationsProps) {
  const { stations, loading, refresh } = useCustomerStations();
  const { deliveries: allDeliveries = [] } = useDeliveries();
  const { customers: allCustomers = [] } = useCustomers();
  const [showAddModal, setShowAddModal] = useState(initialAction === 'add');
  const [editingStation, setEditingStation] = useState<CustomerStation | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('all');

  // Get all unique customer IDs from stations
  const customerIds = useMemo(() => {
    const ids = new Set(stations.map(s => s.customerId));
    return Array.from(ids);
  }, [stations]);

  // How many stations each customer owns, so a legacy untagged delivery is
  // absorbed only when there is exactly one possible station.
  const stationCountByCustomer = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of stations) counts.set(s.customerId, (counts.get(s.customerId) || 0) + 1);
    return counts;
  }, [stations]);

  // Deliveries per station. Multi-station deliveries are read from their
  // per-station entries so each station gets only the litres actually
  // delivered to it — totals are never divided across stations.
  const stationsWithDeliveries = useMemo(() => {
    return stations.map(station => {
      let deliveryCount = 0;
      let totalLitres = 0;
      let totalAmount = 0;
      for (const d of allDeliveries) {
        if (d.customerId !== station.customerId) continue;
        if (d.stationEntries && d.stationEntries.length > 0) {
          for (const entry of d.stationEntries) {
            if (entry.stationId !== station.id && !stationNameMatches(entry.stationName, station.name)) continue;
            const entryLitres = entry.litres || 0;
            deliveryCount += 1;
            totalLitres += entryLitres;
            totalAmount += entry.amount != null
              ? entry.amount
              : (d.litres > 0 ? (d.totalAmount || 0) * (entryLitres / d.litres) : 0);
          }
        } else {
          const rawName = (d.stationName || '').trim().toLowerCase();
          const hasRealStationName = !!rawName && !['station', '-', 'n/a'].includes(rawName);
          const belongsHere =
            d.stationId === station.id ||
            stationNameMatches(d.stationName, station.name) ||
            (stationCountByCustomer.get(station.customerId) === 1 && !d.stationId && !hasRealStationName);
          if (!belongsHere) continue;
          deliveryCount += 1;
          totalLitres += d.litres || 0;
          totalAmount += d.totalAmount || 0;
        }
      }
      const customerName = allCustomers.find(c => c.id === station.customerId)?.name || 'Unknown';
      return {
        ...station,
        customerName,
        deliveryCount,
        totalLitres,
        totalAmount
      };
    });
  }, [stations, allDeliveries, allCustomers, stationCountByCustomer]);

  // Filter stations
  const filteredStations = useMemo(() => {
    let result = stationsWithDeliveries;
    
    if (selectedCustomerId !== 'all') {
      result = result.filter(s => s.customerId === selectedCustomerId);
    }
    
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(s => 
        s.name.toLowerCase().includes(term) ||
        s.location?.toLowerCase().includes(term) ||
        s.customerName.toLowerCase().includes(term)
      );
    }
    
    return [...result].sort((a, b) => a.customerName.localeCompare(b.customerName) || a.name.localeCompare(b.name));
  }, [stationsWithDeliveries, selectedCustomerId, searchTerm]);

  // Add/Edit form state
  const [form, setForm] = useState<Omit<CustomerStation, 'id' | 'createdAt' | 'updatedAt'>>({
    customerId: '',
    name: '',
    location: '',
    profitMargin: 0,
    profitable: true
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!form.customerId || !form.name.trim()) {
      alert('Please choose a customer and enter a station name.');
      return;
    }

    try {
      if (editingStation) {
        await updateCustomerStation(editingStation.id, form);
      } else {
        await createCustomerStation({ ...form, createdAt: Date.now() });
      }
      
      await refresh();
      resetForm();
      setShowAddModal(false);
    } catch (error) {
      console.error('Error saving station:', error);
      alert('Failed to save station. Please try again.');
    }
  };

  const handleDelete = async (station: CustomerStation) => {
    if (!confirm(`Are you sure you want to delete "${station.name}"?`)) return;
    
    try {
      await deleteCustomerStation(station.id);
      await refresh();
    } catch (error) {
      console.error('Error deleting station:', error);
      alert('Failed to delete station. Please try again.');
    }
  };

  const resetForm = () => {
    setEditingStation(null);
    setForm({ customerId: '', name: '', location: '', profitMargin: 0, profitable: true });
  };

  const openEditModal = (station: CustomerStation) => {
    setEditingStation(station);
    setForm({
      customerId: station.customerId,
      name: station.name,
      location: station.location || '',
      profitMargin: station.profitMargin,
      profitable: station.profitable !== undefined ? station.profitable : true
    });
    setShowAddModal(true);
  };

  const openAddModal = (customerId?: string) => {
    resetForm();
    if (customerId) {
      setForm(f => ({ ...f, customerId }));
    }
    setShowAddModal(true);
  };

  // "Customers → Add New Station" opens the form directly.
  useEffect(() => {
    if (initialAction !== 'add') return;
    setEditingStation(null);
    setForm({ customerId: '', name: '', location: '', profitMargin: 0, profitable: true });
    setShowAddModal(true);
  }, [initialAction]);

  const sortedCustomers = useMemo(
    () => [...allCustomers].sort((a, b) => a.name.localeCompare(b.name)),
    [allCustomers]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 min-h-screen bg-[#000000]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white mb-2">Customer Stations</h1>
          <p className="text-sm text-gray-400">
            {stations.length} station{stations.length === 1 ? '' : 's'} across {customerIds.length} customer{customerIds.length === 1 ? '' : 's'} · click a station name to open its dashboard
          </p>
        </div>
        <button
          onClick={() => openAddModal()}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg flex items-center gap-2 transition-colors"
        >
          <Plus className="w-5 h-5" />
          Add Station
        </button>
      </div>

      {/* Filters */}
      <div className="glass-panel border border-white/10 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              placeholder="Search by name or location..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-white/5 border border-white/10 rounded-lg text-white placeholder:text-gray-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-gray-400" />
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-white focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="all">All Customers</option>
              {customerIds.map(id => {
                const c = allCustomers.find(c => c.id === id);
                return <option key={id} value={id}>{c?.name || 'Customer ID: ' + id}</option>;
              })}
            </select>
            {selectedCustomerId !== 'all' && (
              <button
                type="button"
                onClick={() => openAddModal(selectedCustomerId)}
                className="px-3 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add Station
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Stations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredStations.map(station => (
          <div
            key={station.id}
            className="glass-panel border border-white/10 hover:border-blue-500/50 rounded-xl p-5 transition-all group"
          >
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-blue-400" />
                {onNavigateToStation ? (
                  <button
                    type="button"
                    onClick={() => onNavigateToStation(station.id, station.name)}
                    className="font-bold text-emerald-400 hover:text-emerald-300 hover:underline text-lg cursor-pointer focus:outline-none text-left"
                    title={`Open ${station.name} dashboard`}
                  >
                    {station.name}
                  </button>
                ) : (
                  <h3 className="font-bold text-white text-lg">{station.name}</h3>
                )}
              </div>
              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  onClick={() => openEditModal(station)}
                  className="p-2 hover:bg-blue-500/20 rounded-lg transition-colors"
                  title="Edit station"
                >
                  <Edit2 className="w-4 h-4 text-blue-400" />
                </button>
                <button
                  onClick={() => handleDelete(station)}
                  className="p-2 hover:bg-red-500/20 rounded-lg transition-colors"
                  title="Delete station"
                >
                  <Trash2 className="w-4 h-4 text-red-400" />
                </button>
              </div>
            </div>

            <div className="text-xs text-gray-400 mb-3">
              Customer: <span className="text-gray-200 font-semibold">{station.customerName}</span>
            </div>

            {station.location && (
              <div className="flex items-center gap-2 text-sm text-gray-400 mb-3">
                <MapPin className="w-4 h-4" />
                {station.location}
              </div>
            )}

            <div className="flex items-center gap-2 text-sm text-gray-400 mb-3">
              <DollarSign className="w-4 h-4" />
              Profit Margin: Ksh {station.profitMargin.toLocaleString()}/litre
            </div>

            <div className="bg-white/5 border border-white/10 rounded-lg p-3 mb-3">
              <div className="flex justify-between text-xs text-gray-300 mb-1">
                <span>Deliveries</span>
                <span className="text-white font-medium">{station.deliveryCount}</span>
              </div>
              <div className="flex justify-between text-xs text-gray-300 mb-1">
                <span>Total Litres</span>
                <span className="text-white font-medium">{station.totalLitres.toLocaleString()} L</span>
              </div>
              <div className="flex justify-between text-xs text-gray-300">
                <span>Total Amount</span>
                <span className="text-white font-medium">Ksh {station.totalAmount.toLocaleString()}</span>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10">
              <p className="text-[10px] text-gray-500 uppercase tracking-wider">Created</p>
              <p className="text-xs font-mono text-gray-400">
                {formatReportDate(station.createdAt)}
              </p>
            </div>
          </div>
        ))}

        {filteredStations.length === 0 && (
          <div className="col-span-full text-center py-12">
            <Building2 className="w-16 h-16 text-gray-600 mx-auto mb-3" />
            <p className="text-gray-400">No customer stations found</p>
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="mt-3 px-4 py-2 text-sm text-blue-400 hover:text-blue-300 underline"
              >
                Clear search
              </button>
            )}
          </div>
        )}
      </div>

      {/* Add/Edit Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="glass-panel border border-white/10 rounded-xl max-w-md w-full p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold text-white">
                {editingStation ? 'Edit Station' : 'Add Customer Station'}
              </h2>
              <button
                onClick={() => { resetForm(); setShowAddModal(false); }}
                className="p-2 hover:bg-white/10 rounded-lg transition-colors"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-gray-300 mb-2">
                  Customer
                </label>
                <select
                  required
                  value={form.customerId}
                  onChange={(e) => setForm(f => ({ ...f, customerId: e.target.value }))}
                  className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-lg text-white focus:outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value="" disabled className="bg-[#09090B] text-gray-300">Select a customer</option>
                  {sortedCustomers.map(c => (
                    <option key={c.id} value={c.id} className="bg-[#09090B] text-gray-100">
                      {c.name} ({c.customerId})
                    </option>
                  ))}
                  {form.customerId && !sortedCustomers.some(c => c.id === form.customerId) && (
                    <option value={form.customerId} className="bg-[#09090B] text-gray-100">
                      {allCustomers.find(c => c.id === form.customerId)?.name || `Customer ${form.customerId}`}
                    </option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-300 mb-2">
                  Station Name
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="Enter station name"
                  className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-lg text-white placeholder:text-gray-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-300 mb-2">
                  Location (Optional)
                </label>
                <input
                  type="text"
                  value={form.location}
                  onChange={(e) => setForm(f => ({ ...f, location: e.target.value }))}
                  placeholder="Enter location"
                  className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-lg text-white placeholder:text-gray-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-300 mb-2">
                  Profit Margin (KES per litre)
                </label>
                <input
                  type="number"
                  required
                  step="0.01"
                  min="0"
                  value={form.profitMargin}
                  onChange={(e) => setForm(f => ({ ...f, profitMargin: parseFloat(e.target.value) || 0 }))}
                  placeholder="Enter profit margin per litre"
                  className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-lg text-white placeholder:text-gray-500 focus:outline-none focus:border-blue-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-300 mb-2">
                  Profit Calculation
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.profitable}
                    onChange={(e) => setForm(f => ({ ...f, profitable: e.target.checked }))}
                    className="w-5 h-5 bg-white/5 border border-white/10 rounded cursor-pointer focus:ring-2 focus:ring-blue-500"
                  />
                  <span className="text-sm text-gray-300">
                    {form.profitable 
                      ? 'Station will calculate profit (litres × margin)' 
                      : 'Station will NOT calculate profit (margin ignored)'}
                  </span>
                </div>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="submit"
                  className="flex-1 px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition-colors"
                >
                  {editingStation ? 'Update Station' : 'Add Station'}
                </button>
                <button
                  type="button"
                  onClick={() => { resetForm(); setShowAddModal(false); }}
                  className="flex-1 px-4 py-3 bg-white/5 hover:bg-white/10 text-white font-bold rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
