import React, { useCallback, useState } from 'react';
import { ProcurementProvider } from './ProcurementContext';
import ProcurementShell from './ProcurementShell';
import { ProcNavigate, ProcPage, ProcRoute } from './procNav';
import ProcurementDashboard from '../../pages/procurement/ProcurementDashboard';
import ProcurementVendors, { ProcurementVendorDetail } from '../../pages/procurement/ProcurementVendors';
import ProcurementOrders, { ProcurementOrderDetail } from '../../pages/procurement/ProcurementOrders';
import ProcurementReceipts, { ProcurementReceiptDetail } from '../../pages/procurement/ProcurementReceipts';
import ProcurementInvoices, { ProcurementInvoiceDetail } from '../../pages/procurement/ProcurementInvoices';
import {
  DriversPage,
  LoadingDetailPage,
  LoadingListPage,
  TransportersPage,
  TrucksPage,
} from '../../pages/procurement/TransportPages';
import { BankReconPage, QtyReconPage } from '../../pages/procurement/ProcurementReconciliation';
import ProcurementPayments from '../../pages/procurement/ProcurementPayments';
import { VendorLedgersPage, VendorStatementsPage } from '../../pages/procurement/ProcurementVendorAccounts';
import ProcurementReports from '../../pages/procurement/ProcurementReports';
import ProcurementSettings from '../../pages/procurement/ProcurementSettings';

function renderPage(route: ProcRoute, navigate: ProcNavigate): React.ReactNode {
  const params = route.params || {};
  const page: ProcPage = route.page;

  switch (page) {
    case 'overview':
      return <ProcurementDashboard navigate={navigate} />;
    case 'vendors':
      return <ProcurementVendors navigate={navigate} params={params} />;
    case 'vendorDetail':
      return (
        <ProcurementVendorDetail
          vendorId={params.id || params.vendorId}
          navigate={navigate}
        />
      );
    case 'purchaseOrders':
      return <ProcurementOrders navigate={navigate} params={params} />;
    case 'purchaseOrderDetail':
      return <ProcurementOrderDetail orderId={params.id || params.orderId} navigate={navigate} />;
    case 'purchaseInvoices':
      return <ProcurementInvoices navigate={navigate} params={params} />;
    case 'purchaseInvoiceDetail':
      return (
        <ProcurementInvoiceDetail
          invoiceId={params.id || params.invoiceId}
          navigate={navigate}
        />
      );
    case 'purchaseReceipts':
      return <ProcurementReceipts navigate={navigate} params={params} />;
    case 'purchaseReceiptDetail':
      return (
        <ProcurementReceiptDetail
          receiptId={params.id || params.receiptId}
          navigate={navigate}
        />
      );
    case 'transporters':
      return <TransportersPage />;
    case 'trucks':
      return <TrucksPage />;
    case 'drivers':
      return <DriversPage />;
    case 'loading':
      return <LoadingListPage navigate={navigate} params={params} />;
    case 'loadingDetail':
      return <LoadingDetailPage loadingId={params.id || params.loadingId} navigate={navigate} />;
    case 'qtyRecon':
      return <QtyReconPage navigate={navigate} />;
    case 'bankRecon':
      return <BankReconPage />;
    case 'payments':
      return <ProcurementPayments navigate={navigate} params={params} />;
    case 'vendorLedgers':
      return <VendorLedgersPage navigate={navigate} params={params} />;
    case 'vendorStatements':
      return <VendorStatementsPage navigate={navigate} params={params} />;
    case 'reports':
      return <ProcurementReports />;
    case 'settings':
      return <ProcurementSettings />;
    default:
      return <ProcurementDashboard navigate={navigate} />;
  }
}

export default function ProcurementModule({ onExit }: { onExit?: () => void }) {
  const [route, setRoute] = useState<ProcRoute>({ page: 'overview' });

  const navigate = useCallback<ProcNavigate>((page, params) => {
    setRoute({ page, params });
  }, []);

  const routeKey = `${route.page}:${JSON.stringify(route.params || {})}`;

  return (
    <ProcurementProvider>
      <ProcurementShell route={route} onNavigate={navigate} onExit={onExit}>
        <div key={routeKey}>{renderPage(route, navigate)}</div>
      </ProcurementShell>
    </ProcurementProvider>
  );
}
