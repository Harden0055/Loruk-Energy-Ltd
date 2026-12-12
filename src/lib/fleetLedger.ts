import { collection, getDocs } from 'firebase/firestore';
import { db } from './firebase';
import {
  Customer,
  CustomerStation,
  FleetExpense,
  FleetExpenseCategory,
  StationInfo,
  Adjustment
} from '../types';
import { customerMatchesSeed, stationNameMatches } from './stationSeed';
import { getLocalCollection } from './localDbFallback';
import {
  createAdjustment,
  createFleetExpense,
  deleteAdjustment,
  deleteFleetExpense,
  updateAdjustment,
  updateFleetExpense
} from './db';

export interface FleetLedgerContext {
  customers: Customer[];
  customerStations: CustomerStation[];
  stations: StationInfo[];
  adjustments?: Adjustment[];
}

export interface FleetLedgerTarget {
  customer: Customer;
  station?: CustomerStation;
  opsStation?: StationInfo;
}

export const FLEET_EXPENSE_CATEGORIES: Array<{
  value: FleetExpenseCategory;
  label: string;
  memoLabel: string;
}> = [
  { value: 'fuel', label: 'Fuel / Fuelling', memoLabel: 'fuelling' },
  { value: 'maintenance', label: 'Repair & Service', memoLabel: 'maintenance' },
  { value: 'driver-salary', label: 'Driver Salary', memoLabel: 'driver salary' },
  { value: 'insurance', label: 'Insurance', memoLabel: 'insurance' },
  { value: 'loan', label: 'Loan', memoLabel: 'loan' },
  { value: 'other', label: 'Other', memoLabel: 'other' }
];

export function fleetCategory(expense: Pick<FleetExpense, 'category'>): FleetExpenseCategory {
  return expense.category || 'fuel';
}

export function fleetCategoryLabel(category?: FleetExpenseCategory): string {
  const found = FLEET_EXPENSE_CATEGORIES.find(c => c.value === (category || 'fuel'));
  return found?.label || 'Fuel / Fuelling';
}

export function fleetMemoLabel(category?: FleetExpenseCategory): string {
  const found = FLEET_EXPENSE_CATEGORIES.find(c => c.value === (category || 'fuel'));
  return found?.memoLabel || 'fuelling';
}

/** The memo description requested for fleet rows, e.g. "KDY 340A - fuelling". */
export function fleetMemoDescription(expense: Pick<FleetExpense, 'carRegistration' | 'category' | 'notes'>): string {
  const truck = (expense.carRegistration || '').trim() || 'Truck';
  const hasCustomOther = (expense.category || 'fuel') === 'other' && (expense.notes || '').trim();
  const reason = hasCustomOther ? (expense.notes || '').trim() : fleetMemoLabel(expense.category);
  return `${truck} - ${reason}`;
}

/**
 * Fleet fuelling is posted to the customer ledger by default. The two Gel
 * stations keep it out of the ledger and combine it with deliveries instead.
 */
export function customerFleetMode(customer?: Customer | null): 'ledger' | 'deliveries' {
  if (!customer) return 'deliveries';
  if (customer.fleetFuellingMode === 'ledger' || customer.fleetFuellingMode === 'deliveries') {
    return customer.fleetFuellingMode;
  }
  const name = (customer.name || '').toLowerCase();
  if (/gel[\s-]*(bungoma|kapenguria)/.test(name)) return 'deliveries';
  return 'ledger';
}

export function isFleetLedgerCustomer(customer?: Customer | null): boolean {
  return customerFleetMode(customer) === 'ledger';
}

/**
 * Join a fleet station label (e.g. "Gel - Bungoma", "Loruk - Ndalu") to the
 * customer that owns the station. Customer-station records win; operations
 * stations supply the customer link for legacy station names.
 */
