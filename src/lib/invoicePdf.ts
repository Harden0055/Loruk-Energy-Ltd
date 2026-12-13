import jsPDF from 'jspdf';
import { getLogoDataUrl } from './logo';
import { CustomerInvoice, DeliveryNote, PaymentAccount } from '../types';
import { defaultPaymentAccount, formatDeliveryNoteNumber, formatInvoiceNumber } from './documents';
import { formatReportDate } from './utils';
import { formatProductLabel } from './productCatalog';

const BLUE: [number, number, number] = [53, 97, 159];
const ORANGE: [number, number, number] = [226, 100, 70];
const DARK: [number, number, number] = [24, 24, 27];
const MUTED: [number, number, number] = [90, 90, 96];

const PAGE_WIDTH = 595.5;

const wholeAndCents = (value: number): { whole: string; cents: string } => {
  const amount = Number(value) || 0;
  const whole = Math.floor(Math.abs(amount));
  const cents = Math.round((Math.abs(amount) - whole) * 100);
  return {
    whole: whole.toLocaleString('en-US'),
    cents: String(cents).padStart(2, '0')
  };
};

const formatQty = (value: number) =>
  Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

const formatRate = (value: number) =>
  Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

const formatPdfDate = (value: number) => {
  const date = value ? new Date(value) : new Date();
  return formatReportDate(date);
};

const safeFileName = (value: string) =>
  (value || 'document')
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'document';

const drawCompanyHeader = async (doc: jsPDF, title: string) => {
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, PAGE_WIDTH, 160, 'F');

  try {
    const logoData = await getLogoDataUrl();
    doc.addImage(logoData, 'PNG', 45, 28, 96, 96);
  } catch (err) {
    console.warn('Invoice logo could not be drawn', err);
  }

  doc.setDrawColor(...BLUE);
  doc.setLineWidth(1.2);
  doc.line(157, 40, 157, 125);

  doc.setTextColor(...BLUE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('LORUK ENERGY LIMITED', 166, 60);

  doc.setTextColor(...BLUE);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('Dealers in: All Fuels, Lubes, LPG Gas', 166, 82);
  doc.text('Fuel Dispensing Pumps & Underground Tanks', 166, 100);
  doc.text('Tel: +254 726 962 226 | +254 728 922 401', 166, 118);
  doc.text('Email: lorukenergy@gmail.com', 166, 136);

  doc.setTextColor(...BLUE);
  doc.setFontSize(24);
  doc.text(title, 52, 200);
};

const drawNumberBox = (doc: jsPDF, numberLabel: string, date: number) => {
  doc.setFillColor(...BLUE);
  doc.roundedRect(390, 170, 160, 46, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(`No: ${numberLabel}`, 399, 188);
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.4);
  doc.line(399, 194, 541, 194);
  doc.text(`Date: ${formatPdfDate(date)}`, 399, 207);
};

const drawCustomerLine = (doc: jsPDF, customerName: string) => {
  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11.5);
  doc.text('M/s.', 52, 262);

  doc.setFont('helvetica', 'bold');
  doc.text(customerName || 'Unknown Customer', 82, 262);

  const nameWidth = doc.getTextWidth(customerName || 'Unknown Customer');
  doc.setDrawColor(140, 140, 146);
  doc.setLineWidth(0.5);
  doc.setLineDashPattern([1, 2], 0);
  doc.line(85 + nameWidth, 263, 545, 263);
  doc.setLineDashPattern([], 0);
};

const drawDeliveryLine = (doc: jsPDF, leftText: string, rightText: string) => {
  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(leftText, 52, 291);
  doc.text(rightText, 345, 291);

  doc.setDrawColor(140, 140, 146);
  doc.setLineWidth(0.5);
  doc.setLineDashPattern([1, 2], 0);
  doc.line(55 + doc.getTextWidth(leftText), 292, 330, 292);
  doc.line(348 + doc.getTextWidth(rightText), 292, 545, 292);
  doc.setLineDashPattern([], 0);
};

interface TableLine {
  qty: string;
  particulars: string;
  rate: string;
  whole: string;
  cents: string;
  total?: boolean;
}

