import { collection, addDoc, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { db } from './firebase';
import { useGenericDbCollection, executeDbMutation, sanitizePayload } from './db';
import { addLocalDoc, updateLocalDoc, deleteLocalDoc } from './localDbFallback';
import {
  ProcSettings,
  ProcVendor,
  ProcTransporter,
  ProcTruck,
  ProcDriver,
  ProcPurchaseOrder,
  ProcPurchaseReceipt,
  ProcPurchaseInvoice,
  ProcLoadingRecord,
  ProcVendorPayment,
  ProcBankReconciliation,
  ProcPaymentAllocation,
  ProcHistoryEntry,
} from '../types';
import {
  PROC_COLLECTIONS,
  DEFAULT_PROC_SETTINGS,
  TAXABLE_INVOICE_STATUSES,
  bankReconFigures,
  getOutstandingForInvoice,
  historyEntry,
  money,
  num,
  round2,
} from './procurementLogic';

// ---------------- HOOKS ----------------

export function useProcVendors() {
  const { data, loading, refresh } = useGenericDbCollection<ProcVendor>(PROC_COLLECTIONS.vendors, 'createdAt');
  return { vendors: data, loading, refresh };
}

export function useProcTransporters() {
  const { data, loading, refresh } = useGenericDbCollection<ProcTransporter>(
    PROC_COLLECTIONS.transporters,
    'createdAt'
  );
  return { transporters: data, loading, refresh };
}

export function useProcTrucks() {
  const { data, loading, refresh } = useGenericDbCollection<ProcTruck>(PROC_COLLECTIONS.trucks, 'createdAt');
  return { trucks: data, loading, refresh };
}

export function useProcDrivers() {
  const { data, loading, refresh } = useGenericDbCollection<ProcDriver>(PROC_COLLECTIONS.drivers, 'createdAt');
  return { drivers: data, loading, refresh };
}

export function useProcOrders() {
  const { data, loading, refresh } = useGenericDbCollection<ProcPurchaseOrder>(
    PROC_COLLECTIONS.orders,
    'createdAt'
  );
  return { orders: data, loading, refresh };
}

export function useProcReceipts() {
  const { data, loading, refresh } = useGenericDbCollection<ProcPurchaseReceipt>(
    PROC_COLLECTIONS.receipts,
    'createdAt'
  );
  return { receipts: data, loading, refresh };
}

export function useProcInvoices() {
  const { data, loading, refresh } = useGenericDbCollection<ProcPurchaseInvoice>(
    PROC_COLLECTIONS.invoices,
    'createdAt'
  );
  return { invoices: data, loading, refresh };
}

export function useProcLoadingRecords() {
  const { data, loading, refresh } = useGenericDbCollection<ProcLoadingRecord>(
    PROC_COLLECTIONS.loading,
    'createdAt'
  );
  return { loadingRecords: data, loading, refresh };
}

export function useProcPayments() {
  const { data, loading, refresh } = useGenericDbCollection<ProcVendorPayment>(
    PROC_COLLECTIONS.payments,
    'createdAt'
  );
  return { payments: data, loading, refresh };
}

export function useProcBankRecons() {
  const { data, loading, refresh } = useGenericDbCollection<ProcBankReconciliation>(
    PROC_COLLECTIONS.recons,
    'createdAt'
  );
  return { recons: data, loading, refresh };
}

export function useProcSettings() {
  const { data, loading, refresh } = useGenericDbCollection<ProcSettings>(
    PROC_COLLECTIONS.settings,
    'createdAt'
  );
  return { settings: data, loading, refresh };
}

// ---------------- GENERIC CRUD ----------------

export async function createProcRecord(collectionName: string, data: Record<string, any>): Promise<any> {
  const now = Date.now();
  const payload = sanitizePayload({ ...data, createdAt: now, updatedAt: now });
  return executeDbMutation(
    collectionName,
    () => addDoc(collection(db, collectionName), payload),
    () => addLocalDoc(collectionName, payload),
    'create',
    undefined,
    payload
  );
}

export async function updateProcRecord(
  collectionName: string,
  id: string,
  data: Record<string, any>
): Promise<any> {
  const payload = sanitizePayload({ ...data, updatedAt: Date.now() });
  return executeDbMutation(
    collectionName,
    () => updateDoc(doc(db, collectionName, id), payload),
    () => updateLocalDoc(collectionName, id, payload),
    'update',
    id,
    payload
  );
}

export async function deleteProcRecord(collectionName: string, id: string): Promise<any> {
  return executeDbMutation(
    collectionName,
    () => deleteDoc(doc(db, collectionName, id)),
    () => deleteLocalDoc(collectionName, id),
    'delete',
    id
  );
}

export async function ensureDefaultProcSettings(existing: ProcSettings[], by: string): Promise<void> {
  if (existing.length > 0) return;
  await createProcRecord(PROC_COLLECTIONS.settings, {
    ...DEFAULT_PROC_SETTINGS,
    createdBy: by || 'system',
  });
}

// ---------------- DOCUMENT WORKFLOW ACTIONS ----------------

function pushHistory(
  history: ProcHistoryEntry[] | undefined,
  action: string,
  by: string,
  note?: string
): ProcHistoryEntry[] {
  return [...(history || []), historyEntry(action, by, note)];
}

/**
 * Post a Draft Goods Received Note (purchase receipt), updating the linked
 * purchase order's received quantities and fulfilment status.
 */
export async function submitPurchaseReceipt(
  receipt: ProcPurchaseReceipt,
  order: ProcPurchaseOrder | undefined,
  by: string
): Promise<void> {
  if (!receipt.id) throw new Error('Receipt must be saved before submitting.');
  if (receipt.status !== 'Draft') throw new Error('Only draft receipts can be submitted.');
  if (!receipt.items.length) throw new Error('Add at least one received item before submitting.');

  const now = Date.now();
  const qtyByPoItem = new Map<string, number>();
  for (const item of receipt.items) {
    if (!item.purchaseOrderItemId) continue;
    qtyByPoItem.set(
      item.purchaseOrderItemId,
      round2((qtyByPoItem.get(item.purchaseOrderItemId) || 0) + num(item.quantity))
    );
  }

  await updateProcRecord(PROC_COLLECTIONS.receipts, receipt.id, {
    status: 'Submitted',
    submittedAt: now,
    history: pushHistory(receipt.history, 'Submitted', by, `Goods received note ${receipt.number} posted`),
  });

  if (order?.id) {
    const items = (order.items || []).map(item => ({
      ...item,
      receivedQuantity: round2(num(item.receivedQuantity) + (qtyByPoItem.get(item.id) || 0)),
    }));
    const anyReceived = items.some(i => num(i.receivedQuantity) > 0.001);
    const allReceived = items.length > 0 && items.every(i => num(i.receivedQuantity) >= num(i.quantity) - 0.001);
    const nextStatus = allReceived ? 'Completed' : anyReceived ? 'Partially Received' : order.status;
    await updateProcRecord(PROC_COLLECTIONS.orders, order.id, {
      items,
      status: nextStatus,
      history: pushHistory(order.history, 'Receipt posted', by, `${receipt.number} posted against this order`),
    });
  }
}

/**
 * Cancel a submitted receipt and reverse the received quantities on its PO.
 */
export async function cancelPurchaseReceipt(
  receipt: ProcPurchaseReceipt,
  order: ProcPurchaseOrder | undefined,
  by: string
): Promise<void> {
  if (!receipt.id) return;
  if (receipt.status !== 'Submitted') throw new Error('Only submitted receipts can be cancelled.');

  const qtyByPoItem = new Map<string, number>();
  for (const item of receipt.items || []) {
    if (!item.purchaseOrderItemId) continue;
    qtyByPoItem.set(
      item.purchaseOrderItemId,
      round2((qtyByPoItem.get(item.purchaseOrderItemId) || 0) + num(item.quantity))
    );
  }

  await updateProcRecord(PROC_COLLECTIONS.receipts, receipt.id, {
    status: 'Cancelled',
    history: pushHistory(receipt.history, 'Cancelled', by, 'Receipt cancelled'),
  });

  if (order?.id) {
    const items = (order.items || []).map(item => ({
      ...item,
      receivedQuantity: Math.max(0, round2(num(item.receivedQuantity) - (qtyByPoItem.get(item.id) || 0))),
    }));
    const anyReceived = items.some(i => num(i.receivedQuantity) > 0.001);
    const allReceived = items.length > 0 && items.every(i => num(i.receivedQuantity) >= num(i.quantity) - 0.001);
    const nextStatus = allReceived
      ? 'Completed'
      : anyReceived
        ? 'Partially Received'
        : order.submittedAt
          ? 'Submitted'
          : 'Approved';
    await updateProcRecord(PROC_COLLECTIONS.orders, order.id, {
      items,
      status: nextStatus,
      history: pushHistory(order.history, 'Receipt cancelled', by, `${receipt.number} cancelled`),
    });
  }
}

/**
 * Submit a vendor payment and allocate it against the vendor's outstanding
 * submitted invoices (specific invoice first, then FIFO by invoice date).
 */
export async function submitVendorPayment(
  payment: ProcVendorPayment,
  allInvoices: ProcPurchaseInvoice[],
  by: string
): Promise<ProcPaymentAllocation[]> {
  if (!payment.id) throw new Error('Payment must be saved before submitting.');
  if (payment.status !== 'Draft') throw new Error('Only draft payments can be submitted.');
  if (num(payment.amount) <= 0) throw new Error('Payment amount must be greater than zero.');

  const eligible = allInvoices
    .filter(
      inv =>
        inv.vendorId === payment.vendorId &&
        TAXABLE_INVOICE_STATUSES.includes(inv.status) &&
        inv.status !== 'Paid' &&
        getOutstandingForInvoice(inv) > 0.009
    )
    .sort((a, b) => (a.invoiceDate || '').localeCompare(b.invoiceDate || ''));

  const ordered: ProcPurchaseInvoice[] = [];
  if (payment.invoiceId) {
    const preferred = eligible.find(i => i.id === payment.invoiceId);
    if (preferred) ordered.push(preferred);
  }
  for (const inv of eligible) {
    if (!ordered.includes(inv)) ordered.push(inv);
  }

  let remaining = round2(num(payment.amount));
  const allocations: ProcPaymentAllocation[] = [];
  for (const inv of ordered) {
    if (remaining <= 0.009) break;
    const outstanding = getOutstandingForInvoice(inv);
    if (outstanding <= 0.009) continue;
    const alloc = round2(Math.min(remaining, outstanding));
    if (alloc <= 0) continue;
    allocations.push({ invoiceId: inv.id!, invoiceNumber: inv.number, amount: alloc });
    remaining = round2(remaining - alloc);
  }

  const now = Date.now();
  for (const alloc of allocations) {
    const inv = allInvoices.find(i => i.id === alloc.invoiceId);
    if (!inv || !inv.id) continue;
    const paidAmount = round2(Math.min(num(inv.total), num(inv.paidAmount) + alloc.amount));
    const status = paidAmount >= num(inv.total) - 0.005 ? 'Paid' : 'Partially Paid';
    await updateProcRecord(PROC_COLLECTIONS.invoices, inv.id, {
      paidAmount,
      status,
      history: pushHistory(inv.history, 'Payment applied', by, `${payment.number}: ${money(alloc.amount)}`),
    });
  }

  const note =
    remaining > 0.009
      ? `Unallocated advance: ${money(remaining)}`
      : allocations.length
        ? `Allocated to ${allocations.length} invoice(s)`
        : 'No outstanding invoices — recorded as advance';
  await updateProcRecord(PROC_COLLECTIONS.payments, payment.id, {
    status: 'Submitted',
    submittedAt: now,
    allocations,
    history: pushHistory(payment.history, 'Submitted', by, note),
  });

  return allocations;
}

/**
 * Cancel a submitted (not yet cleared) payment and reverse its invoice allocations.
 */
export async function cancelVendorPayment(
  payment: ProcVendorPayment,
  allInvoices: ProcPurchaseInvoice[],
  by: string
): Promise<void> {
  if (!payment.id) return;
  if (payment.status !== 'Submitted') {
    throw new Error('Only submitted payments not yet cleared in bank reconciliation can be cancelled.');
  }
  for (const alloc of payment.allocations || []) {
    const inv = allInvoices.find(i => i.id === alloc.invoiceId);
    if (!inv || !inv.id) continue;
    const paidAmount = Math.max(0, round2(num(inv.paidAmount) - num(alloc.amount)));
    const status = paidAmount <= 0.005 ? 'Submitted' : paidAmount >= num(inv.total) - 0.005 ? 'Paid' : 'Partially Paid';
    await updateProcRecord(PROC_COLLECTIONS.invoices, inv.id, {
      paidAmount,
      status,
      history: pushHistory(inv.history, 'Payment reversed', by, `${payment.number} cancelled: -${money(alloc.amount)}`),
    });
  }
  await updateProcRecord(PROC_COLLECTIONS.payments, payment.id, {
    status: 'Cancelled',
    history: pushHistory(payment.history, 'Cancelled', by, 'Payment cancelled — allocations reversed'),
  });
}

/**
 * Submit a bank reconciliation, marking the selected submitted vendor payments
 * as cleared and locking the reconciliation figures.
 */
export async function submitBankReconciliation(
  recon: ProcBankReconciliation,
  allPayments: ProcVendorPayment[],
  by: string
): Promise<{ clearedTotal: number; bookBalance: number; difference: number }> {
  if (!recon.id) throw new Error('Reconciliation must be saved before submitting.');
  if (recon.status !== 'Draft') throw new Error('Only draft reconciliations can be submitted.');
  if (!recon.bankAccount) throw new Error('Select a bank account.');

  const figures = bankReconFigures(
    recon.openingBalance,
    recon.statementBalance,
    recon.clearedPaymentIds || [],
    allPayments
  );
  const now = Date.now();
  const clearedIds = recon.clearedPaymentIds || [];

  for (const pay of allPayments) {
    if (!pay.id || !clearedIds.includes(pay.id) || pay.status !== 'Submitted') continue;
    await updateProcRecord(PROC_COLLECTIONS.payments, pay.id, {
      status: 'Cleared',
      clearedAt: now,
      clearedInReconId: recon.id,
      history: pushHistory(pay.history, 'Cleared', by, `Cleared in bank reconciliation ${recon.number}`),
    });
  }

  await updateProcRecord(PROC_COLLECTIONS.recons, recon.id, {
    status: 'Submitted',
    bookBalance: figures.bookBalance,
    difference: figures.difference,
    history: pushHistory(
      recon.history,
      'Submitted',
      by,
      `Cleared ${clearedIds.length} payment(s); difference ${money(figures.difference)}`
    ),
  });

  return figures;
}
