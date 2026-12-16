import {
  ProcSettings,
  ProcLineItem,
  ProcTotals,
  ProcPurchaseOrder,
  ProcPurchaseReceipt,
  ProcPurchaseInvoice,
  ProcVendorPayment,
  ProcVendor,
  ProcBankReconciliation,
} from '../types';

export const PROC_COLLECTIONS = {
  vendors: 'proc_vendors',
  transporters: 'proc_transporters',
  trucks: 'proc_trucks',
  drivers: 'proc_drivers',
  orders: 'proc_purchase_orders',
  receipts: 'proc_purchase_receipts',
  invoices: 'proc_purchase_invoices',
  loading: 'proc_loading_records',
  payments: 'proc_vendor_payments',
  recons: 'proc_bank_reconciliations',
  settings: 'proc_settings',
} as const;

export const TAXABLE_INVOICE_STATUSES: string[] = ['Submitted', 'Partially Paid', 'Paid'];
export const COMMITTED_PAYMENT_STATUSES: string[] = ['Submitted', 'Cleared'];

export const DEFAULT_PROC_SETTINGS: Omit<ProcSettings, 'id'> = {
  companyName: 'Loruk Energy Ltd',
  currency: 'KES',
  poPrefix: 'PO',
  receiptPrefix: 'GRN',
  invoicePrefix: 'SINV',
  loadingPrefix: 'LD',
  paymentPrefix: 'PV',
  reconPrefix: 'BR',
  approvalThreshold: 500000,
  defaultTaxRate: 16,
  defaultPaymentTerms: 30,
  bankAccounts: ['KCB Bank', 'Equity Bank', 'Co-operative Bank', 'Petty Cash'],
  units: ['Litres', 'Pieces', 'Drums', 'Bags', 'Tonnes', 'Kg', 'Cartons', 'Units'],
  brandAccent: '#34D399',
  footerNote: 'Loruk Energy Ltd — Procurement & Vendor Management',
};

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatProcDate(value?: string | number | null): string {
  if (!value) return '—';
  const d = typeof value === 'number' ? new Date(value) : new Date(`${value}T00:00:00`);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatProcDateTime(ts?: number | null): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function num(value: any): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function round2(value: number): number {
  return Math.round((num(value) + Number.EPSILON) * 100) / 100;
}

export function money(value: number): string {
  const clean = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 2,
  }).format(clean);
}

