/**
 * FuelSuite — Daily report for one station & date.
 *
 * A systematic recap of everything entered for a day: machine readings and
 * sales, LPG & accessory sales/purchases, expenses, debts given/paid, the
 * M-Pesa & cash reconciliation, fuel dip balances and the closing inventory.
 * Renders on screen and exports to PDF / Excel / CSV.
 */
import React, { useState } from 'react';
import { FileText, Download } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { setupPdfHeader, addPdfFooter } from '../../lib/pdfTemplate';
import { ExportFormatDialog } from '../../components/ExportFormatDialog';
import { FuelModal, ksh, fmtQty, fmtDate, exportFuelCsv, exportFuelXls } from './fuelShared';

export interface DailyReportReading {
  label: string;
  litresStart: number;
  litresStop: number;
  salesStart: number;
  salesStop: number;
  rate: number;
  litresSold: number;
  machineSales: number;
  expected: number;
  difference: number;
}

export interface DailyReportSale {
  productName: string;
  qty: number;
  total: number;
  payment: string;
}

export interface DailyReportPurchase {
  productName: string;
  qty: number;
  totalCost: number;
  supplier?: string;
  payment: string;
}

export interface DailyReportExpense {
  category: string;
  description?: string;
  amount: number;
  payment: string;
}

export interface DailyReportCredit {
  customerName: string;
  amount: number;
  note?: string;
}

export interface DailyReportInventory {
  name: string;
  category: string;
  unit: string;
  opening: number;
  sold: number;
  bought: number;
  closing: number;
}

export interface DailyReportData {
  stationName: string;
  dateKey: string;
  salespersonName?: string;
  recordedBy?: string;
  startSource?: string;
  readings: DailyReportReading[];
  sales: DailyReportSale[];
  salesQty: number;
  salesTotal: number;
  purchases: DailyReportPurchase[];
  purchaseQty: number;
  purchaseTotal: number;
  expenses: DailyReportExpense[];
  expensesTotal: number;
  debts: DailyReportCredit[];
  debtsTotal: number;
  repayments: DailyReportCredit[];
  repaymentsTotal: number;
  totalSales: number;
  dayTotal: number;
  mpesa: number;
  cashBroughtForward: number;
  deposited: number;
  transactionFee: number;
  expectedCash: number;
  countedCash: number;
  cashDifference: number;
  fuelBalanceSuper: number;
  fuelBalanceDiesel: number;
  inventory: DailyReportInventory[];
  note?: string;
}

const EMPTY = <p className="text-[11px] text-theme-text-muted py-1">Nothing recorded.</p>;

