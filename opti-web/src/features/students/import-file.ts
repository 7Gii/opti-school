/** Columns of the import file, in the order of the template (US-09). */
export const IMPORT_COLUMNS = [
  'registrationNumber',
  'firstName',
  'lastName',
  'gender',
  'bornOn',
  'birthPlace',
  'fatherFirstName',
  'motherFullName',
  'neighborhood',
  'guardianName',
  'guardianPhone',
  'guardianOccupation',
  'relationship',
  'className',
  'isBoarding',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

/** Columns a file may leave out. */
export const OPTIONAL_COLUMNS: readonly ImportColumn[] = [
  'registrationNumber',
  'neighborhood',
  'guardianOccupation',
  'relationship',
  'isBoarding',
];

export type Cell = string | number | boolean | Date | null | undefined;

export interface ImportRow {
  /** Line of the file, the header being line 1. */
  line: number;
  data: Record<string, string | boolean | null>;
}

export interface ParsedFile {
  rows: ImportRow[];
  /** Required columns the header of the file does not name. */
  missing: ImportColumn[];
}

export const fold = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase();

const pad = (value: number): string => String(value).padStart(2, '0');

/** A date cell, a French date (31/12/2015) or an ISO date, as an ISO date; else the text as typed. */
function toDate(cell: Cell): string {
  if (cell instanceof Date)
    return `${cell.getUTCFullYear()}-${pad(cell.getUTCMonth() + 1)}-${pad(cell.getUTCDate())}`;
  const text = String(cell ?? '').trim();
  const french = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (french) return `${french[3]}-${pad(Number(french[2]))}-${pad(Number(french[1]))}`;
  return text;
}

const CODES: Partial<Record<ImportColumn, Record<string, string>>> = {
  gender: {
    f: 'FEMALE',
    fille: 'FEMALE',
    feminin: 'FEMALE',
    female: 'FEMALE',
    girl: 'FEMALE',
    m: 'MALE',
    g: 'MALE',
    garcon: 'MALE',
    masculin: 'MALE',
    male: 'MALE',
    boy: 'MALE',
  },
  relationship: {
    pere: 'FATHER',
    father: 'FATHER',
    mere: 'MOTHER',
    mother: 'MOTHER',
    tuteur: 'GUARDIAN',
    tutrice: 'GUARDIAN',
    guardian: 'GUARDIAN',
    autre: 'OTHER',
    other: 'OTHER',
  },
};
const YES = new Set(['oui', 'o', 'yes', 'y', 'x', '1', 'true', 'vrai']);

function toValue(column: ImportColumn, cell: Cell): string | boolean | null {
  if (column === 'isBoarding') return cell === true || YES.has(fold(String(cell ?? '')));
  if (column === 'bornOn') return toDate(cell);
  const text = cell instanceof Date ? toDate(cell) : String(cell ?? '').trim();
  const codes = CODES[column];
  if (codes) return text === '' ? null : (codes[fold(text)] ?? text);
  return OPTIONAL_COLUMNS.includes(column) && text === '' ? null : text;
}

/**
 * Reads the table of a file: the first line names the columns (in the words of the template, in
 * French or English, in any order), each following line that is not empty is a student.
 */
export function parseTable(table: Cell[][], labels: Record<ImportColumn, string[]>): ParsedFile {
  const header = (table[0] ?? []).map((cell) => fold(String(cell ?? '')));
  const position = new Map<ImportColumn, number>();
  for (const column of IMPORT_COLUMNS) {
    const index = header.findIndex((name) => labels[column].some((label) => fold(label) === name));
    if (index !== -1) position.set(column, index);
  }
  const missing = IMPORT_COLUMNS.filter(
    (column) => !position.has(column) && !OPTIONAL_COLUMNS.includes(column),
  );
  const rows: ImportRow[] = [];
  table.slice(1).forEach((cells, index) => {
    if (cells.every((cell) => cell === null || cell === undefined || String(cell).trim() === ''))
      return;
    const data: ImportRow['data'] = {};
    for (const [column, at] of position) {
      const value = toValue(column, cells[at]);
      // A column left empty takes the default of the server.
      if (value !== null || !['relationship'].includes(column)) data[column] = value;
    }
    rows.push({ line: index + 2, data });
  });
  return { rows, missing };
}

/** CSV with commas or semicolons, quoted cells and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const content = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const firstLine = content.split(/\r?\n/, 1)[0] ?? '';
  const separator = firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let isQuoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    if (isQuoted) {
      if (char === '"' && content[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') isQuoted = false;
      else cell += char;
    } else if (char === '"') isQuoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && content[index + 1] === '\n') index += 1;
      row.push(cell);
      table.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    table.push(row);
  }
  return table;
}

/** Table of an Excel or CSV file chosen by the user; the Excel reader loads on first use. */
export async function readTable(file: File): Promise<Cell[][]> {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') return parseCsv(await file.text());
  const { readSheet } = await import('read-excel-file/browser');
  return (await readSheet(file)) as Cell[][];
}

/** Empty file with the header of the import, to fill in a spreadsheet. */
export async function downloadTemplate(headers: string[], name: string): Promise<void> {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const blob = await writeExcelFile([
    headers.map((value) => ({ value, fontWeight: 'bold' as const })),
  ]).toBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
