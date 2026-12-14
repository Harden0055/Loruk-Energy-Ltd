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

/**
 * True only for actual fuelling. Loans, insurance, salaries, repairs and other
 * fleet expenses are billed to the customer as their own memo lines, but they
 * are not fuel: they carry no product, litres or rate and never count towards
 * truck fuel consumption. Older records saved before categories existed are
 * treated as fuel unless their notes name a non-fuel expense.
 */
export function isFleetFuelExpense(
  expense: Pick<FleetExpense, 'category' | 'notes'>
): boolean {
  if (expense.category) return expense.category === 'fuel';
  const notes = (expense.notes || '').toLowerCase();
  if (
    /\b(insurance|loan|salary|maintenance|repair|service)\b/.test(notes) &&
    !/\b(fuel|fuelling|fueling|diesel|ago|pms)\b/.test(notes)
  ) {
    return false;
  }
  return true;
}

/**
 * Non-fuel spend that a station pays on Loruk's behalf and is credited back to
 * that station. KDY 340A belongs to Bendera but is used by Loruk for logistics,
 * so Bendera pays its insurance and loan; those amounts are credited to Bendera.
 * All other non-fuel spend (repairs, salaries, other trucks' insurance/loans,
 * etc.) is an internal fleet cost and never credits a customer.
 */
const STATION_PAID_LOAN_INSURANCE: Record<string, string> = {
  KDY340A: 'Bendera'
};

/**
 * Customer statements credit fleet fuelling from November 2026 onward. Earlier
 * months remain fleet records only, so opening an old statement cannot rewrite
 * historical balances.
 */
export const FLEET_CREDIT_START = new Date(2026, 10, 1).getTime();

export function isFleetCreditDate(date?: number): boolean {
  return (date || 0) >= FLEET_CREDIT_START;
}

/** Whether an expense should appear as a credit memo on the customer's ledger. */
export function fleetExpenseCreditsCustomer(
  expense: Pick<FleetExpense, 'category' | 'carRegistration' | 'notes' | 'date'>,
  customer?: Pick<Customer, 'name'> | null
): boolean {
  if (!isFleetCreditDate(expense.date)) return false;
  if (isFleetFuelExpense(expense)) return true;
  if (!customer) return false;
  const category = fleetCategory(expense);
  const loanOrInsurance =
    category === 'loan' ||
    category === 'insurance' ||
    (category === 'other' && /\b(loan|insurance)\b/i.test(expense.notes || ''));
  if (!loanOrInsurance) return false;
  const registration = (expense.carRegistration || '').replace(/\s+/g, '').toUpperCase();
  const owner = STATION_PAID_LOAN_INSURANCE[registration];
  if (!owner) return false;
  // The customer may be stored as "Bendera filling station", "BSS" or similar.
  return stationNameMatches(customer.name, owner) || customerMatchesSeed(customer.name || '', owner);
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
  if (!fleetExpenseCreditsCustomer(payload, target.customer)) return created;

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

  const creditable =
    !!target && mode === 'ledger' && fleetExpenseCreditsCustomer(merged, target.customer);

  if (existing.adjustmentId) {
    if (!creditable || !target) {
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
  } else if (creditable && target) {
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

async function loadAllFleetExpenses(): Promise<FleetExpense[]> {
  try {
    const snapshot = await getDocs(collection(db, 'fleetExpenses'));
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as FleetExpense));
  } catch (error) {
    console.warn('Fleet ledger: using local fallback for fleet expenses', error);
    return getLocalCollection('fleetExpenses') as FleetExpense[];
  }
}

async function loadAllAdjustments(): Promise<Adjustment[]> {
  try {
    const snapshot = await getDocs(collection(db, 'adjustments'));
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Adjustment));
  } catch (error) {
    console.warn('Fleet ledger: using local fallback for adjustments', error);
    return getLocalCollection('adjustments') as Adjustment[];
  }
}

export interface FleetBackfillScope {
  /** Only rebuild memos for this customer. */
  customerId?: string;
  /** Inclusive start (epoch ms) of the statement period. */
  from?: number;
  /** Inclusive end (epoch ms) of the statement period. */
  to?: number;
}