export function compactMoney(value: number): string {
  const clean = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(clean);
  if (abs >= 1_000_000) return `KES ${(clean / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `KES ${(clean / 1_000).toFixed(1)}K`;
  return money(clean);
}

export function computeLineAmount(item: Pick<ProcLineItem, 'quantity' | 'unitPrice'>): number {
  return round2(num(item.quantity) * num(item.unitPrice));
}

export function computeTotals(items: ProcLineItem[], taxRate: number): ProcTotals {
  const subtotal = round2(items.reduce((sum, item) => sum + computeLineAmount(item), 0));
  const taxAmount = round2(subtotal * (num(taxRate) / 100));
  return { subtotal, taxAmount, total: round2(subtotal + taxAmount) };
}

export function nextDocumentNumber(prefix: string, existingNumbers: Array<string | undefined>): string {
  const year = new Date().getFullYear();
  const cleanPrefix = (prefix || 'DOC').trim().toUpperCase();
  const head = `${cleanPrefix}-${year}-`;
  let max = 0;
  for (const raw of existingNumbers) {
    if (!raw) continue;
    const candidate = String(raw).trim().toUpperCase();
    if (!candidate.startsWith(head)) continue;
    const tail = candidate.slice(head.length);
    const seq = parseInt(tail, 10);
    if (Number.isFinite(seq) && seq > max) max = seq;
  }
  return `${head}${String(max + 1).padStart(4, '0')}`;
}

export function nextVendorCode(vendors: ProcVendor[]): string {
  let max = 0;
  for (const v of vendors) {
    const match = /^VEN-(\d+)$/i.exec(v.code || '');
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `VEN-${String(max + 1).padStart(3, '0')}`;
}

export function safeId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function historyEntry(action: string, by: string, note?: string) {
  return { at: Date.now(), by: by || 'system', action, ...(note ? { note } : {}) };
}

export function statusTone(status: string): 'neutral' | 'amber' | 'emerald' | 'indigo' | 'sky' | 'rose' {
  switch (status) {
    case 'Draft':
    case 'Inactive':
    case 'Cancelled':
      return status === 'Cancelled' ? 'rose' : 'neutral';
    case 'Pending Approval':
    case 'Partially Received':
    case 'Partially Paid':
    case 'Loading':
    case 'Maintenance':
      return 'amber';
    case 'Approved':
    case 'Dispatched':
      return 'indigo';
    case 'Submitted':
    case 'Cleared':
      return 'sky';
    case 'Completed':
    case 'Paid':
    case 'Delivered':
    case 'Active':
      return 'emerald';
    default:
      return 'neutral';
  }
}

// ---------------- VENDOR LEDGER ----------------

export interface VendorLedgerRow {
  key: string;
  date: string;
  type: 'Opening' | 'Invoice' | 'Payment';
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  docId?: string;
  docKind?: 'invoice' | 'payment';
  status?: string;
}

export function getVendorLedger(
  vendor: ProcVendor,
  invoices: ProcPurchaseInvoice[],
  payments: ProcVendorPayment[]
): { rows: VendorLedgerRow[]; totalInvoiced: number; totalPaid: number; balance: number } {
  const raw: Omit<VendorLedgerRow, 'balance'>[] = [];
  const opening = num(vendor.openingBalance);
  if (opening !== 0) {
    raw.push({
      key: `opening-${vendor.id || vendor.code}`,
      date: '0000-01-01',
      type: 'Opening',
      reference: vendor.code || '—',
      description: 'Opening balance brought forward',
      debit: opening < 0 ? Math.abs(opening) : 0,
      credit: opening > 0 ? opening : 0,
    });
  }

  const vendorInvoices = invoices.filter(
    i => i.vendorId === vendor.id && TAXABLE_INVOICE_STATUSES.includes(i.status)
  );
  const vendorPayments = payments.filter(
    p => p.vendorId === vendor.id && COMMITTED_PAYMENT_STATUSES.includes(p.status)
  );

  for (const inv of vendorInvoices) {
    raw.push({
      key: `inv-${inv.id}`,
      date: inv.invoiceDate || '',
      type: 'Invoice',
      reference: inv.number,
      description: inv.supplierInvoiceNumber ? `Supplier Invoice ${inv.supplierInvoiceNumber}` : 'Purchase invoice',
      debit: 0,
      credit: num(inv.total),
      docId: inv.id,
      docKind: 'invoice',
      status: inv.status,
    });
  }
  for (const pay of vendorPayments) {
    raw.push({
      key: `pay-${pay.id}`,
      date: pay.paymentDate || '',
      type: 'Payment',
      reference: pay.number,
      description: pay.reference ? `${pay.method} — ${pay.reference}` : pay.method,
      debit: num(pay.amount),
      credit: 0,
      docId: pay.id,
      docKind: 'payment',
      status: pay.status,
    });
  }

  raw.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.type !== b.type) return a.type === 'Invoice' ? -1 : 1;
    return a.reference.localeCompare(b.reference);
  });

  let running = 0;
  const rows: VendorLedgerRow[] = raw.map(entry => {
    running = round2(running + entry.credit - entry.debit);
    return { ...entry, balance: running };
  });

  const totalInvoiced = round2(vendorInvoices.reduce((s, i) => s + num(i.total), 0));
  const totalPaid = round2(vendorPayments.reduce((s, p) => s + num(p.amount), 0));

  return { rows, totalInvoiced, totalPaid, balance: running };
}

export function getOutstandingForInvoice(invoice: ProcPurchaseInvoice): number {
  return Math.max(0, round2(num(invoice.total) - num(invoice.paidAmount)));
}

export function vendorPayablesBalance(
  vendor: ProcVendor,
  invoices: ProcPurchaseInvoice[],
  payments: ProcVendorPayment[]
): number {
  return getVendorLedger(vendor, invoices, payments).balance;
}

// ---------------- QUANTITY RECONCILIATION ----------------

export interface QtyReconRow {
  key: string;
  orderId?: string;
  orderNumber: string;
  orderStatus: string;
  vendorId: string;
  vendorName: string;
  productName: string;
  unit: string;
  orderedQty: number;
  receivedQty: number;
  invoicedQty: number;
  pendingReceipt: number;
  receiptVariance: number;
  billingVariance: number;
  hasDiscrepancy: boolean;
}

export function getQuantityReconciliation(
  orders: ProcPurchaseOrder[],
  receipts: ProcPurchaseReceipt[],
  invoices: ProcPurchaseInvoice[],
  vendors: ProcVendor[]
): QtyReconRow[] {
  const vendorMap = new Map(vendors.map(v => [v.id!, v.name]));
  const submittedReceipts = receipts.filter(r => r.status === 'Submitted');
  const committedInvoices = invoices.filter(i => TAXABLE_INVOICE_STATUSES.includes(i.status));

  const receivedByPoItem = new Map<string, number>();
  for (const rec of submittedReceipts) {
    for (const item of rec.items || []) {
      if (!item.purchaseOrderItemId) continue;
      receivedByPoItem.set(
        item.purchaseOrderItemId,
        round2((receivedByPoItem.get(item.purchaseOrderItemId) || 0) + num(item.quantity))
      );
    }
  }
  const invoicedByPoItem = new Map<string, number>();
  for (const inv of committedInvoices) {
    for (const item of inv.items || []) {
      if (!item.purchaseOrderItemId) continue;
      invoicedByPoItem.set(
        item.purchaseOrderItemId,
        round2((invoicedByPoItem.get(item.purchaseOrderItemId) || 0) + num(item.quantity))
      );
    }
  }

  const rows: QtyReconRow[] = [];
  for (const order of orders) {
    if (order.status === 'Cancelled') continue;
    for (const item of order.items || []) {
      const ordered = round2(num(item.quantity));
      const received = round2(receivedByPoItem.get(item.id) ?? num(item.receivedQuantity));
      const invoiced = round2(invoicedByPoItem.get(item.id) ?? num(item.invoicedQuantity));
      const pendingReceipt = round2(Math.max(0, ordered - received));
      const receiptVariance = round2(received - ordered);
      const billingVariance = round2(invoiced - ordered);
      const hasDiscrepancy = Math.abs(receiptVariance) > 0.001 || Math.abs(billingVariance) > 0.001;
      rows.push({
        key: `${order.id}::${item.id}`,
        orderId: order.id,
        orderNumber: order.number,
        orderStatus: order.status,
        vendorId: order.vendorId,
        vendorName: vendorMap.get(order.vendorId) || 'Unknown vendor',
        productName: item.productName || '—',
        unit: item.unit || 'Units',
        orderedQty: ordered,
        receivedQty: received,
        invoicedQty: invoiced,
        pendingReceipt,
        receiptVariance,
        billingVariance,
        hasDiscrepancy,
      });
    }
  }
  return rows;
}

// ---------------- BANK RECONCILIATION ----------------

export function bankReconFigures(
  openingBalance: number,
  statementBalance: number,
  clearedPaymentIds: string[],
  payments: ProcVendorPayment[]
): { clearedTotal: number; bookBalance: number; difference: number } {
  const idSet = new Set(clearedPaymentIds);
  const clearedTotal = round2(
    payments.filter(p => p.id && idSet.has(p.id)).reduce((s, p) => s + num(p.amount), 0)
  );
  const bookBalance = round2(num(openingBalance) - clearedTotal);
  const difference = round2(num(statementBalance) - bookBalance);
  return { clearedTotal, bookBalance, difference };
}

export function reconClearedTotal(recon: ProcBankReconciliation, payments: ProcVendorPayment[]): number {
  const idSet = new Set(recon.clearedPaymentIds || []);
  return round2(
    payments.filter(p => p.id && idSet.has(p.id)).reduce((s, p) => s + num(p.amount), 0)
  );
}

// ---------------- EXPORT / PRINT ----------------

export function downloadCsv(filename: string, rows: Array<Record<string, any>>): void {
  if (typeof window === 'undefined') return;
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (val: any) => {
    const s = val === null || val === undefined ? '' : String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map(r => headers.map(h => escape(r[h])).join(','))].join(
    '\r\n'
  );
  const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printProcurementView(): void {
  if (typeof window !== 'undefined') window.print();
}

export function sumBy<T>(items: T[], fn: (item: T) => number): number {
  return round2(items.reduce((s, item) => s + num(fn(item)), 0));
}
