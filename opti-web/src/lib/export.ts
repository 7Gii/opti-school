export type ExportFormat = 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
export const EXPORT_FORMATS: ExportFormat[] = ['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT'];

export type ExportCell = string | number | null;

export interface ExportSheet {
  /** Title printed above the table, and base of the file name. */
  title: string;
  headers: string[];
  rows: ExportCell[][];
  locale: string;
}

/**
 * A text cell that a spreadsheet would run as a formula is opened with an apostrophe (CSV
 * injection): a name typed by a user never becomes a formula.
 */
export const safeText = (cell: ExportCell): ExportCell =>
  typeof cell === 'string' && /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;

const text = (cell: ExportCell): string => (cell === null ? '' : String(cell));

/** CSV as the spreadsheets of the locale open it: semicolons in French, commas otherwise. */
export function toCsv(sheet: ExportSheet): string {
  const separator = sheet.locale.startsWith('fr') ? ';' : ',';
  const quote = (cell: ExportCell): string => {
    const value = text(safeText(cell));
    return /["\n\r;,]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  };
  return [sheet.headers, ...sheet.rows].map((row) => row.map(quote).join(separator)).join('\r\n');
}

/** Tab-separated, as a spreadsheet pastes it. */
export const toClipboardText = (sheet: ExportSheet): string =>
  [sheet.headers, ...sheet.rows]
    .map((row) => row.map((cell) => text(safeText(cell)).replace(/[\t\n\r]+/g, ' ')).join('\t'))
    .join('\n');

const fileName = (sheet: ExportSheet, extension: string): string =>
  `${
    sheet.title
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'export'
  }.${extension}`;

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Prints the table from a frame of its own: the screen around it stays out of the paper. */
function print(sheet: ExportSheet): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  document.body.append(frame);
  const page = frame.contentDocument;
  if (!page) return;
  const style = page.createElement('style');
  style.textContent =
    'body{font:12px sans-serif;margin:16px}h1{font-size:16px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left}';
  page.head.append(style);
  const title = page.createElement('h1');
  title.textContent = sheet.title;
  const table = page.createElement('table');
  // Built with textContent only: a cell never reaches the page as markup.
  for (const [index, cells] of [sheet.headers, ...sheet.rows].entries()) {
    const row = table.insertRow();
    for (const cell of cells) {
      const element = page.createElement(index === 0 ? 'th' : 'td');
      element.textContent = text(cell);
      row.append(element);
    }
  }
  page.body.append(title, table);
  frame.contentWindow?.addEventListener('afterprint', () => frame.remove());
  frame.contentWindow?.print();
}

/**
 * Sends the sheet out in the asked format. The spreadsheet and PDF writers are loaded on the
 * first export only, so they do not weigh on the screens.
 */
export async function exportSheet(format: ExportFormat, sheet: ExportSheet): Promise<void> {
  if (format === 'COPY') {
    await navigator.clipboard.writeText(toClipboardText(sheet));
  } else if (format === 'CSV') {
    // The byte order mark tells the spreadsheet the file is UTF-8 (accents).
    download(
      new Blob(['﻿', toCsv(sheet)], { type: 'text/csv;charset=utf-8' }),
      fileName(sheet, 'csv'),
    );
  } else if (format === 'XLSX') {
    const { default: writeExcelFile } = await import('write-excel-file/browser');
    const header = sheet.headers.map((value) => ({ value, fontWeight: 'bold' as const }));
    const body = sheet.rows.map((row) => row.map((cell) => ({ value: safeText(cell) ?? '' })));
    download(await writeExcelFile([header, ...body]).toBlob(), fileName(sheet, 'xlsx'));
  } else if (format === 'PDF') {
    const [{ jsPDF }, { autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const document = new jsPDF({
      orientation: sheet.headers.length > 6 ? 'landscape' : 'portrait',
    });
    document.setFontSize(14);
    document.text(sheet.title, 14, 16);
    autoTable(document, {
      startY: 22,
      head: [sheet.headers],
      body: sheet.rows.map((row) => row.map(text)),
      styles: { fontSize: 9 },
      // Ink on paper: the file is the same whatever the theme of the screen.
      headStyles: { fillColor: [60, 60, 60] },
    });
    document.save(fileName(sheet, 'pdf'));
  } else {
    print(sheet);
  }
}
