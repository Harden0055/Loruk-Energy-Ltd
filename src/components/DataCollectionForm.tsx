import React, { useState } from 'react';
import { formatCurrency, formatLitres, parseDateToTimestamp } from '../lib/utils';
import { Search, Plus, Trash2, Check, X } from 'lucide-react';

interface DeliveryFormData {
  customerId: string;
  productType: string;
  litres: number;
  totalAmount: number;
  superLitres?: number;
  dieselLitres?: number;
  superAmount?: number;
  dieselAmount?: number;
  date: number;
  station?: string;
}

interface Customer {
  id: string;
  name: string;
  customerId: string;
}

export function DataCollectionForm({
  onClose,
  onSubmit,
  customers,
  initialData,
  isEditing,
  delivery
}: {
  onClose: () => void;
  onSubmit: (data: DeliveryFormData) => Promise<void>;
  customers: Customer[];
  initialData?: any;
  isEditing: boolean;
  delivery?: any;
}) {
  const [form, setForm] = useState<{
    customerId: string;
    productType: string;
    litres: string;
    totalAmount: string;
    superLitres: string;
    dieselLitres: string;
    superAmount: string;
    dieselAmount: string;
    date: string;
    station: string;
  }>({
    customerId: '',
    productType: '',
    litres: '',
    totalAmount: '',
    superLitres: '',
    dieselLitres: '',
    superAmount: '',
    dieselAmount: '',
    date: new Date().toISOString().split('T')[0],
    station: '',
  });

  React.useEffect(() => {
    if (isEditing && delivery) {
      setForm({
        customerId: delivery.customerId,
        productType: delivery.productType,
        litres: delivery.productType === 'Super/Diesel Split'
          ? `${(delivery.superLitres || 0) / 1000}/${(delivery.dieselLitres || 0) / 1000}`
          : String(delivery.litres),
        totalAmount: String(delivery.totalAmount),
        superLitres: String(delivery.superLitres || ''),
        dieselLitres: String(delivery.dieselLitres || ''),
        superAmount: String(delivery.superAmount || ''),
        dieselAmount: String(delivery.dieselAmount || ''),
        date: formatDeliveryDate(delivery.date),
        station: delivery.stationName || '',
      });
    } else if (initialData) {
      setForm({ ...initialData, station: initialData.station || '' });
    }
  }, [isEditing, delivery, initialData]);

  const formatDeliveryDate = (date: number): string => {
    const d = new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.customerId || !form.productType || !form.litres || !form.totalAmount) return;

    const litresVal = parseFloat(form.litres);
    const amountVal = parseFloat(form.totalAmount);

    if (isNaN(litresVal) || litresVal <= 0) {
      alert('Please enter a valid volume greater than 0.');
      return;
    }
    if (isNaN(amountVal) || amountVal < 0) {
      alert('Please enter a valid amount.');
      return;
    }

    const payload: DeliveryFormData = {
      customerId: form.customerId,
      productType: form.productType,
      litres: litresVal,
      totalAmount: amountVal,
      date: parseDateToTimestamp(form.date),
      station: form.station || undefined,
    };

    if (form.superLitres !== undefined) payload.superLitres = form.superLitres ? parseFloat(form.superLitres) * 1000 : 0;
    if (form.dieselLitres !== undefined) payload.dieselLitres = form.dieselLitres ? parseFloat(form.dieselLitres) * 1000 : 0;
    if (form.superAmount !== undefined) payload.superAmount = form.superAmount ? parseFloat(form.superAmount) : 0;
    if (form.dieselAmount !== undefined) payload.dieselAmount = form.dieselAmount ? parseFloat(form.dieselAmount) : 0;

    try {
      await onSubmit(payload);
      setForm({
        customerId: '',
        productType: '',
        litres: '',
        totalAmount: '',
        superLitres: '',
        dieselLitres: '',
        superAmount: '',
        dieselAmount: '',
        date: new Date().toISOString().split('T')[0],
        station: '',
      });
      onClose();
    } catch (err: any) {
      alert(`Failed to ${isEditing ? 'update' : 'record'} delivery: ${err?.message || ''}`);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/45 flex items-center justify-center p-4 z-50">
      <div className="bg-[#0E0E12] rounded-xl shadow-2xl border border-theme-border w-full max-w-md p-6 transition-colors">
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="px-6 py-5 border-b border-theme-border bg-emerald-500/5 dark:bg-emerald-500/5 flex justify-between items-center">
            <h3 className="text-xl font-bold text-emerald-400">
              {isEditing ? 'Edit Delivery' : 'New Delivery'}
            </h3>
            <button type="button" onClick={onClose} className="text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"><X className="w-5 h-5"/></button>
          </div>

          <div className="p-6 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Customer</label>
              <div className="flex items-center gap-2">
                <select 
                  required 
                  value={form.customerId} 
                  onChange={e => setForm({ ...form, customerId: e.target.value })}
                  className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-slate-200 font-semibold cursor-pointer outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 shadow-sm transition-colors text-base customer-select"
                >
                  <option value="" disabled>Select a customer...</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{c.name}</option>
                  ))}
                </select>
                <button 
                  type="button" 
                  onClick={() => { /* Open customer add modal */}} 
                  className="p-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-lg shrink-0 cursor-pointer flex items-center justify-center transition-colors shadow-sm"
                  title="Add new customer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <select
                value={form.station || ''}
                onChange={e => setForm({ ...form, station: e.target.value })}
                className="mt-2 flex-1 min-w-0 px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-slate-200 font-semibold cursor-pointer outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 shadow-sm transition-colors text-base customer-select"
              >
                <option value="" disabled>Select station...</option>
                <option value="Tartar">Tartar</option>
                <option value="Sebit">Sebit</option>
                <option value="Ortum">Ortum</option>
                <option value="Marich">Marich</option>
                <option value="Sigor">Sigor</option>
                <option value="Kacheliba">Kacheliba</option>
                <option value="Sopowo">Sopowo</option>
                <option value="Kapeways">Kapeways</option>
                <option value="Birachi">Birachi</option>
                <option value="Energy chepareria">Energy chepareria</option>
                <option value="Niniya">Niniya</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Product Type</label>
              <select 
                required 
                value={form.productType} 
                onChange={e => setForm({ ...form, productType: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-slate-200 font-semibold cursor-pointer outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 shadow-sm transition-colors text-base product-select"
              >
                <option value="" disabled>Select product type...</option>
                <option value="Diesel">Diesel</option>
                <option value="Super (Premium)">Super (Premium)</option>
                <option value="Engine Oil">Engine Oil</option>
                <option value="Brake Fluid">Brake Fluid</option>
                <option value="Greasing">Greasing</option>
                <option value="Super/Diesel Split">Super/Diesel Split</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Volume (Litres)</label>
              <input 
                type="number" 
                step="0.01" 
                required 
                value={form.litres} 
                onChange={e => setForm({ ...form, litres: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-slate-200 text-base shadow-sm font-mono font-bold transition-colors"
                placeholder="e.g. 500"
              />
              <p className="text-xs text-gray-400 dark:text-gray-500">Total volume delivered</p>
            </div>

            <div id="split-fields" style={{ display: form.productType === 'Super/Diesel Split' ? 'block' : 'none' }}>
              <div className="grid grid-cols-2 gap-3 pt-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-0.5 uppercase">Super Litres</label>
                  <input 
                    type="number" 
                    step="0.01" 
                    value={form.superLitres || ''} 
                    onChange={e => setForm({ ...form, superLitres: e.target.value })}
                    className="w-full px-3 py-2 bg-[#000000] border border-white/10 rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm transition-colors"
                    placeholder="e.g. 300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-0.5 uppercase">Diesel Litres</label>
                  <input 
                    type="number" 
                    step="0.01" 
                    value={form.dieselLitres || ''} 
                    onChange={e => setForm({ ...form, dieselLitres: e.target.value })}
                    className="w-full px-3 py-2 bg-[#000000] border border-white/10 rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm transition-colors"
                    placeholder="e.g. 200"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Amount (KES)</label>
              <input 
                type="number" 
                step="0.01" 
                required 
                value={form.totalAmount} 
                onChange={e => setForm({ ...form, totalAmount: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-slate-200 text-base font-mono font-bold shadow-sm transition-colors"
                placeholder="e.g. 5000"
              />
              <p className="text-xs text-gray-400 dark:text-gray-500">Total amount in KES</p>
            </div>

            <div>
              <label className="block text-sm font-semibold text-emerald-400 mb-1.5">Date</label>
              <input 
                type="date" 
                required 
                value={form.date} 
                onChange={e => setForm({ ...form, date: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-slate-200 text-base shadow-sm transition-colors"
              />
            </div>
          </div>

          <div className="px-6 py-4 bg-[#000000] border-t border-white/10 flex justify-end gap-3">
            <button type="button" onClick={onClose} className="px-4 py-2 text-base font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-black font-bold rounded-lg text-base transition-colors cursor-pointer shadow-md shadow-emerald-500/25">
              {isEditing ? 'Update Delivery' : 'Record Delivery'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}