const TABLE_X = 52;
const TABLE_W = 495;
const COL_BOUNDS = [52, 124, 332, 402, 492, 547];
const ROW_H = 22;

const drawTable = (doc: jsPDF, lines: TableLine[], total: { whole: string; cents: string }) => {
  const startY = 330;

  doc.setFillColor(...BLUE);
  doc.rect(TABLE_X, startY, TABLE_W, ROW_H, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  const headers = ['QTY', 'Particulars', '@', 'Kshs', 'Cts'];
  const headerAlign: Array<'center' | 'left' | 'right'> = ['center', 'center', 'center', 'center', 'center'];
  headers.forEach((header, index) => {
    const left = COL_BOUNDS[index];
    const right = COL_BOUNDS[index + 1];
    const x = headerAlign[index] === 'left' ? left + 8 : (left + right) / 2;
    doc.text(header, x, startY + ROW_H / 2 + 3.5, {
      align: headerAlign[index] === 'left' ? 'left' : 'center'
    });
  });

  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.8);
  doc.rect(TABLE_X, startY, TABLE_W, ROW_H, 'S');

  const rowCount = 10;
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
    const y = startY + ROW_H * (rowIndex + 1);
    doc.rect(TABLE_X, y, TABLE_W, ROW_H, 'S');

    const line = lines[rowIndex];
    if (line) {
      doc.setTextColor(...DARK);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      const textY = y + ROW_H / 2 + 3.5;
      doc.text(line.qty, (COL_BOUNDS[0] + COL_BOUNDS[1]) / 2, textY, { align: 'center' });
      doc.text(line.particulars, COL_BOUNDS[1] + 8, textY);
      doc.text(line.rate, (COL_BOUNDS[2] + COL_BOUNDS[3]) / 2, textY, { align: 'center' });
      doc.text(line.whole, COL_BOUNDS[4] - 8, textY, { align: 'right' });
      doc.text(line.cents, (COL_BOUNDS[4] + COL_BOUNDS[5]) / 2, textY, { align: 'center' });
    }
  }

  // Vertical column separators
  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.8);
  COL_BOUNDS.slice(1, -1).forEach(x => {
    doc.line(x, startY, x, startY + ROW_H * (rowCount + 1));
  });

  const totalY = startY + ROW_H * (rowCount + 1);
  doc.rect(TABLE_X, totalY, TABLE_W, ROW_H, 'S');
  COL_BOUNDS.slice(1, -1).forEach(x => {
    doc.line(x, totalY, x, totalY + ROW_H);
  });

  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('E&O.E', COL_BOUNDS[0] + 8, totalY + ROW_H / 2 + 3.5);

  doc.setTextColor(...BLUE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('TOTAL', (COL_BOUNDS[2] + COL_BOUNDS[3]) / 2, totalY + ROW_H / 2 + 3.5, {
    align: 'center'
  });

  doc.setTextColor(...DARK);
  doc.setFontSize(10.5);
  doc.text(total.whole, COL_BOUNDS[4] - 8, totalY + ROW_H / 2 + 3.5, { align: 'right' });
  doc.text(total.cents, (COL_BOUNDS[4] + COL_BOUNDS[5]) / 2, totalY + ROW_H / 2 + 3.5, {
    align: 'center'
  });

  return totalY + ROW_H;
};

const paymentDetailLines = (account?: PaymentAccount | null): string[] => {
  const record = account || defaultPaymentAccount();
  const lines = [
    record.accountName,
    record.bankName,
    record.branch,
    record.currency || 'KENYA SHILLINGS ACCOUNT'
  ].filter(Boolean) as string[];

  if (record.swiftCode) lines.push(`SWIFT CODE: ${record.swiftCode}`);
  if (record.accountNumber) lines.push(`ACCOUNT NUMBER: ${record.accountNumber}`);
  if (record.mpesaNumber) lines.push(`M-PESA NUMBER: ${record.mpesaNumber}`);

  return lines;
};

