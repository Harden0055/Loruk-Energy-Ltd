export type ProcPage =
  | 'overview'
  | 'vendors'
  | 'vendorDetail'
  | 'purchaseOrders'
  | 'purchaseOrderDetail'
  | 'purchaseInvoices'
  | 'purchaseInvoiceDetail'
  | 'purchaseReceipts'
  | 'purchaseReceiptDetail'
  | 'transporters'
  | 'trucks'
  | 'drivers'
  | 'loading'
  | 'loadingDetail'
  | 'qtyRecon'
  | 'bankRecon'
  | 'payments'
  | 'vendorLedgers'
  | 'vendorStatements'
  | 'reports'
  | 'settings';

export interface ProcRoute {
  page: ProcPage;
  params?: Record<string, any>;
}

export type ProcNavigate = (page: ProcPage, params?: Record<string, any>) => void;
