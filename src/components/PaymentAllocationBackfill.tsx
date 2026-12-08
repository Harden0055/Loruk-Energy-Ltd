import { useEffect, useRef } from 'react';
import { usePayments, useCustomerInvoices } from '../lib/db';
import { rebuildCustomerInvoiceAllocations } from '../lib/documents';

/**
 * Allocates existing payments that were recorded before the FIFO allocator was
 * introduced (or whose allocation write failed). For every customer with an
 * unallocated payment we replay their payments oldest-first against their
 * invoices, which also repairs invoice paid/balance/status values.
 *
 * Runs once per customer per session; the rebuild is deterministic and safe to
 * repeat, so new unallocated payments are picked up as soon as they appear.
 */
export default function PaymentAllocationBackfill() {
  const { payments, loading: paymentsLoading } = usePayments();
  const { invoices, loading: invoicesLoading } = useCustomerInvoices();
  const processedRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);

  useEffect(() => {
    if (paymentsLoading || invoicesLoading || busyRef.current) return;

    const unallocated = (payments || []).filter(
      p => p.id && p.customerId && (!p.allocations || p.allocations.length === 0)
    );
    if (unallocated.length === 0) return;

    const pending = Array.from(new Set(unallocated.map(p => p.customerId))).filter(
      id => !processedRef.current.has(id)
    );
    if (pending.length === 0) return;

    pending.forEach(id => processedRef.current.add(id));
    busyRef.current = true;

    (async () => {
      for (const customerId of pending) {
        try {
          await rebuildCustomerInvoiceAllocations(customerId);
        } catch (error) {
          // Allow a later snapshot to retry this customer instead of skipping it.
          processedRef.current.delete(customerId);
          console.warn(`[Allocations] Could not allocate payments for customer ${customerId}`, error);
        }
      }
      busyRef.current = false;
    })();
  }, [payments, invoices, paymentsLoading, invoicesLoading]);

  return null;
}
