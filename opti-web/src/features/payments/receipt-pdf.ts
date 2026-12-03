import { formatDate, formatMoney } from '../../lib/format';
import { type Receipt } from './payments-api';

/** Words of the printed receipt, translated by the screen that prints it. */
export interface ReceiptLabels {
  title: string;
  number: string;
  date: string;
  student: string;
  registrationNumber: string;
  class: string;
  year: string;
  fee: string;
  amount: string;
  total: string;
  method: string;
  reference: string;
  remaining: string;
  agent: string;
  status: string;
  backdated: string;
}

/**
 * The receipt as a printable PDF (US-20), built in the browser from what the API says of the
 * payment. Ink on paper: the file is the same whatever the theme of the screen.
 */
export async function downloadReceipt(
  receipt: Receipt,
  labels: ReceiptLabels,
  words: { method: string; status: string },
  locale: string,
): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const money = (amount: string): string =>
    // jsPDF's core fonts have no narrow no-break space: plain spaces group the thousands.
    formatMoney(amount, receipt.currencyCode, locale).replace(/\s/g, ' ');
  const document = new jsPDF({ format: 'a5' });
  document.setFontSize(15);
  document.text(receipt.schoolName, 14, 16);
  document.setFontSize(12);
  document.text(`${labels.title} ${receipt.receiptNumber}`, 14, 25);
  document.setFontSize(9.5);
  const facts: [string, string][] = [
    [labels.date, formatDate(receipt.paidOn, locale) ?? receipt.paidOn],
    [labels.student, receipt.studentName],
    [labels.registrationNumber, receipt.registrationNumber],
    [labels.class, `${receipt.className} (${labels.year} ${receipt.schoolYearLabel})`],
    [
      labels.method,
      [words.method, receipt.mobileOperator, receipt.transactionReference]
        .filter(Boolean)
        .join(' - '),
    ],
    [labels.status, receipt.isBackdated ? `${words.status} (${labels.backdated})` : words.status],
  ];
  facts.forEach(([label, value], index) => {
    document.text(`${label} : ${value}`, 14, 33 + index * 5.5);
  });
  autoTable(document, {
    startY: 33 + facts.length * 5.5 + 2,
    head: [[labels.fee, labels.amount]],
    body: receipt.lines.map((line) => [line.name, money(line.amount)]),
    foot: [
      [labels.total, money(receipt.amount)],
      [labels.remaining, money(receipt.remainingAmount)],
    ],
    styles: { fontSize: 9.5 },
    columnStyles: { 1: { halign: 'right' } },
    headStyles: { fillColor: [60, 60, 60] },
    footStyles: { fillColor: [235, 235, 235], textColor: [20, 20, 20], halign: 'right' },
  });
  const last = (document as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  document.text(`${labels.agent} : ${receipt.recordedBy}`, 14, (last?.finalY ?? 120) + 10);
  document.save(`${receipt.receiptNumber}.pdf`);
}
