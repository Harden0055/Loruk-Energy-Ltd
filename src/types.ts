export interface ProductDef {
  sortOrder?: number;
  category?: string;
  id: string;
  name: string;
  namespace?: 'fleet';
  system?: 'main';
  createdAt?: number;
  createdBy?: string;
}

export interface Customer {
  id: string;
  customerId: string;
  name: string;
  creditLimit: number;
  balance: number;
  totalPurchases: number;
  status: 'active' | 'credit_risk';
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
  actionType: 'create' | 'update' | 'delete';
  openingBalance?: number;
  openingBalanceType?: 'arrears' | 'advance';
  /** Profit margin in KES per litre; applied retroactively to all of this customer's deliveries (litres × margin). */
  profitMargin?: number;
  /**
   * How fleet fuelling at this customer's station is handled:
   * - 'ledger' (default): post an automatic credit memo to this customer's ledger.
   * - 'deliveries': keep it out of the ledger and combine it with deliveries
   *   in the fleet report (used for Gel-Kapenguria and Gel-Bungoma).
   */
  fleetFuellingMode?: 'ledger' | 'deliveries';
}

export interface Delivery {
  id: string;
  customerId: string;
  /** Optional filling station of the customer this delivery was made to. */
  stationId?: string;
  stationName?: string;
  /** Optional truck that made this delivery (links the truck lifecycle). */
  truckRegistration?: string;
  date: number;
  productId?: string;
  productType: string;
  litres: number;
  totalAmount: number;
  superLitres?: number;
  dieselLitres?: number;
  superAmount?: number;
  dieselAmount?: number;
  /** Optional per-station breakdown when one delivery covers several stations of the same customer. */
  stationEntries?: Array<{
    stationId: string;
    stationName: string;
    productType: string;
    litres: number;
    rate?: number;
    amount: number;
    superLitres?: number;
    dieselLitres?: number;
    superAmount?: number;
    dieselAmount?: number;
  }>;
  createdBy: string;
  createdAt?: number;
  updatedBy: string;
  actionType: 'create' | 'update' | 'delete';
}

/**
 * A filling station belonging to a customer. Each station carries its own
 * profit margin (KES per litre) used to compute profit on that station's deliveries.
 */
export interface CustomerStation {
  id: string;
  customerId: string;
  name: string;
  location?: string;
  profitMargin: number;
  profitable: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface Payment {
  id: string;
  customerId: string;
  date: number;
  amount: number;
  createdBy: string;
  createdAt?: number;
  updatedBy: string;
  actionType: 'create' | 'update' | 'delete';
  receiptImage?: string;
  receiptText?: string;
  /** Sequential receipt reference shown on statements, e.g. PAY-0001. */
  referenceNumber?: string;
  /** Optional bank/M-Pesa/cash account the payment was received into. */
  paymentAccountId?: string;
  /** Oldest-first invoice settlement produced by this payment. */
  allocations?: PaymentAllocation[];
}

export interface PaymentAllocation {
  invoiceId: string;
  invoiceNumber: number;
  amount: number;
}

/** A main-app invoice generated automatically from a customer delivery. */
export interface CustomerInvoice {
  id?: string;
  invoiceNumber: number;
  deliveryId: string;
  deliveryNoteNumber: string;
  customerId: string;
  customerName: string;
  stationId?: string;
  stationName?: string;
  invoiceDate: number;
  productType: string;
  litres: number;
  rate: number;
  amount: number;
  paidAmount: number;
  balance: number;
  status: 'PAID' | 'PARTIAL' | 'UNPAID';
  paymentAccountId?: string;
  notes?: string;
  createdAt: number;
  updatedAt?: number;
}

/** Delivery note issued alongside an invoice for a delivery. */
export interface DeliveryNote {
  id?: string;
  noteNumber: number;
  noteNumberLabel: string;
  deliveryId: string;
  invoiceNumber: number;
  customerId: string;
  customerName: string;
  stationId?: string;
  stationName?: string;
  deliveryDate: number;
  productType: string;
  litres: number;
  rate: number;
  amount: number;
  createdAt: number;
  updatedAt?: number;
}

/** Bank / M-Pesa / cash account shown on invoices and selectable on payments. */
export interface PaymentAccount {
  id?: string;
  label: string;
  accountName: string;
  bankName?: string;
  branch?: string;
  accountNumber?: string;
  swiftCode?: string;
  currency?: string;
  mpesaNumber?: string;
  isDefault?: boolean;
  createdAt: number;
  updatedAt?: number;
}

export interface Adjustment {
  id: string;
  customerId: string;
  date: number;
  type: 'credit' | 'debit';
  amount: number;
  description: string;
  createdBy: string;
  createdAt?: number;
  updatedBy: string;
  actionType: 'create' | 'update' | 'delete';
  /** Set for memos generated automatically from a fleet expense. */
  sourceType?: 'fleet' | 'manual';
  /** Fleet expense id that generated this memo (when sourceType is 'fleet'). */
  sourceId?: string;
  /**
   * True for a credit memo that restores pre-existing fleet history. Historical
   * memos are frozen: they are never rebuilt from fleet fuelling, never deleted
   * and never enriched with litres/rate on the statement.
   */
  historical?: boolean;
}

export interface PumpReading {
  fuelType: string;
  salesStart: number;
  salesStop: number;
  salesAmount: number;
  litresStart: number;
  litresStop: number;
  litresVolume: number;
}

export interface StationExpense {
  description: string;
  amount: number;
}

export interface StationReport {
  id: string;
  station: string;
  date: number;
  attendantName?: string;
  
