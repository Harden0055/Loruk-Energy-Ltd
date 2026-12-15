import { Customer, CustomerInvoice, CustomerStation, Delivery } from '../types';
import { isOffCourtStation, stationNameMatches } from './stationSeed';
import { deleteCustomerStation, updateCustomerInvoice, updateDelivery } from './db';

/**
 * Repair pass for the Gel customers' "Off Court" stations.
 *
 * A delivery form used to pre-select whichever station record came back first,
 * which made new deliveries land on "Off Court" and created duplicate Off Court
 * records. The intended state is:
 *
 * - Gel-Bungoma: one Off Court station, no deliveries.
 * - Gel-Kapenguria: one Off Court station, exactly one delivery.
 * - Every other delivery belongs to the customer's own station.
 *
 * The oldest Off Court record is treated as the genuine one, so the deliveries
 * that were attached to newer duplicate records are moved back to the
 * customer's named station. Running the repair repeatedly is harmless.
 */
export interface OffCourtRepairInput {
  customers: Customer[];
  stations: CustomerStation[];
  deliveries: Delivery[];
  invoices?: CustomerInvoice[];
}

export interface OffCourtRepairResult {
  movedDeliveries: number;
  movedInvoices: number;
  removedStations: number;
  changed: boolean;
}

interface GelTarget {
  pattern: RegExp;
  /** How many deliveries legitimately belong to Off Court. */
  keepOnOffCourt: number;
}

// Gel-Bungoma has an Off Court point but nothing is ever delivered there;
// Gel-Kapenguria keeps a single off-court transaction.
const GEL_TARGETS: GelTarget[] = [
  { pattern: /gel\s*[- ]?\s*bungoma/i, keepOnOffCourt: 0 },
  { pattern: /gel\s*[- ]?\s*kapenguria/i, keepOnOffCourt: 1 }
];

function timestamp(value?: number): number {
  return Number(value) || 0;
}

function byOldest<T extends { id?: string; date?: number; createdAt?: number }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      timestamp(a.date) - timestamp(b.date) ||
      timestamp(a.createdAt) - timestamp(b.createdAt) ||
      String(a.id || '').localeCompare(String(b.id || ''))
  );
}

function isOffCourtId(id: string | undefined, offCourtIds: Set<string>): boolean {
  return !!id && offCourtIds.has(id);
}

export async function repairOffCourtStations({
  customers,
  stations,
  deliveries,
  invoices = []
}: OffCourtRepairInput): Promise<OffCourtRepairResult> {
  const result: OffCourtRepairResult = {
    movedDeliveries: 0,
    movedInvoices: 0,
    removedStations: 0,
    changed: false
  };

  const gelCustomers = customers.filter(customer =>
    GEL_TARGETS.some(target => target.pattern.test(customer.name || ''))
  );

  for (const customer of gelCustomers) {
    const target = GEL_TARGETS.find(t => t.pattern.test(customer.name || ''));
    if (!target) continue;

    const ownStations = stations.filter(s => s.customerId === customer.id);
    const offCourts = ownStations.filter(s => isOffCourtStation(s.name));
    if (offCourts.length === 0) continue;

    // The customer's own station (Gel-Bungoma / Gel-Kapenguria) is where the
    // misassigned deliveries belong.
    const namedStation =
      ownStations.find(s => !isOffCourtStation(s.name) && stationNameMatches(s.name, customer.name)) ||
      ownStations.find(s => !isOffCourtStation(s.name));
    if (!namedStation) continue;

    // Keep the oldest Off Court record; the rest are duplicates created by
    // repeated quick-adds.
    const orderedOffCourts = byOldest(offCourts);
    const survivor = orderedOffCourts[0];
    const duplicates = orderedOffCourts.slice(1);
    const offCourtIds = new Set(offCourts.map(s => s.id));

    const touchesOffCourt = (delivery: Delivery): boolean =>
      isOffCourtId(delivery.stationId, offCourtIds) ||
      isOffCourtStation(delivery.stationName) ||
      (delivery.stationEntries || []).some(
        entry => isOffCourtId(entry.stationId, offCourtIds) || isOffCourtStation(entry.stationName)
      );

    const offCourtDeliveries = byOldest(
      deliveries.filter(d => d.customerId === customer.id && touchesOffCourt(d))
    );
    const keepIds = new Set(
      offCourtDeliveries.slice(0, target.keepOnOffCourt).map(d => d.id)
    );
    // Deliveries we have already re-pointed in this run, so the duplicate
    // station cleanup can tell whether any record still references it.
    const movedIds = new Set<string>();

    for (const delivery of offCourtDeliveries) {
      const keepOnOffCourt = keepIds.has(delivery.id);
      const nextStationId = keepOnOffCourt ? survivor.id : namedStation.id;
      const nextStationName = keepOnOffCourt ? survivor.name : namedStation.name;

      const entries = delivery.stationEntries;
      const hasOffCourtEntry = (entries || []).some(
        entry => isOffCourtId(entry.stationId, offCourtIds) || isOffCourtStation(entry.stationName)
      );
      const headerOffCourt =
        isOffCourtId(delivery.stationId, offCourtIds) || isOffCourtStation(delivery.stationName);

      // Nothing to change when the delivery already points at the right record.
      if (
        (!hasOffCourtEntry || !entries) &&
        delivery.stationId === nextStationId &&
        delivery.stationName === nextStationName
      ) {
        continue;
      }

      const patch: Partial<Delivery> = {};
      if (entries && hasOffCourtEntry) {
        patch.stationEntries = entries.map(entry =>
          isOffCourtId(entry.stationId, offCourtIds) || isOffCourtStation(entry.stationName)
            ? { ...entry, stationId: nextStationId, stationName: nextStationName }
            : entry
        );
      }
      if (headerOffCourt || !delivery.stationId) {
        patch.stationId = nextStationId;
        patch.stationName = nextStationName;
      }

      try {
        await updateDelivery(delivery.id, patch);
        movedIds.add(delivery.id);
        if (!keepOnOffCourt) result.movedDeliveries += 1;

        const linkedInvoices = invoices.filter(inv => inv.deliveryId === delivery.id);
        for (const invoice of linkedInvoices) {
          if (!invoice.id) continue;
          if (
            !isOffCourtId(invoice.stationId, offCourtIds) &&
            !isOffCourtStation(invoice.stationName)
          ) {
            continue;
          }
          await updateCustomerInvoice(invoice.id, {
            stationId: nextStationId,
            stationName: nextStationName
          });
          result.movedInvoices += 1;
        }
      } catch (error) {
        console.warn('Could not move delivery off the Off Court station', delivery.id, error);
      }
    }

    // Delete duplicates only after their deliveries have been re-pointed.
    const referencesStation = (delivery: Delivery, stationId: string): boolean =>
      delivery.stationId === stationId ||
      (delivery.stationEntries || []).some(entry => entry.stationId === stationId);

    for (const duplicate of duplicates) {
      const stillReferenced = deliveries.some(
        d =>
          d.customerId === customer.id &&
          !movedIds.has(d.id) &&
          referencesStation(d, duplicate.id)
      );
      if (stillReferenced) {
        console.warn('Keeping Off Court station because deliveries still reference it', duplicate.id);
        continue;
      }
      try {
        await deleteCustomerStation(duplicate.id);
        result.removedStations += 1;
        result.changed = true;
      } catch (error) {
        console.warn('Could not remove duplicate Off Court station', duplicate.id, error);
      }
    }

    if (result.movedDeliveries || result.movedInvoices || result.removedStations) {
      result.changed = true;
    }
  }

  return result;
}
