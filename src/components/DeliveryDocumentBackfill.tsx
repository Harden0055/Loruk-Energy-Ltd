import { useEffect, useMemo, useRef, useState } from 'react';
import {
  useDeliveries,
  useCustomers,
  useCustomerInvoices,
  useDeliveryNotes,
  usePaymentAccounts,
  createCustomerInvoice,
  createDeliveryNote,
  createPaymentAccount,
  updateCustomerInvoice,
  updateDeliveryNote
} from '../lib/db';
import {
  buildDeliveryNoteFromDelivery,
  buildInvoiceFromDelivery,
  defaultPaymentAccount,
  formatDeliveryNoteNumber,
  nextDeliveryNoteNumber,
  nextInvoiceNumber
} from '../lib/documents';
import { Customer, CustomerInvoice, Delivery, DeliveryNote, PaymentAccount } from '../types';

interface DeliveryDocumentData {
  deliveries: Delivery[];
  customers: Customer[];
  invoices: CustomerInvoice[];
  notes: DeliveryNote[];
  accounts: PaymentAccount[];
}

/**
 * Creates the missing invoice and delivery note for every delivery, including
 * all historical ones. Existing documents are re-synced when a delivery was
 * edited, but invoice/note numbers are never reassigned.
 *
 * The sync re-runs whenever delivery/invoice/note snapshots change, so a slow
 * first load (or a delivery recorded while documents were still generating)
 * cannot leave a delivery without its pair.
 */
export default function DeliveryDocumentBackfill() {
  const { deliveries = [], loading: deliveriesLoading } = useDeliveries();
  const { customers = [], loading: customersLoading } = useCustomers();
  const { invoices = [], loading: invoicesLoading } = useCustomerInvoices();
  const { notes = [], loading: notesLoading } = useDeliveryNotes();
  const { accounts = [], loading: accountsLoading } = usePaymentAccounts();
  const [retryTick, setRetryTick] = useState(0);
  const accountSeededRef = useRef(false);

  const dataRef = useRef<DeliveryDocumentData>({ deliveries, customers, invoices, notes, accounts });
  dataRef.current = { deliveries, customers, invoices, notes, accounts };

  // Signature covers the delivery content and existing document identity only.
  // Paid amounts / statuses are excluded so allocation writes cannot re-trigger it.
  const signature = useMemo(() => {
    const deliveryKeys = deliveries
      .map(d => `${d.id}:${d.date}:${d.totalAmount}:${d.customerId}:${d.stationId || ''}`)
      .sort()
      .join('|');
    const invoiceKeys = invoices
      .map(i => `${i.deliveryId}:${i.invoiceNumber}:${i.amount}:${i.paymentAccountId || ''}`)
      .sort()
      .join('|');
    const noteKeys = notes
      .map(n => `${n.deliveryId}:${n.noteNumber}:${n.invoiceNumber}`)
      .sort()
      .join('|');
    const accountKeys = accounts
      .map(a => `${a.id}:${a.isDefault ? 1 : 0}`)
      .sort()
      .join('|');
    return `${deliveryKeys}##${invoiceKeys}##${noteKeys}##${accountKeys}`;
  }, [deliveries, invoices, notes, accounts]);

  const lastSignatureRef = useRef<string | null>(null);
  const pendingSignatureRef = useRef<string | null>(null);
  const runningRef = useRef(false);
  const failureCountRef = useRef(0);
  const failedSignatureRef = useRef<string | null>(null);
  const debounceRef = useRef<number | null>(null);

  // Seed a usable default account so invoice payment details are never blank.
  useEffect(() => {
    if (accountSeededRef.current || accountsLoading) return;
    accountSeededRef.current = true;
    if (accounts.length === 0) {
      createPaymentAccount(defaultPaymentAccount()).catch(err =>
        console.error('Failed to create default payment account', err)
      );
    }
  }, [accounts.length, accountsLoading]);

  useEffect(() => {
    if (deliveriesLoading || customersLoading || invoicesLoading || notesLoading) return;
    if (signature === lastSignatureRef.current) return;
    if (signature !== failedSignatureRef.current) failureCountRef.current = 0;

    pendingSignatureRef.current = signature;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);

    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      if (runningRef.current) return;
      runningRef.current = true;
      (async () => {
        try {
          while (
            pendingSignatureRef.current &&
            pendingSignatureRef.current !== lastSignatureRef.current
          ) {
            const nextSignature = pendingSignatureRef.current;
            pendingSignatureRef.current = null;
            await syncDeliveryDocuments(dataRef.current);
            lastSignatureRef.current = nextSignature;
            failureCountRef.current = 0;
          }
        } catch (error) {
          lastSignatureRef.current = null;
          failedSignatureRef.current = signature;
          failureCountRef.current += 1;
          console.warn('[Documents] Could not sync delivery documents', error);
          if (failureCountRef.current <= 3) {
            window.setTimeout(
              () => setRetryTick(tick => tick + 1),
              2000 * failureCountRef.current
            );
          }
        } finally {
          runningRef.current = false;
        }
      })();
    }, 700);

    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [
    signature,
    deliveriesLoading,
    customersLoading,
    invoicesLoading,
    notesLoading,
    retryTick
  ]);

  return null;
}