  pumpReadings: PumpReading[];
  
  otherSalesDetails: string;
  otherSalesAmount: number;
  
  totalSales: number;

  mpesaAmount: number;
  expenses: StationExpense[];
  totalExpenses: number;

  cashAtHand: number;
  depositedAmount: number;
  
  fuelBalanceDiesel: number;
  fuelBalanceSuper: number;

  createdBy: string;
}

export type FleetProduct = 'Diesel' | 'Premium' | 'Engine Oil' | 'Brake Fluid' | 'Greasing';

/** Why the logistics company spent money on a truck. */
export type FleetExpenseCategory =
  | 'fuel'
  | 'insurance'
  | 'loan'
  | 'maintenance'
  | 'driver-salary'
  | 'other';

export interface FleetExpense {
  id: string;
  carRegistration: string;
  amount: number;
  date: number;
  createdBy: string;
  litres?: number;
  rate?: number;
  station: string;
  product?: FleetProduct | string;
  receiptImage?: string;
  receiptText?: string;
  /** Expense category. Older records with no category are fuel. */
  category?: FleetExpenseCategory;
  notes?: string;
  /** Customer credited for fleet fuelling at their station (when ledger mode is on). */
  customerId?: string;
  customerStationId?: string;
  /** Auto-generated credit memo for this expense. */
  adjustmentId?: string;
  /** Whether this expense was posted to the customer ledger or kept in the fleet report only. */
  ledgerMode?: 'ledger' | 'deliveries';
  driverName?: string;
  /**
   * When the entry was logged. Fuelling logged from the auto-credit cutover
   * onward is credited with full truck/litres/rate detail. Legacy entries have
   * no stamp and their credit memos are treated as frozen history.
   */
  createdAt?: number;
}

export interface UserProfile {
  id: string;
  email: string;
  role: 'admin' | 'cashier';
}

export type Station = 'Ndalu' | 'Junction';

export interface FuelRate {
  id?: string;
  date: number;
  station: Station;
  product: string;
  rate: number;
  stationId?: string;
  createdAt?: number;
  updatedAt: number;
}

export interface DailyPumpReading {
  id?: string;
  date: number;
  station: Station;
  product: string;
  litresStart: number;
  litresStop: number;
  ratePerLitre: number;
  manualRevenue: number;
  litresSold: number;
  calculatedRevenue: number;
  difference: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface LPGSale {
  id?: string;
  date: number;
  station: Station;
  cylindersSold: number;
  sold6kg?: number;
  sold13kg?: number;
  totalSalesAmount: number;
  completeGasSold?: number;
  emptyCylindersSold6kg?: number;
  emptyCylindersSold13kg?: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface LPGPurchase {
  id?: string;
  date: number;
  station: Station;
  cylindersBought: number;
  bought6kg?: number;
  bought13kg?: number;
  purchaseCost: number;
  emptyCylindersBought6kg?: number;
  emptyCylindersBought13kg?: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface BurnerPurchase {
  id?: string;
  date: number;
  station: Station;
  quantity: number;
  purchaseCost: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface BurnerSale {
  id?: string;
  date: number;
  station: Station;
  quantity: number;
  salesAmount: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface GrillPurchase {
  id?: string;
  date: number;
  station: Station;
  quantity: number;
  purchaseCost: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface GrillSale {
  id?: string;
  date: number;
  station: Station;
  quantity: number;
  salesAmount: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface DailyExpense {
  id?: string;
  date: number;
  station: Station;
  category: string;
  description: string;
  amount: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface ExpenseCategory {
  id?: string;
  name: string;
  stationId?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface CashPosition {
  id?: string;
  date: number;
  station: Station;
  mpesaBalance: number;
  cashAtHand: number;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface DailyInvoice {
  id?: string;
  invoiceNumber: string;
  customerName: string;
  customerCategory?: 'Credit Account' | 'Cash Customer' | 'Contractor';
  station: Station;
  invoiceDate: number;
  invoiceAmount: number;
  paidAmount: number;
  balance: number;
  status: 'PAID' | 'PARTIAL' | 'UNPAID';
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface StationCustomer {
  id?: string;
  name: string;
  station: Station;
  category: 'Credit Account' | 'Cash Customer' | 'Contractor';
  balance: number;
  totalPurchases: number;
  status: 'active' | 'credit_risk';
  openingBalance?: number;
  createdAt: number;
  updatedAt?: number;
}

export interface StationInfo {
  id?: string;
  name: string;
  code: string;
  location: string;
  status: 'active' | 'inactive';
  stationId?: string;
  tradingAs?: string;
  poBox?: string;
  margin?: number;  // Profit margin in KES per litre for this station
  profitable?: boolean;  // When false the station is excluded from profit totals
  customerId?: string;  // Associated customer ID
  createdAt: number;
  updatedAt?: number;
}

export interface LPGInventory {
  id?: string;
  station: Station;
  cylinderSize: string;
  stockLevel: number;
  lastUpdated: number;
  stationId?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface BurnerInventory {
  id?: string;
  station: Station;
  quantity: number;
  lastUpdated: number;
  stationId?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface InvoicePayment {
  id?: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId?: string;
  customerName: string;
  customerCategory?: 'Credit Account' | 'Cash Customer' | 'Contractor';
  station: Station;
  amountPaid: number;
  paymentDate: number;
  paymentMethod: string;
  stationId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface DailyReportRecord {
  id?: string;
  date: number;
  location: string;
  bankable: number;
  data?: any;
  station?: Station;
  totalSales?: number;
  totalExpenses?: number;
  bankableCash?: number;
  variance?: number;
  stationId?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface OpeningStock {
  id?: string;
  station: Station;
  super: number;
  diesel: number;
  lpg6kg: number;
  lpg13kg: number;
  emptyCylinders6kg: number;
  emptyCylinders13kg: number;
  burner: number;
  grill: number;
  updatedAt: number;
}

export interface Truck {
  id?: string;
  registration: string;
  status: 'active' | 'inactive';
  createdAt: number;
  updatedAt?: number;
  driverName?: string;
  driverPhone?: string;
  driverLicence?: string;
  /** Shared procurement transporter registry record. */
  transporterId?: string;
  /** Shared procurement driver registry record. */
  driverId?: string;
  /** Matching procurement truck record used by loading records. */
  procTruckId?: string;
  insuranceExpiry?: number;
  nextServiceDate?: number;
  odometer?: number;
  capacityLitres?: number;
  notes?: string;
}

// ---------------- PROCUREMENT MODULE ----------------

export type ProcurementStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Approved'
  | 'Submitted'
  | 'Partially Received'
  | 'Completed'
  | 'Partially Paid'
  | 'Paid'
  | 'Cancelled'
  | 'Loading'
  | 'Dispatched'
  | 'Delivered'
  | 'Cleared'
  | 'Active'
  | 'Inactive'
  | 'Maintenance';

export interface ProcHistoryEntry {
  at: number;
  by: string;
  action: string;
  note?: string;
}

export interface ProcSettings {
  id?: string;
  companyName: string;
  currency: string;
  poPrefix: string;
  receiptPrefix: string;
  invoicePrefix: string;
  loadingPrefix: string;
  paymentPrefix: string;
  reconPrefix: string;
  approvalThreshold: number;
  defaultTaxRate: number;
  defaultPaymentTerms: number;
  bankAccounts: string[];
  units: string[];
  brandAccent: string;
  logoUrl?: string;
  footerNote?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface ProcVendor {
  id?: string;
  code: string;
  name: string;
  category: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  kraPin?: string;
  paymentTerms: number;
  creditLimit: number;
  openingBalance: number;
  status: 'Active' | 'Inactive';
  notes?: string;
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcTransporter {
  id?: string;
  code: string;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  status: 'Active' | 'Inactive';
  notes?: string;
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcTruck {
  id?: string;
  registration: string;
  transporterId?: string;
  truckType?: string;
  capacityLitres?: number;
  driverId?: string;
  status: 'Active' | 'Maintenance' | 'Inactive';
  notes?: string;
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcDriver {
  id?: string;
  name: string;
  phone?: string;
  licenseNumber?: string;
  licenseExpiry?: string;
  transporterId?: string;
  status: 'Active' | 'Inactive';
  notes?: string;
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcLineItem {
  id: string;
  productId?: string;
  productName: string;
  description?: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxRate?: number;
  purchaseOrderItemId?: string;
  orderedQuantity?: number;
  receivedQuantity?: number;
  invoicedQuantity?: number;
  deliveredQuantity?: number;
  remarks?: string;
}

export interface ProcTotals {
  subtotal: number;
  taxAmount: number;
  total: number;
}

export interface ProcPurchaseOrder {
  id?: string;
  number: string;
  vendorId: string;
  orderDate: string;
  expectedDate?: string;
  reference?: string;
  deliveryLocation?: string;
  status: ProcurementStatus;
  items: ProcLineItem[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  notes?: string;
  approvedBy?: string;
  approvedAt?: number;
  submittedAt?: number;
  history: ProcHistoryEntry[];
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcPurchaseReceipt {
  id?: string;
  number: string;
  vendorId: string;
  purchaseOrderId?: string;
  receiptDate: string;
  receivedBy?: string;
  location?: string;
  status: ProcurementStatus;
  items: ProcLineItem[];
  notes?: string;
  submittedAt?: number;
  history: ProcHistoryEntry[];
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcPurchaseInvoice {
  id?: string;
  number: string;
  vendorId: string;
  purchaseOrderId?: string;
  receiptId?: string;
  supplierInvoiceNumber?: string;
  invoiceDate: string;
  dueDate?: string;
  status: ProcurementStatus;
  items: ProcLineItem[];
  subtotal: number;
  taxRate?: number;
  taxAmount: number;
  total: number;
  paidAmount: number;
  notes?: string;
  approvedBy?: string;
  approvedAt?: number;
  submittedAt?: number;
  history: ProcHistoryEntry[];
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcLoadingRecord {
  id?: string;
  number: string;
  date: string;
  vendorId?: string;
  transporterId?: string;
  truckId?: string;
  driverId?: string;
  purchaseOrderId?: string;
  purchaseReceiptId?: string;
  purchaseInvoiceId?: string;
  origin?: string;
  destination?: string;
  sealNumber?: string;
  status: ProcurementStatus;
  items: ProcLineItem[];
  dispatchDate?: string;
  deliveryDate?: string;
  notes?: string;
  history: ProcHistoryEntry[];
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcPaymentAllocation {
  invoiceId: string;
  invoiceNumber?: string;
  amount: number;
}

export interface ProcVendorPayment {
  id?: string;
  number: string;
  vendorId: string;
  paymentDate: string;
  amount: number;
  method: 'Bank Transfer' | 'Cheque' | 'Cash' | 'Mobile Money';
  reference?: string;
  bankAccount?: string;
  invoiceId?: string;
  notes?: string;
  status: ProcurementStatus;
  allocations: ProcPaymentAllocation[];
  submittedAt?: number;
  clearedAt?: number;
  clearedInReconId?: string;
  history: ProcHistoryEntry[];
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}

export interface ProcBankReconciliation {
  id?: string;
  number: string;
  bankAccount: string;
  statementDate: string;
  openingBalance: number;
  statementBalance: number;
  bookBalance: number;
  clearedPaymentIds: string[];
  difference: number;
  status: ProcurementStatus;
  notes?: string;
  history: ProcHistoryEntry[];
  createdAt: number;
  updatedAt?: number;
  createdBy?: string;
}



