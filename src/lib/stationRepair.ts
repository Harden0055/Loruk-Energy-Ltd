import { Customer, CustomerInvoice, CustomerStation, Delivery } from '../types';
import { isOffCourtStation, stationIdentity, stationNameMatches } from './stationSeed';
import { deleteCustomerStation, updateCustomerInvoice, updateDelivery } from './db';

/**
 * Repair pass for the Gel customers' filling stations.
 *
 * A delivery form used to pre-select whichever station record came back first,
 * which made new deliveries land on "Off Court" and let repeated quick-adds
 * create several Off Court records ("Off Court", "Off Court - Bgm", …). The
 * intended state is:
 *
 * - Gel-Bungoma: one Off Court station, no deliveries.
 * - Gel-Kapenguria: one Off Court station, exactly one delivery.
 * - Every other delivery belongs to the customer's own station.
 * - No customer has two records for the same station identity.
 *
 * The oldest record of each identity survives; deliveries and invoices that
 * point at a duplicate are re-pointed before the duplicate is deleted. Running
 * the repair repeatedly is harmless because it only writes when something
 * actually differs.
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

function byOldestDelivery<T extends { id?: string; date?: number; createdAt?: number }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      timestamp(a.date) - timestamp(b.date) ||
      timestamp(a.createdAt) - timestamp(b.createdAt) ||
      String(a.id || '').localeCompare(String(b.id || ''))
  );
}

function byOldestStation<T extends { id?: string; createdAt?: number }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      timestamp(a.createdAt) - timestamp(b.createdAt) ||
      String(a.id || '').localeCompare(String(b.id || ''))
  );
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
    if (ownStations.length === 0) continue;

    // Group records by physical station. Off Court variants collapse to one
    // identity so "Off Court - Bgm" can no longer survive beside "Off Court".
    const groups = new Map<string, CustomerStation[]>();
    for (const station of ownStations) {
      const key = stationIdentity(station.name);
      if (!key) continue;
      const group = groups.get(key) || [];
      group.push(station);
      groups.set(key, group);
    }

    const survivors = new Map<string, CustomerStation>();
    const duplicateToSurvivor = new Map<string, CustomerStation>();
    for (const [key, group] of groups) {
      const ordered = byOldestStation(group);
      const survivor = ordered[0];
      survivors.set(key, survivor);
      for (const duplicate of ordered.slice(1)) {
        duplicateToSurvivor.set(duplicate.id, survivor);
      }
    }

    // The customer's own station (Gel-Bungoma / Gel-Kapenguria) is where the
    // misassigned deliveries belong.
    const namedStation =
      [...survivors.values()].find(
        s => !isOffCourtStation(s.name) && stationNameMatches(s.name, customer.name)
      ) || [...survivors.values()].find(s => !isOffCourtStation(s.name));
    if (!namedStation) continue;

    const offCourtStation = survivors.get('off court');
    const offCourtIds = new Set(
      ownStations.filter(s => isOffCourtStation(s.name)).map(s => s.id)
    );
    const isOffCourtRef = (stationId?: string, stationName?: string): boolean =>
      (!!stationId && offCourtIds.has(stationId)) || isOffCourtStation(stationName);

    /** Canonical survivor for a station reference, including duplicate ids. */
    const canonicalFor = (
      stationId?: string,
      stationName?: string
    ): CustomerStation | undefined => {
      if (stationId && duplicateToSurvivor.has(stationId)) {
        return duplicateToSurvivor.get(stationId);
      }
      if (stationId) {
        const direct = ownStations.find(s => s.id === stationId);
        if (direct) return direct;
      }
      if (isOffCourtStation(stationName)) return offCourtStation;
      if (stationName) {
        return [...survivors.values()].find(s => stationNameMatches(s.name, stationName));
      }
      return undefined;
    };

    const customerDeliveries = deliveries.filter(d => d.customerId === customer.id);
    const touchesOffCourt = (delivery: Delivery): boolean =>
      isOffCourtRef(delivery.stationId, delivery.stationName) ||
      (delivery.stationEntries || []).some(entry =>
        isOffCourtRef(entry.stationId, entry.stationName)
      );

    const offCourtDeliveries = byOldestDelivery(customerDeliveries.filter(touchesOffCourt));
    const keepIds = new Set(
      offCourtDeliveries.slice(0, target.keepOnOffCourt).map(d => d.id)
    );
    // Deliveries re-pointed in this run, so the duplicate cleanup can ignore
    // their stale references from the pre-repair snapshot.
    const updatedDeliveryIds = new Set<string>();
    // Where each re-pointed delivery now belongs, so its invoice follows it.
    const stationAfter = new Map<string, CustomerStation>();

    for (const delivery of customerDeliveries) {
      const keepOnOffCourt = keepIds.has(delivery.id);

      // Resolve the header station.
      const headerOffCourt = isOffCourtRef(delivery.stationId, delivery.stationName);
      let nextHeader: CustomerStation | undefined;
      if (headerOffCourt) {
        nextHeader = keepOnOffCourt && offCourtStation ? offCourtStation : namedStation;
      } else if (delivery.stationId && duplicateToSurvivor.has(delivery.stationId)) {
        nextHeader = duplicateToSurvivor.get(delivery.stationId);
      }

      const entries = delivery.stationEntries;
      let entriesChanged = false;
      const nextEntries = entries?.map(entry => {
        const entryOffCourt = isOffCourtRef(entry.stationId, entry.stationName);
        let station: CustomerStation | undefined;
        if (entryOffCourt) {
          station = keepOnOffCourt && offCourtStation ? offCourtStation : namedStation;
        } else if (entry.stationId && duplicateToSurvivor.has(entry.stationId)) {
          station = duplicateToSurvivor.get(entry.stationId);
        } else if (!entry.stationId && entry.stationName) {
          station = canonicalFor(undefined, entry.stationName);
        }
        if (!station) return entry;
        if (station.id === entry.stationId && station.name === entry.stationName) return entry;
        entriesChanged = true;
        return { ...entry, stationId: station.id, stationName: station.name };
      });

      const headerChanged =
        !!nextHeader &&
        (nextHeader.id !== delivery.stationId || nextHeader.name !== delivery.stationName);

      if (!headerChanged && !entriesChanged) continue;

      const patch: Partial<Delivery> = {};
      if (entriesChanged && nextEntries) patch.stationEntries = nextEntries;
      if (headerChanged && nextHeader) {
        patch.stationId = nextHeader.id;
        patch.stationName = nextHeader.name;
      }

      try {
        await updateDelivery(delivery.id, patch);
        updatedDeliveryIds.add(delivery.id);
        if (headerOffCourt && !keepOnOffCourt) result.movedDeliveries += 1;
        const finalStation =
          nextHeader ||
          (delivery.stationId ? canonicalFor(delivery.stationId) : undefined);
        if (finalStation?.id) stationAfter.set(delivery.id, finalStation);
      } catch (error) {
        console.warn('Could not move delivery to its correct station', delivery.id, error);
      }
    }

    // Invoices follow their delivery, and an invoice still pointing at a
    // duplicate record moves to its survivor, so nothing is left referencing a
    // station that is about to be deleted.
    const customerInvoices = invoices.filter(inv => inv.customerId === customer.id);
    for (const invoice of customerInvoices) {
      if (!invoice.id) continue;
      let next: CustomerStation | undefined;
      if (invoice.deliveryId && stationAfter.has(invoice.deliveryId)) {
        next = stationAfter.get(invoice.deliveryId);
      } else if (invoice.stationId && duplicateToSurvivor.has(invoice.stationId)) {
        next = duplicateToSurvivor.get(invoice.stationId);
      }
      if (!next) continue;
      if (invoice.stationId === next.id && invoice.stationName === next.name) continue;
      try {
        await updateCustomerInvoice(invoice.id, {
          stationId: next.id,
          stationName: next.name
        });
        result.movedInvoices += 1;
      } catch (error) {
        console.warn('Could not move invoice to its correct station', invoice.id, error);
      }
    }

    // Delete duplicates only after every reference has been re-pointed. A
    // record still referenced by a delivery is kept rather than orphaning it.
    const referencesStation = (delivery: Delivery, stationId: string): boolean =>
      delivery.stationId === stationId ||
      (delivery.stationEntries || []).some(entry => entry.stationId === stationId);

    for (const duplicate of duplicateToSurvivor.keys()) {
      const station = ownStations.find(s => s.id === duplicate);
      if (!station) continue;
      const stillReferenced = deliveries.some(
        d => !updatedDeliveryIds.has(d.id) && referencesStation(d, duplicate)
      );
      if (stillReferenced) {
        console.warn('Keeping duplicate station because a delivery still references it', duplicate);
        continue;
      }
      try {
        await deleteCustomerStation(duplicate);
        result.removedStations += 1;
      } catch (error) {
        console.warn('Could not remove duplicate station', duplicate, error);
      }
    }

    if (result.movedDeliveries || result.movedInvoices || result.removedStations) {
      result.changed = true;
    }
  }

  return result;
}