async function syncDeliveryDocuments({
  deliveries,
  customers,
  invoices,
  notes,
  accounts
}: DeliveryDocumentData) {
  if (deliveries.length === 0) return;

  const customerByKey = new Map<string, Customer>();
  customers.forEach(customer => {
    if (customer.id) customerByKey.set(customer.id, customer);
    if (customer.customerId) customerByKey.set(customer.customerId, customer);
  });

  const defaultAccountId = accounts.find(a => a.isDefault)?.id || accounts[0]?.id;
  const invoiceByDelivery = new Map<string, CustomerInvoice>();
  invoices.forEach(invoice => {
    if (invoice.deliveryId) invoiceByDelivery.set(invoice.deliveryId, invoice);
  });
  const noteByDelivery = new Map<string, DeliveryNote>();
  notes.forEach(note => {
    if (note.deliveryId) noteByDelivery.set(note.deliveryId, note);
  });

  const missing = deliveries
    .filter(d => !invoiceByDelivery.has(d.id) || !noteByDelivery.has(d.id))
    .sort((a, b) => (a.date || 0) - (b.date || 0) || (a.createdAt || 0) - (b.createdAt || 0));

  let invoiceNo = nextInvoiceNumber(invoices);
  let noteNo = nextDeliveryNoteNumber(notes);

  const newInvoices: Array<Omit<CustomerInvoice, 'id'>> = [];
  const newNotes: Array<Omit<DeliveryNote, 'id'>> = [];
  const noteInvoiceFixes: Array<{ id: string; invoiceNumber: number }> = [];

  // Existing notes must point at the invoice number stored on their invoice.
  notes.forEach(note => {
    if (!note.id || !note.deliveryId) return;
    const invoice = invoiceByDelivery.get(note.deliveryId);
    if (invoice && Number(note.invoiceNumber) !== Number(invoice.invoiceNumber)) {
      noteInvoiceFixes.push({ id: note.id, invoiceNumber: invoice.invoiceNumber });
    }
  });

  for (const delivery of missing) {
    const customerName = customerByKey.get(delivery.customerId)?.name || 'Unknown Customer';
    const existingInvoice = invoiceByDelivery.get(delivery.id);
    const existingNote = noteByDelivery.get(delivery.id);

    if (!existingInvoice) {
      const invoiceNumber = invoiceNo++;
      const noteNumber = existingNote?.noteNumber ?? noteNo++;
      const noteLabel = existingNote?.noteNumberLabel || formatDeliveryNoteNumber(noteNumber);
      newInvoices.push(
        buildInvoiceFromDelivery(delivery, customerName, invoiceNumber, noteLabel, defaultAccountId)
      );
      if (!existingNote) {
        newNotes.push(buildDeliveryNoteFromDelivery(delivery, customerName, noteNumber, invoiceNumber));
      } else if (existingNote.id && existingNote.invoiceNumber !== invoiceNumber) {
        // A note existed without its invoice: point it at the invoice we just built.
        noteInvoiceFixes.push({ id: existingNote.id, invoiceNumber });
      }
    } else if (!existingNote) {
      const noteNumber = noteNo++;
      newNotes.push(
        buildDeliveryNoteFromDelivery(delivery, customerName, noteNumber, existingInvoice.invoiceNumber)
      );
    }
  }

  if (newInvoices.length || newNotes.length) {
    console.info(
      `[Documents] Creating ${newInvoices.length} invoice(s) and ${newNotes.length} delivery note(s).`
    );
  }

  for (let i = 0; i < newInvoices.length; i += 5) {
    await Promise.allSettled(newInvoices.slice(i, i + 5).map(inv => createCustomerInvoice(inv)));
  }
  for (let i = 0; i < newNotes.length; i += 5) {
    await Promise.allSettled(newNotes.slice(i, i + 5).map(note => createDeliveryNote(note)));
  }
  for (let i = 0; i < noteInvoiceFixes.length; i += 5) {
    await Promise.allSettled(
      noteInvoiceFixes
        .slice(i, i + 5)
        .map(fix => updateDeliveryNote(fix.id, { invoiceNumber: fix.invoiceNumber }))
    );
  }

  // Keep existing documents aligned with edited deliveries.
  const deliveryById = new Map(deliveries.map(d => [d.id, d]));

  const invoiceUpdates = invoices
    .filter(inv => inv.id && inv.deliveryId)
    .map(inv => {
      const delivery = deliveryById.get(inv.deliveryId);
      if (!delivery) return null;
      const note = noteByDelivery.get(inv.deliveryId);
      const expectedNoteNumber = note
        ? note.noteNumberLabel || formatDeliveryNoteNumber(note.noteNumber)
        : inv.deliveryNoteNumber;
      const customerName = customerByKey.get(delivery.customerId)?.name || 'Unknown Customer';
      const fresh = buildInvoiceFromDelivery(
        delivery,
        customerName,
        inv.invoiceNumber,
        expectedNoteNumber,
        inv.paymentAccountId || defaultAccountId
      );
      const changed =
        inv.deliveryNoteNumber !== expectedNoteNumber ||
        inv.customerId !== fresh.customerId ||
        inv.customerName !== fresh.customerName ||
        inv.stationId !== fresh.stationId ||
        inv.stationName !== fresh.stationName ||
        inv.invoiceDate !== fresh.invoiceDate ||
        inv.productType !== fresh.productType ||
        Math.abs((inv.litres || 0) - fresh.litres) > 0.005 ||
        Math.abs((inv.amount || 0) - fresh.amount) > 0.005 ||
        Math.abs((inv.rate || 0) - fresh.rate) > 0.005 ||
        (!inv.paymentAccountId && !!defaultAccountId);
      if (!changed) return null;
      return {
        id: inv.id!,
        patch: {
          customerId: fresh.customerId,
          customerName: fresh.customerName,
          stationId: fresh.stationId,
          stationName: fresh.stationName,
          invoiceDate: fresh.invoiceDate,
          deliveryNoteNumber: expectedNoteNumber,
          productType: fresh.productType,
          litres: fresh.litres,
          rate: fresh.rate,
          amount: fresh.amount,
          paymentAccountId: inv.paymentAccountId || defaultAccountId,
          balance: Math.max(0, fresh.amount - (inv.paidAmount || 0)),
          status: (inv.paidAmount || 0) >= fresh.amount ? 'PAID' : (inv.paidAmount || 0) > 0 ? 'PARTIAL' : 'UNPAID'
        }
      };
    })
    .filter(Boolean) as Array<{ id: string; patch: Partial<CustomerInvoice> }>;

  for (let i = 0; i < invoiceUpdates.length; i += 5) {
    await Promise.allSettled(
      invoiceUpdates.slice(i, i + 5).map(u => updateCustomerInvoice(u.id, u.patch))
    );
  }

  const noteUpdates = notes
    .filter(note => note.id && note.deliveryId)
    .map(note => {
      const delivery = deliveryById.get(note.deliveryId);
      if (!delivery) return null;
      const customerName = customerByKey.get(delivery.customerId)?.name || 'Unknown Customer';
      const fresh = buildDeliveryNoteFromDelivery(delivery, customerName, note.noteNumber, note.invoiceNumber);
      const changed =
        note.customerId !== fresh.customerId ||
        note.customerName !== fresh.customerName ||
        note.stationId !== fresh.stationId ||
        note.stationName !== fresh.stationName ||
        note.deliveryDate !== fresh.deliveryDate ||
        note.productType !== fresh.productType ||
        Math.abs((note.litres || 0) - fresh.litres) > 0.005 ||
        Math.abs((note.amount || 0) - fresh.amount) > 0.005 ||
        Math.abs((note.rate || 0) - fresh.rate) > 0.005;
      if (!changed) return null;
      return {
        id: note.id!,
        patch: {
          customerId: fresh.customerId,
          customerName: fresh.customerName,
          stationId: fresh.stationId,
          stationName: fresh.stationName,
          deliveryDate: fresh.deliveryDate,
          productType: fresh.productType,
          litres: fresh.litres,
          rate: fresh.rate,
          amount: fresh.amount
        }
      };
    })
    .filter(Boolean) as Array<{ id: string; patch: Partial<DeliveryNote> }>;

  for (let i = 0; i < noteUpdates.length; i += 5) {
    await Promise.allSettled(
      noteUpdates.slice(i, i + 5).map(u => updateDeliveryNote(u.id, u.patch))
    );
  }
}