const ReportSection = ({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) => (
  <section className="rounded-lg border border-theme-border overflow-hidden">
    <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white/[0.03] border-b border-theme-border">
      <h4 className="text-[10px] font-black uppercase tracking-wider text-theme-text">{title}</h4>
      {right}
    </div>
    <div className="p-3">{children}</div>
  </section>
);

const KV = ({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 py-1 border-b border-white/[0.04] last:border-0">
    <span className="text-[11px] text-theme-text-muted">{label}</span>
    <span className={`text-[11px] font-mono text-right ${strong ? 'font-black text-theme-text' : 'font-semibold text-theme-text'}`}>{value}</span>
  </div>
);

function DataTable({ head, children, empty }: { head: string[]; children: React.ReactNode; empty?: boolean }) {
  if (empty) return EMPTY;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px]">
        <thead>
          <tr className="border-b border-theme-border text-[9px] uppercase tracking-wider text-theme-text-muted">
            {head.map((h, i) => (
              <th key={i} className={`px-2 py-1 font-bold whitespace-nowrap ${i > 0 ? 'text-right' : 'text-left'}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.04]">{children}</tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------
// Export helpers
// ------------------------------------------------------------------

const fileStamp = (r: DailyReportData) =>
  `daily_report_${(r.stationName || 'station').replace(/[^a-z0-9]+/gi, '_')}_${r.dateKey}`;

export function exportDailyReportPdf(r: DailyReportData) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = 18;

  const ensure = (space = 12) => { if (y + space > 268) { doc.addPage(); y = 18; } };

  const heading = (t: string) => {
    ensure(14);
    doc.setFillColor(238, 238, 241);
    doc.rect(14, y, 182, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(t.toUpperCase(), 17, y + 4.8);
    y += 9;
  };

  const table = (head: string[], body: (string | number)[][]) => {
    ensure(18);
    autoTable(doc, {
      startY: y,
      head: [head],
      body: body.length ? body : [['None recorded', ...head.slice(1).map(() => '')]],
      theme: 'grid',
      headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 7, lineColor: [205, 205, 205], lineWidth: 0.1 },
      bodyStyles: { textColor: [25, 25, 25], fontSize: 7, lineColor: [215, 215, 215], lineWidth: 0.1 },
      margin: { left: 14, right: 14 },
    });
    y = (doc as any).lastAutoTable.finalY + 6;
  };

  // Header banner (logo, company, date)
  setupPdfHeader({
    doc,
    title: 'Daily Fuel Report',
    leftBoxLines: ['Loruk Energy Limited', 'T/A FuelSuite Operations', 'P.O BOX 342', `Station: ${r.stationName || 'Unassigned'}`],
    rightBoxLines: [
      { label: 'Date :', value: fmtDate(r.dateKey) },
      { label: 'Salesperson :', value: r.salespersonName || '—' },
    ],
  }).then((startY) => {
    y = startY;

    heading('Record details');
    table(['Station', 'Date', 'Salesperson', 'Start source', 'Recorded by'], [[
      r.stationName || 'Unassigned', fmtDate(r.dateKey), r.salespersonName || '—', r.startSource || 'manual', r.recordedBy || '—',
    ]]);

    heading('Machine readings & sales');
    table(['Product', 'Litres (start → stop)', 'Litres sold', 'Sales (start → stop)', 'Machine sales', 'Expected', 'Difference'],
      r.readings.map(x => [
        x.label,
        `${fmtQty(x.litresStart)} → ${fmtQty(x.litresStop)}`,
        fmtQty(x.litresSold),
        `${fmtQty(x.salesStart)} → ${fmtQty(x.salesStop)}`,
        ksh(x.machineSales),
        ksh(x.expected),
        ksh(x.difference),
      ]));

    heading('LPG & accessory sales');
    table(['Product', 'Qty', 'Payment', 'Amount'], r.sales.map(s => [s.productName, fmtQty(s.qty), s.payment, ksh(s.total)]));

    heading('LPG & accessory purchases');
    table(['Product', 'Supplier', 'Qty', 'Amount'], r.purchases.map(p => [p.productName, p.supplier || '—', fmtQty(p.qty), ksh(p.totalCost)]));

    heading('Expenses');
    table(['Category', 'Description', 'Payment', 'Amount'], r.expenses.map(e => [e.category, e.description || '—', e.payment, ksh(e.amount)]));

    heading('Debts given');
    table(['Customer', 'Note', 'Amount'], r.debts.map(d => [d.customerName, d.note || '—', ksh(d.amount)]));

    heading('Paid debts');
    table(['Customer', 'Amount'], r.repayments.map(d => [d.customerName, ksh(d.amount)]));

    heading('Money & cash reconciliation');
    table(['Item', 'Amount'], [
      ['Total sales', ksh(r.totalSales)],
      ['Less expenses', ksh(-r.expensesTotal)],
      ['Less purchases', ksh(-r.purchaseTotal)],
      ['Less debts given', ksh(-r.debtsTotal)],
      ['Add paid debts', ksh(r.repaymentsTotal)],
      ['Day total', ksh(r.dayTotal)],
      ['Cash brought forward', ksh(r.cashBroughtForward)],
      ['Less M-Pesa', ksh(-r.mpesa)],
      ['Less bank deposits', ksh(-r.deposited)],
      ['Less transaction fees', ksh(-r.transactionFee)],
      ['Expected cash at hand', ksh(r.expectedCash)],
      ['Counted cash', ksh(r.countedCash)],
      ['Difference (loss / excess)', ksh(r.cashDifference)],
    ]);

    heading('Fuel balance (dip)');
    table(['Super / PMS left (L)', 'Diesel / AGO left (L)'], [[fmtQty(r.fuelBalanceSuper), fmtQty(r.fuelBalanceDiesel)]]);

    heading('Closing inventory');
    table(['Product', 'Category', 'Opening', 'Sold', 'Bought', 'Closing'], r.inventory.map(i => [
      i.name, i.category, fmtQty(i.opening), fmtQty(i.sold), fmtQty(i.bought), `${fmtQty(i.closing)} ${i.unit}`,
    ]));

    if (r.note) {
      heading('Note');
      ensure(12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(40, 40, 40);
      // @ts-ignore
      const lines = doc.splitTextToSize(r.note, 175);
      doc.text(lines, 16, y + 4);
      y += 6 + lines.length * 4;
    }

    addPdfFooter(doc, y, r.stationName, 'P.O BOX 342');
    doc.save(`${fileStamp(r)}.pdf`);
  });
}

function reportRows(r: DailyReportData): Record<string, any>[] {
  const rows: Record<string, any>[] = [];
  const push = (section: string, item: string, quantity: string | number, amount: string | number, extra = '') =>
    rows.push({ Section: section, Item: item, Quantity: quantity, Amount: amount, Extra: extra });

  push('Record', 'Station', '', '', r.stationName || 'Unassigned');
  push('Record', 'Date', '', '', fmtDate(r.dateKey));
  push('Record', 'Salesperson', '', '', r.salespersonName || '—');
  r.readings.forEach(x => push('Readings', x.label, `${fmtQty(x.litresSold)} L`, ksh(x.machineSales), `difference ${ksh(x.difference)}`));
  r.sales.forEach(s => push('LPG & accessory sales', s.productName, fmtQty(s.qty), ksh(s.total), s.payment));
  r.purchases.forEach(p => push('LPG & accessory purchases', p.productName, fmtQty(p.qty), ksh(p.totalCost), p.supplier || ''));
  r.expenses.forEach(e => push('Expenses', e.category, '1', ksh(e.amount), e.description || e.payment));
  r.debts.forEach(d => push('Debts given', d.customerName, '1', ksh(d.amount), d.note || ''));
  r.repayments.forEach(d => push('Paid debts', d.customerName, '1', ksh(d.amount), ''));
  push('Money', 'Total sales', '', ksh(r.totalSales));
  push('Money', 'Day total', '', ksh(r.dayTotal));
  push('Money', 'M-Pesa', '', ksh(r.mpesa));
  push('Money', 'Expected cash', '', ksh(r.expectedCash));
  push('Money', 'Counted cash', '', ksh(r.countedCash));
  push('Money', 'Difference', '', ksh(r.cashDifference));
  push('Dip', 'Super / PMS left', `${fmtQty(r.fuelBalanceSuper)} L`, '');
  push('Dip', 'Diesel / AGO left', `${fmtQty(r.fuelBalanceDiesel)} L`, '');
  r.inventory.forEach(i => push('Inventory', i.name, `${fmtQty(i.closing)} ${i.unit}`, '', `opening ${fmtQty(i.opening)} · sold ${fmtQty(i.sold)} · bought ${fmtQty(i.bought)}`));
  return rows;
}

export function exportDailyReportCsv(r: DailyReportData) {
  exportFuelCsv(fileStamp(r), reportRows(r));
}

export function exportDailyReportXls(r: DailyReportData) {
  const rows = reportRows(r);
  const headers = ['Section', 'Item', 'Quantity', 'Amount', 'Extra'];
  exportFuelXls(fileStamp(r), headers, rows.map(x => headers.map(h => x[h] ?? '')));
}

// ------------------------------------------------------------------
// On-screen report
// ------------------------------------------------------------------

export function FuelDailyReportModal({ report, onClose }: { report: DailyReportData | null; onClose: () => void }) {
  const [dialogOpen, setDialogOpen] = useState(false);
  if (!report) return null;
  const r = report;

  const handleExport = (format: 'pdf' | 'xls' | 'csv') => {
    if (format === 'pdf') exportDailyReportPdf(r);
    else if (format === 'csv') exportDailyReportCsv(r);
    else exportDailyReportXls(r);
  };

  return (
    <>
      <FuelModal
        title={`Daily report — ${r.stationName || 'Unassigned'} · ${fmtDate(r.dateKey)}`}
        icon={FileText}
        width="max-w-4xl"
        onClose={onClose}
        footer={
          <>
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-theme-text-muted hover:text-theme-text cursor-pointer">
              Close
            </button>
            <button
              type="button"
              onClick={() => setDialogOpen(true)}
              className="px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" /> Export report
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-theme-border bg-white/[0.02] p-3 text-[11px]">
          <div><p className="text-[9px] uppercase tracking-wider text-theme-text-muted">Station</p><p className="font-bold text-theme-text mt-0.5">{r.stationName || 'Unassigned'}</p></div>
          <div><p className="text-[9px] uppercase tracking-wider text-theme-text-muted">Date</p><p className="font-bold text-theme-text mt-0.5">{fmtDate(r.dateKey)}</p></div>
          <div><p className="text-[9px] uppercase tracking-wider text-theme-text-muted">Salesperson</p><p className="font-bold text-theme-text mt-0.5">{r.salespersonName || '—'}</p></div>
          <div><p className="text-[9px] uppercase tracking-wider text-theme-text-muted">Start source</p><p className="font-bold text-theme-text mt-0.5">{r.startSource || 'manual'}</p></div>
        </div>

        <ReportSection title="Machine readings & sales">
          <DataTable
            head={['Product', 'Litres start → stop', 'Litres sold', 'Sales start → stop', 'Machine sales', 'Expected', 'Difference']}
            empty={r.readings.length === 0}
          >
            {r.readings.map(x => (
              <tr key={x.label}>
                <td className="px-2 py-1 font-semibold text-theme-text">{x.label}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text-muted">{fmtQty(x.litresStart)} → {fmtQty(x.litresStop)}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text">{fmtQty(x.litresSold)} L</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text-muted">{fmtQty(x.salesStart)} → {fmtQty(x.salesStop)}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text">{ksh(x.machineSales)}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text-muted">{ksh(x.expected)}</td>
                <td className={`px-2 py-1 text-right font-mono ${x.difference < 0 ? 'text-red-400' : 'text-theme-text'}`}>{ksh(x.difference)}</td>
              </tr>
            ))}
          </DataTable>
        </ReportSection>

        <ReportSection title="LPG & accessory sales" right={<span className="text-[10px] font-mono text-theme-text-muted">{fmtQty(r.salesQty)} sold · {ksh(r.salesTotal)}</span>}>
          <DataTable head={['Product', 'Qty', 'Payment', 'Amount']} empty={r.sales.length === 0}>
            {r.sales.map((s, i) => (
              <tr key={`${s.productName}-${i}`}>
                <td className="px-2 py-1 text-theme-text">{s.productName}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text">{fmtQty(s.qty)}</td>
                <td className="px-2 py-1 text-right text-theme-text-muted">{s.payment}</td>
                <td className="px-2 py-1 text-right font-mono font-bold text-theme-text">{ksh(s.total)}</td>
              </tr>
            ))}
          </DataTable>
        </ReportSection>

        <ReportSection title="LPG & accessory purchases" right={<span className="text-[10px] font-mono text-theme-text-muted">{fmtQty(r.purchaseQty)} bought · {ksh(r.purchaseTotal)}</span>}>
          <DataTable head={['Product', 'Supplier', 'Qty', 'Amount']} empty={r.purchases.length === 0}>
            {r.purchases.map((p, i) => (
              <tr key={`${p.productName}-${i}`}>
                <td className="px-2 py-1 text-theme-text">{p.productName}</td>
                <td className="px-2 py-1 text-right text-theme-text-muted">{p.supplier || '—'}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text">{fmtQty(p.qty)}</td>
                <td className="px-2 py-1 text-right font-mono font-bold text-theme-text">{ksh(p.totalCost)}</td>
              </tr>
            ))}
          </DataTable>
        </ReportSection>

        <ReportSection title="Expenses" right={<span className="text-[10px] font-mono text-theme-text-muted">{r.expenses.length} · {ksh(r.expensesTotal)}</span>}>
          <DataTable head={['Category', 'Description', 'Payment', 'Amount']} empty={r.expenses.length === 0}>
            {r.expenses.map((e, i) => (
              <tr key={`${e.category}-${i}`}>
                <td className="px-2 py-1 text-theme-text">{e.category}</td>
                <td className="px-2 py-1 text-right text-theme-text-muted">{e.description || '—'}</td>
                <td className="px-2 py-1 text-right text-theme-text-muted">{e.payment}</td>
                <td className="px-2 py-1 text-right font-mono font-bold text-theme-text">{ksh(e.amount)}</td>
              </tr>
            ))}
          </DataTable>
        </ReportSection>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ReportSection title="Debts given" right={<span className="text-[10px] font-mono text-theme-text-muted">{ksh(r.debtsTotal)}</span>}>
            <DataTable head={['Customer', 'Amount']} empty={r.debts.length === 0}>
              {r.debts.map((d, i) => (
                <tr key={`${d.customerName}-${i}`}>
                  <td className="px-2 py-1 text-theme-text">{d.customerName}{d.note ? ` — ${d.note}` : ''}</td>
                  <td className="px-2 py-1 text-right font-mono font-bold text-theme-text">{ksh(d.amount)}</td>
                </tr>
              ))}
            </DataTable>
          </ReportSection>
          <ReportSection title="Paid debts" right={<span className="text-[10px] font-mono text-theme-text-muted">{ksh(r.repaymentsTotal)}</span>}>
            <DataTable head={['Customer', 'Amount']} empty={r.repayments.length === 0}>
              {r.repayments.map((d, i) => (
                <tr key={`${d.customerName}-${i}`}>
                  <td className="px-2 py-1 text-theme-text">{d.customerName}</td>
                  <td className="px-2 py-1 text-right font-mono font-bold text-theme-text">{ksh(d.amount)}</td>
                </tr>
              ))}
            </DataTable>
          </ReportSection>
        </div>

        <ReportSection title="Money & cash reconciliation">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            <div>
              <KV label="Total sales" value={ksh(r.totalSales)} strong />
              <KV label="Less expenses" value={ksh(-r.expensesTotal)} />
              <KV label="Less purchases" value={ksh(-r.purchaseTotal)} />
              <KV label="Less debts given" value={ksh(-r.debtsTotal)} />
              <KV label="Add paid debts" value={ksh(r.repaymentsTotal)} />
              <KV label="Day total" value={ksh(r.dayTotal)} strong />
            </div>
            <div>
              <KV label="Cash brought forward" value={ksh(r.cashBroughtForward)} />
              <KV label="Less M-Pesa" value={ksh(-r.mpesa)} />
              <KV label="Less bank deposits" value={ksh(-r.deposited)} />
              <KV label="Less transaction fees" value={ksh(-r.transactionFee)} />
              <KV label="Expected cash at hand" value={ksh(r.expectedCash)} strong />
              <KV label="Counted cash" value={ksh(r.countedCash)} />
              <KV
                label="Difference (loss / excess)"
                value={ksh(r.cashDifference)}
              />
            </div>
          </div>
          {r.countedCash > 0 && (
            <p className={`mt-2 text-[11px] font-bold ${Math.abs(r.cashDifference) <= 0.99 ? 'text-emerald-400' : r.cashDifference < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
              {Math.abs(r.cashDifference) <= 0.99 ? 'Cash check passes — counted matches expected.'
                : r.cashDifference < 0 ? `Short ${ksh(-r.cashDifference)} — counted is lower than expected.`
                : `Excess ${ksh(r.cashDifference)} — counted is higher than expected.`}
            </p>
          )}
        </ReportSection>

        <ReportSection title="Fuel balance (dip)">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md border border-theme-border bg-white/[0.02] px-3 py-2">
              <p className="text-[9px] uppercase tracking-wider text-theme-text-muted">Super / PMS left</p>
              <p className="text-sm font-mono font-bold text-theme-text mt-0.5">{fmtQty(r.fuelBalanceSuper)} L</p>
            </div>
            <div className="rounded-md border border-theme-border bg-white/[0.02] px-3 py-2">
              <p className="text-[9px] uppercase tracking-wider text-theme-text-muted">Diesel / AGO left</p>
              <p className="text-sm font-mono font-bold text-theme-text mt-0.5">{fmtQty(r.fuelBalanceDiesel)} L</p>
            </div>
          </div>
        </ReportSection>

        <ReportSection title="Closing inventory">
          <DataTable head={['Product', 'Category', 'Opening', 'Sold', 'Bought', 'Closing']} empty={r.inventory.length === 0}>
            {r.inventory.map((i, idx) => (
              <tr key={`${i.name}-${idx}`}>
                <td className="px-2 py-1 text-theme-text font-semibold">{i.name}</td>
                <td className="px-2 py-1 text-right text-theme-text-muted">{i.category}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text-muted">{fmtQty(i.opening)}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text-muted">{fmtQty(i.sold)}</td>
                <td className="px-2 py-1 text-right font-mono text-theme-text-muted">{fmtQty(i.bought)}</td>
                <td className="px-2 py-1 text-right font-mono font-bold text-theme-text">{fmtQty(i.closing)} {i.unit}</td>
              </tr>
            ))}
          </DataTable>
        </ReportSection>

        {r.note && (
          <ReportSection title="Note">
            <p className="text-[11px] text-theme-text">{r.note}</p>
          </ReportSection>
        )}
      </FuelModal>

      <ExportFormatDialog
        isOpen={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Export daily report"
        filename={fileStamp(r)}
        onExport={handleExport}
      />
    </>
  );
}

export default FuelDailyReportModal;
