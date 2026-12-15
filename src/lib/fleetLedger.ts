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
 * Fuelling logged from this point onward is auto-credited to the customer with
 * full truck / litres / rate detail. Everything logged earlier is history: its
 * credit memos are restored once and then frozen, so later syncs never rewrite
 * or delete them.
 */
export const FLEET_AUTO_CREDIT_START = new Date(2026, 11, 15).getTime();

/**
 * Whether this is a newly logged entry (auto-credit applies) rather than
 * history. Legacy records were saved before the createdAt stamp existed, so a
 * missing stamp means history.
 */
export function isNewFleetEntry(expense: Pick<FleetExpense, 'createdAt'>): boolean {
  const loggedAt = Number(expense.createdAt) || 0;
  return loggedAt >= FLEET_AUTO_CREDIT_START;
}

/**
 * Every fleet fuelling entry is credited to the customer that owns the station.
 * The whole fuelling history counts, so the closing balance always reflects the
 * litres recorded on the Fleet Fuelling page.
 */
export function fleetExpenseCreditsCustomer(
  expense: Pick<FleetExpense, 'category' | 'carRegistration' | 'notes' | 'date'>,
  customer?: Pick<Customer, 'name'> | null
): boolean {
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

/**
 * The memo description requested for fleet rows, e.g. "KDY 340A - fuelling".
 *
 * Historical memos keep the plain wording so the ledger reads exactly as it did
 * before auto-crediting. New entries append the litres and rate so the operator
 * can see what the truck consumed.
 */
export function fleetMemoDescription(
  expense: Pick<FleetExpense, 'carRegistration' | 'category' | 'notes' | 'litres' | 'rate'>,
  historical = false
): string {
  const truck = (expense.carRegistration || '').trim() || 'Truck';
  const hasCustomOther = (expense.category || 'fuel') === 'other' && (expense.notes || '').trim();
  const reason = hasCustomOther ? (expense.notes || '').trim() : fleetMemoLabel(expense.category);
  if (historical) return `${truck} - ${reason}`;
  const litres = Number(expense.litres);
  const rate = Number(expense.rate);
  const volume =
    Number.isFinite(litres) && litres > 0
      ? ` · ${litres.toLocaleString('en-US', { maximumFractionDigits: 2 })} L${
          Number.isFinite(rate) && rate > 0
            ? ` @ KES ${rate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/L`
            : ''
        }`
      : '';
  return `${truck} - ${reason}${volume}`;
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
  data: Pick<FleetExpense, 'date' | 'amount' | 'carRegistration' | 'category' | 'notes' | 'litres' | 'rate'>,
  userEmail: string,
  historical = false
): Promise<string | undefined> {
  const created = await createAdjustment(
    {
      customerId: target.customer.id,
      date: data.date,
      type: 'credit',
      amount: data.amount,
      description: fleetMemoDescription(data, historical),
      createdBy: userEmail,
      sourceType: 'fleet',
      sourceId: expenseId,
      historical: historical || undefined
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
    // Stamp the entry time. Fuelling logged from now on is auto-credited with
    // full detail; the stamp is what separates it from frozen history.
    createdAt: data.createdAt ?? Date.now(),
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
  // A legacy entry's credit memo is frozen history: editing the fuelling record
  // must not rewrite or remove the memo the ledger was built from.
  const historical = !isNewFleetEntry(existing);

  if (existing.adjustmentId) {
    if (historical) {
      // Leave the restored memo untouched.
    } else if (!creditable || !target) {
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
      const adjustmentId = await postCreditMemo(id, target, merged, userEmail, historical);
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
  /** Historic fuelling memos restored from the fleet fuelling log. */
  restored: number;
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
 * An existing credit memo already represents this fleet expense when it
 * belongs to the same customer, has the same amount and date, and either names
 * the truck or was itself generated from fleet fuelling. Those memos are
 * adopted (linked) instead of creating a second credit, so restoring history
 * can never double-credit the same spend.
 */
function findMatchingMemo(
  expense: FleetExpense,
  customerId: string,
  adjustments: Adjustment[],
  usedIds: Set<string>,
  liveExpenseIds: Set<string>
): Adjustment | undefined {
  const truck = (expense.carRegistration || '').replace(/\s+/g, '').toLowerCase();
  return adjustments.find(a => {
    if (!a.id || usedIds.has(a.id)) return false;
    if (a.customerId !== customerId || a.type !== 'credit') return false;
    // A memo that points at a different live fleet expense is that entry's
    // credit, not this one's.
    if (a.sourceId && a.sourceId !== expense.id && liveExpenseIds.has(a.sourceId)) return false;
    if (Math.abs((a.amount || 0) - expense.amount) >= 0.01) return false;
    if (!sameCalendarDay(a.date, expense.date)) return false;
    // A fleet memo that lost its link (or was posted by an older build) is
    // adopted even when its wording has no registration in it.
    if (a.sourceType === 'fleet') return true;
    const description = (a.description || '').replace(/\s+/g, '').toLowerCase();
    return !!truck && description.includes(truck);
  });
}

/**
 * Ensure every creditable fleet expense has exactly one credit memo.
 *
 * This pass is deliberately non-destructive: it never deletes or rewrites an
 * existing adjustment. History is restored once (plain "KDY 340A - fuelling"
 * wording) and then frozen, so later syncs cannot move a closing balance that
 * has already been agreed. Only fuelling logged from the auto-credit cutover
 * onward is posted with truck / litres / rate detail.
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
  const liveExpenseIds = new Set(
    allFleetExpenses.map(expense => expense.id).filter((id): id is string => !!id)
  );
  const usedMemoIds = new Set<string>();

  const result: FleetBackfillResult = {
    scanned: fleetExpenses.length,
    posted: 0,
    adopted: 0,
    alreadyPosted: 0,
    skippedDeliveries: 0,
    unresolved: 0,
    failed: 0,
    removed: 0,
    skippedInternal: 0,
    restored: 0
  };

  // Existing adjustments are never removed: they are the historic ledger. A
  // memo that already covers an expense is left exactly as it was.
  const liveAdjustments = adjustments;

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
      // Merged mode keeps fleet fuelling out of the ledger. History is frozen,
      // so no memo is deleted here; only the mode flags are refreshed.
      if (
        expense.customerId !== target.customer.id ||
        expense.ledgerMode !== 'deliveries'
      ) {
        try {
          await updateFleetExpense(expense.id, basePatch);
        } catch (error) {
          console.warn('Could not update fleet expense ledger mode', expense.id, error);
        }
      }
      continue;
    }

    // Repairs, salaries, loans/insurance of other trucks and anything else that
    // is not creditable stay internal: no customer credit. An existing memo is
    // never deleted, so restoring history cannot change an agreed balance.
    if (!fleetExpenseCreditsCustomer(expense, target.customer)) {
      result.skippedInternal += 1;
      if (expense.customerId !== target.customer.id) {
        try {
          await updateFleetExpense(expense.id, basePatch);
        } catch (error) {
          console.warn('Could not update fleet expense customer', expense.id, error);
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

    const manualMatch = findMatchingMemo(
      expense,
      target.customer.id,
      liveAdjustments,
      usedMemoIds,
      liveExpenseIds
    );
    if (manualMatch?.id) {
      try {
        // Link only: the original memo keeps its date, amount and wording, so
        // the historic ledger is preserved rather than regenerated.
        await updateAdjustment(
          manualMatch.id,
          { sourceType: 'fleet', sourceId: expense.id },
          userEmail
        );
        usedMemoIds.add(manualMatch.id);
        await updateFleetExpense(expense.id, { ...basePatch, adjustmentId: manualMatch.id });
        result.adopted += 1;
      } catch (error) {
        console.warn('Could not adopt matching fleet credit memo', expense.id, error);
        result.failed += 1;
      }
      continue;
    }

    try {
      // Legacy entries get the plain historic wording; only entries logged from
      // the cutover onward carry litres and rate. A legacy entry that was never
      // credited before stays out of the ledger, so ticking the fleet box only
      // affects fuelling entered from now on.
      const historical = !isNewFleetEntry(expense);
      const previouslyCredited = expense.ledgerMode === 'ledger' || !!expense.adjustmentId;
      if (historical && !previouslyCredited) {
        result.restored += 1;
        continue;
      }
      // History is restored for fuelling only. Non-fuel credits (KDY 340A's
      // loan and insurance) were never deleted by the fleet sync, so recreating
      // them here would credit the same amount twice.
      if (historical && !isFleetFuelExpense(expense)) {
        result.skippedInternal += 1;
        continue;
      }
      const adjustmentId = await postCreditMemo(
        expense.id,
        target,
        expense,
        userEmail,
        historical
      );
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
