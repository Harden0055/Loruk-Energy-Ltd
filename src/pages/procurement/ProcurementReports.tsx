import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Building2,
  Download,
  HandCoins,
  Package,
  Printer,
  Receipt,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { useProcurementData } from '../../components/procurement/ProcurementContext';
import {
  DataTable,
  PageHeader,
  SectionCard,
  StatCard,
} from '../../components/procurement/ProcUi';
import {
  COMMITTED_PAYMENT_STATUSES,
  TAXABLE_INVOICE_STATUSES,
  compactMoney,
  downloadCsv,
  formatProcDate,
  getQuantityReconciliation,
  money,
  num,
  printProcurementView,
  sumBy,
  todayIso,
} from '../../lib/procurementLogic';

interface VendorReportRow {
  key: string;
  vendorId: string;
  vendorName: string;
  orders: number;
  orderValue: number;
  invoiced: number;
  paid: number;
  outstanding: number;
}

interface ProductReportRow {
  key: string;
  productName: string;
  unit: string;
  orderedQty: number;
  receivedQty: number;
  invoicedQty: number;
  invoicedValue: number;
  avgPrice: number;
}

export default function ProcurementReports() {
  const { vendors, orders, receipts, invoices, payments, settings } = useProcurementData();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [vendorFilter, setVendorFilter] = useState('all');

  const inRange = (date?: string) => {
    if (!fromDate && !toDate) return true;
    if (!date) return false;
    if (fromDate && date < fromDate) return false;
    if (toDate && date > toDate) return false;
    return true;
  };

  const scopedOrders = useMemo(
    () =>
      orders.filter(
        o =>
          o.status !== 'Cancelled' &&
          (vendorFilter === 'all' || o.vendorId === vendorFilter) &&
          inRange(o.orderDate)
      ),
    [orders, vendorFilter, fromDate, toDate]
  );

  const scopedInvoices = useMemo(
    () =>
      invoices.filter(
        i =>
          TAXABLE_INVOICE_STATUSES.includes(i.status) &&
          (vendorFilter === 'all' || i.vendorId === vendorFilter) &&
          inRange(i.invoiceDate)
      ),
    [invoices, vendorFilter, fromDate, toDate]
  );

  const scopedPayments = useMemo(
    () =>
      payments.filter(
        p =>
          COMMITTED_PAYMENT_STATUSES.includes(p.status) &&
          (vendorFilter === 'all' || p.vendorId === vendorFilter) &&
          inRange(p.paymentDate)
      ),
    [payments, vendorFilter, fromDate, toDate]
  );

  const scopedReceipts = useMemo(
    () =>
      receipts.filter(
        r =>
          r.status === 'Submitted' &&
          (vendorFilter === 'all' || r.vendorId === vendorFilter) &&
          inRange(r.receiptDate)
      ),
    [receipts, vendorFilter, fromDate, toDate]
  );

  const totalSpend = useMemo(() => sumBy(scopedInvoices, i => num(i.total)), [scopedInvoices]);
  const totalPaid = useMemo(() => sumBy(scopedPayments, p => num(p.amount)), [scopedPayments]);
  const totalOutstanding = useMemo(
    () => sumBy(scopedInvoices, i => Math.max(0, num(i.total) - num(i.paidAmount))),
    [scopedInvoices]
  );
  const openOrders = useMemo(
    () =>
      orders.filter(
        o =>
          ['Draft', 'Pending Approval', 'Approved', 'Submitted', 'Partially Received'].includes(o.status) &&
          (vendorFilter === 'all' || o.vendorId === vendorFilter)
      ),
    [orders, vendorFilter]
  );
  const openOrderValue = sumBy(openOrders, o => num(o.total));
  const avgOrderValue = scopedOrders.length ? sumBy(scopedOrders, o => num(o.total)) / scopedOrders.length : 0;

  const discrepancyCount = useMemo(
    () =>
      getQuantityReconciliation(orders, receipts, invoices, vendors).filter(
        r => r.hasDiscrepancy && (vendorFilter === 'all' || r.vendorId === vendorFilter)
      ).length,
    [orders, receipts, invoices, vendors, vendorFilter]
  );

  // ---------------- VENDOR SUMMARY ----------------
  const vendorRows = useMemo<VendorReportRow[]>(() => {
    const map = new Map<string, VendorReportRow>();
    const ensure = (vendorId: string) => {
      let row = map.get(vendorId);
      if (!row) {
        row = {
          key: vendorId,
          vendorId,
          vendorName: vendors.find(v => v.id === vendorId)?.name || 'Unknown vendor',
          orders: 0,
          orderValue: 0,
          invoiced: 0,
          paid: 0,
          outstanding: 0,
        };
        map.set(vendorId, row);
      }
      return row;
    };
    for (const o of scopedOrders) {
      const row = ensure(o.vendorId);
      row.orders += 1;
      row.orderValue += num(o.total);
    }
    for (const i of scopedInvoices) {
      const row = ensure(i.vendorId);
      row.invoiced += num(i.total);
      row.outstanding += Math.max(0, num(i.total) - num(i.paidAmount));
    }
    for (const p of scopedPayments) {
      const row = ensure(p.vendorId);
      row.paid += num(p.amount);
    }
    return Array.from(map.values())
      .map(r => ({
        ...r,
        orderValue: Math.round(r.orderValue * 100) / 100,
        invoiced: Math.round(r.invoiced * 100) / 100,
        paid: Math.round(r.paid * 100) / 100,
        outstanding: Math.round(r.outstanding * 100) / 100,
      }))
      .sort((a, b) => b.invoiced - a.invoiced || a.vendorName.localeCompare(b.vendorName));
  }, [scopedOrders, scopedInvoices, scopedPayments, vendors]);

  // ---------------- PRODUCT SUMMARY ----------------
  const productRows = useMemo<ProductReportRow[]>(() => {
    const map = new Map<string, ProductReportRow>();
    const ensure = (productName: string, unit: string) => {
      const name = (productName || 'Unspecified').trim() || 'Unspecified';
      const u = (unit || 'Units').trim() || 'Units';
      const key = `${name.toLowerCase()}::${u.toLowerCase()}`;
      let row = map.get(key);
      if (!row) {
        row = {
          key,
          productName: name,
          unit: u,
          orderedQty: 0,
          receivedQty: 0,
          invoicedQty: 0,
          invoicedValue: 0,
          avgPrice: 0,
        };
        map.set(key, row);
      }
      return row;
    };
    for (const o of scopedOrders) {
      for (const item of o.items || []) {
        const row = ensure(item.productName, item.unit);
        row.orderedQty += num(item.quantity);
      }
    }
    for (const r of scopedReceipts) {
      for (const item of r.items || []) {
        const row = ensure(item.productName, item.unit);
        row.receivedQty += num(item.quantity);
      }
    }
    for (const inv of scopedInvoices) {
      for (const item of inv.items || []) {
        const row = ensure(item.productName, item.unit);
        row.invoicedQty += num(item.quantity);
        row.invoicedValue += num(item.quantity) * num(item.unitPrice);
      }
    }
    return Array.from(map.values())
      .map(r => ({
        ...r,
        orderedQty: Math.round(r.orderedQty * 100) / 100,
        receivedQty: Math.round(r.receivedQty * 100) / 100,
        invoicedQty: Math.round(r.invoicedQty * 100) / 100,
        invoicedValue: Math.round(r.invoicedValue * 100) / 100,
        avgPrice: r.invoicedQty > 0 ? Math.round((r.invoicedValue / r.invoicedQty) * 100) / 100 : 0,
      }))
      .sort((a, b) => b.invoicedValue - a.invoicedValue || a.productName.localeCompare(b.productName));
  }, [scopedOrders, scopedReceipts, scopedInvoices]);

  // ---------------- CHARTS ----------------
  const vendorChartData = useMemo(
    () =>
      vendorRows
        .filter(v => v.invoiced > 0 || v.paid > 0)
        .sort((a, b) => b.invoiced - a.invoiced)
        .slice(0, 6)
        .map(v => ({
          name: v.vendorName.length > 16 ? `${v.vendorName.slice(0, 15)}…` : v.vendorName,
          invoiced: v.invoiced,
          paid: v.paid,
        })),
    [vendorRows]
  );

  const monthlyData = useMemo(() => {
    const map = new Map<string, { key: string; label: string; invoiced: number; paid: number }>();
    const ensure = (month: string) => {
      let row = map.get(month);
      if (!row) {
        const [y, m] = month.split('-').map(Number);
        const label = y && m ? new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) : month;
        row = { key: month, label, invoiced: 0, paid: 0 };
        map.set(month, row);
      }
      return row;
    };
    for (const inv of scopedInvoices) {
      if (!inv.invoiceDate) continue;
      ensure(inv.invoiceDate.slice(0, 7)).invoiced += num(inv.total);
    }
    for (const pay of scopedPayments) {
      if (!pay.paymentDate) continue;
      ensure(pay.paymentDate.slice(0, 7)).paid += num(pay.amount);
    }
    return Array.from(map.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-6);
  }, [scopedInvoices, scopedPayments]);

  const tooltipStyle = {
    background: '#0d1424',
    border: '1px solid rgba(148,163,184,0.2)',
    borderRadius: 12,
    color: '#e2e8f0',
    fontSize: 12,
  };

  const exportVendorCsv = () => {
    downloadCsv(
      'vendor-spend-summary.csv',
      vendorRows.map(v => ({
        Vendor: v.vendorName,
        Orders: v.orders,
        'Order Value': v.orderValue,
        Invoiced: v.invoiced,
        Paid: v.paid,
        Outstanding: v.outstanding,
      }))
    );
  };

  const exportProductCsv = () => {
    downloadCsv(
      'product-purchase-summary.csv',
      productRows.map(p => ({
        Product: p.productName,
        Unit: p.unit,
        Ordered: p.orderedQty,
        Received: p.receivedQty,
        Invoiced: p.invoicedQty,
        'Invoiced Value': p.invoicedValue,
        'Avg Unit Price': p.avgPrice,
      }))
    );
  };

  const vendorLabel =
    vendorFilter === 'all'
      ? 'All Vendors'
      : vendors.find(v => v.id === vendorFilter)?.name || 'Selected Vendor';
  const periodLabel =
    fromDate || toDate
      ? `${fromDate ? formatProcDate(fromDate) : 'Start'} — ${toDate ? formatProcDate(toDate) : 'Present'}`
      : 'All Time';

  return (
    <div>
      <PageHeader
        icon={BarChart3}
        title="Procurement Reports"
        subtitle="Analyse purchase spend, supplier concentration, payment performance and product purchase volumes"
        actions={
          <button type="button" className="proc-btn proc-btn-ghost" onClick={printProcurementView}>
            <Printer className="w-4 h-4" />
            Print Report
          </button>
        }
      />

      {/* Filters */}
      <div className="proc-panel p-4 mb-5 flex flex-col lg:flex-row lg:items-end gap-3">
        <div className="w-full lg:w-64">
          <label className="proc-label" htmlFor="rep-vendor">
            Vendor
          </label>
          <select
            id="rep-vendor"
            className="proc-input"
            value={vendorFilter}
            onChange={e => setVendorFilter(e.target.value)}
          >
            <option value="all">All vendors</option>
            {vendors.map(v => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-44">
          <label className="proc-label" htmlFor="rep-from">
            From Date
          </label>
          <input
            id="rep-from"
            type="date"
            className="proc-input"
            value={fromDate}
            onChange={e => setFromDate(e.target.value)}
          />
        </div>
        <div className="w-full sm:w-44">
          <label className="proc-label" htmlFor="rep-to">
            To Date
          </label>
          <input
            id="rep-to"
            type="date"
            className="proc-input"
            value={toDate}
            onChange={e => setToDate(e.target.value)}
          />
        </div>
        {(fromDate || toDate || vendorFilter !== 'all') && (
          <button
            type="button"
            className="proc-btn proc-btn-ghost"
            onClick={() => {
              setFromDate('');
              setToDate('');
              setVendorFilter('all');
            }}
          >
            Reset Filters
          </button>
        )}
        <div className="text-xs proc-muted lg:ml-auto pb-1">
          {vendorLabel} · {periodLabel}
        </div>
      </div>

      <div className="hidden print:block mb-4">
        <h1 className="text-xl font-extrabold">{settings.companyName}</h1>
        <h2 className="text-base font-bold">Procurement Report</h2>
        <p className="text-xs">
          {vendorLabel} · {periodLabel} · Generated {formatProcDate(todayIso())}
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 mb-4">
        <StatCard
          label="Purchase Spend"
          value={compactMoney(totalSpend)}
          sub={`${scopedInvoices.length} submitted invoice(s)`}
          icon={Receipt}
          tone="indigo"
        />
        <StatCard
          label="Payments Made"
          value={compactMoney(totalPaid)}
          sub={`${scopedPayments.length} payment(s)`}
          icon={HandCoins}
          tone="accent"
        />
        <StatCard
          label="Outstanding on Invoices"
          value={compactMoney(totalOutstanding)}
          sub="Invoice balances still unpaid"
          icon={Wallet}
          tone={totalOutstanding > 0.01 ? 'amber' : 'accent'}
        />
        <StatCard
          label="Open Purchase Orders"
          value={openOrders.length}
          sub={`${compactMoney(openOrderValue)} committed value`}
          icon={ShoppingCart}
          tone="sky"
        />
      </div>

      <div className="proc-panel px-4 py-3 mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
        <span className="proc-muted">
          Orders in period: <strong className="proc-text">{scopedOrders.length}</strong>
        </span>
        <span className="proc-muted">
          Avg. order value: <strong className="proc-text">{money(avgOrderValue)}</strong>
        </span>
        <span className="proc-muted">
          Receipts posted: <strong className="proc-text">{scopedReceipts.length}</strong>
        </span>
        <span className="proc-muted">
          Open quantity discrepancies:{' '}
          <strong className={discrepancyCount ? 'text-amber-500' : 'proc-text'}>
            {discrepancyCount}
          </strong>
        </span>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-5">
        <SectionCard
          title="Spend by Vendor"
          description="Top suppliers by invoiced value in period"
          icon={Building2}
        >
          <div className="h-72">
            {vendorChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs proc-muted">
                No invoiced or paid vendor activity in this selection.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={vendorChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={v => compactMoney(Number(v))}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={112}
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip formatter={(value: any) => money(Number(value))} contentStyle={tooltipStyle} />
                  <Bar dataKey="invoiced" name="Invoiced" fill="#34D399" radius={[0, 6, 6, 0]} maxBarSize={16} />
                  <Bar dataKey="paid" name="Paid" fill="#6366F1" radius={[0, 6, 6, 0]} maxBarSize={16} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="flex items-center gap-4 mt-2 text-[11px] proc-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#34D399' }} /> Invoiced
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#6366F1' }} /> Paid
            </span>
          </div>
        </SectionCard>

        <SectionCard
          title="Monthly Purchase & Payment Trend"
          description="Invoiced vs paid by month (up to last 6 months in selection)"
          icon={BarChart3}
        >
          <div className="h-72">
            {monthlyData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs proc-muted">
                No monthly invoice or payment activity in this selection.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={v => (Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)}K` : String(v))}
                  />
                  <Tooltip formatter={(value: any) => money(Number(value))} contentStyle={tooltipStyle} />
                  <Bar dataKey="invoiced" name="Invoiced" fill="#34D399" radius={[6, 6, 0, 0]} maxBarSize={30} />
                  <Bar dataKey="paid" name="Paid" fill="#6366F1" radius={[6, 6, 0, 0]} maxBarSize={30} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="flex items-center gap-4 mt-2 text-[11px] proc-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#34D399' }} /> Invoiced
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#6366F1' }} /> Paid
            </span>
          </div>
        </SectionCard>
      </div>

      {/* Vendor summary */}
      <div className="mb-5">
        <SectionCard
          title="Vendor Spend Summary"
          description="Orders raised, invoices received, payments made and invoice balances"
          icon={Building2}
          padded
          actions={
            <button
              type="button"
              className="proc-btn proc-btn-ghost !px-2.5 !py-1.5 !text-[11px]"
              onClick={exportVendorCsv}
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          }
        >
          <DataTable<VendorReportRow>
            rows={vendorRows}
            rowKey={r => r.key}
            pageSize={8}
            searchPlaceholder="Search vendor summary…"
            searchText={r => r.vendorName}
            emptyTitle="No vendor activity"
            emptyMessage="No orders, invoices or payments match the current report filters."
            columns={[
              {
                key: 'vendorName',
                header: 'Vendor',
                render: r => <span className="font-bold">{r.vendorName}</span>,
                sortValue: r => r.vendorName,
              },
              { key: 'orders', header: 'Orders', align: 'right', render: r => r.orders, sortValue: r => r.orders },
              {
                key: 'orderValue',
                header: 'Order Value',
                align: 'right',
                render: r => <span className="tabular-nums">{money(r.orderValue)}</span>,
                sortValue: r => r.orderValue,
              },
              {
                key: 'invoiced',
                header: 'Invoiced',
                align: 'right',
                render: r => <span className="tabular-nums font-semibold">{money(r.invoiced)}</span>,
                sortValue: r => r.invoiced,
              },
              {
                key: 'paid',
                header: 'Paid',
                align: 'right',
                render: r => <span className="tabular-nums">{money(r.paid)}</span>,
                sortValue: r => r.paid,
              },
              {
                key: 'outstanding',
                header: 'Outstanding',
                align: 'right',
                render: r => (
                  <span
                    className={`tabular-nums font-semibold ${
                      r.outstanding > 0.01 ? 'text-amber-600 dark:text-amber-300' : ''
                    }`}
                  >
                    {money(r.outstanding)}
                  </span>
                ),
                sortValue: r => r.outstanding,
              },
            ]}
          />
        </SectionCard>
      </div>

      {/* Product summary */}
      <SectionCard
        title="Product Purchase Summary"
        description="Ordered, received and invoiced quantities by product with weighted average price"
        icon={Package}
        padded
        actions={
          <button
            type="button"
            className="proc-btn proc-btn-ghost !px-2.5 !py-1.5 !text-[11px]"
            onClick={exportProductCsv}
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        }
      >
        <DataTable<ProductReportRow>
          rows={productRows}
          rowKey={r => r.key}
          pageSize={8}
          searchPlaceholder="Search product summary…"
          searchText={r => `${r.productName} ${r.unit}`}
          emptyTitle="No product activity"
          emptyMessage="Purchase orders, receipts and invoices matching the report filters will appear here."
          columns={[
            {
              key: 'productName',
              header: 'Product',
              render: r => (
                <div>
                  <p className="font-bold proc-text">{r.productName}</p>
                  <p className="text-[11px] proc-muted">{r.unit}</p>
                </div>
              ),
              sortValue: r => r.productName,
            },
            {
              key: 'orderedQty',
              header: 'Ordered',
              align: 'right',
              render: r => <span className="tabular-nums">{r.orderedQty.toLocaleString()}</span>,
              sortValue: r => r.orderedQty,
            },
            {
              key: 'receivedQty',
              header: 'Received',
              align: 'right',
              render: r => <span className="tabular-nums">{r.receivedQty.toLocaleString()}</span>,
              sortValue: r => r.receivedQty,
            },
            {
              key: 'invoicedQty',
              header: 'Invoiced',
              align: 'right',
              render: r => <span className="tabular-nums">{r.invoicedQty.toLocaleString()}</span>,
              sortValue: r => r.invoicedQty,
            },
            {
              key: 'avgPrice',
              header: 'Avg Unit Price',
              align: 'right',
              render: r => <span className="tabular-nums">{money(r.avgPrice)}</span>,
              sortValue: r => r.avgPrice,
            },
            {
              key: 'invoicedValue',
              header: 'Invoiced Value',
              align: 'right',
              render: r => <span className="tabular-nums font-bold">{money(r.invoicedValue)}</span>,
              sortValue: r => r.invoicedValue,
            },
          ]}
        />
      </SectionCard>
    </div>
  );
}