export function resolveFleetLedgerTarget(
  stationName: string | undefined | null,
  context: FleetLedgerContext
): FleetLedgerTarget | null {
  const label = (stationName || '').trim();
  if (!label) return null;

  const stations = context.customerStations || [];
  const customers = context.customers || [];
  const opsStations = context.stations || [];

  const linkedStation = stations.find(s => stationNameMatches(s.name, label));
  if (linkedStation) {
    const customer = customers.find(c => c.id === linkedStation.customerId);
    if (customer) return { customer, station: linkedStation };
  }

  const opsStation =
    opsStations.find(s => stationNameMatches(s.name, label)) ||
    opsStations.find(s => stationNameMatches(s.tradingAs, label)) ||
    opsStations.find(s => stationNameMatches(s.stationId, label));
  if (opsStation?.customerId) {
    const customer = customers.find(c => c.id === opsStation.customerId);
    if (customer) {
      return {
        customer,
        station: stations.find(s => s.customerId === customer.id && stationNameMatches(s.name, label)),
        opsStation
      };
    }
  }

  // Last resort: the station label is the customer's own name (Gel-Bungoma).
  const namedCustomer = customers.find(
    c => stationNameMatches(c.name, label) || customerMatchesSeed(c.name, label)
  );
  if (namedCustomer) return { customer: namedCustomer };

  return null;
}

function extractId(result: unknown): string | undefined {
  const value = result as any;
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value.id === 'string' && value.id) return value.id;
  if (typeof value.path === 'string') return value.path.split('/').filter(Boolean).pop();
  return undefined;
}

async function loadLedgerContext(): Promise<FleetLedgerContext> {
  try {
    const [customerSnap, stationSnap, opsSnap, adjustmentSnap] = await Promise.all([
      getDocs(collection(db, 'customers')),
      getDocs(collection(db, 'customer_stations')),
      getDocs(collection(db, 'stations')),
      getDocs(collection(db, 'adjustments'))
    ]);
    return {
      customers: customerSnap.docs.map(d => ({ id: d.id, ...d.data() } as Customer)),
      customerStations: stationSnap.docs.map(d => ({ id: d.id, ...d.data() } as CustomerStation)),
      stations: opsSnap.docs.map(d => ({ id: d.id, ...d.data() } as StationInfo)),
      adjustments: adjustmentSnap.docs.map(d => ({ id: d.id, ...d.data() } as Adjustment))
    };
  } catch (error) {
    console.warn('Fleet ledger: using local fallback for customer/station lookup', error);
    return {
      customers: getLocalCollection('customers') as Customer[],
      customerStations: getLocalCollection('customer_stations') as CustomerStation[],
      stations: getLocalCollection('stations') as StationInfo[],
      adjustments: getLocalCollection('adjustments') as Adjustment[]
    };
  }
}

async function postCreditMemo(
  expenseId: string,
  target: FleetLedgerTarget,
  data: Pick<FleetExpense, 'date' | 'amount' | 'carRegistration' | 'category' | 'notes'>,
  userEmail: string
): Promise<string | undefined> {
  const created = await createAdjustment(
    {
      customerId: target.customer.id,
      date: data.date,
      type: 'credit',
      amount: data.amount,
      description: fleetMemoDescription(data),
      createdBy: userEmail,
      sourceType: 'fleet',
      sourceId: expenseId
    },
    userEmail
  );
  return extractId(created);
}

/** Create a fleet expense and post its credit memo to the owning customer. */
export async function createFleetExpenseWithLedger(
  data: Omit<FleetExpense, 'id'>,
  userEmail: string,
  context?: FleetLedgerContext
) {
  const ctx = context || (await loadLedgerContext());
  const target = resolveFleetLedgerTarget(data.station, ctx);
  const mode = target ? customerFleetMode(target.customer) : undefined;

  const payload: Omit<FleetExpense, 'id'> = {
    ...data,
    category: fleetCategory(data),
    customerId: target?.customer.id,
    customerStationId: target?.station?.id,
    ledgerMode: mode
  };

  const created = await createFleetExpense(payload);
  const expenseId = extractId(created);
  if (!expenseId || !target || mode !== 'ledger') return created;

  try {
    const adjustmentId = await postCreditMemo(expenseId, target, data, userEmail);
    if (adjustmentId) await updateFleetExpense(expenseId, { adjustmentId });
  } catch (error) {
    console.warn('Fleet expense saved but customer credit memo could not be posted', error);
  }
  return created;
}

