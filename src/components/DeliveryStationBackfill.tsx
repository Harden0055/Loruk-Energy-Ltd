import { useEffect, useRef } from 'react';
import { useCustomerStations, useDeliveries, updateDelivery } from '../lib/db';
import { isOffCourtStation, stationNameMatches } from '../lib/stationSeed';
import { CustomerStation, Delivery } from '../types';

/**
 * One-time repair pass for historical deliveries that were saved without a
 * filling station (older records, or multi-station wizard pages where a
 * station was skipped).
 *
 * Resolution rules, safest first:
 *  - a station that matches the delivery/entry id or name is reused;
 *  - a multi-station delivery's entries are matched by name, then by their
 *    order against the customer's stations;
 *  - a single-station customer's untagged deliveries go to that station;
 *  - any remaining untagged delivery for a multi-station customer is assigned
 *    to the customer's first station so it is never left blank.
 *
 * Runs once per app load. Only records that actually change are written.
 */
export default function DeliveryStationBackfill() {
  const { stations, loading: stationsLoading } = useCustomerStations();
  const { deliveries, loading: deliveriesLoading } = useDeliveries();
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    if (stationsLoading || deliveriesLoading) return;
    if (!deliveries || deliveries.length === 0) {
      ranRef.current = true;
      return;
    }

    const byCustomer = new Map<string, CustomerStation[]>();
    for (const s of stations || []) {
      const list = byCustomer.get(s.customerId) || [];
      list.push(s);
      byCustomer.set(s.customerId, list);
    }
    if (byCustomer.size === 0) return; // wait for stations to load/seed

    ranRef.current = true;

    (async () => {
      const patches: Array<{ id: string; patch: Partial<Delivery> }> = [];

      for (const d of deliveries) {
        const customerStations = (byCustomer.get(d.customerId) || [])
          .slice()
          .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        if (customerStations.length === 0) continue;

        // Off Court deliveries are reconciled by the dedicated repair pass in
        // StationSeeder, which knows which single off-court transaction to keep.
        // Leave them untouched here so the two passes never fight.
        const touchesOffCourt =
          isOffCourtStation(d.stationName) ||
          (d.stationEntries || []).some(entry => isOffCourtStation(entry.stationName));
        if (touchesOffCourt) continue;

        const onCourt = customerStations.filter(s => !isOffCourtStation(s.name));
        const fallbackStations = onCourt.length ? onCourt : customerStations;

        const findByName = (name?: string) =>
          customerStations.find(s => stationNameMatches(name, s.name));

        if (d.stationEntries && d.stationEntries.length > 0) {
          let changed = false;
          const fixed = d.stationEntries.map((entry, index) => {
            const matched =
              customerStations.find(s => s.id === entry.stationId) ||
              findByName(entry.stationName) ||
              fallbackStations[Math.min(index, fallbackStations.length - 1)];
            const stationId = matched?.id || entry.stationId || '';
            const stationName = matched?.name || entry.stationName || '';
            if (stationId !== (entry.stationId || '') || stationName !== (entry.stationName || '')) {
              changed = true;
            }
            return { ...entry, stationId, stationName };
          });

          const first = fixed[0];
          const topNeeds =
            d.stationId !== first.stationId || d.stationName !== first.stationName;
          if (changed || topNeeds) {
            patches.push({
              id: d.id,
              patch: {
                stationEntries: fixed,
                stationId: first.stationId,
                stationName: first.stationName
              }
            });
          }
          continue;
        }

        const matched =
          customerStations.find(s => s.id === d.stationId) ||
          findByName(d.stationName) ||
          fallbackStations[0];
        if (
          matched &&
          (d.stationId !== matched.id || d.stationName !== matched.name)
        ) {
          patches.push({
            id: d.id,
            patch: { stationId: matched.id, stationName: matched.name }
          });
        }
      }

      if (patches.length > 0) {
        console.info(`[StationBackfill] Linking ${patches.length} delivery record(s) to stations.`);
      }

      // Write in small batches so we do not flood Firestore.
      for (let i = 0; i < patches.length; i += 10) {
        const batch = patches.slice(i, i + 10);
        await Promise.allSettled(
          batch.map(p => updateDelivery(p.id, p.patch))
        );
      }
    })();
  }, [stations, deliveries, stationsLoading, deliveriesLoading]);

  return null;
}