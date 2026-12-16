import React, { useState, useMemo, useEffect } from 'react';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import { useDeliveries, createDelivery, useCustomers, deleteDelivery, updateCustomer, updateDelivery, useCustomerStations, useTrucks } from '../lib/db';
import { useProducts } from '../lib/operationsDb';
import { PRODUCT_NAMES, formatProductLabel, isLitreMeasuredProduct } from '../lib/productCatalog';
import { formatCurrency, formatLitres, parseDateToTimestamp, formatReportDate } from '../lib/utils';
import { useAuth } from '../lib/auth';
import { Search, Plus, Trash2, AlertTriangle, X, Edit2, CheckCircle2, Check, SlidersHorizontal, RotateCcw, Fuel, Coins, Flame, Download, MoreVertical, ChevronDown, ChevronUp } from 'lucide-react';
import { format } from 'date-fns';
import AIInputModal from '../components/AIInputModal';
import { QuickAddCustomerModal, QuickAddCustomerStationModal as QuickAddStationModal, QuickAddProductModal } from '../components/QuickAddModal';
import { Delivery } from '../types';
import { stationNameMatches } from '../lib/stationSeed';
import Papa from 'papaparse';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { setupPdfHeader, addPdfFooter } from '../lib/pdfTemplate';

/** Product families and their accent colours: diesel = green, premium = violet, lubricants = orange. */
type ProductTone = 'diesel' | 'super' | 'lubricant' | 'other';

const PRODUCT_TONES: Record<ProductTone, { text: string; bar: string }> = {
  diesel:    { text: 'text-[#059669] dark:text-emerald-400', bar: 'bg-emerald-500' },
  super:     { text: 'text-[#4F46E5] dark:text-violet-400',   bar: 'bg-[#6366F1]' },
  lubricant: { text: 'text-orange-600 dark:text-orange-400',   bar: 'bg-orange-500' },
  other:     { text: 'text-slate-600 dark:text-slate-400',     bar: 'bg-slate-500' },
};

function productTone(productType: string): ProductTone {
  const pt = (productType || '').toLowerCase();
  if (pt.includes('diesel')) return 'diesel';
  if (pt.includes('super') || pt.includes('premium')) return 'super';
  if (pt.includes('oil') || pt.includes('brake') || pt.includes('lubricant') || pt.includes('greas')) return 'lubricant';
  return 'other';
}

/** Product name coloured by family — no pill, just the words in their accent colour. */
function ProductLabel({ productType }: { productType: string }) {
  const pt = (productType || '').toLowerCase();
  if (pt.includes('split') && productType.includes('/')) {
    const [head, ...rest] = productType.split('/');
    return (
      <>
        <span className={PRODUCT_TONES.super.text}>{formatProductLabel(head)}</span>
        <span className="text-gray-400 dark:text-gray-500">/</span>
        <span className={PRODUCT_TONES.diesel.text}>{formatProductLabel(rest.join('/').replace(/\s*split\s*/i, ''))}</span>
      </>
    );
  }
  const tone = productTone(productType);
  return <span className={PRODUCT_TONES[tone].text}>{formatProductLabel(productType)}</span>;
}