/** Update a fleet expense and keep its linked customer credit memo in sync. */
export async function updateFleetExpenseWithLedger(
  id: string,
  data: Partial<FleetExpense>,
  existing: FleetExpense,
  userEmail: string,
  context?: FleetLedgerContext
) {
  const ctx = context || (await loadLedgerContext());
  const merged = { ...existing, ...data, id };
  const target = resolveFleetLedgerTarget(merged.station, ctx);
  const mode = target ? customerFleetMode(target.customer) : undefined;

  const nextData: Partial<FleetExpense> = {
    ...data,
    category: fleetCategory(merged),
    customerId: target?.customer.id,
    customerStationId: target?.station?.id,
    ledgerMode: mode
  };

  if (existing.adjustmentId) {
    if (!target || mode !== 'ledger') {
      try {
        await deleteAdjustment(existing.adjustmentId);
      } catch (error) {
        console.warn('Could not remove old fleet credit memo', error);
      }
      nextData.adjustmentId = '';
    } else {
      try {
        await updateAdjustment(
          existing.adjustmentId,
          {
            customerId: target.customer.id,
            date: merged.date,
            type: 'credit',
            amount: merged.amount,
            description: fleetMemoDescription(merged),
            sourceType: 'fleet',
            sourceId: id
          },
          userEmail
        );
      } catch (error) {
        console.warn('Could not update linked fleet credit memo', error);
      }
    }
  } else if (target && mode === 'ledger') {
    try {
      const adjustmentId = await postCreditMemo(id, target, merged, userEmail);
      if (adjustmentId) nextData.adjustmentId = adjustmentId;
    } catch (error) {
      console.warn('Could not post fleet credit memo', error);
    }
  }

  return updateFleetExpense(id, nextData);
}

/** Delete a fleet expense together with any credit memo it generated. */
export async function deleteFleetExpenseWithLedger(expense: FleetExpense) {
  if (expense.adjustmentId) {
    try {
      await deleteAdjustment(expense.adjustmentId);
    } catch (error) {
      console.warn('Could not delete linked fleet credit memo', error);
    }
  }
  return deleteFleetExpense(expense.id);
}

/**
 * Post an already-saved expense to the customer ledger. Useful for expenses
 * recorded before automatic posting was enabled.
 */
export async function postFleetExpenseToLedger(
  expense: FleetExpense,
  userEmail: string,
  context?: FleetLedgerContext
) {
  if (expense.adjustmentId) return;
  await updateFleetExpenseWithLedger(expense.id, {}, expense, userEmail, context);
}

/** Manual memo wording: "From - name" for credits, "To - name" for debits. */
export function shortenManualMemo(description: string | undefined, type: 'credit' | 'debit', sourceType?: string): string {
  const reason = (description || '').trim();
  if (!reason) return type === 'credit' ? 'Credit Memo' : 'Debit Memo';
  if (sourceType === 'fleet') return reason;
  // Historical fleet memos carry a truck registration and a fuel word; leave
  // them intact instead of turning them into an "From - ..." line.
  if (/\b[a-z]{3}\s?\d{3}[a-z]\b/i.test(reason) || /fuel|diesel|fuelling|fleet/i.test(reason)) {
    return reason;
  }
  // Keep a memo that already names the direction, and strip common lead-ins
  // such as "Payment from John" down to the person/company name.
  const alreadyDirectional = /^(from|to)\s*[-:]/i.test(reason);
  if (alreadyDirectional) {
    return reason.replace(/^from/i, 'From').replace(/^to/i, 'To');
  }
  const name = reason
    .replace(/^(payment|money|amount|funds|received|paid|sent)\s+(from|to)\s+/i, '')
    .replace(/^(received|paid|sent)\s+/i, '')
    .replace(/^(from|to)\s+/i, '')
    .trim();
  return type === 'credit' ? `From - ${name || reason}` : `To - ${name || reason}`;
}
