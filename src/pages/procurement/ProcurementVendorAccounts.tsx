import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Building2,
  Download,
  FileText,
  HandCoins,
  Printer,
  Receipt,
  Wallet,
} from 'lucide-react';
import { ProcVendor } from '../../types';
import { useProcurementData } from '../../components/procurement/ProcurementContext';
import {
  DataTable,
  PageHeader,
  SectionCard,
  SelectInput,
  StatCard,
} from '../../components/procurement/ProcUi';
import { ProcNavigate } from '../../components/procurement/procNav';
import {
  VendorLedgerRow,
  downloadCsv,
  formatProcDate,
  getVendorLedger,
  money,
  num,
  printProcurementView,
  round2,
  sumBy,
} from '../../lib/procurementLogic';

function VendorSelect({
  vendors,
  value,
  onChange,
}: {
  vendors: ProcVendor[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <SelectInput
      className="!w-full sm:!w-80"
      value={value}
      onChange={e => onChange(e.target.value)}
      aria-label="Select vendor"
    >
      {vendors.length === 0 && <option value="">No vendors registered</option>}
      {vendors.map(v => (
        <option key={v.id} value={v.id}>
          {v.name} ({v.code})
        </option>
      ))}
    </SelectInput>
  );
}

// ============================================================================
// VENDOR LEDGERS
// ============================================================================

export function VendorLedgersPage({
  navigate,
  params,
}: {
  navigate: ProcNavigate;
  params?: Record<string, any>;
}) {
  const { vendors, invoices, payments, settings } = useProcurementData();
  const [selectedVendorId, setSelectedVendorId] = useState(params?.vendorId || '');

  useEffect(() => {
    if (params?.vendorId) setSelectedVendorId(params.vendorId);
  }, [params?.vendorId]);

  const sortedVendors = useMemo(
    () => [...vendors].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [vendors]
  );

  const activeVendor =
    sortedVendors.find(v => v.id === selectedVendorId) || sortedVendors[0] || undefined;

  const ledger = useMemo(
    () =>
      activeVendor
        ? getVendorLedger(activeVendor, invoices, payments)
        : { rows: [], totalInvoiced: 0, totalPaid: 0, balance: 0 },
    [activeVendor, invoices, payments]
  );

  const balancesByVendor = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of vendors) {
      if (!v.id) continue;
      map.set(v.id, getVendorLedger(v, invoices, payments).balance);
    }
    return map;
  }, [vendors, invoices, payments]);

  const rows = ledger.rows;

  const exportCsv = () => {
    if (!activeVendor) return;
    downloadCsv(
      `vendor-ledger-${(activeVendor.code || activeVendor.name || 'vendor').toLowerCase()}.csv`,
      rows.map(r => ({
        Date: r.type === 'Opening' ? 'Opening' : r.date,
        Type: r.type,
        Reference: r.reference,
        Description: r.description,
        Debit: r.debit,
        Credit: r.credit,
        Balance: r.balance,
        Status: r.status || '',
      }))
    );
  };

  return (
    <div>
      <PageHeader
        icon={BookOpen}
        title="Vendor Ledgers"
        subtitle="Track amounts invoiced by suppliers, payments made and the running payable balance for each vendor"
        actions={
          <>
            <button type="button" className="proc-btn proc-btn-ghost" onClick={printProcurementView}>
              <Printer className="w-4 h-4" />
              Print
            </button>
            <button type="button" className="proc-btn proc-btn-ghost" onClick={exportCsv} disabled={!activeVendor}>
              <Download className="w-4 h-4" />
              Export CSV
            </button>
            {activeVendor && (
              <button
                type="button"
                className="proc-btn proc-btn-soft"
                onClick={() => navigate('payments', { action: 'new', vendorId: activeVendor.id })}
              >
                <HandCoins className="w-4 h-4" />
                Record Payment
              </button>
            )}
          </>
        }
      />

      {sortedVendors.length === 0 ? (
        <div className="proc-panel p-10 text-center">
          <div className="proc-accent-soft w-12 h-12 rounded-2xl flex items-center justify-center mx-auto mb-3">
            <Building2 className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold proc-text">No vendors registered</h3>
          <p className="text-xs proc-muted mt-1">
            Add your suppliers under Vendors to start building payable ledgers.
          </p>
          <button
            type="button"
            className="proc-btn proc-btn-primary mt-4"
            onClick={() => navigate('vendors')}
          >
            Go to Vendors
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="proc-panel p-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <span className="text-xs font-bold uppercase tracking-wider proc-muted">Vendor Ledger</span>
            <VendorSelect
              vendors={sortedVendors}
              value={activeVendor?.id || ''}
              onChange={setSelectedVendorId}
            />
            {activeVendor && (
              <span className="text-xs proc-muted sm:ml-auto">
                {activeVendor.code} · {activeVendor.category} · Terms {num(activeVendor.paymentTerms)} days
              </span>
            )}
          </div>

          {activeVendor && (
            <>
              <div className="hidden print:block mb-4">
                <h1 className="text-xl font-extrabold">{settings.companyName}</h1>
                <p className="text-sm">Vendor Ledger — {activeVendor.name} ({activeVendor.code})</p>
                <p className="text-xs">Currency: {settings.currency}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                <StatCard
                  label="Opening Balance"
                  value={money(num(activeVendor.openingBalance))}
                  sub="Brought forward"
                  icon={FileText}
                  tone="sky"
                />
                <StatCard
                  label="Total Invoiced"
                  value={money(ledger.totalInvoiced)}
                  sub="Submitted invoices"
                  icon={Receipt}
                  tone="indigo"
                />
                <StatCard
                  label="Total Paid"
                  value={money(ledger.totalPaid)}
                  sub="Submitted & cleared payments"
                  icon={HandCoins}
                  tone="accent"
                />
                <StatCard
                  label="Closing Balance Payable"
                  value={money(ledger.balance)}
                  sub={ledger.balance > 0.01 ? 'Amount owed to vendor' : ledger.balance < -0.01 ? 'Advance / credit with vendor' : 'Settled'}
                  icon={Wallet}
                  tone={ledger.balance > 0.01 ? 'amber' : 'accent'}
                />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <SectionCard
                  title={`Ledger — ${activeVendor.name}`}
                  description={`${rows.length} ledger entr${rows.length === 1 ? 'y' : 'ies'}`}
                  icon={BookOpen}
                  className="xl:col-span-2"
                  padded
                >
                  <DataTable<VendorLedgerRow>
                    rows={rows}
                    rowKey={r => r.key}
                    pageSize={10}
                    searchPlaceholder="Search ledger by reference, description or type…"
                    searchText={r => `${r.date} ${r.type} ${r.reference} ${r.description} ${r.status || ''}`}
                    onRowClick={r => {
                      if (!r.docId) return;
                      if (r.docKind === 'invoice') navigate('purchaseInvoiceDetail', { id: r.docId });
                      else if (r.docKind === 'payment') navigate('payments', { id: r.docId });
                    }}
                    emptyTitle="No ledger activity"
                    emptyMessage="Submit supplier invoices or payments to populate this vendor ledger."
                    columns={[
                      {
                        key: 'date',
                        header: 'Date',
                        render: r => (r.type === 'Opening' ? <span className="proc-muted">Opening</span> : formatProcDate(r.date)),
                        sortValue: r => r.date || '',
                      },
                      {
                        key: 'type',
                        header: 'Type',
                        render: r => (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                              r.type === 'Invoice'
                                ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                                : r.type === 'Payment'
                                  ? 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300'
                                  : 'bg-slate-500/10 border-slate-500/25 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {r.type}
                          </span>
                        ),
                        sortValue: r => r.type,
                      },
                      {
                        key: 'reference',
                        header: 'Reference',
                        render: r => <span className="font-semibold whitespace-nowrap">{r.reference}</span>,
                        sortValue: r => r.reference,
                      },
                      {
                        key: 'description',
                        header: 'Description',
                        render: r => (
                          <div>
                            <p className="text-xs">{r.description}</p>
                            {r.status && <p className="text-[11px] proc-muted">{r.status}</p>}
                          </div>
                        ),
                        sortValue: r => r.description,
                      },
                      {
                        key: 'debit',
                        header: 'Debit (Paid)',
                        align: 'right',
                        render: r => (
                          <span className="tabular-nums">{r.debit ? money(r.debit) : '—'}</span>
                        ),
                        sortValue: r => r.debit,
                      },
                      {
                        key: 'credit',
                        header: 'Credit (Invoiced)',
                        align: 'right',
                        render: r => (
                          <span className="tabular-nums">{r.credit ? money(r.credit) : '—'}</span>
                        ),
                        sortValue: r => r.credit,
                      },
                      {
                        key: 'balance',
                        header: 'Balance',
                        align: 'right',
                        render: r => (
                          <span className="tabular-nums font-bold">{money(r.balance)}</span>
                        ),
                        sortValue: r => r.balance,
                      },
                    ]}
                  />
                </SectionCard>

                <SectionCard
                  title="All Vendor Balances"
                  description="Payable position per supplier"
                  icon={Building2}
                  padded={false}
                >
                  <div className="divide-y proc-divider max-h-[560px] overflow-y-auto proc-scroll">
                    {sortedVendors.map(v => {
                      const bal = v.id ? balancesByVendor.get(v.id) || 0 : 0;
                      const active = v.id === activeVendor.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => v.id && setSelectedVendorId(v.id)}
                          className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                            active ? 'bg-[var(--proc-hover)]' : 'hover:bg-[var(--proc-hover)]'
                          }`}
                        >
                          <span className="min-w-0">
                            <span
                              className={`block text-xs font-bold truncate ${
                                active ? 'proc-accent' : 'proc-text'
                              }`}
                            >
                              {v.name}
                            </span>
                            <span className="block text-[11px] proc-muted">
                              {v.code} · {v.status}
                            </span>
                          </span>
                          <span
                            className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                              bal > 0.01 ? 'text-amber-600 dark:text-amber-300' : 'proc-muted'
                            }`}
                          >
                            {money(bal)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </SectionCard>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// VENDOR STATEMENTS
// ============================================================================

interface StatementRow {
  key: string;
  date: string;
  type: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  docId?: string;
  docKind?: 'invoice' | 'payment';
  synthetic?: boolean;
}

export function VendorStatementsPage({
  navigate,
  params,
}: {
  navigate: ProcNavigate;
  params?: Record<string, any>;
}) {
  const { vendors, invoices, payments, settings } = useProcurementData();
  const [selectedVendorId, setSelectedVendorId] = useState(params?.vendorId || '');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  useEffect(() => {
    if (params?.vendorId) setSelectedVendorId(params.vendorId);
  }, [params?.vendorId]);

  const sortedVendors = useMemo(
    () => [...vendors].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [vendors]
  );

  const activeVendor =
    sortedVendors.find(v => v.id === selectedVendorId) || sortedVendors[0] || undefined;

  const statement = useMemo(() => {
    if (!activeVendor) {
      return {
        rows: [] as StatementRow[],
        openingBalance: 0,
        invoicedInPeriod: 0,
        paidInPeriod: 0,
        closingBalance: 0,
      };
    }
    const ledger = getVendorLedger(activeVendor, invoices, payments);
    const opening = num(activeVendor.openingBalance);
    const txRows = ledger.rows.filter(r => r.type !== 'Opening');
    const beforeFrom = fromDate ? txRows.filter(r => r.date < fromDate) : [];
    const openingAtStart = round2(
      opening + sumBy(beforeFrom, r => num(r.credit) - num(r.debit))
    );
    const periodRows = txRows.filter(
      r => (!fromDate || r.date >= fromDate) && (!toDate || r.date <= toDate)
    );

    const rows: StatementRow[] = [
      {
        key: 'bf',
        date: fromDate || '',
        type: 'Opening',
        reference: 'B/F',
        description: fromDate
          ? `Balance brought forward at ${formatProcDate(fromDate)}`
          : 'Opening balance brought forward',
        debit: 0,
        credit: 0,
        balance: openingAtStart,
        synthetic: true,
      },
    ];

    let running = openingAtStart;
    for (const r of periodRows) {
      running = round2(running + num(r.credit) - num(r.debit));
      rows.push({
        key: r.key,
        date: r.date,
        type: r.type,
        reference: r.reference,
        description: r.description,
        debit: r.debit,
        credit: r.credit,
        balance: running,
        docId: r.docId,
        docKind: r.docKind,
      });
    }

    const invoicedInPeriod = sumBy(periodRows.filter(r => r.type === 'Invoice'), r => r.credit);
    const paidInPeriod = sumBy(periodRows.filter(r => r.type === 'Payment'), r => r.debit);

    return {
      rows,
      openingBalance: openingAtStart,
      invoicedInPeriod,
      paidInPeriod,
      closingBalance: running,
    };
  }, [activeVendor, invoices, payments, fromDate, toDate]);

  const exportCsv = () => {
    if (!activeVendor) return;
    downloadCsv(
      `vendor-statement-${(activeVendor.code || activeVendor.name || 'vendor').toLowerCase()}.csv`,
      statement.rows.map(r => ({
        Date: r.synthetic ? (fromDate || 'Opening') : r.date,
        Type: r.type,
        Reference: r.reference,
        Description: r.description,
        Debit: r.debit,
        Credit: r.credit,
        Balance: r.balance,
      }))
    );
  };

  const clearPeriod = () => {
    setFromDate('');
    setToDate('');
  };

  return (
    <div>
      <PageHeader
        icon={FileText}
        title="Vendor Statements"
        subtitle="Generate period statements showing opening balances, invoices, payments and closing payables for any supplier"
        actions={
          <>
            <button type="button" className="proc-btn proc-btn-ghost" onClick={printProcurementView}>
              <Printer className="w-4 h-4" />
              Print
            </button>
            <button
              type="button"
              className="proc-btn proc-btn-ghost"
              onClick={exportCsv}
              disabled={!activeVendor}
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
          </>
        }
      />

      {sortedVendors.length === 0 ? (
        <div className="proc-panel p-10 text-center">
          <div className="proc-accent-soft w-12 h-12 rounded-2xl flex items-center justify-center mx-auto mb-3">
            <FileText className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold proc-text">No vendors registered</h3>
          <p className="text-xs proc-muted mt-1">
            Add your suppliers under Vendors to generate account statements.
          </p>
          <button
            type="button"
            className="proc-btn proc-btn-primary mt-4"
            onClick={() => navigate('vendors')}
          >
            Go to Vendors
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="proc-panel p-4 flex flex-col lg:flex-row lg:items-end gap-3">
            <div className="flex-1 min-w-0">
              <label className="proc-label">Vendor</label>
              <VendorSelect
                vendors={sortedVendors}
                value={activeVendor?.id || ''}
                onChange={setSelectedVendorId}
              />
            </div>
            <div className="w-full sm:w-44">
              <label className="proc-label" htmlFor="stmt-from">
                From Date
              </label>
              <input
                id="stmt-from"
                type="date"
                value={fromDate}
                onChange={e => setFromDate(e.target.value)}
                className="proc-input"
              />
            </div>
            <div className="w-full sm:w-44">
              <label className="proc-label" htmlFor="stmt-to">
                To Date
              </label>
              <input
                id="stmt-to"
                type="date"
                value={toDate}
                onChange={e => setToDate(e.target.value)}
                className="proc-input"
              />
            </div>
            {(fromDate || toDate) && (
              <button type="button" className="proc-btn proc-btn-ghost" onClick={clearPeriod}>
                Clear Period
              </button>
            )}
          </div>

          {activeVendor && (
            <>
              <div className="hidden print:block mb-4">
                <h1 className="text-xl font-extrabold">{settings.companyName}</h1>
                <h2 className="text-base font-bold">Vendor Statement of Account</h2>
                <p className="text-sm">
                  {activeVendor.name} ({activeVendor.code})
                </p>
                <p className="text-xs">
                  Period: {fromDate ? formatProcDate(fromDate) : 'All time'} —{' '}
                  {toDate ? formatProcDate(toDate) : 'Present'} · Currency: {settings.currency}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                <StatCard
                  label="Opening Balance"
                  value={money(statement.openingBalance)}
                  sub={
                    fromDate
                      ? `Brought forward at ${formatProcDate(fromDate)}`
                      : 'Opening balance'
                  }
                  icon={FileText}
                  tone="sky"
                />
                <StatCard
                  label="Invoiced in Period"
                  value={money(statement.invoicedInPeriod)}
                  sub="Submitted supplier invoices"
                  icon={Receipt}
                  tone="indigo"
                />
                <StatCard
                  label="Paid in Period"
                  value={money(statement.paidInPeriod)}
                  sub="Submitted & cleared payments"
                  icon={HandCoins}
                  tone="accent"
                />
                <StatCard
                  label="Closing Balance"
                  value={money(statement.closingBalance)}
                  sub={toDate ? `As at ${formatProcDate(toDate)}` : 'Current payable'}
                  icon={Wallet}
                  tone={statement.closingBalance > 0.01 ? 'amber' : 'accent'}
                />
              </div>

              <SectionCard
                title={`Statement of Account — ${activeVendor.name}`}
                description={
                  fromDate || toDate
                    ? `${fromDate ? formatProcDate(fromDate) : 'Start'} to ${toDate ? formatProcDate(toDate) : 'Present'}`
                    : 'All ledger transactions'
                }
                icon={FileText}
                padded
              >
                <DataTable<StatementRow>
                  rows={statement.rows}
                  rowKey={r => r.key}
                  pageSize={12}
                  searchPlaceholder="Search statement by reference, description or type…"
                  searchText={r => `${r.date} ${r.type} ${r.reference} ${r.description}`}
                  onRowClick={r => {
                    if (r.synthetic || !r.docId) return;
                    if (r.docKind === 'invoice') navigate('purchaseInvoiceDetail', { id: r.docId });
                    else if (r.docKind === 'payment') navigate('payments', { id: r.docId });
                  }}
                  emptyTitle="No statement activity"
                  emptyMessage="No posted invoices or payments fall within the selected period."
                  columns={[
                    {
                      key: 'date',
                      header: 'Date',
                      sortable: false,
                      render: r =>
                        r.synthetic ? (
                          <span className="proc-muted">B/F</span>
                        ) : (
                          formatProcDate(r.date)
                        ),
                    },
                    {
                      key: 'type',
                      header: 'Type',
                      sortable: false,
                      render: r => (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                            r.type === 'Invoice'
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                              : r.type === 'Payment'
                                ? 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300'
                                : 'bg-slate-500/10 border-slate-500/25 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {r.type}
                        </span>
                      ),
                    },
                    {
                      key: 'reference',
                      header: 'Reference',
                      sortable: false,
                      render: r => <span className="font-semibold whitespace-nowrap">{r.reference}</span>,
                    },
                    {
                      key: 'description',
                      header: 'Description',
                      sortable: false,
                      render: r => <span className="text-xs">{r.description}</span>,
                    },
                    {
                      key: 'debit',
                      header: 'Debit (Paid)',
                      align: 'right',
                      sortable: false,
                      render: r => (
                        <span className="tabular-nums">{r.debit ? money(r.debit) : '—'}</span>
                      ),
                    },
                    {
                      key: 'credit',
                      header: 'Credit (Invoiced)',
                      align: 'right',
                      sortable: false,
                      render: r => (
                        <span className="tabular-nums">{r.credit ? money(r.credit) : '—'}</span>
                      ),
                    },
                    {
                      key: 'balance',
                      header: 'Balance',
                      align: 'right',
                      sortable: false,
                      render: r => (
                        <span className="tabular-nums font-bold">{money(r.balance)}</span>
                      ),
                    },
                  ]}
                />

                <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-1 mt-4 pt-3 border-t proc-divider text-xs">
                  <span className="proc-muted">
                    Opening: <strong className="proc-text">{money(statement.openingBalance)}</strong>
                  </span>
                  <span className="proc-muted">
                    Invoiced: <strong className="proc-text">{money(statement.invoicedInPeriod)}</strong>
                  </span>
                  <span className="proc-muted">
                    Paid: <strong className="proc-text">{money(statement.paidInPeriod)}</strong>
                  </span>
                  <span className="proc-muted">
                    Closing:{' '}
                    <strong className="proc-accent">{money(statement.closingBalance)}</strong>
                  </span>
                </div>
              </SectionCard>
            </>
          )}
        </div>
      )}
    </div>
  );
}
