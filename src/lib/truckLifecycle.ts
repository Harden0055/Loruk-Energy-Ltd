import {
  Customer,
  Delivery,
  FleetExpense,
  ProcDriver,
  ProcLoadingRecord,
  ProcTruck,
  ProcTransporter,
  StationInfo,
  CustomerStation,
  Truck,
} from '../types';
import { fleetCategory, fleetCategoryLabel } from './fleetLedger';
import { stationKey } from './stationSeed';

export const FLEET_STATION_FALLBACKS = [
  'Loruk - Ndalu',
  'Loruk - Junction',
  'Gel - Bungoma',
  'Bendera',
  'Gel - Kapenguria',
  'Kengas',
  'Luqman',
];

/** Normalised registration used to link main-fleet, procurement and delivery records. */
export function normalizeTruckReg(value?: string | null): string {
  return (value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Find the procurement truck record matching a main fleet truck. */
export function matchProcTruck(
  truck: Pick<Truck, 'registration' | 'procTruckId'> | null | undefined,
  procTrucks: ProcTruck[]
): ProcTruck | undefined {
  if (!truck) return undefined;
  if (truck.procTruckId) {
    const byId = procTrucks.find(t => t.id === truck.procTruckId);
    if (byId) return byId;
  }
  const reg = normalizeTruckReg(truck.registration);
  if (!reg) return undefined;
  return procTrucks.find(t => normalizeTruckReg(t.registration) === reg);
}

/** Transporter/driver assignment from the main truck, falling back to its procurement record. */
export function resolveTruckAssignment(
  truck: Truck | null | undefined,
  procTrucks: ProcTruck[]
): { procTruck?: ProcTruck; transporterId: string; driverId: string } {
  const procTruck = matchProcTruck(truck, procTrucks);
  return {
    procTruck,
    transporterId: truck?.transporterId || procTruck?.transporterId || '',
    driverId: truck?.driverId || procTruck?.driverId || '',
  };
}

export function findTransporter(
  transporterId: string | undefined,
  transporters: ProcTransporter[]
): ProcTransporter | undefined {
  if (!transporterId) return undefined;
  return transporters.find(t => t.id === transporterId);
}

export function findDriver(driverId: string | undefined, drivers: ProcDriver[]): ProcDriver | undefined {
  if (!driverId) return undefined;
  return drivers.find(d => d.id === driverId);
}

/** All procurement truck ids whose registration matches the truck. */
export function matchingProcTruckIds(
  truckReg: string | null | undefined,
  truck: Truck | null | undefined,
  procTrucks: ProcTruck[]
): string[] {
  const reg = normalizeTruckReg(truckReg);
  const ids = new Set<string>();
  if (truck?.procTruckId) ids.add(truck.procTruckId);
  if (!reg) return [...ids];
  for (const pt of procTrucks) {
    if (pt.id && normalizeTruckReg(pt.registration) === reg) ids.add(pt.id);
  }
  return [...ids];
}

export interface TruckLifecycleLine {
  label: string;
  quantity?: number;
  unit?: string;
}

export type TruckLifecycleEventType = 'loading' | 'delivery' | 'fuelling' | 'expense';

export interface TruckLifecycleEvent {
  id: string;
  type: TruckLifecycleEventType;
  date: number;
  title: string;
  subtitle: string;
  status?: string;
  reference?: string;
  station?: string;
  route?: string;
  productLabel?: string;
  litres?: number;
  rate?: number;
  amount?: number;
  notes?: string;
  lines: TruckLifecycleLine[];
}

function dateFromString(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const clean = value.trim();
  if (!clean) return fallback;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if (iso) {
    const ts = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12, 0, 0).getTime();
    if (!Number.isNaN(ts)) return ts;
  }
  const parsed = new Date(clean).getTime();
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Merge procurement loading records, customer deliveries and fleet expenses
 * into one chronological lifecycle for a single truck.
 */
export function buildTruckLifecycle(params: {
  loadingRecords: ProcLoadingRecord[];
  deliveries: Delivery[];
  expenses: FleetExpense[];
  customers: Customer[];
  procTrucks: ProcTruck[];
}): TruckLifecycleEvent[] {
  const { loadingRecords, deliveries, expenses, customers, procTrucks } = params;
  const events: TruckLifecycleEvent[] = [];

  for (const record of loadingRecords) {
    const lines: TruckLifecycleLine[] = (record.items || []).map(item => ({
      label: item.productName || 'Product',
      quantity: Number(item.quantity) || 0,
      unit: item.unit || 'L',
    }));
    const route =
      record.origin || record.destination
        ? `${record.origin || 'Origin'} → ${record.destination || 'Destination'}`
        : undefined;
    const procTruck = procTrucks.find(pt => pt.id === record.truckId);
    events.push({
      id: `loading-${record.id || record.number}`,
      type: 'loading',
      date: dateFromString(record.date, record.createdAt || 0),
      title: `Loading record ${record.number}`,
      subtitle: procTruck ? `Truck ${procTruck.registration}` : 'Procurement loading & dispatch',
      status: record.status,
      reference: record.number,
      route,
      notes: record.notes,
      lines,
    });
  }

  for (const delivery of deliveries) {
    const customer = customers.find(c => c.id === delivery.customerId);
    const station = delivery.stationName || delivery.stationEntries?.[0]?.stationName || '';
    const totalLitres =
      delivery.productType === 'Super/Diesel Split'
        ? delivery.litres || (delivery.superLitres || 0) + (delivery.dieselLitres || 0)
        : delivery.litres;
    const lines: TruckLifecycleLine[] = [];
    if (delivery.productType === 'Super/Diesel Split') {
      if (delivery.superLitres) lines.push({ label: 'PMS / Super', quantity: delivery.superLitres, unit: 'L' });
      if (delivery.dieselLitres) lines.push({ label: 'AGO / Diesel', quantity: delivery.dieselLitres, unit: 'L' });
    } else {
      lines.push({ label: delivery.productType || 'Product', quantity: totalLitres, unit: 'L' });
    }
    events.push({
      id: `delivery-${delivery.id}`,
      type: 'delivery',
      date: delivery.date,
      title: `Delivered to ${station || customer?.name || 'customer station'}`,
      subtitle: `${customer?.name || 'Customer'}${station ? ` • ${station}` : ''}`,
      station,
      productLabel: delivery.productType,
      litres: totalLitres,
      amount: delivery.totalAmount,
      lines,
    });
  }

  for (const expense of expenses) {
    const category = fleetCategory(expense);
    const isFuel = category === 'fuel';
    const product = expense.product || 'Diesel';
    events.push({
      id: `expense-${expense.id}`,
      type: isFuel ? 'fuelling' : 'expense',
      date: expense.date,
      title: isFuel
        ? `Fuelled at ${expense.station || 'station'}`
        : `${fleetCategoryLabel(category)} • ${expense.station || 'Fleet expense'}`,
      subtitle: isFuel ? product : expense.station || 'Truck expense',
      station: expense.station,
      productLabel: isFuel ? product : undefined,
      litres: isFuel ? expense.litres : undefined,
      rate: isFuel ? expense.rate : undefined,
      amount: expense.amount,
      notes: expense.notes,
      lines: isFuel
        ? [{ label: product, quantity: expense.litres || 0, unit: product === 'Greasing' ? 'serv' : 'L' }]
        : [],
    });
  }

  return events.sort((a, b) => {
    if (b.date !== a.date) return b.date - a.date;
    return a.id.localeCompare(b.id);
  });
}

/** Same de-duplicated station labels used on the Fleet fuelling page. */
export function buildFleetStationOptions(
  stations: StationInfo[],
  customerStations: CustomerStation[],
  expenses: FleetExpense[]
): { value: string; label: string }[] {
  const activeStations = (stations || []).filter(s => s.status === 'active');
  const formatLabel = (label: string) => {
    const cleaned = (label || '').replace(/^T\/A\s+/i, '').trim();
    const normalised = cleaned
      .toLowerCase()
      .replace(/\s*-\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (normalised === 'gel kapenguria') return 'Gel - Kapenguria';
    if (normalised === 'gel bungoma') return 'Gel - Bungoma';
    if (normalised === 'loruk ndalu' || normalised === 'ndalu' || normalised === 'ndalu station') {
      return 'Loruk - Ndalu';
    }
    if (normalised === 'loruk junction' || normalised === 'junction' || normalised === 'junction station') {
      return 'Loruk - Junction';
    }
    return cleaned;
  };
  const seen = new Set<string>();
  const options: { value: string; label: string }[] = [];
  const addOption = (rawName: string) => {
    if (!rawName) return;
    const formatted = formatLabel(rawName);
    const key = stationKey(formatted);
    if (formatted && key && !seen.has(key)) {
      seen.add(key);
      options.push({ value: formatted, label: formatted });
    }
  };
  activeStations.forEach(s => addOption(s.name || s.tradingAs || ''));
  (customerStations || []).forEach(s => addOption(s.name));
  if (options.length === 0) FLEET_STATION_FALLBACKS.forEach(addOption);
  (expenses || []).forEach(e => {
    if (e.station) addOption(e.station);
  });
  return options;
}
