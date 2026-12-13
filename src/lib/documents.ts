import { collection, doc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { isQuotaExceeded, getLocalCollection, updateLocalDoc } from './localDbFallback';
import { CustomerInvoice, Delivery, DeliveryNote, Payment, PaymentAccount } from '../types';

/** The sample invoice supplied was No. 340, so new invoices continue from 341. */
export const DEFAULT_INVOICE_START = 341;

export const formatInvoiceNumber = (value: number | string | undefined): string => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? String(Math.floor(n)) : '';
};

export const formatDeliveryNoteNumber = (value: number | undefined): string =>
  `DN-${String(Math.max(1, Math.floor(value || 1))).padStart(4, '0')}`;

export const nextInvoiceNumber = (invoices: CustomerInvoice[], fallback = DEFAULT_INVOICE_START): number => {
  const max = invoices.reduce((highest, invoice) => {
    const n = Number(invoice.invoiceNumber);
    return Number.isFinite(n) ? Math.max(highest, Math.floor(n)) : highest;
  }, 0);
  return max > 0 ? max + 1 : fallback;
};

export const nextDeliveryNoteNumber = (notes: DeliveryNote[]): number => {
  const max = notes.reduce((highest, note) => {
    const n = Number(note.noteNumber);
    return Number.isFinite(n) ? Math.max(highest, Math.floor(n)) : highest;
  }, 0);
  return max + 1;
};

const invoiceAmounts = (delivery: Delivery) => {
  let amount = Number(delivery.totalAmount) || 0;
  if (amount <= 0) {
    amount = (Number(delivery.superAmount) || 0) + (Number(delivery.dieselAmount) || 0);
  }
  if (amount <= 0 && delivery.stationEntries && delivery.stationEntries.length > 0) {
    amount = delivery.stationEntries.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
  }
  let litres = Number(delivery.litres) || 0;
  if (litres <= 0) {
    litres =
      (Number(delivery.superLitres) || 0) + (Number(delivery.dieselLitres) || 0);
  }
  const rate = litres > 0 ? amount / litres : 0;
  return { amount, litres, rate };
};

