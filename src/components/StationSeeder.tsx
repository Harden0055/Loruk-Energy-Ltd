import { useEffect, useRef } from 'react';
import {
  useCustomerInvoices,
  useCustomers,
  useCustomerStations,
  useDeliveries,
  createCustomerStation
} from '../lib/db';
import { getMissingStations } from '../lib/stationSeed';
import { repairOffCourtStations } from '../lib/stationRepair';

/**
 * Silently ensures every known customer owns its correct filling stations.
 *
 * Runs once per app load: it compares the canonical station map against the
 * `customer_stations` collection and creates only the missing records. This is
 * what makes each customer's stations available in the delivery dropdown and
 * the per-station dashboards without any manual setup.
 *
 * Once the stations are in place it also runs the one-time Off Court repair, so
 * deliveries that were saved against a duplicate Off Court record return to the
 * customer's own station (see `stationRepair.ts`).
 */
export default function StationSeeder() {
  const { customers, loading: customersLoading } = useCustomers();
  const { stations, loading: stationsLoading } = useCustomerStations();
  const { deliveries = [], loading: deliveriesLoading } = useDeliveries();
  const { invoices = [], loading: invoicesLoading } = useCustomerInvoices();
  const seededRef = useRef(false);
  const repairedRef = useRef(false);

  useEffect(() => {
    if (seededRef.current) return;
    if (customersLoading || stationsLoading) return;
    if (!customers || customers.length === 0) return;

    const missing = getMissingStations(customers, stations || []);
    if (missing.length === 0) {
      seededRef.current = true;
      return;
    }

    seededRef.current = true;
    (async () => {
      for (const m of missing) {
        try {
          await createCustomerStation({
            customerId: m.customerId,
            name: m.stationName,
            location: '',
            profitMargin: 0,
            profitable: true
          });
        } catch (err) {
          console.error('Failed to seed station', m, err);
        }
      }
    })();
  }, [customers, stations, customersLoading, stationsLoading]);

  useEffect(() => {
    if (repairedRef.current) return;
    if (customersLoading || stationsLoading || deliveriesLoading || invoicesLoading) return;
    if (!customers?.length || !stations?.length) return;
    // Wait for seeding to finish so the repair sees the canonical stations.
    if (getMissingStations(customers, stations).length > 0) return;

    if (sessionStorage.getItem('offcourt_repair_v1')) {
      repairedRef.current = true;
      return;
    }

    repairedRef.current = true;
    repairOffCourtStations({ customers, stations, deliveries, invoices })
      .then(result => {
        sessionStorage.setItem('offcourt_repair_v1', '1');
        if (result.changed) {
          console.info(
            `[OffCourtRepair] Moved ${result.movedDeliveries} delivery record(s) back to their station and removed ${result.removedStations} duplicate Off Court station(s).`
          );
        }
      })
      .catch(error => {
        repairedRef.current = false;
        console.warn('Off Court repair failed', error);
      });
  }, [customers, stations, deliveries, invoices, customersLoading, stationsLoading, deliveriesLoading, invoicesLoading]);

  return null;
}
