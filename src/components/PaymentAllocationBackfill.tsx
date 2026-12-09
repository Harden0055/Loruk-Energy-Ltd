import { useEffect, useMemo, useRef, useState } from 'react';
import { usePayments, useCustomerInvoices, useCustomers } from '../lib/db';
import { rebuildInvoiceAllocationsFromSnapshot } from '../lib/documents';

/**
 * Keeps every payment settled against the customer's invoices, oldest first.
 *
 * It intentionally sweeps *all* customers rather than only those with an empty
 * allocation list:
 *  - legacy payments recorded before FIFO allocation existed,
 *  - invoices created moments later by the delivery backfill,
 *  - edits/deletes that changed a payment amount,
 *  - invoices whose paid/balance/status drifted.
 *
 * The sweep uses the invoice/payment snapshots already loaded by the UI and
 * re-runs whenever those snapshots change, so it converges even when documents
 * arrive in a different order on a slow connection.
 */
export default function PaymentAllocationBackfill() {
  const { payments = [], loading: paymentsLoading } = usePayments();
  const { invoices = [], loading: invoicesLoading } = useCustomerInvoices();
  const { customers = [], loading: customersLoading } = useCustomers();
  const [retryTick, setRetryTick] = useState(0);

  const dataRef = useRef({ invoices, payments, customers });
  dataRef.current = { invoices, payments, customers };

  // Snapshot signature: only describes *inputs* (not allocations or paid
  // amounts), so writing allocation results never re-triggers the sweep.
  const signature = useMemo(() => {
    const paymentKeys = payments
      .map(p => `${p.id}:${p.amount}:${p.customerId}`)
      .sort()
      .join('|');
    const invoiceKeys = invoices
      .map(i => `${i.id}:${i.amount}:${i.customerId}:${i.invoiceDate}`)
      .sort()
      .join('|');
    const customerKeys = customers
      .map(c => `${c.id}:${c.customerId}`)
      .sort()
      .join('|');
    return `${paymentKeys}##${invoiceKeys}##${customerKeys}`;
  }, [payments, invoices, customers]);

  const lastSignatureRef = useRef<string | null>(null);
  const pendingSignatureRef = useRef<string | null>(null);
  const runningRef = useRef(false);
  const failureCountRef = useRef(0);
  const failedSignatureRef = useRef<string | null>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    if (paymentsLoading || invoicesLoading || customersLoading) return;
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
            const snapshot = dataRef.current;
            await rebuildInvoiceAllocationsFromSnapshot(
              snapshot.invoices,
              snapshot.payments,
              snapshot.customers
            );
            lastSignatureRef.current = nextSignature;
            failureCountRef.current = 0;
          }
        } catch (error) {
          // Retry a few times (transient quota/network), then wait for new data.
          lastSignatureRef.current = null;
          failedSignatureRef.current = signature;
          failureCountRef.current += 1;
          console.warn('[Allocations] Could not settle payments', error);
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
  }, [signature, paymentsLoading, invoicesLoading, customersLoading, retryTick]);

  return null;
}