/** Build the invoice payload for one delivery. */
export const buildInvoiceFromDelivery = (
  delivery: Delivery,
  customerName: string,
  invoiceNumber: number,
  deliveryNoteNumber: string,
  paymentAccountId?: string
): Omit<CustomerInvoice, 'id'> => {
  const { amount, litres, rate } = invoiceAmounts(delivery);
  return {
    invoiceNumber,
    deliveryId: delivery.id,
    deliveryNoteNumber,
    customerId: delivery.customerId,
    customerName: customerName || 'Unknown Customer',
    stationId: delivery.stationId || '',
    stationName: delivery.stationName || '',
    invoiceDate: delivery.date,
    productType: delivery.productType || 'Diesel',
    litres,
    rate,
    amount,
    paidAmount: 0,
    balance: amount,
    status: 'UNPAID',
    paymentAccountId,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
};

/** Build the delivery-note payload for one delivery. */
export const buildDeliveryNoteFromDelivery = (
  delivery: Delivery,
  customerName: string,
  noteNumber: number,
  invoiceNumber: number
): Omit<DeliveryNote, 'id'> => {
  const { amount, litres, rate } = invoiceAmounts(delivery);
  return {
    noteNumber,
    noteNumberLabel: formatDeliveryNoteNumber(noteNumber),
    deliveryId: delivery.id,
    invoiceNumber,
    customerId: delivery.customerId,
    customerName: customerName || 'Unknown Customer',
    stationId: delivery.stationId || '',
    stationName: delivery.stationName || '',
    deliveryDate: delivery.date,
    productType: delivery.productType || 'Diesel',
    litres,
    rate,
    amount,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
};

const loadCollection = async <T>(collectionName: string, customerId?: string): Promise<T[]> => {
  if (isQuotaExceeded()) {
    const local = getLocalCollection(collectionName) as T[];
    return customerId
      ? local.filter((item: any) => item.customerId === customerId)
      : local;
  }

  try {
    const constraints: any[] = customerId ? [where('customerId', '==', customerId)] : [];
    const snap = await getDocs(query(collection(db, collectionName), ...constraints));
    return snap.docs.map(d => ({ id: d.id, ...d.data() })) as T[];
  } catch (error) {
    console.warn(`Falling back to local ${collectionName}`, error);
    const local = getLocalCollection(collectionName) as T[];
    return customerId
      ? local.filter((item: any) => item.customerId === customerId)
      : local;
  }
};

export const fetchCustomerInvoices = (customerId?: string) =>
  loadCollection<CustomerInvoice>('customer_invoices', customerId);

export const fetchCustomerPayments = (customerId?: string) =>
  loadCollection<Payment>('payments', customerId);

const writeDocument = async (collectionName: string, id: string, data: Record<string, any>) => {
  if (isQuotaExceeded()) {
    updateLocalDoc(collectionName, id, data);
    return;
  }
  try {
    await updateDoc(doc(db, collectionName, id), data);
  } catch (error) {
    console.warn(`Falling back to local update for ${collectionName}/${id}`, error);
    updateLocalDoc(collectionName, id, data);
  }
};

export interface AllocationSnapshot {
  invoices?: CustomerInvoice[];
  payments?: Payment[];
}

/**
 * Rebuild invoice settlement for one customer using oldest-invoice-first FIFO.
 * Every payment is replayed in date order, so editing or deleting a payment
 * always leaves the same deterministic allocation.
 *
 * Pass `provided` to settle using the exact snapshots already loaded by the UI.
 * That avoids a second read that can lag behind documents created moments ago
 * (for example invoices generated by the delivery backfill).
 */
export const rebuildCustomerInvoiceAllocations = async (
  customerId: string,
  provided?: AllocationSnapshot
): Promise<void> => {
  if (!customerId && !provided) return;

  const [fetchedInvoices, fetchedPayments] = provided
    ? [provided.invoices || [], provided.payments || []]
    : await Promise.all([
        fetchCustomerInvoices(customerId),
        fetchCustomerPayments(customerId)
      ]);

  const invoices = provided ? fetchedInvoices : fetchedInvoices.filter(inv => inv.customerId === customerId);
  const payments = provided ? fetchedPayments : fetchedPayments.filter(p => p.customerId === customerId);

  const invoiceOrder = [...invoices]
    .filter(inv => inv.id)
    .sort((a, b) => (a.invoiceDate || 0) - (b.invoiceDate || 0) || a.invoiceNumber - b.invoiceNumber);

  const paidByInvoice = new Map<string, number>();
  invoiceOrder.forEach(inv => paidByInvoice.set(inv.id!, 0));

  const orderedPayments = [...payments]
    .filter(p => p.id)
    .sort((a, b) => (a.date || 0) - (b.date || 0) || (a.createdAt || 0) - (b.createdAt || 0));

  for (const payment of orderedPayments) {
    let remaining = Number(payment.amount) || 0;
    const allocations: Payment['allocations'] = [];

    for (const invoice of invoiceOrder) {
      if (remaining <= 0) break;
      const paid = paidByInvoice.get(invoice.id!) || 0;
      const capacity = Math.max(0, (Number(invoice.amount) || 0) - paid);
      if (capacity <= 0) continue;
      const applied = Math.min(capacity, remaining);
      paidByInvoice.set(invoice.id!, paid + applied);
      remaining -= applied;
      allocations.push({
        invoiceId: invoice.id!,
        invoiceNumber: invoice.invoiceNumber,
        amount: Number(applied.toFixed(2))
      });
    }

    const old = payment.allocations || [];
    const changed = old.length !== allocations.length || old.some((a, i) => {
      const b = allocations[i];
      return !b || a.invoiceId !== b.invoiceId || Math.abs((a.amount || 0) - (b.amount || 0)) > 0.005;
    });

    if (changed) {
      await writeDocument('payments', payment.id!, { allocations, updatedAt: Date.now() });
    }
  }

  for (const invoice of invoiceOrder) {
    const paid = Math.min(Number(invoice.amount) || 0, paidByInvoice.get(invoice.id!) || 0);
    const balance = Math.max(0, (Number(invoice.amount) || 0) - paid);
    const status: CustomerInvoice['status'] = balance <= 0.005 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';

    if (
      Math.abs((invoice.paidAmount || 0) - paid) > 0.005 ||
      Math.abs((invoice.balance || 0) - balance) > 0.005 ||
      invoice.status !== status
    ) {
      await writeDocument('customer_invoices', invoice.id!, {
        paidAmount: Number(paid.toFixed(2)),
        balance: Number(balance.toFixed(2)),
        status,
        updatedAt: Date.now()
      });
    }
  }
};

interface CustomerAlias {
  id?: string;
  customerId?: string;
  name?: string;
}

/** Customer names are compared case- and whitespace-insensitively. */
const normalizeCustomerName = (value?: string) =>
  (value || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Settle every customer using the invoice/payment snapshots already in memory.
 * Customers are matched by document id, customer code or customer name so a
 * payment recorded under one identifier still settles invoices stored under
 * the other (legacy imports mixed doc ids, CUST codes and names).
 *
 * Returns the number of customer ledgers that were replayed.
 */
export const rebuildInvoiceAllocationsFromSnapshot = async (
  invoices: CustomerInvoice[],
  payments: Payment[],
  customerAliases: CustomerAlias[] = []
): Promise<number> => {
  const aliasMap = new Map<string, string>();
  const nameMap = new Map<string, string>();
  for (const customer of customerAliases) {
    const key = customer.id || customer.customerId;
    if (!key) continue;
    if (customer.id) aliasMap.set(customer.id, key);
    if (customer.customerId) aliasMap.set(customer.customerId, key);
    const nameKey = normalizeCustomerName(customer.name);
    if (nameKey) nameMap.set(nameKey, key);
  }

  const resolve = (value?: string): string => {
    const raw = (value || '').trim();
    if (!raw) return '';
    return aliasMap.get(raw) || nameMap.get(normalizeCustomerName(raw)) || raw;
  };

  const groups = new Map<string, { invoices: CustomerInvoice[]; payments: Payment[] }>();
  const groupFor = (customerId: string) => {
    const key = resolve(customerId);
    let group = groups.get(key);
    if (!group) {
      group = { invoices: [], payments: [] };
      groups.set(key, group);
    }
    return group;
  };

  for (const invoice of invoices) {
    // Prefer the id/code alias; fall back to the invoice's stored customer name
    // when its customerId no longer matches any customer document.
    const resolvedId = resolve(invoice.customerId);
    const key = resolvedId !== (invoice.customerId || '').trim()
      ? resolvedId
      : (nameMap.get(normalizeCustomerName(invoice.customerName)) || resolvedId);
    if (!key) continue;
    groupFor(key).invoices.push(invoice);
  }
  for (const payment of payments) {
    if (!payment.customerId) continue;
    groupFor(payment.customerId).payments.push(payment);
  }

  let processed = 0;
  for (const [key, group] of groups) {
    await rebuildCustomerInvoiceAllocations(key, group);
    processed++;
  }
  return processed;
};

export const defaultPaymentAccount = (): Omit<PaymentAccount, 'id'> => ({
  label: 'KCB — Kenya Shillings',
  accountName: 'LORUK ENERGY LTD KENYA',
  bankName: 'KENYA COMMERCIAL BANK',
  branch: 'ELDORET WEST BRANCH',
  accountNumber: '1283535475',
  swiftCode: 'KCBLKENX',
  currency: 'KENYA SHILLINGS ACCOUNT',
  isDefault: true,
  createdAt: Date.now(),
  updatedAt: Date.now()
});