interface DeleteDeliveryProps {
  delivery: Delivery;
  customerName: string;
  isDeleting: boolean;
  error: string | null;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

function DeleteDeliveryConfirmModal({ 
  delivery, 
  customerName, 
  isDeleting, 
  error, 
  onConfirm, 
  onClose 
}: DeleteDeliveryProps) {
  // Check if this delivery is linked to a station
  const hasStationLink = !!delivery.stationId || !!delivery.stationName || (!!delivery.stationEntries && delivery.stationEntries.length > 0);

  return (
    <div className="fixed inset-0 bg-black/45  flex items-center justify-center p-4 z-50 animate-fade-in">
      <div className="glass-panel rounded-xl shadow-2xl border border-theme-border w-full max-w-md overflow-hidden transform transition-all duration-300 scale-100">
        <div className="p-6">
          <div className="flex items-center gap-3.5 text-red-600 dark:text-red-400 mb-4 bg-red-50 dark:bg-red-950/20 p-4 rounded-xl border border-red-100 dark:border-red-900/50">
            <AlertTriangle className="w-8 h-8 shrink-0" />
            <div>
              <h3 className="text-lg font-bold text-gray-950 dark:text-blue-50">Confirm Deletion</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">This cannot be undone</p>
            </div>
          </div>
          
          <div className="space-y-4">
            <p className="text-base text-gray-700 dark:text-gray-300 font-normal leading-relaxed">
              Are you sure you want to permanently delete this delivery record? This will remove the record from all dashboard logs.
            </p>
            {hasStationLink ? (
              <div className="p-3 bg-amber-50 dark:bg-amber-900/30 border border-amber-500/30 rounded-lg mb-3">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="text-sm text-amber-400 font-medium">This delivery is linked to a station ({delivery.stationName || delivery.stationId || 'station'}). Deleting it will remove the station association but keep the delivery data.</span>
              </div>
            ) : (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-500/30 rounded-lg mb-3">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-sm text-emerald-400 font-medium">This delivery has no station association.</span>
              </div>
            )}
            <div className="glass-panel p-4 rounded-lg space-y-2 border border-theme-border text-sm font-medium">
              <div className="flex justify-between items-center py-1 border-b border-theme-border">
                <span className="text-gray-500 dark:text-gray-400">Customer:</span> 
                <span className="text-gray-950 dark:text-blue-50 font-bold">{customerName}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-theme-border">
                <span className="text-gray-500 dark:text-gray-400">Product:</span> 
                <ProductLabel productType={delivery.productType} />
              </div>
              <div className="flex justify-between items-center py-1 border-b border-theme-border">
                <span className="text-gray-500 dark:text-gray-400">Litres:</span> 
                <span className="text-gray-900 dark:text-blue-50 font-mono font-semibold">{formatLitres(delivery.litres)} L</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-gray-500 dark:text-gray-400">Total Amount:</span> 
                <span className="text-blue-500 dark:text-blue-400 font-mono font-bold">{formatCurrency(delivery.totalAmount)}</span>
              </div>
            </div>

            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-100 dark:border-red-900/50 rounded-lg flex gap-2 items-start text-red-700 dark:text-red-400 text-sm font-semibold">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 glass-panel border-t border-theme-border flex justify-end gap-3">
          <button 
            type="button" 
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2 border border-theme-border rounded-lg text-sm font-semibold text-gray-700 dark:text-gray-300 glass-panel hover:bg-white/5 dark:hover:bg-blue-900 transition-colors"
          >
            Cancel
          </button>
          <button 
            type="button" 
            onClick={async () => await onConfirm()}
            disabled={isDeleting}
            className="px-4 py-2 bg-red-600 hover:bg-red-600 disabled:opacity-50 text-white rounded-lg text-sm font-semibold transition-colors flex items-center gap-1.5"
            style={{ backgroundColor: '#dc2626' }}
          >
            {isDeleting ? 'Deleting...' : 'Delete Delivery'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface DeleteMultipleProps {
  count: number;
  totalValue: number;
  isDeleting: boolean;
  error: string | null;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

function DeleteMultipleConfirmModal({
  count,
  totalValue,
  isDeleting,
  error,
  onConfirm,
  onClose
}: DeleteMultipleProps) {
  return (
    <div className="fixed inset-0 bg-black/45  flex items-center justify-center p-4 z-50 animate-fade-in">
      <div className="glass-panel rounded-xl shadow-2xl border border-theme-border w-full max-w-md overflow-hidden transform transition-all duration-300 scale-100">
        <div className="p-6">
          <div className="flex items-center gap-3.5 text-red-600 dark:text-red-400 mb-4 bg-red-50 dark:bg-red-950/20 p-4 rounded-xl border border-red-100 dark:border-red-900/50">
            <AlertTriangle className="w-8 h-8 shrink-0" />
            <div>
              <h3 className="text-lg font-bold text-gray-950 dark:text-blue-50">Confirm Bulk Deletion</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">This cannot be undone</p>
            </div>
          </div>
          
          <div className="space-y-4">
            <p className="text-base text-gray-700 dark:text-gray-300 font-normal leading-relaxed">
              Are you sure you want to permanently delete <span className="font-bold text-gray-950 dark:text-blue-50">{count}</span> selected delivery records?
            </p>
            <p className="text-sm text-gray-500 dark:text-gray-400 font-normal leading-relaxed">
              This will automatically reverse their respective balance and purchase logs on each customer's account.
            </p>
            <div className="glass-panel p-4 rounded-lg space-y-2 border border-theme-border text-sm font-medium">
              <div className="flex justify-between items-center py-1">
                <span className="text-gray-500 dark:text-gray-400">Total Value:</span> 
                <span className="text-red-600 dark:text-red-400 font-mono font-bold">{formatCurrency(totalValue)}</span>
              </div>
            </div>

            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-100 dark:border-red-900/50 rounded-lg flex gap-2 items-start text-red-700 dark:text-red-400 text-sm font-semibold">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 glass-panel border-t border-theme-border flex justify-end gap-3">
          <button 
            type="button" 
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2 border border-theme-border rounded-lg text-sm font-semibold text-gray-700 dark:text-gray-300 glass-panel hover:bg-white/5 dark:hover:bg-blue-900 transition-colors"
          >
            Cancel
          </button>
          <button 
            type="button" 
            onClick={async () => await onConfirm()}
            disabled={isDeleting}
            className="px-4 py-2 bg-red-600 hover:bg-red-600 disabled:opacity-50 text-white rounded-lg text-sm font-semibold transition-colors flex items-center gap-1.5"
            style={{ backgroundColor: '#dc2626' }}
            id="btn-confirm-bulk-delete"
          >
            {isDeleting ? 'Deleting Selected...' : `Delete Selected (${count})`}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Deliveries({ onViewCustomer, onViewStation, initialAction, initialFilter }: { onViewCustomer?: (id: string) => void; onViewStation?: (id: string, name: string) => void; initialAction?: string; initialFilter?: string }) {
  const { user } = useAuth();
  const isAdmin = (user as any)?.role === 'admin' || user?.email?.includes('admin');
  const { deliveries, loading } = useDeliveries();
  const { customers } = useCustomers();
  const { stations: allCustomerStations } = useCustomerStations();
  const { trucks } = useTrucks();
  const { data: products } = useProducts();
  const uniqueProducts = useMemo(() => {
    return Object.values(
      (products || []).reduce((acc, p) => {
        const key = p.name.trim().toLowerCase();
        if (!acc[key]) acc[key] = p;
        return acc;
      }, {} as Record<string, any>)
    );
  }, [products]);
  
  const [search, setSearch] = useState('');
  const [isAdding, setIsAdding] = useState(initialAction === 'add');
  const [showAIModal, setShowAIModal] = useState(false);
  const [initialForm, setInitialForm] = useState<any>(null);

  useEffect(() => {
    if (initialAction === 'add') {
      setIsAdding(true);
    }
  }, [initialAction]);

  const [deletingDelivery, setDeletingDelivery] = useState<Delivery | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // Which table row's actions (⋮) menu is open (click-activated)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Toggle the actions menu open/closed on click
  const toggleActionsMenu = (id: string) => {
    if (openMenuId === id) {
      setOpenMenuId(null);
    } else {
      setOpenMenuId(id);
    }
  };
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    customerId: string;
    stationId: string;
    productType: string;
    litres: string;
    totalAmount: string;
    superAmount?: string;
    dieselAmount?: string;
    date: string;
    truckRegistration: string;
  } | null>(null);

  const [inlineSaveLoading, setInlineSaveLoading] = useState(false);

  const [showFilters, setShowFilters] = useState(initialFilter === 'split');
  const [filterProductType, setFilterProductType] = useState<string>(initialFilter === 'split' ? 'Super/Diesel Split' : 'All');
  const [filterCustomerId, setFilterCustomerId] = useState<string>('All');
  const [filterStartDate, setFilterStartDate] = useState<string>('');
  const [filterEndDate, setFilterEndDate] = useState<string>('');
  const [filterMinLitres, setFilterMinLitres] = useState<string>('');
  const [filterMaxLitres, setFilterMaxLitres] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('date-desc');
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState<{ headers: string[]; rows: any[][]; filename: string } | null>(null);
  const [showAddStationModal, setShowAddStationModal] = useState(false);

  // Customer chart: collapsed shows the top few, expanded reveals everyone
  const [chartExpanded, setChartExpanded] = useState(false);

  const startInlineEdit = (d: Delivery) => {
    setEditingId(d.id);
    setEditForm({
      customerId: d.customerId,
      // Pre-select the recorded station; single-station customers fall back to
      // their only station so a legacy blank record is fixed on save.
      stationId: d.stationId
        || allCustomerStations.find(s => s.customerId === d.customerId && stationNameMatches(s.name, d.stationName))?.id
        || (allCustomerStations.filter(s => s.customerId === d.customerId).length === 1
          ? allCustomerStations.find(s => s.customerId === d.customerId)!.id
          : ''),
      productType: d.productType,
      litres: d.productType === 'Super/Diesel Split' ? `${(d.superLitres || 0) / 1000}/${(d.dieselLitres || 0) / 1000} K Lts` : String(d.litres),
      totalAmount: String(d.totalAmount),
      superAmount: String(d.superAmount || 0),
      dieselAmount: String(d.dieselAmount || 0),
      date: format(d.date, 'yyyy-MM-dd'),
      truckRegistration: d.truckRegistration || ''
    });
  };

  const cancelInlineEdit = () => {
    setEditingId(null);
    setEditForm(null);
  };

  const saveInlineEdit = async (id: string) => {
    if (!editForm) return;
    const originalDelivery = deliveries.find(d => d.id === id);
    if (!originalDelivery) return;

    setInlineSaveLoading(true);
    try {
      const isNonLiquid = !isLitreMeasuredProduct(editForm.productType);
      const isSplit = editForm.productType === 'Super/Diesel Split';
      let newLitres = isNonLiquid ? 0 : parseFloat(editForm.litres);
      let newAmt = parseFloat(editForm.totalAmount);
      
      let superL = originalDelivery.superLitres;
      let dieselL = originalDelivery.dieselLitres;
      let superA = originalDelivery.superAmount;
      let dieselA = originalDelivery.dieselAmount;

      if (isSplit) {
        const parts = String(editForm.litres).split('/');
        if (parts.length === 2) {
          superL = parseFloat(parts[0]) * 1000;
          dieselL = parseFloat(parts[1]) * 1000;
          newLitres = superL + dieselL;
        }
      }

      if (!isNonLiquid && !isSplit && (isNaN(newLitres) || newLitres <= 0)) {
        alert('Please enter a valid volume or quantity greater than 0.');
        setInlineSaveLoading(false);
        return;
      }

      if (isNaN(newAmt) || newAmt < 0) {
        alert('Please enter a valid total amount.');
        setInlineSaveLoading(false);
        return;
      }

      const newCustomerId = editForm.customerId;
      const newProductType = editForm.productType;

      const customerChanged = originalDelivery.customerId !== newCustomerId;
      const amountChanged = originalDelivery.totalAmount !== newAmt;

      // Resolve the station for this delivery before touching balances so an
      // invalid edit cannot leave the accounts half-updated.
      const targetStations = allCustomerStations.filter(s => s.customerId === newCustomerId);
      const existingEntries = originalDelivery.stationEntries || [];
      const isMultiEntry = existingEntries.length > 1;
      let stationPatch: Partial<Delivery> = {};

      if (isMultiEntry) {
        // A multi-station delivery keeps its per-station breakdown. Only a
        // customer change needs to remap those entries to the new customer.
        if (customerChanged) {
          const remapped = existingEntries.map((entry, idx) => {
            const match = targetStations.find(s => s.id === entry.stationId) ||
              targetStations.find(s => stationNameMatches(s.name, entry.stationName)) ||
              targetStations[Math.min(idx, Math.max(targetStations.length - 1, 0))];
            return {
              ...entry,
              stationId: match?.id || entry.stationId || '',
              stationName: match?.name || entry.stationName || ''
            };
          });
          stationPatch = {
            stationEntries: remapped,
            stationId: remapped[0]?.stationId || '',
            stationName: remapped[0]?.stationName || ''
          };
        }
      } else {
        // Single-station (or legacy untagged) delivery: the editor's station
        // dropdown decides where this delivery belongs.
        const chosenStation = targetStations.find(s => s.id === editForm.stationId) ||
          (targetStations.length === 1 ? targetStations[0] : undefined);
        if (targetStations.length > 0 && !chosenStation) {
          alert('Please select the filling station for this delivery.');
          setInlineSaveLoading(false);
          return;
        }
        stationPatch = {
          stationId: chosenStation?.id || '',
          stationName: chosenStation?.name || ''
        };
        if (existingEntries.length === 1) {
          stationPatch.stationEntries = existingEntries.map(entry => ({
            ...entry,
            stationId: chosenStation?.id || entry.stationId || '',
            stationName: chosenStation?.name || entry.stationName || ''
          }));
        }
      }

      if (customerChanged) {
        const oldCustomer = customers.find(c => c.id === originalDelivery.customerId);
        if (oldCustomer) {
          await updateCustomer(oldCustomer.id, {}, {
            balance: -originalDelivery.totalAmount,
            totalPurchases: -originalDelivery.totalAmount
          });
        }
        const newCustomer = customers.find(c => c.id === newCustomerId);
        if (newCustomer) {
          await updateCustomer(newCustomer.id, {}, {
            balance: newAmt,
            totalPurchases: newAmt
          });
        }
      } else if (amountChanged) {
        const difference = newAmt - originalDelivery.totalAmount;
        const customer = customers.find(c => c.id === originalDelivery.customerId);
        if (customer) {
          await updateCustomer(customer.id, {}, {
            balance: difference,
            totalPurchases: difference
          });
        }
      }

      await updateDelivery(id, {
        customerId: newCustomerId,
        productId: uniqueProducts.find(p => p.name === newProductType)?.id || '',
        productType: newProductType,
        litres: newLitres,
        totalAmount: newAmt,
        date: parseDateToTimestamp(editForm.date),
        truckRegistration: (editForm.truckRegistration || '').trim().toUpperCase(),
        ...stationPatch,
        ...(isSplit ? {
          superLitres: superL,
          dieselLitres: dieselL,
          superAmount: superA,
          dieselAmount: dieselA
        } : {})
      });

      setEditingId(null);
      setEditForm(null);
    } catch (err) {
      console.error(err);
      alert('Failed to save changes. Please try again.');
    } finally {
      setInlineSaveLoading(false);
    }
  };

  const handleAIResult = (data: any) => {
    if (data.extractedFields) {
      setInitialForm(data.extractedFields);
      setIsAdding(true);
    }
  };

  const openExportDialog = () => {
    const headers = ['Date', 'Customer', 'Station', 'Product Code', 'Product', 'Litres', 'Amount (KES)'];
    const rows = filtered.map(d => [
      formatReportDate(d.date),
      customers.find(c => c.id === d.customerId)?.name || 'Unknown',
      d.stationEntries && d.stationEntries.length > 1
        ? d.stationEntries.map(e => e.stationName || 'Unassigned').join('; ')
        : d.stationName || '-',
      d.productId || '-',
      formatProductLabel(d.productType),
      d.litres.toFixed(2),
      d.totalAmount.toFixed(2)
    ]);
    setExportData({ headers, rows, filename: `deliveries-${format(new Date(), 'yyyy-MM-dd')}` });
    setExportDialogOpen(true);
  };

  const handleExport = async (format: 'pdf' | 'xls' | 'csv') => {
    if (!exportData) return;
    const { headers, rows, filename } = exportData;

    if (format === 'csv') {
      const csv = [headers, ...rows]
        .map(cols => cols.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${filename}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } else if (format === 'xls') {
      const tableHtml = `
        <html>
          <head><meta charset="utf-8"></head>
          <body>
            <table border="1">
              <thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
              <tbody>
                ${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}
              </tbody>
            </table>
          </body>
        </html>
      `;
      const blob = new Blob([tableHtml], { type: 'application/vnd.ms-excel' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${filename}.xls`;
      link.click();
      URL.revokeObjectURL(url);
    } else if (format === 'pdf') {
      const doc = new jsPDF();
      const totalLitres = filtered.reduce((acc, d) => acc + (d.litres || 0), 0);
      const totalAmount = filtered.reduce((acc, d) => acc + (d.totalAmount || 0), 0);

      let currentY = await setupPdfHeader({
        doc,
        title: 'DELIVERIES REPORT',
        leftBoxLines: [
          'Loruk Energy Limited',
          'T/A Sales & Distributor',
          'P.O BOX 342',
          `Records: ${filtered.length}`
        ],
        rightBoxLines: [
          { label: 'Total Litres :', value: `${totalLitres.toLocaleString('en-US', { maximumFractionDigits: 2 })} L` },
          { label: 'Total Amount :', value: `KES ${totalAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}` }
        ]
      });

      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text('Deliveries Ledger:', 14, currentY);
      doc.setFont("helvetica", "normal");
      currentY += 6;

      autoTable(doc, {
        startY: currentY,
        theme: 'grid',
        head: [headers],
        body: rows,
        foot: [['', '', '', '', '', totalLitres.toFixed(2), `KES ${totalAmount.toLocaleString()}`]],
        headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
        bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200], fontSize: 7 },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.1, lineColor: [200, 200, 200] },
        columnStyles: {
          5: { halign: 'right' },
          6: { halign: 'right' }
        }
      });

      const finalY = (doc as any).lastAutoTable.finalY + 10;
      addPdfFooter(doc, finalY, 'Deliveries Report', 'P.O BOX 342');
      doc.save(`${filename}.pdf`);
    }
  };

  const confirmDelete = async () => {
    if (!deletingDelivery) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const customer = customers.find(c => c.id === deletingDelivery.customerId);
      if (customer) {
        await updateCustomer(customer.id, {}, {
          balance: -deletingDelivery.totalAmount,
          totalPurchases: -deletingDelivery.totalAmount
        });
      }
      await deleteDelivery(deletingDelivery.id);
      setSelectedIds(prev => prev.filter(id => id !== deletingDelivery.id));
      setDeletingDelivery(null);
    } catch (err) {
      console.error(err);
      setDeleteError('Failed to delete delivery. Please check your data and try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  const filtered = useMemo(() => {
    let result = [...deliveries];

    // 1. Text Search
    if (search.trim()) {
      const searchLower = search.toLowerCase();
      result = result.filter(d => {
        const cust = customers.find(c => c.id === d.customerId);
        return (
          (cust?.name || '').toLowerCase().includes(searchLower) || 
          (d.productType || '').toLowerCase().includes(searchLower) ||
          (d.id || '').toLowerCase().includes(searchLower)
        );
      });
    }

    // 2. Product Type Filter
    if (filterProductType !== 'All') {
      result = result.filter(d => {
        const prod = (d.productType || '').toLowerCase();
        const filter = filterProductType.toLowerCase();
        if (filter.includes('super') && prod.includes('super')) return true;
        if (filter.includes('diesel') && prod.includes('diesel')) return true;
        if (filter.includes('brake') && prod.includes('brake')) return true;
        if (filter.includes('oil') && prod.includes('oil')) return true;
        return prod === filter;
      });
    }

    // 3. Customer Filter
    if (filterCustomerId !== 'All') {
      result = result.filter(d => d.customerId === filterCustomerId);
    }

    // 4. Date Range Filters
    if (filterStartDate) {
      const startMs = new Date(filterStartDate).getTime();
      result = result.filter(d => d.date >= startMs);
    }
    if (filterEndDate) {
      // Add 23h 59m to have an inclusive end date search
      const endMs = new Date(filterEndDate).getTime() + 24 * 60 * 60 * 1000 - 1;
      result = result.filter(d => d.date <= endMs);
    }

    // 5. Volume Filters (Litres)
    if (filterMinLitres) {
      const minVal = parseFloat(filterMinLitres);
      if (!isNaN(minVal)) {
        result = result.filter(d => d.litres >= minVal);
      }
    }
    if (filterMaxLitres) {
      const maxVal = parseFloat(filterMaxLitres);
      if (!isNaN(maxVal)) {
        result = result.filter(d => d.litres <= maxVal);
      }
    }

    // 6. Sorting
    result.sort((a, b) => {
      switch (sortBy) {
        case 'date-asc':
          return a.date - b.date;
        case 'litres-desc':
          return b.litres - a.litres;
        case 'litres-asc':
          return a.litres - b.litres;
        case 'amount-desc':
          return b.totalAmount - a.totalAmount;
        case 'amount-asc':
          return a.totalAmount - b.totalAmount;
        case 'date-desc':
        default:
          return b.date - a.date;
      }
    });

    return result;
  }, [deliveries, customers, search, filterProductType, filterCustomerId, filterStartDate, filterEndDate, filterMinLitres, filterMaxLitres, sortBy]);

  const confirmBulkDelete = async () => {
    setIsBulkDeleting(true);
    setBulkDeleteError(null);
    try {
      // 1. Group total values to subtract per customer
      const customerAdjustments = new Map<string, number>();
      for (const id of selectedIds) {
        const d = deliveries.find(x => x.id === id);
        if (d) {
          customerAdjustments.set(
            d.customerId, 
            (customerAdjustments.get(d.customerId) || 0) + d.totalAmount
          );
        }
      }

      // 2. Adjust customer balances and purchases
      for (const [customerId, amount] of customerAdjustments.entries()) {
        const customer = customers.find(c => c.id === customerId);
        if (customer) {
          await updateCustomer(customerId, {}, {
            balance: -amount,
            totalPurchases: -amount
          });
        }
      }

      // 3. Delete deliveries from database
      for (const id of selectedIds) {
        await deleteDelivery(id);
      }

      setSelectedIds([]);
      setShowBulkDeleteModal(false);
    } catch (err) {
      console.error(err);
      setBulkDeleteError('An error occurred during bulk deletion. Some records may not have been deleted.');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const stats = useMemo(() => {
    const totalVolume = filtered.reduce((sum, d) => sum + d.litres, 0);

    // Product mix by family: diesel (green), premium (violet), lubricants (orange), other.
    const mix = new Map<string, { label: string; volume: number; tone: ProductTone }>();
    const addTo = (key: string, label: string, tone: ProductTone, volume: number) => {
      if (!volume) return;
      const entry = mix.get(key) || { label, volume: 0, tone };
      entry.volume += volume;
      mix.set(key, entry);
    };

    filtered.forEach(d => {
      const pt = (d.productType || '').toLowerCase();
      if (pt === 'super/diesel split') {
        addTo('diesel', 'AGO', 'diesel', d.dieselLitres || 0);
        addTo('super', 'PMS', 'super', d.superLitres || 0);
      } else if (pt.includes('diesel')) {
        addTo('diesel', 'AGO', 'diesel', d.litres);
      } else if (pt.includes('super') || pt.includes('premium')) {
        addTo('super', 'PMS', 'super', d.litres);
      } else if (pt.includes('oil')) {
        addTo('oil', 'Engine Oil', 'lubricant', d.litres);
      } else if (pt.includes('brake')) {
        addTo('brake', 'Brake Fluid', 'lubricant', d.litres);
      } else if (pt.includes('lubricant') || pt.includes('greas')) {
        addTo('greas', 'Greasing', 'lubricant', d.litres);
      } else {
        addTo('other', d.productType || 'Other', 'other', d.litres);
      }
    });

    // Lubricants each keep their own row (orange), sorted by volume like the rest.
    const productMix = Array.from(mix.entries())
      .map(([key, r]) => ({ key, ...r }))
      .filter(r => r.volume > 0)
      .sort((a, b) => b.volume - a.volume);

    const totalValue = filtered.reduce((sum, d) => sum + d.totalAmount, 0);
    const customerCount = new Set(filtered.map(d => d.customerId)).size;

    return {
      totalVolume,
      productMix,
      totalValue,
      customerCount
    };
  }, [filtered]);

  // Per-customer litres delivered (for the customer comparison chart) - filter out Unknown
  const customerVolumes = useMemo(() => {
    const byCustomer = new Map<string, { name: string; litres: number }>();
    filtered.forEach(d => {
      const name = customers.find(c => c.id === d.customerId)?.name || 'Unknown';
      if (name === 'Unknown') return; // skip Unknown - all deliveries should be assigned
      const entry = byCustomer.get(d.customerId) || { name, litres: 0 };
      entry.litres += d.litres;
      byCustomer.set(d.customerId, entry);
    });
    return Array.from(byCustomer.values()).sort((a, b) => b.litres - a.litres);
  }, [filtered, customers]);

  const bulkDeleteTotalValue = selectedIds.reduce((sum, id) => {
    const d = deliveries.find(x => x.id === id);
    return sum + (d?.totalAmount || 0);
  }, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xl">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input 
              type="text" 
              placeholder="Search by customer or delivery ID..." 
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setSelectedIds([]); // reset selection when query changes for consistency
              }}
              className="w-full pl-9 pr-4 py-2.5 bg-transparent border border-theme-border dark:border-theme-border rounded-lg text-base focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow text-theme-text placeholder:text-gray-400 dark:placeholder:text-gray-500 shadow-sm"
            />
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`px-4 py-2.5 rounded-lg border text-base font-medium flex items-center justify-center gap-2 transition-all cursor-pointer ${
              showFilters 
                ? 'bg-blue-50 dark:bg-white/5 border-theme-border text-blue-500 dark:text-blue-400 font-bold'
                : 'glass-panel border-theme-border text-gray-700 dark:text-gray-300 hover:bg-white/5 dark:hover:bg-blue-900'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {showFilters ? 'Hide Filters' : 'Filters'}
            {(filterProductType !== 'All' || filterCustomerId !== 'All' || filterStartDate || filterEndDate || filterMinLitres || filterMaxLitres || sortBy !== 'date-desc') && (
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 skeleton-glow" />
            )}
          </button>
          <button
            onClick={() => {
              const filters = { filterProductType, filterCustomerId, filterStartDate, filterEndDate, filterMinLitres, filterMaxLitres, sortBy };
              localStorage.setItem('deliveries_filters_saved', JSON.stringify(filters));
              // Show brief toast/alert - for now using console
              console.log('Filters saved:', filters);
              alert('Current filters saved!');
            }}
            className="px-4 py-2.5 rounded-lg border text-base font-medium flex items-center justify-center gap-2 transition-all cursor-pointer glass-panel border-theme-border text-gray-700 dark:text-gray-300 hover:bg-emerald-50/10 hover:text-emerald-600 dark:hover:bg-emerald-950/20 dark:hover:text-emerald-400"
          >
            <RotateCcw className="w-4 h-4" />
            Save Filters
          </button>
        </div>
        <div className="flex items-center gap-3 w-full lg:w-auto p-2 bg-[#000000] border border-[#4338CA]/30 rounded-xl shadow-inner">
          {selectedIds.length > 0 && (
            <button
              onClick={() => setShowBulkDeleteModal(true)}
              className="w-full sm:w-auto bg-[#4338CA]/15 hover:bg-[#4338CA]/25 text-slate-100 border border-[#4338CA]/30 px-4 py-2 rounded-lg text-lg font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Delete Selected ({selectedIds.length})
            </button>
          )}
          <button
            onClick={openExportDialog}
            className="w-full sm:w-auto bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:border-emerald-400 px-4 py-2 rounded-lg text-lg font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export
          </button>
          <button
            onClick={() => {
              setInitialForm(null);
              setIsAdding(true);
            }}
            className="w-full sm:w-auto bg-[#4338CA]/20 hover:bg-[#4338CA]/30 text-white border border-[#4338CA]/40 hover:border-[#4338CA]/60 px-4 py-2 rounded-lg text-lg font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Delivery
          </button>
        </div>
      </div>

      {/* Advanced Collapsible Filters Panel */}
      {showFilters && (
        <div className="p-5 glass-panel border border-theme-border rounded-xl shadow-sm space-y-4 animate-fade-in transition-colors">
          <div className="flex items-center justify-between border-b border-theme-border pb-2.5">
            <h3 className="text-sm font-bold text-theme-text uppercase tracking-wider flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-gray-500" />
              Advanced Filters & sorting
            </h3>
            <button
              onClick={() => {
                setFilterProductType('All');
                setFilterCustomerId('All');
                setFilterStartDate('');
                setFilterEndDate('');
                setFilterMinLitres('');
                setFilterMaxLitres('');
                setSortBy('date-desc');
                setSearch('');
              }}
              className="text-xs font-semibold text-gray-500 hover:text-blue-500 dark:text-gray-400 dark:hover:text-blue-400 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All Filters
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {/* Customer Filter */}
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase">Customer</label>
              <select
                value={filterCustomerId}
                onChange={e => setFilterCustomerId(e.target.value)}
                className="w-full px-3 py-2 bg-[#000000] border border-theme-border text-sm text-theme-text rounded-lg outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors cursor-pointer customer-select"
              >
                <option value="All" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">All Customers</option>
                {customers.map(c => (
                  <option key={c.id} value={c.id} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{c.name}</option>
                ))}
              </select>
            </div>

            {/* Product Type */}
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase">Product Type</label>
              <select
                value={filterProductType}
                onChange={e => setFilterProductType(e.target.value as any)}
                className="w-full px-3 py-2 bg-[#000000] border border-theme-border text-sm text-theme-text rounded-lg outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors cursor-pointer product-select"
              >
                <option value="All" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">All Products</option>
                {uniqueProducts.map(p => (
                  <option key={p.id} value={p.name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{formatProductLabel(p.name)}</option>
                ))}
                {uniqueProducts.length === 0 && (
                  <>
                    {PRODUCT_NAMES.map(name => (
                      <option key={name} value={name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{formatProductLabel(name)}</option>
                    ))}
                  </>
                )}
              </select>
            </div>

            {/* Sorting */}
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase">Sort By</label>
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value)}
                className="w-full px-3 py-2 bg-[#000000] border border-theme-border text-sm text-theme-text rounded-lg outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors cursor-pointer"
              >
                <option value="date-desc" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Newest First</option>
                <option value="date-asc" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Oldest First</option>
                <option value="litres-desc" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Volume (Highest First)</option>
                <option value="litres-asc" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Volume (Lowest First)</option>
                <option value="amount-desc" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Value (Highest First)</option>
                <option value="amount-asc" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Value (Lowest First)</option>
              </select>
            </div>

            {/* Volume Quick Summary */}
            <div className="flex items-center justify-between p-3.5 glass-panel rounded-lg border border-theme-border text-xs text-gray-500 dark:text-gray-400">
              <div className="space-y-1">
                <div>Filtered Results: <span className="font-bold text-theme-text">{filtered.length} / {deliveries.length}</span></div>
                <div>Litres / Qty: <span className="font-bold text-gray-905 dark:text-theme-text">{formatLitres(filtered.reduce((sum, x) => sum + x.litres, 0))}</span></div>
                <div>Total Amount: <span className="font-bold text-gray-950 dark:text-blue-50">{formatCurrency(filtered.reduce((sum, x) => sum + x.totalAmount, 0))}</span></div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 pt-1">
            {/* Start Date */}
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase">Start Date</label>
              <input
                type="date"
                value={filterStartDate}
                onChange={e => setFilterStartDate(e.target.value)}
                className="w-full px-3 py-2 bg-transparent border border-theme-border dark:border-theme-border text-sm text-theme-text rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
              />
            </div>

            {/* End Date */}
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase">End Date</label>
              <input
                type="date"
                value={filterEndDate}
                onChange={e => setFilterEndDate(e.target.value)}
                className="w-full px-3 py-2 bg-transparent border border-theme-border dark:border-theme-border text-sm text-theme-text rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
              />
            </div>

            {/* Min Litres */}
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase">Min Volume (L)</label>
              <input
                type="number"
                placeholder="e.g. 500"
                value={filterMinLitres}
                onChange={e => setFilterMinLitres(e.target.value)}
                className="w-full px-3 py-2 bg-transparent border border-theme-border dark:border-theme-border text-sm text-theme-text rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono shadow-sm"
              />
            </div>

            {/* Max Litres */}
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase">Max Volume (L)</label>
              <input
                type="number"
                placeholder="e.g. 10000"
                value={filterMaxLitres}
                onChange={e => setFilterMaxLitres(e.target.value)}
                className="w-full px-3 py-2 bg-transparent border border-theme-border dark:border-theme-border text-sm text-theme-text rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono shadow-sm"
              />
            </div>
          </div>
        </div>
      )}

      {isAdding && <AddDeliveryModal onClose={() => setIsAdding(false)} customers={customers} initialData={initialForm} />}
      {showAIModal && <AIInputModal onClose={() => setShowAIModal(false)} onResult={handleAIResult} />}

      {deletingDelivery && (
        <DeleteDeliveryConfirmModal
          delivery={deletingDelivery}
          customerName={customers.find(c => c.id === deletingDelivery.customerId)?.name || 'Unknown'}
          isDeleting={isDeleting}
          error={deleteError}
          onConfirm={confirmDelete}
          onClose={() => {
            setDeletingDelivery(null);
            setDeleteError(null);
          }}
        />
      )}

      {showBulkDeleteModal && (
        <DeleteMultipleConfirmModal
          count={selectedIds.length}
          totalValue={bulkDeleteTotalValue}
          isDeleting={isBulkDeleting}
          error={bulkDeleteError}
          onConfirm={confirmBulkDelete}
          onClose={() => {
            setShowBulkDeleteModal(false);
            setBulkDeleteError(null);
          }}
        />
      )}

      {/* Mini Dashboard Above Table */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" id="deliveries-mini-dashboard">
        {/* Card 1: Total Delivered Value */}
        <div className="glass-panel border border-theme-border rounded-xl p-5 shadow-sm transition-colors flex items-start justify-between">
          <div className="space-y-1.5 overflow-hidden">
            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider block truncate overflow-ellipsis">Total Delivered Value</span>
            <div className="text-xl sm:text-2xl font-extrabold font-mono text-[#4338CA] leading-tight break-words">
              {formatCurrency(stats.totalValue)}
            </div>
            <p className="text-2xs text-gray-400 dark:text-gray-500 truncate">Based on {filtered.length} filtered records</p>
          </div>
          <div className="p-3 rounded-xl shrink-0 glow-blue-wrapper">
            <Coins className="w-5 h-5 glow-blue-icon" />
          </div>
        </div>

        {/* Card 2: Total Volume Delivered */}
        <div className="glass-panel border border-theme-border rounded-xl p-5 shadow-sm transition-colors flex items-start justify-between">
          <div className="space-y-1.5 overflow-hidden">
            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider block truncate overflow-ellipsis">Total Fuel Volume</span>
            <div className="text-2xl font-extrabold font-mono text-theme-text truncate">
              {formatLitres(stats.totalVolume)} <span className="text-sm font-semibold text-gray-400 font-sans">L</span>
            </div>
            <p className="text-2xs text-gray-400 dark:text-gray-500 truncate">Dispatched across stations</p>
          </div>
          <div className="p-3 rounded-xl shrink-0 glow-blue-wrapper">
            <Fuel className="w-5 h-5 glow-blue-icon" />
          </div>
        </div>

        {/* Card 3: Product Mix — vertical list, most delivered first */}
        <div className="glass-panel border border-theme-border rounded-xl p-5 shadow-sm transition-colors space-y-2.5">
          <div className="flex justify-between items-start">
            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Product Mix</span>
            <div className="p-1.5 rounded-lg shrink-0 glow-blue-wrapper">
              <Flame className="w-4 h-4 glow-blue-icon" />
            </div>
          </div>
          {stats.productMix.length === 0 ? (
            <p className="text-xs text-gray-500 dark:text-gray-400 py-3 text-center">No product volumes for the current filters.</p>
          ) : (
            <div className="space-y-2">
              {stats.productMix.map(row => {
                const pct = stats.totalVolume > 0 ? (row.volume / stats.totalVolume) * 100 : 0;
                return (
                  <div key={row.key}>
                    <div className="flex items-baseline justify-between text-[10px] font-bold">
                      <span className={`uppercase tracking-wider ${PRODUCT_TONES[row.tone].text}`}>{row.label}</span>
                      <span className="font-mono text-theme-text">{formatLitres(row.volume)} L · {Math.round(pct)}%</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full glass-panel rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${PRODUCT_TONES[row.tone].bar} transition-all duration-500`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Customer Comparison Chart: fuel delivered (litres) */}
      <div className="glass-panel border border-theme-border rounded-xl p-5 shadow-sm transition-colors">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Fuel Delivered by Customer</h3>
          <div className="flex items-center gap-3">
            <span className="text-2xs text-gray-400 dark:text-gray-500 font-medium">{customerVolumes.length} customers</span>
            {customerVolumes.length > 0 && (
              <button
                onClick={() => setChartExpanded(prev => !prev)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg border border-theme-border text-2xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 hover:text-violet-500 dark:hover:text-violet-400 hover:border-violet-500/50 transition-colors cursor-pointer"
                title={chartExpanded ? 'Collapse chart' : 'Expand chart'}
              >
                {chartExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                {chartExpanded ? 'Collapse' : 'Expand'}
              </button>
            )}
          </div>
        </div>
        {customerVolumes.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">No delivery volumes to compare for the current filters.</p>
        ) : (
          <div className={chartExpanded ? 'space-y-2' : 'space-y-1.5'}>
            {(() => {
              const maxVol = Math.max(...customerVolumes.map(c => c.litres), 1);
              const visible = chartExpanded ? customerVolumes : customerVolumes.slice(0, 5);
              return visible.map((c, i) => (
                <div key={`${c.name}-${i}`}>
                  <div className={`flex items-baseline justify-between ${chartExpanded ? 'text-[11px] mb-1' : 'text-[10px] mb-0.5'}`}>
                    <span className="font-bold text-theme-text truncate">{c.name}</span>
                    <span className="font-mono font-semibold text-[#6366F1] shrink-0 ml-2">{formatLitres(c.litres)} L</span>
                  </div>
                  <div className={`w-full glass-panel rounded-full overflow-hidden ${chartExpanded ? 'h-2' : 'h-1.5'}`}>
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${i === 0 ? 'bg-[#4338CA]' : 'bg-[#6366F1]/70'}`}
                      style={{ width: `${(c.litres / maxVol) * 100}%` }}
                    />
                  </div>
                </div>
              ));
            })()}
            {!chartExpanded && customerVolumes.length > 5 && (
              <p className="text-2xs text-gray-400 dark:text-gray-500 text-center pt-1">
                + {customerVolumes.length - 5} more customers
              </p>
            )}
          </div>
        )}
      </div>

      <div className="table-colored glass-panel rounded border border-theme-border overflow-hidden shadow-sm transition-colors">
        <div className="overflow-x-auto">
          <table className="modern-table">
            <thead className="dark:bg-transparent border-b border-theme-border transition-colors">
              <tr className="modern-tr">
                <th className="modern-th">Date</th>
                <th className="modern-th">Truck</th>
                <th className="modern-th">Customer</th>
                <th className="modern-th">Station</th>
                <th className="modern-th">Product</th>
                <th className="modern-th">Litres / Qty</th>
                <th className="modern-th">Total Amount</th>
                <th className="modern-th">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-blue-900">
              {loading ? (
                Array.from({ length: 5 }).map((_, index) => (
                  <tr key={`skeleton-${index}`} className="skeleton-glow">
                    <td className="modern-td">
                      <div className="h-4 bg-gray-200/80 dark:bg-white/5 rounded w-24"></div>
                    </td>
                    <td className="modern-td">
                      <div className="h-4 bg-gray-200/80 dark:bg-white/5 rounded w-16"></div>
                    </td>
                    <td className="modern-td">
                      <div className="h-4 bg-gray-200/80 dark:bg-white/5 rounded w-36"></div>
                    </td>
                    <td className="modern-td">
                      <div className="h-6 bg-gray-200/80 dark:bg-white/5 rounded-md w-16"></div>
                    </td>
                    <td className="modern-td">
                      <div className="h-4 bg-gray-200/80 dark:bg-white/5 rounded w-16 ml-auto"></div>
                    </td>
                    <td className="modern-td">
                      <div className="h-4 bg-gray-200/80 dark:bg-white/5 rounded w-20 ml-auto"></div>
                    </td>
                    <td className="modern-td">
                      <div className="h-4 bg-gray-200/80 dark:bg-white/5 rounded w-20 ml-auto"></div>
                    </td>
                    <td className="modern-td">
                      <div className="h-8 w-8 bg-gray-200/80 dark:bg-white/5 rounded-md ml-auto"></div>
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr className="modern-tr"><td colSpan={8} className="px-4 py-8 text-center text-gray-600 dark:text-gray-300 text-base">No deliveries found.</td></tr>
              ) : filtered.map((d, idx) => {
                const isEditing = editingId === d.id;
                return (
                  <tr 
                    key={d.id} 
                    className={`${isEditing ? 'bg-blue-50/45 dark:bg-white/5' : 'hover:bg-white/5 dark:hover:bg-blue-900/50'} transition-colors animate-fade-in font-medium text-theme-text`}
                    style={{ animationDelay: `${idx * 30}ms`, animationFillMode: 'both' }}
                  >
                    <td className="modern-td">
                      {isEditing && editForm ? (
                        <input
                          type="date"
                          value={editForm.date}
                          onChange={e => setEditForm({ ...editForm, date: e.target.value })}
                          className="w-full px-2 py-1 bg-blue-50/50 dark:bg-white/5 border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      ) : (
                        formatReportDate(d.date)
                      )}
                    </td>
                    <td className="modern-td">
                      {isEditing && editForm ? (
                        <select
                          value={editForm.truckRegistration || ''}
                          onChange={e => setEditForm({ ...editForm, truckRegistration: e.target.value })}
                          className="w-full min-w-[110px] px-2 py-1 bg-blue-50/50 dark:bg-white/5 border border-theme-border rounded-lg text-xs font-mono font-bold text-theme-text focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                          title="Truck that made this delivery"
                        >
                          <option value="" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Unassigned</option>
                          {trucks.map(t => (
                            <option key={t.id} value={t.registration} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">
                              {t.registration}
                            </option>
                          ))}
                          {editForm.truckRegistration && !trucks.some(t => t.registration === editForm.truckRegistration) && (
                            <option value={editForm.truckRegistration} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">
                              {editForm.truckRegistration}
                            </option>
                          )}
                        </select>
                      ) : d.truckRegistration ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-500/10 border border-indigo-500/25 text-[#818CF8] font-mono text-xs font-bold">
                          {d.truckRegistration}
                        </span>
                      ) : (
                        <span className="text-theme-text-muted">—</span>
                      )}
                    </td>
                    <td className="modern-td">
                      {isEditing && editForm ? (
                        <div className="w-full min-w-[150px]">
                          <select
                            value={editForm.customerId}
                            onChange={e => {
                              const customerId = e.target.value;
                              const sts = allCustomerStations.filter(s => s.customerId === customerId);
                              // Moving the delivery to another customer must
                              // also move it to one of that customer's stations.
                              setEditForm({
                                ...editForm,
                                customerId,
                                stationId: sts.length === 1
                                  ? sts[0].id
                                  : sts.some(s => s.id === editForm.stationId) ? editForm.stationId : ''
                              });
                            }}
                            className="w-full px-2 py-1 bg-blue-50/50 dark:bg-white/5 border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                          >
                            {customers.map(c => (
                              <option key={c.id} value={c.id} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{c.name}</option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <>
                          <button 
                            onClick={() => onViewCustomer?.(d.customerId)}
                            className="hover:underline text-[#4338CA] hover:text-indigo-300 font-bold cursor-pointer text-left focus:outline-none"
                          >
                            {customers.find(c => c.id === d.customerId)?.name || 'Unknown'}
                          </button>
                        </>
                      )}
                    </td>
                    <td className="modern-td">
                      {isEditing && editForm ? (
                        d.stationEntries && d.stationEntries.length > 1 ? (
                          <div className="space-y-0.5">
                            {d.stationEntries.map((entry, i) => (
                              <span key={`${entry.stationId}-${i}`} className="block text-xs font-semibold text-emerald-400">
                                {entry.stationName || 'Unassigned'}
                              </span>
                            ))}
                            <span className="block text-[10px] text-theme-text-muted">Multi-station delivery</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <select
                              defaultValue={editForm.stationId || ''}
                              onChange={e => setEditForm({ ...editForm, stationId: e.target.value })}
                              className="w-full px-2 py-1 bg-blue-50/50 dark:bg-white/5 border border-theme-border rounded-lg text-sm text-theme-text focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                            >
                              <option value="" disabled className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">
                                {allCustomerStations.some(s => s.customerId === editForm.customerId)
                                  ? 'Select station'
                                  : 'No stations for this customer'}
                              </option>
                              {allCustomerStations
                                .filter(s => s.customerId === editForm.customerId)
                                .map(s => (
                                  <option key={s.id} value={s.id} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">
                                    {s.name}
                                  </option>
                                ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => setShowAddStationModal(true)}
                              className="px-2 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors"
                              title="Add new station for this customer"
                            >
                              <Plus className="w-3 h-3" />
                              Add
                            </button>
                          </div>
                        )
                      ) : d.stationEntries && d.stationEntries.length > 1 ? (
                        <div className="flex flex-col gap-0.5">
                          {d.stationEntries.map((entry, i) => {
                            const resolvedName = allCustomerStations.find(s => s.id === entry.stationId)?.name
                              || entry.stationName
                              || 'Unassigned';
                            return entry.stationId ? (
                              <button
                                key={`${entry.stationId}-${i}`}
                                onClick={() => onViewStation?.(entry.stationId, resolvedName)}
                                className="text-left underline cursor-pointer focus:outline-none focus-visible:underline focus-visible:text-emerald-300"
                                title={`Open ${resolvedName} dashboard`}
                                aria-label={`Open ${resolvedName} station dashboard`}
                              >
                                {resolvedName}
                              </button>
                            ) : (
                              <span key={`entry-${i}`} className="text-amber-400 text-sm font-semibold">{resolvedName}</span>
                            );
                          })}
                        </div>
                      ) : d.stationName && d.stationName !== '-' ? (
                        <button
                          onClick={() => onViewStation?.(d.stationId || '', d.stationName || '')}
                          className="underline cursor-pointer focus-visible:underline focus-visible:text-emerald-300"
                          title="Open station dashboard"
                          aria-label={`Open ${d.stationName} station dashboard`}
                        >
                          {d.stationName}
                        </button>
                      ) : (
                        <span className="text-amber-400 text-sm font-semibold">Unassigned</span>
                      )}
                    </td>
                    <td className="modern-td">
                      {isEditing && editForm ? (
                        <select
                          value={editForm.productType}
                          onChange={e => setEditForm({ ...editForm, productType: e.target.value })}
                          className="px-2 py-1 bg-blue-50/50 dark:bg-white/5 border border-theme-border rounded-lg text-sm font-bold text-theme-text focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                        >
                          {uniqueProducts.map(p => (
                            <option key={p.id} value={p.name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{formatProductLabel(p.name)}</option>
                          ))}
                          {uniqueProducts.length === 0 && (
                            <>
                              {PRODUCT_NAMES.map(name => (
                                <option key={name} value={name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{formatProductLabel(name)}</option>
                              ))}
                            </>
                          )}
                        </select>
                      ) : (
                        <span className="text-[11px] font-bold uppercase tracking-wider">
                          <ProductLabel productType={d.productType} />
                        </span>
                      )}
                    </td>
                    <td className="modern-td">
                      {isEditing && editForm && isLitreMeasuredProduct(editForm.productType) ? (
                        editForm.productType === 'Super/Diesel Split' ? (
                          <input
                            type="text"
                            value={editForm.litres}
                            onChange={e => setEditForm({ ...editForm, litres: e.target.value })}
                            className="px-2 py-1 glass-panel border border-theme-border rounded-lg text-sm text-theme-text text-right focus:outline-none focus:ring-2 focus:ring-blue-500 w-24 font-mono font-bold"
                          />
                        ) : (
                          <input
                            type="number"
                            step="0.1"
                            value={editForm.litres}
                            onChange={e => setEditForm({ ...editForm, litres: e.target.value })}
                            className="px-2 py-1 glass-panel border border-theme-border rounded-lg text-sm text-theme-text text-right focus:outline-none focus:ring-2 focus:ring-blue-500 w-24 font-mono font-bold"
                          />
                        )
                      ) : (
                        d.productType === 'Super/Diesel Split'
                          ? `${(d.superLitres || 0) / 1000}/${(d.dieselLitres || 0) / 1000}`
                          : isLitreMeasuredProduct(d.productType) ? formatLitres(d.litres) : '-'
                      )}
                    </td>
                    <td className="modern-td">
                      {isEditing && editForm ? (
                        <input
                          type="number"
                          step="0.01"
                          value={editForm.totalAmount}
                          onChange={e => setEditForm({ ...editForm, totalAmount: e.target.value })}
                          className="px-2 py-1 glass-panel border border-theme-border rounded-lg text-sm text-theme-text text-right focus:outline-none focus:ring-2 focus:ring-blue-500 w-28 font-mono font-bold"
                        />
                      ) : (
                        <span className="!text-[#4338CA] font-mono font-bold text-base tabular-nums">{formatCurrency(d.totalAmount)}</span>
                      )}
                    </td>
                    <td className="modern-td">
                      {isEditing ? (
                        <div className="flex justify-end gap-1.5">
                          <button
                            onClick={() => saveInlineEdit(d.id)}
                            disabled={inlineSaveLoading}
                            className="p-1.5 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 disabled:opacity-50 transition-colors rounded-md inline-flex items-center justify-center cursor-pointer"
                            title="Save changes"
                          >
                            <Check className="w-5 h-5" />
                          </button>
                          <button
                            onClick={cancelInlineEdit}
                            disabled={inlineSaveLoading}
                            className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-white/5 dark:hover:bg-blue-900 disabled:opacity-50 transition-colors rounded-md inline-flex items-center justify-center cursor-pointer"
                            title="Cancel edit"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>
                      ) : (
                        <div className="relative flex justify-end">
                          <button
                            className="p-2 text-gray-400 dark:text-blue-500 focus:outline-none focus:bg-blue-50 dark:focus:bg-blue-900/20 rounded-md inline-flex items-center justify-center cursor-pointer"
                            title="More actions"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleActionsMenu(d.id);
                            }}
                          >
                            <MoreVertical className="w-5 h-5" />
                          </button>
                          {openMenuId === d.id && (
                            <>
                              <div
                                className="fixed inset-0 z-30"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuId(null);
                                }}
                              />
                              <div 
                                className="absolute right-0 top-full mt-1 z-40 w-40 glass-panel border border-theme-border rounded-lg shadow-lg py-1 overflow-hidden"
                              >
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuId(null);
                                    startInlineEdit(d);
                                  }}
                                  className="w-full px-3 py-2 text-left text-xs font-semibold text-theme-text hover:bg-blue-50 dark:hover:bg-blue-900/30 flex items-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                  Edit
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuId(null);
                                    setDeletingDelivery(d);
                                  }}
                                  className="w-full px-3 py-2 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 flex items-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {exportDialogOpen && (
        <ExportFormatDialog
          isOpen={exportDialogOpen}
          onClose={() => setExportDialogOpen(false)}
          title="Export Deliveries Report"
          filename={exportData?.filename || 'deliveries'}
          onExport={handleExport}
        />
      )}
    </div>
  );
}

export function AddDeliveryModal({ onClose, customers, initialData }: { onClose: () => void, customers: any[], initialData?: any }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const { data: products } = useProducts();
  const { trucks } = useTrucks();
  const uniqueProducts = useMemo(() => {
    return Object.values(
      (products || []).reduce((acc, p) => {
        const key = p.name.trim().toLowerCase();
        if (!acc[key]) acc[key] = p;
        return acc;
      }, {} as Record<string, any>)
    );
  }, [products]);

  // Quick add product modal state
  const [showQuickAddProductModal, setShowQuickAddProductModal] = useState(false);

  // find CustomerId by name if AI gave us a customerId or name that matches
  let matchedCustomerId = '';
  if (initialData?.customerId) {
    const custNameLower = initialData.customerId.toLowerCase();
    const match = customers.find(c => c.name.toLowerCase().includes(custNameLower));
    if (match) matchedCustomerId = match.id;
  }

  const [form, setForm] = useState(() => {
    const saved = localStorage.getItem('addDeliveryForm');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse saved delivery form', e);
      }
    }
    return {
      customerId: matchedCustomerId || '',
      stationId: '',
      productType: initialData?.productType || 'Diesel',
      litres: initialData?.litres ? String(initialData.litres) : '',
      totalAmount: initialData?.amount || initialData?.totalAmount ? String(initialData.amount || initialData.totalAmount) : '',
      superAmount: '',
      dieselAmount: '',
      truckRegistration: initialData?.truckRegistration || '',
      date: localStorage.getItem('delivery_last_entered_date') || format(new Date(), 'yyyy-MM-dd')
    };
  });

  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [rate, setRate] = useState('');
  const [superRate, setSuperRate] = useState('');
  const [dieselRate, setDieselRate] = useState('');

  // Filling stations of the selected customer (station dropdown + per-station profit margin applied in background)
  const { stations: allCustomerStations } = useCustomerStations();
  const customerStations = useMemo(
    () => allCustomerStations.filter(s => s.customerId === form.customerId),
    [allCustomerStations, form.customerId]
  );

  // Keep the saved/auto-selected station valid for the currently selected customer
  useEffect(() => {
    if (form.stationId && !customerStations.some(s => s.id === form.stationId)) {
      setForm((prev: typeof form) => ({ ...prev, stationId: '' }));
    } else if (!form.stationId && customerStations.length === 1) {
      setForm((prev: typeof form) => ({ ...prev, stationId: customerStations[0].id }));
    }
  }, [form.stationId, customerStations]);

  // Shortcut: after creating a new station from the dropdown, auto-select it once it appears
  const [showAddStationModal, setShowAddStationModal] = useState(false);
  const [pendingStationName, setPendingStationName] = useState('');
  useEffect(() => {
    if (!pendingStationName) return;
    const match = allCustomerStations.find(
      s => s.customerId === form.customerId &&
        (s.name || '').trim().toLowerCase() === pendingStationName.trim().toLowerCase()
    );
    if (match) {
      setForm((prev: typeof form) => ({ ...prev, stationId: match.id }));
      setPendingStationName('');
    }
  }, [pendingStationName, allCustomerStations, form.customerId]);

  useEffect(() => {
    localStorage.setItem('addDeliveryForm', JSON.stringify(form));
    if (form.date) {
      localStorage.setItem('delivery_last_entered_date', form.date);
    }
  }, [form]);

  const handleProductTypeChange = (newProduct: string) => {
    setRate('');
    setSuperRate('');
    setDieselRate('');
    setForm(prev => ({
      ...prev,
      productType: newProduct,
      litres: '',
      superAmount: '',
      dieselAmount: '',
      totalAmount: ''
    }));
  };

  const handleLitresChange = (newLitresStr: string) => {
    const isSplit = form.productType === 'Super/Diesel Split';
    if (isSplit) {
      const parts = newLitresStr.split('/');
      if (parts.length === 2) {
        const superL = (parseFloat(parts[0]) || 0) * 1000;
        const dieselL = (parseFloat(parts[1]) || 0) * 1000;
        
        let calculatedSuperAmount = form.superAmount;
        let calculatedDieselAmount = form.dieselAmount;
        
        const sRate = parseFloat(superRate) || 0;
        if (sRate > 0) {
          calculatedSuperAmount = String(Math.round(superL * sRate));
        } else if (parseFloat(form.superAmount) > 0 && superL > 0) {
          setSuperRate((parseFloat(form.superAmount) / superL).toFixed(2));
        }
        
        const dRate = parseFloat(dieselRate) || 0;
        if (dRate > 0) {
          calculatedDieselAmount = String(Math.round(dieselL * dRate));
        } else if (parseFloat(form.dieselAmount) > 0 && dieselL > 0) {
          setDieselRate((parseFloat(form.dieselAmount) / dieselL).toFixed(2));
        }
        
        const sum = (parseFloat(calculatedSuperAmount) || 0) + (parseFloat(calculatedDieselAmount) || 0);
        setForm(prev => ({
          ...prev,
          litres: newLitresStr,
          superAmount: calculatedSuperAmount,
          dieselAmount: calculatedDieselAmount,
          totalAmount: String(sum)
        }));
      } else {
        setForm(prev => ({ ...prev, litres: newLitresStr }));
      }
    } else {
      const l = parseFloat(newLitresStr) || 0;
      const r = parseFloat(rate) || 0;
      if (l > 0 && r > 0) {
        const calculatedAmount = String(Math.round(l * r));
        setForm(prev => ({
          ...prev,
          litres: newLitresStr,
          totalAmount: calculatedAmount
        }));
      } else if (l > 0 && parseFloat(form.totalAmount) > 0) {
        const calculatedRate = (parseFloat(form.totalAmount) / l).toFixed(2);
        setRate(calculatedRate);
        setForm(prev => ({ ...prev, litres: newLitresStr }));
      } else {
        setForm(prev => ({ ...prev, litres: newLitresStr }));
      }
    }
  };

  const handleRateChange = (newRateStr: string) => {
    setRate(newRateStr);
    const l = parseFloat(form.litres) || 0;
    const r = parseFloat(newRateStr) || 0;
    if (l > 0 && r > 0) {
      const calculatedAmount = String(Math.round(l * r));
      setForm(prev => ({
        ...prev,
        totalAmount: calculatedAmount
      }));
    }
  };

  const handleTotalAmountChange = (newAmountStr: string) => {
    const l = parseFloat(form.litres) || 0;
    const amt = parseFloat(newAmountStr) || 0;
    if (l > 0 && amt > 0) {
      const calculatedRate = (amt / l).toFixed(2);
      setRate(calculatedRate);
    }
    setForm(prev => ({ ...prev, totalAmount: newAmountStr }));
  };

  const handleSuperRateChange = (newRateStr: string) => {
    setSuperRate(newRateStr);
    const parts = String(form.litres).split('/');
    if (parts.length === 2) {
      const superL = (parseFloat(parts[0]) || 0) * 1000;
      const r = parseFloat(newRateStr) || 0;
      if (superL > 0 && r > 0) {
        const calculatedSuperAmount = String(Math.round(superL * r));
        const sum = (parseFloat(calculatedSuperAmount) || 0) + (parseFloat(form.dieselAmount) || 0);
        setForm(prev => ({
          ...prev,
          superAmount: calculatedSuperAmount,
          totalAmount: String(sum)
        }));
      }
    }
  };

  const handleDieselRateChange = (newRateStr: string) => {
    setDieselRate(newRateStr);
    const parts = String(form.litres).split('/');
    if (parts.length === 2) {
      const dieselL = (parseFloat(parts[1]) || 0) * 1000;
      const r = parseFloat(newRateStr) || 0;
      if (dieselL > 0 && r > 0) {
        const calculatedDieselAmount = String(Math.round(dieselL * r));
        const sum = (parseFloat(form.superAmount) || 0) + (parseFloat(calculatedDieselAmount) || 0);
        setForm(prev => ({
          ...prev,
          dieselAmount: calculatedDieselAmount,
          totalAmount: String(sum)
        }));
      }
    }
  };

  const handleSuperAmountChange = (newAmountStr: string) => {
    const parts = String(form.litres).split('/');
    if (parts.length === 2) {
      const superL = (parseFloat(parts[0]) || 0) * 1000;
      const amt = parseFloat(newAmountStr) || 0;
      if (superL > 0 && amt > 0) {
        setSuperRate((amt / superL).toFixed(2));
      }
    }
    const sum = (parseFloat(newAmountStr) || 0) + (parseFloat(form.dieselAmount) || 0);
    setForm(prev => ({
      ...prev,
      superAmount: newAmountStr,
      totalAmount: String(sum)
    }));
  };

  const handleDieselAmountChange = (newAmountStr: string) => {
    const parts = String(form.litres).split('/');
    if (parts.length === 2) {
      const dieselL = (parseFloat(parts[1]) || 0) * 1000;
      const amt = parseFloat(newAmountStr) || 0;
      if (dieselL > 0 && amt > 0) {
        setDieselRate((amt / dieselL).toFixed(2));
      }
    }
    const sum = (parseFloat(form.superAmount) || 0) + (parseFloat(newAmountStr) || 0);
    setForm(prev => ({
      ...prev,
      dieselAmount: newAmountStr,
      totalAmount: String(sum)
    }));
  };

  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    
    const isNonLiquid = !isLitreMeasuredProduct(form.productType);
    const isSplit = form.productType === 'Super/Diesel Split';
    
    // Validate: diesel/super cannot have zero quantity, LPG/uniforms can be zero
    if (!isNonLiquid && (!form.litres || parseFloat(form.litres) === 0)) {
      setValidationError('Quantity must be greater than 0 for this product type');
      return;
    }
    
    if (!form.customerId) {
      setValidationError('Please select a customer');
      return;
    }

    if (customerStations.length === 0) {
      setValidationError('This customer has no filling station yet. Choose "+ Add New Station..." before recording the delivery.');
      return;
    }
    
    if (!isNonLiquid && !form.litres) {
      setValidationError('Litres required for liquid products');
      return;
    }
    
    if (isSplit) {
      const parts = String(form.litres).split('/');
      if (parts.length === 2) {
        const superL = parseFloat(parts[0]) || 0;
        const dieselL = parseFloat(parts[1]) || 0;
        if (superL === 0 && dieselL === 0) {
          setValidationError('At least one component (Super/Diesel) must have quantity > 0');
          return;
        }
      }
    }
    
    if (!isSplit && !form.totalAmount) {
      setValidationError('Total amount required');
      return;
    }
    
    if (isSplit && (!form.superAmount || !form.dieselAmount)) {
      setValidationError('Both PMS and AGO amounts are required for a combined delivery');
      return;
    }

    // Never allow a delivery without a filling station when the customer has
    // stations. Single-station customers auto-fall back to their only station.
    let selectedStation = customerStations.find(s => s.id === form.stationId);
    if (!selectedStation && customerStations.length === 1) selectedStation = customerStations[0];
    if (customerStations.length > 0 && !selectedStation) {
      setValidationError('Please select a filling station for this delivery');
      return;
    }

    setLoading(true);
    
    try {
      let amt = parseFloat(form.totalAmount) || 0;
      let finalLitres = isNonLiquid ? 0 : parseFloat(form.litres);
      let superL = 0;
      let dieselL = 0;
      let superA = 0;
      let dieselA = 0;
      
      if (isSplit) {
        const parts = String(form.litres).split('/');
        if (parts.length === 2) {
          superL = parseFloat(parts[0]) * 1000;
          dieselL = parseFloat(parts[1]) * 1000;
          finalLitres = superL + dieselL;
        }
        superA = parseFloat(form.superAmount) || 0;
        dieselA = parseFloat(form.dieselAmount) || 0;
        amt = superA + dieselA;
      }
      
      await createDelivery({  
        customerId: form.customerId, 
        stationId: selectedStation?.id || '',
        stationName: selectedStation?.name || '',
        truckRegistration: (form.truckRegistration || '').trim().toUpperCase() || undefined,
        date: parseDateToTimestamp(form.date),
        productId: uniqueProducts.find(p => p.name === form.productType)?.id || '',
        productType: form.productType,
        litres: finalLitres,
        totalAmount: amt,
        ...(isSplit ? {
          superLitres: superL,
          dieselLitres: dieselL,
          superAmount: superA,
          dieselAmount: dieselA
        } : {}),
        createdBy: user?.uid || 'unknown'
      }, user?.email || 'system');
      const customer = customers.find(c => c.id === form.customerId);
      if (customer) {
        await updateCustomer(customer.id, {}, {
          balance: amt,
          totalPurchases: amt
        });
      }
      localStorage.removeItem('addDeliveryForm');
      onClose();
    } catch (err) {
      console.error(err);
      alert('Failed to record delivery');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4 z-50">
      <div className="bg-[#000000] rounded-2xl shadow-2xl border border-white/10 w-full max-w-md overflow-hidden transition-colors">
        <form onSubmit={handleSubmit}>
          <div className="px-6 py-5 border-b border-white/10 bg-[#000000] flex justify-between items-center">
            <h3 className="text-xl font-bold text-white">Record Fuel Delivery</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowQuickAddProductModal(true)}
                className="p-2 bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 rounded-lg cursor-pointer transition-colors"
                title="Quick add product shortcut"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button type="button" onClick={onClose} className="text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"><X className="w-5 h-5"/></button>
            </div>
          </div>
          {validationError && (
            <div className="px-6 py-3 bg-red-500/10 border-b border-red-500/30">
              <p className="text-sm text-red-400 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                {validationError}
              </p>
            </div>
          )}
          <div className="p-6 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-slate-300 mb-1.5">Customer</label>
              <div className="flex items-center gap-2">
                <select 
                  required
                  value={form.customerId}
                  onChange={e => {
                    if (e.target.value === '__ADD_NEW_CUSTOMER__') {
                      setShowAddCustomerModal(true);
                    } else {
                      setForm({...form, customerId: e.target.value, stationId: ''});
                    }
                  }}
                  className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-slate-200 font-semibold cursor-pointer outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 shadow-sm transition-colors text-base customer-select"
                >
                  <option value="" disabled className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Select a customer</option>
                  <option value="__ADD_NEW_CUSTOMER__" className="bg-[#1e1b4b] text-indigo-300 font-bold">+ Add New Customer...</option>
                  {customers.map(c => <option key={c.id} value={c.id} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{c.name}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(true)}
                  className="p-2.5 bg-[#4338CA]/15 hover:bg-[#4338CA]/25 text-[#4338CA] border border-[#4338CA]/30 rounded-lg shrink-0 cursor-pointer flex items-center justify-center transition-colors shadow-sm"
                  title="Add new customer shortcut"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
            {(form.customerId) && (
              <div>
                <label className="block text-sm font-semibold text-slate-300 mb-1.5">
                  Filling Station{customerStations.length > 1 ? ' *' : ''}
                </label>
                <select
                  required={customerStations.length >= 1}
                  value={form.stationId || ''}
                  onChange={e => {
                    if (e.target.value === '__ADD_NEW_STATION__') {
                      setShowAddStationModal(true);
                      return;
                    }
                    setForm({...form, stationId: e.target.value});
                  }}
                  className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-slate-200 font-semibold cursor-pointer outline-none hover:border-violet-500 hover:text-violet-300 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 shadow-sm transition-colors text-base product-select"
                >
                  {customerStations.length === 0 ? (
                    <option value="" disabled className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">No stations yet</option>
                  ) : (
                    <option value="" disabled className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">
                      {customerStations.length > 1 ? 'Select a station' : customerStations[0].name}
                    </option>
                  )}
                  {customerStations.map(s => (
                    <option key={s.id} value={s.id} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">
                      {s.name}{s.location ? ` — ${s.location}` : ''}{(s.profitMargin || 0) > 0 ? ` · KES ${s.profitMargin}/L` : ''}
                    </option>
                  ))}
                  <option value="__ADD_NEW_STATION__" className="bg-[#1e1b4b] text-indigo-300 font-bold">+ Add New Station...</option>
                </select>
                <p className="text-xs text-gray-500 mt-1">Profit is calculated in the background as litres × this station's margin.</p>
              </div>
            )}
            <div>
              <label className="block text-sm font-semibold text-slate-300 mb-1.5">Product Type</label>
              <select 
                value={form.productType}
                onChange={e => handleProductTypeChange(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-slate-200 font-semibold cursor-pointer outline-none hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 shadow-sm transition-colors text-base product-select"
              >
                {uniqueProducts.map(p => (
                  <option key={p.id} value={p.name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{formatProductLabel(p.name)}</option>
                ))}
                {uniqueProducts.length === 0 && (
                  <>
                    {PRODUCT_NAMES.map(name => (
                      <option key={name} value={name} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">{formatProductLabel(name)}</option>
                    ))}
                  </>
                )}
                <option value="Super/Diesel Split" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">PMS &amp; AGO</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-300 mb-1.5">Truck (optional)</label>
              <select
                value={form.truckRegistration || ''}
                onChange={e => setForm({ ...form, truckRegistration: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-[#000000] border border-white/10 rounded-lg text-slate-200 font-mono font-semibold cursor-pointer outline-none hover:border-indigo-500 hover:text-indigo-300 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 shadow-sm transition-colors text-base"
              >
                <option value="" className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">Unassigned</option>
                {trucks.map(t => (
                  <option key={t.id} value={t.registration} className="bg-white dark:bg-[#09090B] dark:text-gray-100 text-gray-900">
                    {t.registration}
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-500 mt-1">Links this delivery to the truck lifecycle timeline.</p>
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-300 mb-1.5">Delivery Date</label>
              <input 
                type="date"
                required
                value={form.date}
                onChange={e => {
                  setForm({...form, date: e.target.value});
                  localStorage.setItem('last_static_date', e.target.value);
                  localStorage.setItem('delivery_last_entered_date', e.target.value);
                }}
                className="w-full px-3.5 py-2.5 glass-panel border border-theme-border rounded-lg text-slate-200 text-base shadow-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            
            {form.productType === 'Super/Diesel Split' ? (
              <>
                <div>
                  <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Litres — PMS / AGO (e.g. 7/3)</label>
                  <input 
                    type="text" required placeholder="e.g. 7/3"
                    value={form.litres} onChange={e => handleLitresChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                  />
                  <p className="text-xs text-gray-500 mt-1">Multiplies digit by 1000 (e.g. 7/3 = 7,000L PMS, 3,000L AGO)</p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Super Rate (KES/L)</label>
                    <input 
                      type="number" step="0.01" placeholder="e.g. 200"
                      value={superRate} onChange={e => handleSuperRateChange(e.target.value)}
                      className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Diesel Rate (KES/L)</label>
                    <input 
                      type="number" step="0.01" placeholder="e.g. 180"
                      value={dieselRate} onChange={e => handleDieselRateChange(e.target.value)}
                      className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Super Amount (KES)</label>
                    <input 
                      type="number" step="0.01" required
                      value={form.superAmount} onChange={e => handleSuperAmountChange(e.target.value)}
                      className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Diesel Amount (KES)</label>
                    <input 
                      type="number" step="0.01" required
                      value={form.dieselAmount} onChange={e => handleDieselAmountChange(e.target.value)}
                      className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Total Amount (KES)</label>
                  <input 
                    type="number" step="1" required
                    value={form.totalAmount} onChange={e => handleTotalAmountChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-4">
                {isLitreMeasuredProduct(form.productType) ? (
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Litres / Quantity</label>
                      <input 
                        type="number" step="0.1" required
                        value={form.litres} onChange={e => handleLitresChange(e.target.value)}
                        className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Rate (KES/L)</label>
                      <input 
                        type="number" step="0.01" placeholder="e.g. 195.50"
                        value={rate} onChange={e => handleRateChange(e.target.value)}
                        className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                      />
                    </div>
                  </div>
                ) : null}
                <div>
                  <label className="block text-sm font-semibold text-blue-900 dark:text-theme-text mb-1.5">Total Amount (KES)</label>
                  <input 
                    type="number" step="1" required
                    value={form.totalAmount} onChange={e => handleTotalAmountChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 glass-panel border border-theme-border dark:border-theme-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-blue-900 dark:text-blue-50 text-base shadow-sm"
                  />
                </div>
              </div>
            )}
          </div>
          <div className="px-6 py-4 bg-[#000000] border-t border-white/10 flex justify-end gap-3">
             <button type="button" onClick={onClose} disabled={loading} className="px-4 py-2 text-base font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer">Cancel</button>
             <button type="submit" disabled={loading} className="px-5 py-2 bg-[#4338CA] hover:bg-[#4338CA]/90 text-white rounded-lg text-base font-semibold transition-colors cursor-pointer shadow-md shadow-[#4338CA]/30">Record Delivery</button>
          </div>
        </form>
      </div>

      <QuickAddCustomerModal
        isOpen={showAddCustomerModal}
        onClose={() => setShowAddCustomerModal(false)}
        onSuccess={(newCustId) => {
          setForm(prev => ({ ...prev, customerId: newCustId }));
        }}
      />

      <QuickAddStationModal
        isOpen={showAddStationModal}
        customerId={form.customerId}
        customerName={customers.find(c => c.id === form.customerId)?.name}
        onClose={() => setShowAddStationModal(false)}
        onCreated={(name) => setPendingStationName(name)}
      />

      <QuickAddProductModal
        isOpen={showQuickAddProductModal}
        onClose={() => setShowQuickAddProductModal(false)}
        onCreated={(newProductId) => {
          // After creating product, select it in the form
          const prod = products?.find(p => p.id === newProductId);
          if (prod) {
            setForm(prev => ({ ...prev, productType: prod.name }));
          }
        }}
      />
    </div>
  );
}
