import React, { useState } from 'react';
import { X, Truck, Building2, UserPlus, Check, Plus, MapPin, Box } from 'lucide-react';
import { createTruck, createCustomer, createCustomerStation, useCustomerStations } from '../lib/db';
import { addStation, addProduct, addAdjustmentReason } from '../lib/operationsDb';
import { PRODUCT_CATEGORIES } from '../lib/productCatalog';
import { stationIdentity } from '../lib/stationSeed';

interface QuickAddTruckModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (registration: string) => void;
}

export function QuickAddTruckModal({ isOpen, onClose, onSuccess }: QuickAddTruckModalProps) {
  const [registration, setRegistration] = useState('');
  const [driverName, setDriverName] = useState('');
  const [model, setModel] = useState('');
  const [capacity, setCapacity] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReg = registration.trim().toUpperCase();
    if (!cleanReg) {
      setError('Registration is required');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await createTruck({
        registration: cleanReg,
        status: 'active'
      } as any);
      onSuccess(cleanReg);
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Failed to create truck');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50">
      <div className="bg-[#09090b] border border-[#4338CA]/40 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[#4338CA]/25 bg-[#4338CA]/[0.05] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[#4338CA]/15 text-[#4338CA]">
              <Truck className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-200">Quick Add Truck</h3>
          </div>
          <button 
            type="button" 
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {error && (
            <div className="text-xs text-slate-200 bg-[#4338CA]/15 border border-[#4338CA]/40 px-3 py-2 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Truck Registration <span className="text-indigo-400">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. KDF 123Z"
              value={registration}
              onChange={e => setRegistration(e.target.value.toUpperCase())}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-mono font-bold focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Driver Name (Optional)</label>
            <input
              type="text"
              placeholder="Driver's full name"
              value={driverName}
              onChange={e => setDriverName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Model / Make</label>
              <input
                type="text"
                placeholder="e.g. Scania G460"
                value={model}
                onChange={e => setModel(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Capacity (L)</label>
              <input
                type="number"
                placeholder="e.g. 15000"
                value={capacity}
                onChange={e => setCapacity(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-900/30"
            >
              <Check className="w-3.5 h-3.5" />
              {loading ? 'Adding...' : 'Save Truck'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface QuickAddStationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (stationName: string) => void;
}

export function QuickAddStationModal({ isOpen, onClose, onSuccess }: QuickAddStationModalProps) {
  const [stationName, setStationName] = useState('');
  const [code, setCode] = useState('');
  const [location, setLocation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = stationName.trim();
    if (!cleanName) {
      setError('Station name is required');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await addStation({
        name: cleanName,
        code: code.trim() || `ST-${Date.now().toString().slice(-4)}`,
        location: location.trim() || cleanName,
        status: 'active',
        tradingAs: `T/A ${cleanName}`,
        createdAt: Date.now()
      });
      onSuccess(cleanName);
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Failed to create station');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50">
      <div className="bg-[#09090b] border border-emerald-500/30 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-emerald-500/20 bg-emerald-500/5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 text-[#059669]">
              <Building2 className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-200">Quick Add Station</h3>
          </div>
          <button 
            type="button" 
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {error && (
            <div className="text-xs text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 px-3 py-2 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Station Name <span className="text-[#059669]">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. Loruk - Eldoret"
              value={stationName}
              onChange={e => setStationName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Code</label>
              <input
                type="text"
                placeholder="e.g. LRK-005"
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-mono focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Location</label>
              <input
                type="text"
                placeholder="e.g. Eldoret"
                value={location}
                onChange={e => setLocation(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 bg-[#059669] hover:bg-emerald-600 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-emerald-900/30"
            >
              <Check className="w-3.5 h-3.5" />
              {loading ? 'Adding...' : 'Save Station'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface QuickAddCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (customerId: string, customerName: string) => void;
}

export function QuickAddCustomerModal({ isOpen, onClose, onSuccess }: QuickAddCustomerModalProps) {
  const [name, setName] = useState('');
  const [creditLimit, setCreditLimit] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [profitMargin, setProfitMargin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Customer name is required');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const generatedCode = `CUST-${Date.now().toString().slice(-4)}`;
      const cLimit = creditLimit ? Number(creditLimit) : 0;
      const opBal = openingBalance ? Number(openingBalance) : 0;

      const newCust = await createCustomer({
        customerId: generatedCode,
        name: cleanName,
        creditLimit: cLimit,
        balance: opBal,
        totalPurchases: 0,
        status: 'active',
        openingBalance: opBal,
        profitMargin: profitMargin ? Number(profitMargin) : 0,
        updatedBy: 'system',
        actionType: 'create'
      } as any);

      const custId = (newCust as any)?.id || generatedCode;
      onSuccess(custId, cleanName);
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Failed to create customer');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50">
      <div className="bg-[#09090b] border border-[#4338CA]/40 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[#4338CA]/25 bg-[#4338CA]/[0.05] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[#4338CA]/15 text-[#4338CA]">
              <UserPlus className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-200">Quick Add Customer</h3>
          </div>
          <button 
            type="button" 
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {error && (
            <div className="text-xs text-slate-200 bg-[#4338CA]/15 border border-[#4338CA]/40 px-3 py-2 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Customer Name <span className="text-indigo-400">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. Al-Noor Logistics Ltd"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Credit Limit (KES)</label>
              <input
                type="number"
                placeholder="e.g. 500000"
                value={creditLimit}
                onChange={e => setCreditLimit(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Profit Margin (KES/L)</label>
              <input
                type="number"
                step="0.01"
                placeholder="e.g. 15"
                value={profitMargin}
                onChange={e => setProfitMargin(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Opening Balance (KES)</label>
            <input
              type="number"
              placeholder="0"
              value={openingBalance}
              onChange={e => setOpeningBalance(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-900/30"
            >
              <Check className="w-3.5 h-3.5" />
              {loading ? 'Adding...' : 'Save Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface QuickAddCustomerStationModalProps {
  isOpen: boolean;
  customerId: string;
  customerName?: string;
  onClose: () => void;
  /** Called with the new station's name once saved (caller can auto-select it). */
  onCreated: (stationName: string) => void;
}

/**
 * Shortcut modal for adding a filling station (name, location, profit margin)
 * to a customer directly from the delivery form's station dropdown.
 */
export function QuickAddCustomerStationModal({ isOpen, customerId, customerName, onClose, onCreated }: QuickAddCustomerStationModalProps) {
  const { stations: allCustomerStations = [] } = useCustomerStations();
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [profitMargin, setProfitMargin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen || !customerId) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Station name is required');
      return;
    }

    // Merge instead of duplicating: "Off Court", "Off-Court" and "Off Court -
    // Bgm" are the same station, and a second record would split its deliveries.
    const key = stationIdentity(cleanName);
    const existing = allCustomerStations.find(
      s => s.customerId === customerId && stationIdentity(s.name) === key
    );
    if (existing) {
      onCreated(existing.name);
      onClose();
      return;
    }

    setLoading(true);
    setError('');
    try {
      await createCustomerStation({
        customerId,
        name: cleanName,
        location: location.trim(),
        profitMargin: profitMargin ? Number(profitMargin) : 0,
      } as any);
      onCreated(cleanName);
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Failed to create station');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50">
      <div className="bg-[#09090b] border border-[#4338CA]/40 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[#4338CA]/25 bg-[#4338CA]/[0.05] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[#4338CA]/15 text-[#4338CA]">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-200">Add Station</h3>
              {customerName && <p className="text-[10px] text-slate-400">for {customerName}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {error && (
            <div className="text-xs text-slate-200 bg-[#4338CA]/15 border border-[#4338CA]/40 px-3 py-2 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Station Name <span className="text-indigo-400">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. Pako Filling Station"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Location</label>
            <input
              type="text"
              placeholder="e.g. Kitale"
              value={location}
              onChange={e => setLocation(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Profit Margin (KES per Litre)</label>
            <input
              type="number"
              step="0.01"
              placeholder="e.g. 3.50"
              value={profitMargin}
              onChange={e => setProfitMargin(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
            <p className="text-[10px] text-slate-500 mt-1">Profit on deliveries to this station = litres × margin.</p>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-900/30"
            >
              <Check className="w-3.5 h-3.5" />
              {loading ? 'Adding...' : 'Save Station'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface QuickAddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called with the new product's name once saved (caller can auto-select it). */
  onCreated: (productName: string) => void;
}

const PRODUCT_CATEGORY_OPTIONS = PRODUCT_CATEGORIES;

/**
 * Shortcut modal for adding a fuel product directly from the delivery form's
 * Fuel Product dropdown. The new product is auto-selected in the caller.
 */
export function QuickAddProductModal({ isOpen, onClose, onCreated }: QuickAddProductModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(PRODUCT_CATEGORY_OPTIONS[0]);
  const [newCategory, setNewCategory] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Product name is required');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await addProduct({
        name: cleanName,
        category: addingCategory ? newCategory.trim() || category : category,
        sortOrder: 100,
        namespace: 'fleet',
        system: 'main',
      });
      onCreated(cleanName);
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Failed to create product');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50">
      <div className="bg-[#09090b] border border-emerald-500/30 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-emerald-500/20 bg-emerald-500/5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 text-[#059669]">
              <Box className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-200">Quick Add Product</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {error && (
            <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Product Name <span className="text-[#059669]">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. Kerosene"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Category</label>
            {addingCategory ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  autoFocus
                  placeholder="e.g. Additives"
                  value={newCategory}
                  onChange={e => setNewCategory(e.target.value)}
                  className="flex-1 px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => { setAddingCategory(false); setNewCategory(''); }}
                  className="text-[10px] font-semibold text-slate-400 hover:text-slate-200 whitespace-nowrap"
                >
                  Back
                </button>
              </div>
            ) : (
              <select
                value={category}
                onChange={e => {
                  if (e.target.value === '__ADD_NEW_CATEGORY__') {
                    setAddingCategory(true);
                    setNewCategory('');
                    return;
                  }
                  setCategory(e.target.value);
                }}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 cursor-pointer"
              >
                {PRODUCT_CATEGORY_OPTIONS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
                <option value="__ADD_NEW_CATEGORY__" className="text-emerald-300 font-bold">+ Add New Category...</option>
              </select>
            )}
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 bg-[#059669] hover:bg-emerald-600 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-emerald-900/30"
            >
              <Check className="w-3.5 h-3.5" />
              {loading ? 'Adding...' : 'Save Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface QuickAddAdjustmentReasonModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called with the new reason's name once saved (caller can auto-select it). */
  onCreated: (reason: string) => void;
}

/**
 * Shortcut modal for adding an adjustment reason directly from the Log
 * Adjustment form's reason dropdown.
 */
export function QuickAddAdjustmentReasonModal({ isOpen, onClose, onCreated }: QuickAddAdjustmentReasonModalProps) {
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Reason name is required');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await addAdjustmentReason(cleanName);
      onCreated(cleanName);
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Failed to create reason');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50">
      <div className="bg-[#09090b] border border-[#4338CA]/40 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[#4338CA]/25 bg-[#4338CA]/[0.05] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[#4338CA]/15 text-[#4338CA]">
              <UserPlus className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-200">Add Adjustment Reason</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {error && (
            <div className="text-xs text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 px-3 py-2 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Reason Name <span className="text-indigo-400">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. Fuel Card Credit Note"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-900/30"
            >
              <Check className="w-3.5 h-3.5" />
              {loading ? 'Adding...' : 'Save Reason'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
