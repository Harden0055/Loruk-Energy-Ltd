import { Customer, CustomerStation } from '../types';

/**
 * Canonical map of every customer and the filling stations that belong to it.
 *
 * A customer may own one station (e.g. Sopowo) or many (e.g. Loruk Global owns
 * six). This map is used to seed the `customer_stations` Firestore collection so
 * the delivery form, the deliveries table and the per-station dashboards all
 * share the same station records.
 */
export interface CustomerStationSeed {
  /** Canonical customer name as it should appear in the system. */
  customer: string;
  /** The filling stations belonging to that customer. */
  stations: string[];
}

export const CUSTOMER_STATION_SEED: CustomerStationSeed[] = [
  {
    customer: 'Loruk Global',
    stations: [
      'Tartar',
      'Sebit filling station',
      'Ortum filling station',
      'Marich filling station',
      'Sigor filling station',
      'Kacheliba filling station'
    ]
  },
  { customer: 'Sopowo filling station', stations: ['Sopowo filling station'] },
  { customer: 'Kapeways filling station', stations: ['Kapeways filling station'] },
  { customer: 'Birachi filling station', stations: ['Birachi filling station'] },
  { customer: 'Energy chepareria', stations: ['Loruk Global-chepareria'] },
  { customer: 'Niniya filling station', stations: ['Niniya filling station'] },
  { customer: 'Pkomo filling station', stations: ['Pkomo filling station'] },
  { customer: 'Yotoman filling station', stations: ['Yotoman filling station'] },
  { customer: 'Kapelel filling station', stations: ['Kapelel filling station'] },
  { customer: 'Zafka filling station', stations: ['Zafka filling station'] },
  { customer: 'Xenmix filling station', stations: ['Xenmix filling station'] },
  { customer: 'Pako filling station', stations: ['Lami nyeusi', 'Nasolot'] },
  { customer: 'Gel-Bungoma', stations: ['Gel-Bungoma', 'Off Court'] },
  { customer: 'Bendera filling station', stations: ['BSS'] },
  { customer: 'Gel-Kapenguria', stations: ['Gel-Kapenguria', 'Off Court'] }
];

/**
 * Normalise a name for comparison: lowercase, drop generic words such as
 * "filling station", punctuation and repeated spaces.
 */
export function normalizeName(value: string | undefined | null): string {
  return (value || '')
    .toLowerCase()
    .replace(/filling\s*station|station|limited|ltd|\bt\/a\b|energy/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when a customer name corresponds to a canonical seed entry. */
export function customerMatchesSeed(customerName: string, canonical: string): boolean {
  const a = normalizeName(customerName);
  const b = normalizeName(canonical);
  if (!a || !b) return false;
  if (a === b) return true;
  // Distinctive containment: "Loruk Chepareria" contains "chepareria",
  // "Birachi Tongaren" contains "birachi", etc.
  return a.includes(b) || b.includes(a);
}

/**
 * Common aliases for the same physical station. Keys are already-normalised
 * names (see `normalizeName`).
 */
const STATION_ALIASES: Record<string, string> = {
  bss: 'bendera',
  bendera: 'bendera',
  tartar: 'tartar',
  'tartar global': 'tartar',
  ndalu: 'ndalu',
  'loruk ndalu': 'ndalu',
  junction: 'junction',
  'loruk junction': 'junction'
};

/**
 * Stable comparison key for a station label. Unlike `normalizeName` this also
 * collapses known aliases (BSS → Bendera, Tartar Global → Tartar, Loruk Ndalu →
 * Ndalu, Loruk Junction → Junction) so customer stations, operations stations
 * and fleet-fueling labels can be joined.
 */
export function stationKey(value: string | undefined | null): string {
  const normalised = normalizeName(value);
  if (!normalised) return '';
  return STATION_ALIASES[normalised] || normalised;
}

/** True when a stored station name refers to the same station as `target`. */
export function stationNameMatches(storedName: string | undefined | null, targetName: string): boolean {
  const a = stationKey(storedName);
  const b = stationKey(targetName);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * True when a station label means the customer's off-court (unlisted) point.
 *
 * Records in the wild are labelled "Off Court", "Off-Court", "off court",
 * "Off Court - Bgm" and "OffCourt", so this matches any label whose normalised
 * form starts with "off court". Matching only the exact key left the suffixed
 * variants behind, which is what split deliveries across several Off Court
 * records.
 */
export function isOffCourtStation(name: string | undefined | null): boolean {
  const normalised = normalizeName(name);
  if (!normalised) return false;
  return /^off\s*court\b/.test(normalised);
}

/**
 * Identity used to decide whether two station records are the same physical
 * station. Off Court variants all collapse to one key; everything else uses the
 * alias-aware station key.
 */
export function stationIdentity(name: string | undefined | null): string {
  return isOffCourtStation(name) ? 'off court' : stationKey(name);
}

/**
 * Preferred station to pre-select on a delivery form. The station named after
 * the customer (e.g. "Gel-Bungoma" for customer "Gel - Bungoma") wins, and
 * off-court stations are only used when they are the customer's only station.
 * This stops new deliveries defaulting to "Off Court" just because it happens
 * to be the first record Firestore returns.
 */
export function primaryStationFor<T extends { id: string; name: string }>(
  stations: T[],
  customerName?: string | null
): T | undefined {
  if (!stations.length) return undefined;
  const onCourt = stations.filter(s => !isOffCourtStation(s.name));
  const pool = onCourt.length ? onCourt : stations;
  const customerKey = stationKey(customerName);
  if (customerKey) {
    const direct = pool.find(s => {
      const key = stationKey(s.name);
      return key && (key === customerKey || customerKey.includes(key) || key.includes(customerKey));
    });
    if (direct) return direct;
  }
  const words = (customerName || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(word => word.length > 2 && !['filling', 'station', 'limited', 'energy', 'global'].includes(word));
  const wordMatch = pool.find(s => words.some(word => stationKey(s.name).includes(word)));
  return wordMatch || pool[0];
}

export interface MissingStation {
  customerId: string;
  customerName: string;
  stationName: string;
}

/**
 * Work out which seed stations are still missing, given the customers that
 * actually exist in the database and the stations already stored.
 */
export function getMissingStations(
  customers: Customer[],
  existingStations: CustomerStation[]
): MissingStation[] {
  const existingByCustomer = new Map<string, Set<string>>();
  for (const s of existingStations) {
    const set = existingByCustomer.get(s.customerId) || new Set<string>();
    set.add(stationIdentity(s.name));
    existingByCustomer.set(s.customerId, set);
  }

  const missing: MissingStation[] = [];
  for (const entry of CUSTOMER_STATION_SEED) {
    for (const customer of customers) {
      if (!customerMatchesSeed(customer.name, entry.customer)) continue;
      const set = existingByCustomer.get(customer.id) || new Set<string>();
      for (const stationName of entry.stations) {
        // Compare by station identity so "Gel - Bungoma" and "Gel-Bungoma"
        // (or "Off Court"/"Off Court - Bgm") never become two records for the
        // same point.
        const key = stationIdentity(stationName);
        if (set.has(key)) continue;
        set.add(key);
        missing.push({ customerId: customer.id, customerName: customer.name, stationName });
      }
      existingByCustomer.set(customer.id, set);
    }
  }
  return missing;
}