export interface FleetBackfillResult {
  scanned: number;
  posted: number;
  adopted: number;
  alreadyPosted: number;
  skippedDeliveries: number;
  unresolved: number;
  failed: number;
  /** Old hand-entered truck memos replaced by memos built from fleet fuelling. */
  removed: number;
  /** Internal expenses checked but not credited (company costs). */
  skippedInternal: number;
}

function sameCalendarDay(a?: number, b?: number): boolean {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

/**
 * A manual credit memo already represents this fleet expense when it belongs
 * to the same customer, has the same amount and date, and names the truck.
 * Those memos are adopted instead of creating a duplicate credit.
 */
function findMatchingManualMemo(
  expense: FleetExpense,
  customerId: string,
  adjustments: Adjustment[],
  usedIds: Set<string>
): Adjustment | undefined {
  const truck = (expense.carRegistration || '').replace(/\s+/g, '').toLowerCase();
  if (!truck) return undefined;
  return adjustments.find(a => {
    if (!a.id || usedIds.has(a.id)) return false;
    if (a.sourceType === 'fleet') return false;
    if (a.customerId !== customerId || a.type !== 'credit') return false;
    if (Math.abs((a.amount || 0) - expense.amount) >= 0.01) return false;
    if (!sameCalendarDay(a.date, expense.date)) return false;
    const description = (a.description || '').replace(/\s+/g, '').toLowerCase();
    return description.includes(truck);
  });
}

/**
 * Convert every saved fleet expense that is not yet linked to a credit memo
 * into a customer credit memo, using the truck registration and expense
 * category as the description. Existing linked memos are left untouched, and
 * matching manual memos are adopted so the same spend is never credited twice.
 */
export async function backfillFleetCreditMemos(
  userEmail: string,
  context?: FleetLedgerContext,
  expenses?: FleetExpense[],
  scope?: FleetBackfillScope
): Promise<FleetBackfillResult> {
  const ctx = context || (await loadLedgerContext());
  const adjustments = ctx.adjustments || (await loadAllAdjustments());
  const allFleetExpenses = expenses || (await loadAllFleetExpenses());
  const inScope = (date?: number) => {
    if (scope?.from != null && (date || 0) < scope.from) return false;
    if (scope?.to != null && (date || 0) > scope.to) return false;
    return true;
  };
  const fleetExpenses = allFleetExpenses.filter(expense => {
    // A customer-scoped sync reconciles that customer's whole history, not just
    // the visible statement period. Otherwise a pre-November credit memo stays
    // on the ledger (and keeps moving the balance) simply because the user is
    // looking at a later month.
    if (scope?.customerId) {
      const target = resolveFleetLedgerTarget(expense.station, ctx);
      return target?.customer.id === scope.customerId;
    }
    return inScope(expense.date);
  });
  const linkedBySource = new Set(
    adjustments
      .filter(a => a.sourceType === 'fleet' && a.sourceId)
      .map(a => a.sourceId as string)
  );
  const usedManualMemoIds = new Set<string>();

  const result: FleetBackfillResult = {
    scanned: fleetExpenses.length,
    posted: 0,
    adopted: 0,
    alreadyPosted: 0,
    skippedDeliveries: 0,
    unresolved: 0,
    failed: 0,
    removed: 0,
    skippedInternal: 0
  };

  // Hand-entered "KDY 340A - fuelling" memos predate automatic posting. When a
  // fleet expense now exists for the same customer, truck and calendar month,
  // the manual memo is a stale duplicate: remove it so the fresh memo built
  // from fleet fuelling (with product, litres and rate) takes its place.
  const monthKey = (value?: number): string => {
    if (!value) return '';
    const d = new Date(value);
    return `${d.getFullYear()}-${d.getMonth()}`;
  };
  const normalizeTruck = (value?: string) => (value || '').replace(/\s+/g, '').toUpperCase();
  const referencedAdjustments = new Set(
    allFleetExpenses.map(expense => expense.adjustmentId).filter((id): id is string => !!id)
  );
  const removedMemoIds = new Set<string>();
  const manualTruckMemo = (adjustment: Adjustment) => {
    if (!adjustment.id || adjustment.type !== 'credit') return false;
    if (referencedAdjustments.has(adjustment.id)) return false;
    // A memo that still points at a live fleet expense is already correct.
    const linkedToExpense =
      !!adjustment.sourceId && allFleetExpenses.some(expense => expense.id === adjustment.sourceId);
    if (linkedToExpense) return false;
    const description = adjustment.description || '';
    if (!/\b[A-Z]{3}\s?\d{3}[A-Z]?\b/i.test(description)) return false;
    return /fuel|fuelling|fueling|diesel|ago/i.test(description);
  };

  // Credit memos that earlier builds generated for pre-November fuelling must
  // not survive even when their expense link was lost, otherwise they keep
  // moving the balance. November 2026 is the first credited month.
  for (const memo of adjustments) {
    if (!memo.id || memo.sourceType !== 'fleet') continue;
    if (scope?.customerId && memo.customerId !== scope.customerId) continue;
    if (isFleetCreditDate(memo.date)) continue;
    try {
      await deleteAdjustment(memo.id);
      removedMemoIds.add(memo.id);
      result.removed += 1;
    } catch (error) {
      console.warn('Could not remove pre-November fleet credit memo', memo.id, error);
    }
  }

  for (const memo of adjustments.filter(manualTruckMemo)) {
    if (!memo.id || removedMemoIds.has(memo.id)) continue;
    if (scope?.customerId && memo.customerId !== scope.customerId) continue;
    // A customer-scoped sync checks every month for that customer, so stale
    // truck memos outside the visible period are replaced too.
    if (!scope?.customerId && !inScope(memo.date)) continue;
    // Only November 2026 onward participates in fleet crediting.
    if (!isFleetCreditDate(memo.date)) continue;
    const truckMatch = (memo.description || '').match(/\b([A-Z]{3}\s?\d{3}[A-Z]?)\b/i);
    const truck = normalizeTruck(truckMatch?.[1]);
    const memoMonth = monthKey(memo.date);
    const hasFleetSource = fleetExpenses.some(expense => {
      if (!expense.id) return false;
      if (!isFleetFuelExpense(expense)) return false;
      if (monthKey(expense.date) !== memoMonth) return false;
      if (truck && normalizeTruck(expense.carRegistration) !== truck) return false;
      const target = resolveFleetLedgerTarget(expense.station, ctx);
      if (!target || target.customer.id !== memo.customerId) return false;
      // Stale in either settlement mode: ledger customers get a memo rebuilt
      // from fuelling, merged customers keep fuelling out of debits & credits.
      return true;
    });
    if (!hasFleetSource) continue;
    try {
      await deleteAdjustment(memo.id);
      removedMemoIds.add(memo.id);
      result.removed += 1;
    } catch (error) {
      console.warn('Could not remove stale manual fleet memo', memo.id, error);
    }
  }

  const liveAdjustments = adjustments.filter(a => !a.id || !removedMemoIds.has(a.id));

  for (const expense of fleetExpenses) {
    if (!expense.id) continue;
    const target = resolveFleetLedgerTarget(expense.station, ctx);
    if (!target) {
      result.unresolved += 1;
      continue;
    }

    const mode = customerFleetMode(target.customer);
    const linkedAdjustmentId =
      (expense.adjustmentId && liveAdjustments.some(a => a.id === expense.adjustmentId)
        ? expense.adjustmentId
        : undefined) ||
      liveAdjustments.find(a => a.sourceType === 'fleet' && a.sourceId === expense.id)?.id;
    const basePatch: Partial<FleetExpense> = {
      customerId: target.customer.id,
      customerStationId: target.station?.id,
      ledgerMode: mode
    };

    if (mode === 'deliveries') {
      result.skippedDeliveries += 1;
      // Merged mode keeps fleet fuelling out of the ledger. Remove any memo
      // left over from when this customer settled fuelling in debits & credits.
      if (linkedAdjustmentId) {
        try {
          await deleteAdjustment(linkedAdjustmentId);
          removedMemoIds.add(linkedAdjustmentId);
          result.removed += 1;
        } catch (error) {
          console.warn('Could not remove fleet memo for merged customer', linkedAdjustmentId, error);
        }
      }
      if (expense.adjustmentId || expense.customerId !== target.customer.id || expense.ledgerMode !== 'deliveries') {
        try {
          await updateFleetExpense(expense.id, { ...basePatch, adjustmentId: '' });
        } catch (error) {
          console.warn('Could not update fleet expense ledger mode', expense.id, error);
        }
      }
      continue;
    }

    // Repairs, salaries, loans/insurance of other trucks and anything else that
    // is not fuelling stay internal: no customer credit, and remove any credit
    // that an earlier sync posted for them. The exception is KDY 340A's loan
    // and insurance, which Bendera pays on Loruk's behalf.
    if (!fleetExpenseCreditsCustomer(expense, target.customer)) {
      result.skippedInternal += 1;
      if (linkedAdjustmentId) {
        try {
          await deleteAdjustment(linkedAdjustmentId);
          removedMemoIds.add(linkedAdjustmentId);
          result.removed += 1;
        } catch (error) {
          console.warn('Could not remove internal fleet credit memo', linkedAdjustmentId, error);
        }
      }
      if (expense.adjustmentId) {
        try {
          await updateFleetExpense(expense.id, { ...basePatch, adjustmentId: '' });
        } catch (error) {
          console.warn('Could not clear internal fleet memo link', expense.id, error);
        }
      }
      continue;
    }

    if (linkedAdjustmentId || linkedBySource.has(expense.id)) {
      result.alreadyPosted += 1;
      if (!expense.adjustmentId && linkedAdjustmentId) {
        try {
          await updateFleetExpense(expense.id, { ...basePatch, adjustmentId: linkedAdjustmentId });
        } catch (error) {
          console.warn('Could not link existing fleet credit memo', expense.id, error);
        }
      }
      continue;
    }

    const manualMatch = findMatchingManualMemo(
      expense,
      target.customer.id,
      liveAdjustments,
      usedManualMemoIds
    );
    if (manualMatch?.id) {
      try {
        await updateAdjustment(
          manualMatch.id,
          {
            sourceType: 'fleet',
            sourceId: expense.id,
            description: shortenManualMemo(manualMatch.description, 'credit')
          },
          userEmail
        );
        usedManualMemoIds.add(manualMatch.id);
        await updateFleetExpense(expense.id, { ...basePatch, adjustmentId: manualMatch.id });
        result.adopted += 1;
      } catch (error) {
        console.warn('Could not adopt matching fleet credit memo', expense.id, error);
        result.failed += 1;
      }
      continue;
    }

    try {
      const adjustmentId = await postCreditMemo(expense.id, target, expense, userEmail);
      await updateFleetExpense(expense.id, {
        ...basePatch,
        adjustmentId: adjustmentId || ''
      });
      result.posted += 1;
    } catch (error) {
      console.warn('Could not post fleet credit memo for expense', expense.id, error);
      result.failed += 1;
    }
  }

  return result;
}

/** Manual memo wording: "From - name" for credits, "To - name" for debits. */
export function shortenManualMemo(description: string | undefined, type: 'credit' | 'debit', sourceType?: string): string {
  const reason = (description || '').trim();
  if (!reason) return type === 'credit' ? 'Credit Memo' : 'Debit Memo';
  if (sourceType === 'fleet') return reason;
  if (/^(credit|debit)\s+memo$/i.test(reason)) {
    return type === 'credit' ? 'Credit Memo' : 'Debit Memo';
  }

  // Historical manual memos for fleet spending carry a truck registration.
  // Normalise them to the same "TRUCK - reason" wording as automatic memos.
  const truckMatch = reason.match(/\b([A-Z]{3}\s?\d{3}[A-Z])\b/i);
  if (truckMatch) {
    const truck = truckMatch[1].toUpperCase().replace(/\s+/g, ' ');
    const lower = reason.toLowerCase();
    const labels: string[] = [];
    if (/\bloan\b/.test(lower)) labels.push('loan');
    if (/\binsurance\b/.test(lower)) labels.push('insurance');
    if (/fuel|diesel|fuelling|fueling/.test(lower)) labels.push('fuelling');
    if (/maintenance|repair|service/.test(lower)) labels.push('maintenance');
    if (/\bsalary\b/.test(lower)) labels.push('driver salary');
    const unique = Array.from(new Set(labels));
    if (unique.length > 0) return `${truck} - ${unique.join(', ')}`;
    const remainder = reason.replace(truckMatch[0], '').replace(/^[\s-]+/, '').trim();
    return remainder ? `${truck} - ${remainder}` : truck;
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
