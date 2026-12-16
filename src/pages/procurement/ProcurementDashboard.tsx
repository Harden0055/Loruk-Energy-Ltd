import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  HandCoins,
  LayoutDashboard,
  Package,
  Plus,
  Receipt,
  ShoppingCart,
  Truck,
  Wallet,
} from 'lucide-react';
import { useProcurementData } from '../../components/procurement/ProcurementContext';
import {
  AlertBanner,
  LoadingState,
  PageHeader,
  SectionCard,
  StatCard,
  StatusBadge,
} from '../../components/procurement/ProcUi';
import { ProcNavigate, ProcPage } from '../../components/procurement/procNav';
import {
  TAXABLE_INVOICE_STATUSES,
  compactMoney,
  formatProcDate,
  getQuantityReconciliation,
  money,
  sumBy,
  todayIso,
  vendorPayablesBalance,
} from '../../lib/procurementLogic';

interface RecentTx {
  key: string;
  kind: string;
  number: string;
  party: string;
  amount: string;
  status: string;
  date: string;
  createdAt: number;
  page: ProcPage;
  params?: Record<string, any>;
}

export default function ProcurementDashboard({ navigate }: { navigate: ProcNavigate }) {
  const {
    vendors,
    orders,
    receipts,
    invoices,
    payments,
    loadingRecords,
    loading,
    settings,
  } = useProcurementData();

  const hasAnyData =
    vendors.length + orders.length + receipts.length + invoices.length + payments.length + loadingRecords.length >
    0;

  const committedInvoices = useMemo(
    () => invoices.filter(i => TAXABLE_INVOICE_STATUSES.includes(i.status)),
    [invoices]
  );

  const totalSpend = useMemo(() => sumBy(committedInvoices, i => Number(i.total || 0)), [committedInvoices]);
  const totalPaid = useMemo(
    () => sumBy(payments.filter(p => ['Submitted', 'Cleared'].includes(p.status)), p => Number(p.amount || 0)),
    [payments]
  );
  const outstandingPayables = useMemo(
    () => sumBy(vendors, v => vendorPayablesBalance(v, invoices, payments)),
    [vendors, invoices, payments]
  );
  const openOrders = useMemo(
    () =>
      orders.filter(o =>
        ['Draft', 'Pending Approval', 'Approved', 'Submitted', 'Partially Received'].includes(o.status)
      ),
    [orders]
  );
  const openOrderValue = sumBy(openOrders, o => Number(o.total || 0));
  const pendingOrders = orders.filter(o => o.status === 'Pending Approval');
  const pendingInvoices = invoices.filter(i => i.status === 'Pending Approval');
  const pendingApprovals = pendingOrders.length + pendingInvoices.length;
  const today = todayIso();
  const overdueInvoices = invoices.filter(
    i =>
      ['Submitted', 'Partially Paid'].includes(i.status) &&
      !!i.dueDate &&
      i.dueDate < today &&
      Number(i.paidAmount || 0) < Number(i.total || 0) - 0.01
  );
  const activeVendors = vendors.filter(v => v.status === 'Active').length;

  const reconRows = useMemo(
    () => getQuantityReconciliation(orders, receipts, invoices, vendors),
    [orders, receipts, invoices, vendors]
  );
  const discrepancyRows = reconRows.filter(r => r.hasDiscrepancy);

  const monthlySpend = useMemo(() => {
    const result: { key: string; label: string; spend: number; paid: number }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-GB', { month: 'short' });
      const spend = sumBy(
        committedInvoices.filter(inv => (inv.invoiceDate || '').startsWith(key)),
        inv => Number(inv.total || 0)
      );
      const paid = sumBy(
        payments
          .filter(p => ['Submitted', 'Cleared'].includes(p.status) && (p.paymentDate || '').startsWith(key))
          .map(p => ({ amount: Number(p.amount || 0) })),
        x => x.amount
      );
      result.push({ key, label, spend, paid });
    }
    return result;
  }, [committedInvoices, payments]);

  const orderStatusData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of orders) counts.set(o.status, (counts.get(o.status) || 0) + 1);
    return Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
  }, [orders]);

  const pieColors = ['#34D399', '#6366F1', '#F59E0B', '#38BDF8', '#F43F5E', '#A78BFA', '#94A3B8'];

  const recentTransactions = useMemo<RecentTx[]>(() => {
    const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || 'Unknown vendor';
    const all: RecentTx[] = [];
    orders.forEach(o =>
      all.push({
        key: `po-${o.id}`,
        kind: 'Purchase Order',
        number: o.number,
        party: vendorName(o.vendorId),
        amount: money(Number(o.total || 0)),
        status: o.status,
        date: o.orderDate,
        createdAt: o.createdAt || 0,
        page: 'purchaseOrderDetail',
        params: { id: o.id },
      })
    );
    receipts.forEach(r =>
      all.push({
        key: `grn-${r.id}`,
        kind: 'Purchase Receipt',
        number: r.number,
        party: vendorName(r.vendorId),
        amount: `${r.items?.length || 0} line(s)`,
        status: r.status,
        date: r.receiptDate,
        createdAt: r.createdAt || 0,
        page: 'purchaseReceiptDetail',
        params: { id: r.id },
      })
    );
    invoices.forEach(i =>
      all.push({
        key: `inv-${i.id}`,
        kind: 'Purchase Invoice',
        number: i.number,
        party: vendorName(i.vendorId),
        amount: money(Number(i.total || 0)),
        status: i.status,
        date: i.invoiceDate,
        createdAt: i.createdAt || 0,
        page: 'purchaseInvoiceDetail',
        params: { id: i.id },
      })
    );
    payments.forEach(p =>
      all.push({
        key: `pay-${p.id}`,
        kind: 'Vendor Payment',
        number: p.number,
        party: vendorName(p.vendorId),
        amount: money(Number(p.amount || 0)),
        status: p.status,
        date: p.paymentDate,
        createdAt: p.createdAt || 0,
        page: 'payments',
        params: { id: p.id },
      })
    );
    loadingRecords.forEach(l =>
      all.push({
        key: `ld-${l.id}`,
        kind: 'Loading Record',
        number: l.number,
        party: vendorName(l.vendorId) !== 'Unknown vendor' ? vendorName(l.vendorId) : l.destination || 'Transport',
        amount: `${l.items?.length || 0} line(s)`,
        status: l.status,
        date: l.date,
        createdAt: l.createdAt || 0,
        page: 'loadingDetail',
        params: { id: l.id },
      })
    );
    return all.sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
  }, [orders, receipts, invoices, payments, loadingRecords, vendors]);

  if (loading && !hasAnyData) {
    return <LoadingState label="Loading procurement dashboard…" />;
  }

  const quickActions: { label: string; icon: React.ComponentType<{ className?: string }>; page: ProcPage; params?: any }[] = [
    { label: 'New Purchase Order', icon: ShoppingCart, page: 'purchaseOrders', params: { action: 'new' } },
    { label: 'Record Receipt', icon: Package, page: 'purchaseReceipts', params: { action: 'new' } },
    { label: 'New Invoice', icon: Receipt, page: 'purchaseInvoices', params: { action: 'new' } },
    { label: 'Record Payment', icon: HandCoins, page: 'payments', params: { action: 'new' } },
    { label: 'Loading & Dispatch', icon: Truck, page: 'loading', params: { action: 'new' } },
    { label: 'Add Vendor', icon: Building2, page: 'vendors', params: { action: 'new' } },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        icon={LayoutDashboard}
        title="Procurement Overview"
        subtitle={`Purchasing, receiving, transport and vendor payables at a glance — ${settings.companyName}`}
        actions={
          <button type="button" className="proc-btn proc-btn-primary" onClick={() => navigate('purchaseOrders', { action: 'new' })}>
            <Plus className="w-4 h-4" />
            New Purchase Order
          </button>
        }
      />

      {!hasAnyData && (
        <AlertBanner tone="sky">
          Start by adding your suppliers under <strong>Vendors</strong>, then create your first purchase order. Use the quick
          actions below to move around the procurement workspace.
        </AlertBanner>
      )}

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2">
        {quickActions.map(a => {
          const Icon = a.icon;
          return (
            <button
              key={a.label}
              type="button"
              onClick={() => navigate(a.page, a.params)}
              className="proc-panel !rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold proc-text hover:border-[var(--proc-accent)] transition-colors"
            >
              <Icon className="w-4 h-4 proc-accent" />
              {a.label}
            </button>
          );
        })}
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-3.5">
        <StatCard
          label="Total Purchase Spend"
          value={compactMoney(totalSpend)}
          sub={`${committedInvoices.length} submitted invoice(s)`}
          icon={BarChart3}
        />
        <StatCard
          label="Outstanding Payables"
          value={compactMoney(outstandingPayables)}
          sub={`${money(totalPaid)} paid to date`}
          icon={Wallet}
          tone="amber"
        />
        <StatCard
          label="Open Purchase Orders"
          value={openOrders.length}
          sub={`${compactMoney(openOrderValue)} committed value`}
          icon={ShoppingCart}
          tone="indigo"
        />
        <StatCard
          label="Pending Approvals"
          value={pendingApprovals}
          sub={`${pendingOrders.length} PO(s) · ${pendingInvoices.length} invoice(s)`}
          icon={Clock}
          tone={pendingApprovals > 0 ? 'amber' : 'sky'}
        />
        <StatCard
          label="Quantity Discrepancies"
          value={discrepancyRows.length}
          sub={discrepancyRows.length ? 'Ordered vs received vs invoiced' : 'All quantities reconciled'}
          icon={AlertTriangle}
          tone={discrepancyRows.length ? 'rose' : 'accent'}
        />
        <StatCard
          label="Active Vendors"
          value={activeVendors}
          sub={`${vendors.length} vendor(s) registered`}
          icon={Building2}
          tone="sky"
        />
      </div>

      {/* Financial indicators strip */}
      <div className="proc-panel px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
        <span className="proc-muted">
          Total paid: <strong className="proc-text">{money(totalPaid)}</strong>
        </span>
        <span className="proc-muted">
          Overdue invoices: <strong className={overdueInvoices.length ? 'text-rose-500' : 'proc-text'}>
            {overdueInvoices.length} ({compactMoney(sumBy(overdueInvoices, i => Number(i.total || 0) - Number(i.paidAmount || 0)))})
          </strong>
        </span>
        <span className="proc-muted">
          Awaiting bank clearance:{' '}
          <strong className="proc-text">
            {payments.filter(p => p.status === 'Submitted').length} payment(s)
          </strong>
        </span>
        <span className="proc-muted">
          Avg. order value:{' '}
          <strong className="proc-text">
            {orders.length ? compactMoney(sumBy(orders, o => Number(o.total || 0)) / orders.length) : money(0)}
          </strong>
        </span>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard
          title="Purchase Spend — Last 6 Months"
          description="Submitted invoices vs payments by month"
          icon={BarChart3}
          className="xl:col-span-2"
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySpend} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={v => (Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)}K` : String(v))}
                />
                <Tooltip
                  formatter={(value: any) => money(Number(value))}
                  contentStyle={{
                    background: '#0d1424',
                    border: '1px solid rgba(148,163,184,0.2)',
                    borderRadius: 12,
                    color: '#e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="spend" name="Invoiced" fill="#34D399" radius={[6, 6, 0, 0]} maxBarSize={34} />
                <Bar dataKey="paid" name="Paid" fill="#6366F1" radius={[6, 6, 0, 0]} maxBarSize={34} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard title="Purchase Order Status" description="Distribution of all purchase orders" icon={FileText}>
          <div className="h-64">
            {orderStatusData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs proc-muted">No purchase orders yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={orderStatusData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={82} paddingAngle={3}>
                    {orderStatusData.map((entry, idx) => (
                      <Cell key={entry.name} fill={pieColors[idx % pieColors.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: '#0d1424',
                      border: '1px solid rgba(148,163,184,0.2)',
                      borderRadius: 12,
                      color: '#e2e8f0',
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 mt-2">
            {orderStatusData.map((entry, idx) => (
              <span key={entry.name} className="inline-flex items-center gap-1.5 text-[11px] proc-muted">
                <span className="w-2 h-2 rounded-full" style={{ background: pieColors[idx % pieColors.length] }} />
                {entry.name} ({entry.value})
              </span>
            ))}
          </div>
        </SectionCard>
      </div>

      {/* Lists */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SectionCard
          title="Recent Transactions"
          description="Latest procurement documents"
          icon={Clock}
          className="xl:col-span-2"
          padded={false}
        >
          <div className="proc-table-wrap !border-0 !rounded-none !shadow-none">
            <table className="proc-table">
              <thead>
                <tr>
                  <th className="proc-th">Document</th>
                  <th className="proc-th">Party</th>
                  <th className="proc-th text-right">Amount</th>
                  <th className="proc-th">Status</th>
                  <th className="proc-th">Date</th>
                </tr>
              </thead>
              <tbody>
                {recentTransactions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="proc-td text-center py-8 proc-muted">
                      No transactions yet.
                    </td>
                  </tr>
                )}
                {recentTransactions.map(tx => (
                  <tr key={tx.key} className="proc-tr proc-tr-clickable" onClick={() => navigate(tx.page, tx.params)}>
                    <td className="proc-td">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider proc-muted w-24 shrink-0">
                          {tx.kind}
                        </span>
                        <span className="font-bold proc-text">{tx.number}</span>
                      </div>
                    </td>
                    <td className="proc-td">{tx.party}</td>
                    <td className="proc-td text-right tabular-nums font-semibold">{tx.amount}</td>
                    <td className="proc-td">
                      <StatusBadge status={tx.status} />
                    </td>
                    <td className="proc-td whitespace-nowrap proc-muted">{formatProcDate(tx.date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard
            title="Pending Approvals"
            description={`${pendingApprovals} document(s) awaiting action`}
            icon={Clock}
            padded={false}
            actions={
              pendingApprovals > 0 ? (
                <button
                  type="button"
                  className="text-[11px] font-bold proc-accent inline-flex items-center gap-1"
                  onClick={() => navigate('purchaseOrders')}
                >
                  View all <ArrowRight className="w-3 h-3" />
                </button>
              ) : undefined
            }
          >
            <div className="divide-y proc-divider max-h-64 overflow-y-auto proc-scroll">
              {[...pendingOrders.map(o => ({
                key: `po-${o.id}`,
                label: o.number,
                sub: `Purchase Order · ${money(Number(o.total || 0))}`,
                page: 'purchaseOrderDetail' as ProcPage,
                params: { id: o.id },
              })),
              ...pendingInvoices.map(i => ({
                key: `inv-${i.id}`,
                label: i.number,
                sub: `Invoice · ${money(Number(i.total || 0))}`,
                page: 'purchaseInvoiceDetail' as ProcPage,
                params: { id: i.id },
              }))].length === 0 ? (
                <p className="px-4 py-6 text-xs proc-muted text-center flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> No pending approvals.
                </p>
              ) : (
                [...pendingOrders.map(o => ({
                  key: `po-${o.id}`,
                  label: o.number,
                  sub: `Purchase Order · ${money(Number(o.total || 0))}`,
                  page: 'purchaseOrderDetail' as ProcPage,
                  params: { id: o.id },
                })),
                ...pendingInvoices.map(i => ({
                  key: `inv-${i.id}`,
                  label: i.number,
                  sub: `Invoice · ${money(Number(i.total || 0))}`,
                  page: 'purchaseInvoiceDetail' as ProcPage,
                  params: { id: i.id },
                }))].slice(0, 6).map(item => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => navigate(item.page, item.params)}
                    className="w-full flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-[var(--proc-hover)] text-left"
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-bold proc-text truncate">{item.label}</span>
                      <span className="block text-[11px] proc-muted truncate">{item.sub}</span>
                    </span>
                    <StatusBadge status="Pending Approval" />
                  </button>
                ))
              )}
            </div>
          </SectionCard>

          <SectionCard
            title="Quantity Discrepancy Alerts"
            description="Ordered vs received vs invoiced"
            icon={AlertTriangle}
            padded={false}
            actions={
              <button
                type="button"
                className="text-[11px] font-bold proc-accent inline-flex items-center gap-1"
                onClick={() => navigate('qtyRecon')}
              >
                Reconcile <ArrowRight className="w-3 h-3" />
              </button>
            }
          >
            <div className="divide-y proc-divider max-h-64 overflow-y-auto proc-scroll">
              {discrepancyRows.length === 0 ? (
                <p className="px-4 py-6 text-xs proc-muted text-center flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Quantities are aligned.
                </p>
              ) : (
                discrepancyRows.slice(0, 5).map(row => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => navigate('qtyRecon')}
                    className="w-full px-4 py-2.5 hover:bg-[var(--proc-hover)] text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold proc-text truncate">{row.productName}</span>
                      <span className="text-[11px] proc-muted shrink-0">{row.orderNumber}</span>
                    </div>
                    <div className="text-[11px] proc-muted mt-0.5">
                      Ordered {row.orderedQty} · Received {row.receivedQty} · Invoiced {row.invoicedQty} {row.unit}
                    </div>
                  </button>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
