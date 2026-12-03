import { formatDate, formatMoney } from '../../lib/format';
import { type Expense, type ExpenseStats } from './expenses-api';

/** Words of the printed report, translated by the screen that prints it. */
export interface ReportLabels {
  title: string;
  total: string;
  validated: string;
  pending: string;
  count: string;
  byType: string;
  account: string;
  type: string;
  amount: string;
  details: string;
  date: string;
  description: string;
  status: string;
}

/**
 * Monthly report of the expenses as a printable PDF (US-29), built in the browser from the
 * analysis and the list of the month. Ink on paper, whatever the theme of the screen.
 */
export async function downloadExpenseReport(
  input: {
    schoolName: string;
    monthLabel: string;
    fileName: string;
    stats: ExpenseStats;
    expenses: Expense[];
    statusLabel: (expense: Expense) => string;
  },
  labels: ReportLabels,
  locale: string,
): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const { stats } = input;
  const money = (amount: string): string =>
    // jsPDF's core fonts have no narrow no-break space: plain spaces group the thousands.
    formatMoney(amount, stats.currencyCode, locale).replace(/\s/g, ' ');
  const document = new jsPDF({ format: 'a4' });
  document.setFontSize(15);
  document.text(input.schoolName, 14, 16);
  document.setFontSize(12);
  document.text(`${labels.title} - ${input.monthLabel}`, 14, 25);
  autoTable(document, {
    startY: 31,
    theme: 'plain',
    styles: { fontSize: 10, cellPadding: 1.2 },
    body: [
      [labels.total, money(stats.totalAmount)],
      [labels.validated, money(stats.validatedAmount)],
      [labels.pending, money(stats.pendingAmount)],
      [labels.count, String(stats.count)],
    ],
    columnStyles: { 0: { cellWidth: 60 }, 1: { fontStyle: 'bold' } },
  });
  const after = (): number =>
    ((document as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60) +
    10;
  document.setFontSize(11);
  document.text(labels.byType, 14, after());
  autoTable(document, {
    startY: after() + 3,
    styles: { fontSize: 9 },
    headStyles: { fillColor: [60, 60, 60] },
    head: [[labels.account, labels.type, labels.count, labels.amount]],
    body: stats.byType.map((type) => [
      type.accountCode,
      type.name,
      String(type.count),
      money(type.amount),
    ]),
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } },
  });
  document.setFontSize(11);
  document.text(labels.details, 14, after());
  autoTable(document, {
    startY: after() + 3,
    styles: { fontSize: 8.5 },
    headStyles: { fillColor: [60, 60, 60] },
    head: [[labels.date, labels.description, labels.type, labels.status, labels.amount]],
    body: input.expenses.map((expense) => [
      formatDate(expense.spentOn, locale) ?? expense.spentOn,
      expense.description,
      expense.typeName,
      input.statusLabel(expense),
      money(expense.amount),
    ]),
    columnStyles: { 4: { halign: 'right' } },
  });
  document.save(input.fileName);
}
