import React, { useMemo, useState } from 'react';
import { useDeliveryNotes, useCustomerInvoices, usePaymentAccounts } from '../lib/db';
import { generateDeliveryNotePdf } from '../lib/invoicePdf';
import { formatCurrency } from '../lib/utils';
import { format } from 'date-fns';
import { Download, FileText, Search, Truck, PackageCheck, Layers } from 'lucide-react';
import { DeliveryNote } from '../types';
import { formatDeliveryNoteNumber, formatInvoiceNumber } from '../lib/documents';
import { formatProductLabel } from '../lib/productCatalog';

export default function DeliveryNotes() {
  const { notes, loading } = useDeliveryNotes();
  const { invoices } = useCustomerInvoices();
  const { accounts } = usePaymentAccounts();
  const [search, setSearch] = useState('');

  const defaultAccount = accounts.find(a => a.isDefault) || accounts[0];
  const invoiceByDelivery = useMemo(
    () => new Map(invoices.filter(inv => inv.deliveryId).map(inv => [inv.deliveryId, inv])),
    [invoices]
  );

  const sortedNotes = useMemo(
    () =>
      [...notes].sort(
        (a, b) => (b.deliveryDate || 0) - (a.deliveryDate || 0) || b.noteNumber - a.noteNumber
      ),
    [notes]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return sortedNotes;
    return sortedNotes.filter(note => {
      return (
        String(note.noteNumber).includes(term) ||
        (note.noteNumberLabel || '').toLowerCase().includes(term) ||
        (note.customerName || '').toLowerCase().includes(term) ||
        (note.stationName || '').toLowerCase().includes(term) ||
        String(note.invoiceNumber).includes(term) ||
        (note.productType || '').toLowerCase().includes(term)
      );
    });
  }, [sortedNotes, search]);

  const totals = useMemo(
    () =>
      sortedNotes.reduce(
        (acc, note) => {
          acc.litres += note.litres || 0;
          acc.amount += note.amount || 0;
          return acc;
        },
        { litres: 0, amount: 0 }
      ),
    [sortedNotes]
  );

  const downloadNote = async (note: DeliveryNote) => {
    const invoice = invoiceByDelivery.get(note.deliveryId);
    const account =
      accounts.find(a => a.id === invoice?.paymentAccountId) || defaultAccount || null;
    try {
      await generateDeliveryNotePdf(note, account);
    } catch (err: any) {
      console.error(err);
      alert(err?.message || 'Could not generate the delivery note PDF.');
    }
  };

  return (
    <div className="space-y-6" id="delivery-notes-page-container">
      <div>
        <h2 className="text-xl font-bold text-theme-text flex items-center gap-2">
          <Truck className="w-5 h-5 text-[#4F46E5]" />
          Delivery Notes
        </h2>
        <p className="text-xs text-theme-text-muted mt-1">
          Each delivery is issued a numbered delivery note. The same delivery number appears on its invoice.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card label="Delivery Notes" value={String(sortedNotes.length)} icon={PackageCheck} tone="text-[#4F46E5]" />
        <Card
          label="Total Litres"
          value={totals.litres.toLocaleString('en-US', { maximumFractionDigits: 2 })}
          icon={Layers}
          tone="text-emerald-400"
        />
        <Card label="Total Value" value={formatCurrency(totals.amount)} icon={FileText} tone="text-amber-400" />
      </div>

      <div className="glass-panel rounded-xl border border-theme-border p-4">
        <div className="relative max-w-sm w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search note, customer, station or invoice..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-[#000000] border border-theme-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 text-theme-text placeholder:text-gray-400"
          />
        </div>
      </div>

      <div className="table-colored glass-panel rounded-xl border border-theme-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="modern-table">
            <thead>
              <tr className="modern-tr">
                <th className="modern-th">Delivery Note</th>
                <th className="modern-th">Date</th>
                <th className="modern-th">Customer</th>
                <th className="modern-th">Station</th>
                <th className="modern-th">Invoice No.</th>
                <th className="modern-th">Product</th>
                <th className="modern-th text-right">Litres</th>
                <th className="modern-th text-right">Amount</th>
                <th className="modern-th text-right">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-blue-900/30 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-theme-text-muted">
                    Loading delivery notes...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-theme-text-muted">
                    No delivery notes found. Notes are generated automatically for every delivery.
                  </td>
                </tr>
              ) : (
                filtered.map(note => (
                  <tr key={note.id} className="hover:bg-white/5 transition-colors">
                    <td className="modern-td font-mono font-bold text-[#818CF8]">
                      {note.noteNumberLabel || formatDeliveryNoteNumber(note.noteNumber)}
                    </td>
                    <td className="modern-td text-xs text-theme-text-muted">
                      {note.deliveryDate ? format(note.deliveryDate, 'dd MMM yyyy') : '—'}
                    </td>
                    <td className="modern-td font-semibold">{note.customerName}</td>
                    <td className="modern-td text-xs text-theme-text-muted">{note.stationName || '—'}</td>
                    <td className="modern-td font-mono text-xs">
                      {formatInvoiceNumber(note.invoiceNumber) || '—'}
                    </td>
                    <td className="modern-td text-xs">{formatProductLabel(note.productType)}</td>
                    <td className="modern-td text-right font-mono text-xs">
                      {Number(note.litres || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="modern-td text-right font-mono text-xs font-bold">
                      {formatCurrency(note.amount)}
                    </td>
                    <td className="modern-td text-right">
                      <button
                        onClick={() => downloadNote(note)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 rounded-lg transition-colors cursor-pointer"
                        title={`Download delivery note ${note.noteNumberLabel}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Card({
  label,
  value,
  icon: Icon,
  tone
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}) {
  return (
    <div className="glass-panel p-5 rounded-xl border border-theme-border flex items-center gap-4">
      <div className={`w-11 h-11 rounded-lg bg-white/5 flex items-center justify-center ${tone}`}>
        <Icon className="w-5 h-5" />
      </div>
      <div>
        <span className="text-xs text-theme-text-muted block font-medium">{label}</span>
        <span className={`text-xl font-bold font-mono ${tone}`}>{value}</span>
      </div>
    </div>
  );
}
