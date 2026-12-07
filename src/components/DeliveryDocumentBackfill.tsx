import { useEffect, useRef } from 'react';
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
import { CustomerInvoice, DeliveryNote } from '../types';

/**
 * Creates the missing invoice and delivery note for every delivery, including
 * all historical ones. Existing documents are re-synced when a delivery was
 * edited, but invoice/note numbers are never reassigned.
 */
export default function DeliveryDocumentBackfill() {
  const { deliveries, loading: deliveriesLoading } = useDeliveries();
  const { customers, loading: customersLoading } = useCustomers();
  const { invoices, loading: invoicesLoading } = useCustomerInvoices();
  const { notes, loading: notesLoading } = useDeliveryNotes();
  const { accounts, loading: accountsLoading } = usePaymentAccounts();
  const ranRef = useRef(false);
  const accountSeededRef = useRef(false);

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
    if (ranRef.current) return;
    if (deliveriesLoading || customersLoading || invoicesLoading || notesLoading) return;
    if (!deliveries || deliveries.length === 0) {
      ranRef.current = true;
      return;
    }

    ranRef.current = true;
    const defaultAccountId = accounts.find(a => a.isDefault)?.id || accounts[0]?.id;

    (async () => {
      const customerById = new Map(customers.map(c => [c.id, c]));
      const invoiceByDelivery = new Map(invoices.filter(i => i.deliveryId).map(i => [i.deliveryId, i]));
      const noteByDelivery = new Map(notes.filter(n => n.deliveryId).map(n => [n.deliveryId, n]));

      const missing = deliveries
        .filter(d => !invoiceByDelivery.has(d.id) || !noteByDelivery.has(d.id))
        .sort((a, b) => (a.date || 0) - (b.date || 0) || (a.createdAt || 0) - (b.createdAt || 0));

      let invoiceNo = nextInvoiceNumber(invoices);
      let noteNo = nextDeliveryNoteNumber(notes);

      const newInvoices: Array<Omit<CustomerInvoice, 'id'>> = [];
      const newNotes: Array<Omit<DeliveryNote, 'id'>> = [];

      for (const delivery of missing) {
        const customerName = customerById.get(delivery.customerId)?.name || 'Unknown Customer';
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

      // Keep existing documents aligned with edited deliveries.
      const invoiceUpdates = invoices
        .filter(inv => inv.id && inv.deliveryId)
        .map(inv => {
          const delivery = deliveries.find(d => d.id === inv.deliveryId);
          if (!delivery) return null;
          const customerName = customerById.get(delivery.customerId)?.name || 'Unknown Customer';
          const fresh = buildInvoiceFromDelivery(
            delivery,
            customerName,
            inv.invoiceNumber,
            inv.deliveryNoteNumber,
            inv.paymentAccountId
          );
          const changed =
            inv.customerId !== fresh.customerId ||
            inv.customerName !== fresh.customerName ||
            inv.stationId !== fresh.stationId ||
            inv.stationName !== fresh.stationName ||
            inv.invoiceDate !== fresh.invoiceDate ||
            inv.productType !== fresh.productType ||
            Math.abs((inv.litres || 0) - fresh.litres) > 0.005 ||
            Math.abs((inv.amount || 0) - fresh.amount) > 0.005 ||
            Math.abs((inv.rate || 0) - fresh.rate) > 0.005;
          if (!changed) return null;
          return {
            id: inv.id!,
            patch: {
              customerId: fresh.customerId,
              customerName: fresh.customerName,
              stationId: fresh.stationId,
              stationName: fresh.stationName,
              invoiceDate: fresh.invoiceDate,
              productType: fresh.productType,
              litres: fresh.litres,
              rate: fresh.rate,
              amount: fresh.amount,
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
          const delivery = deliveries.find(d => d.id === note.deliveryId);
          if (!delivery) return null;
          const customerName = customerById.get(delivery.customerId)?.name || 'Unknown Customer';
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
    })();
  }, [deliveries, customers, invoices, notes, accounts, deliveriesLoading, customersLoading, invoicesLoading, notesLoading]);

  return null;
}
