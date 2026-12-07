import { useEffect, useRef } from 'react';
import { useCustomers, useCustomerStations, createCustomerStation } from '../lib/db';
import { getMissingStations } from '../lib/stationSeed';

/**
 * Silently ensures every known customer owns its correct filling stations.
 *
 * Runs once per app load: it compares the canonical station map against the
 * `customer_stations` collection and creates only the missing records. This is
 * what makes each customer's stations available in the delivery dropdown and
 * the per-station dashboards without any manual setup.
 */
export default function StationSeeder() {
  const { customers, loading: customersLoading } = useCustomers();
  const { stations, loading: stationsLoading } = useCustomerStations();
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    if (customersLoading || stationsLoading) return;
    if (!customers || customers.length === 0) return;

    const missing = getMissingStations(customers, stations || []);
    if (missing.length === 0) {
      ranRef.current = true;
      return;
    }

    ranRef.current = true;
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

  return null;
}