const drawPaymentDetails = (doc: jsPDF, startY: number, account?: PaymentAccount | null) => {
  doc.setTextColor(...BLUE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Payment Details', 52, startY);

  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);

  paymentDetailLines(account).forEach((line, index) => {
    doc.text(line, 52, startY + 22 + index * 19);
  });
};

const drawFooter = (doc: jsPDF) => {
  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  doc.text('ACCOUNTS ARE DUE ON DEMAND', PAGE_WIDTH / 2, 780, { align: 'center' });

  doc.setFillColor(...BLUE);
  doc.rect(42, 800, 512, 12, 'F');
};

/** Build and download the invoice PDF for one delivery invoice. */
export const generateInvoicePdf = async (
  invoice: CustomerInvoice,
  account?: PaymentAccount | null
): Promise<void> => {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  await drawCompanyHeader(doc, 'INVOICE');
  drawNumberBox(doc, formatInvoiceNumber(invoice.invoiceNumber), invoice.invoiceDate);

  drawCustomerLine(doc, invoice.customerName);
  drawDeliveryLine(
    doc,
    `Delivery No: ${invoice.deliveryNoteNumber || formatDeliveryNoteNumber(0)}`,
    `Invoice No: ${formatInvoiceNumber(invoice.invoiceNumber)}`
  );

  const { whole, cents } = wholeAndCents(invoice.amount);
  const total = wholeAndCents(invoice.amount);

  drawTable(
    doc,
    [
      {
        qty: formatQty(invoice.litres),
        particulars: invoice.litres > 0 ? `Litres ${formatProductLabel(invoice.productType)}` : formatProductLabel(invoice.productType),
        rate: formatRate(invoice.rate),
        whole,
        cents
      }
    ],
    total
  );

  drawPaymentDetails(doc, 600, account);
  drawFooter(doc);

  doc.save(
    `Invoice-${formatInvoiceNumber(invoice.invoiceNumber)}-${safeFileName(invoice.customerName)}.pdf`
  );
};

/** Build and download the delivery note PDF that accompanies an invoice. */
export const generateDeliveryNotePdf = async (
  note: DeliveryNote,
  account?: PaymentAccount | null
): Promise<void> => {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  await drawCompanyHeader(doc, 'DELIVERY NOTE');

  drawNumberBox(
    doc,
    note.noteNumberLabel || formatDeliveryNoteNumber(note.noteNumber),
    note.deliveryDate
  );

  drawCustomerLine(doc, note.customerName);
  drawDeliveryLine(
    doc,
    `Delivery No: ${note.noteNumberLabel || formatDeliveryNoteNumber(note.noteNumber)}`,
    `Invoice No: ${formatInvoiceNumber(note.invoiceNumber)}`
  );

  const { whole, cents } = wholeAndCents(note.amount);
  const total = wholeAndCents(note.amount);

  const tableEnd = drawTable(
    doc,
    [
      {
        qty: formatQty(note.litres),
        particulars: note.litres > 0 ? `Litres ${formatProductLabel(note.productType)}` : formatProductLabel(note.productType),
        rate: formatRate(note.rate),
        whole,
        cents
      }
    ],
    total
  );

  const signatureY = tableEnd + 34;
  doc.setTextColor(...MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text('Delivered by:', 52, signatureY);
  doc.text('Received by:', 330, signatureY);

  doc.setDrawColor(140, 140, 146);
  doc.setLineWidth(0.5);
  doc.setLineDashPattern([1, 2], 0);
  doc.line(120, signatureY + 1, 300, signatureY + 1);
  doc.line(402, signatureY + 1, 545, signatureY + 1);
  doc.setLineDashPattern([], 0);

  if (note.stationName) {
    doc.text(`Station: ${note.stationName}`, 52, signatureY + 24);
  }

  // Payment details are useful on the note too, so the customer can pay at once.
  if (account || note.invoiceNumber) {
    drawPaymentDetails(doc, signatureY + 50, account);
  }

  drawFooter(doc);
  doc.save(
    `Delivery-Note-${note.noteNumberLabel || formatDeliveryNoteNumber(note.noteNumber)}-${safeFileName(
      note.customerName
    )}.pdf`
  );
};
