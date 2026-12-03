import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { EmptyState } from '../../components/States';
import { BackIcon, ExportIcon, OkIcon } from '../../icons';
import { ApiError } from '../../lib/api';
import { authedRequest, hasPermission, useSession } from '../auth/session';
import { type SchoolYear, useActiveYear, useYears } from '../structure/structure-api';
import {
  downloadTemplate,
  IMPORT_COLUMNS,
  type ImportColumn,
  type ImportRow,
  OPTIONAL_COLUMNS,
  parseTable,
  readTable,
} from './import-file';
import { STUDENTS_KEY } from './students-api';

const ROW_LIMIT = 1000;

interface ImportReport {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  created: number;
  lines: { line: number; errors: { field: string | null; code: string }[] }[];
}

interface Loaded {
  fileName: string;
  rows: ImportRow[];
  missing: ImportColumn[];
  report: ImportReport | null;
}

function Importer({ year }: { year: SchoolYear }) {
  const { t, i18n } = useTranslation();
  const fileId = useId();
  const queryClient = useQueryClient();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [done, setDone] = useState<ImportReport | null>(null);
  const label = (column: ImportColumn): string => t(`import.columns.${column}`);

  const send = (rows: ImportRow[], dryRun: boolean): Promise<ImportReport> =>
    authedRequest<ImportReport>('/api/v1/students/import', {
      method: 'POST',
      body: { yearId: year.schoolYearId, dryRun, rows },
    });

  // Reading the file and trying it without writing anything is one step for the user.
  const check = useMutation({
    mutationFn: async (file: File): Promise<Loaded> => {
      const labels = Object.fromEntries(
        IMPORT_COLUMNS.map((column) => [
          column,
          [
            i18n.getFixedT('fr')(`import.columns.${column}`),
            i18n.getFixedT('en')(`import.columns.${column}`),
          ],
        ]),
      ) as Record<ImportColumn, string[]>;
      const { rows, missing } = parseTable(await readTable(file), labels);
      const canTry = missing.length === 0 && rows.length > 0 && rows.length <= ROW_LIMIT;
      return { fileName: file.name, rows, missing, report: canTry ? await send(rows, true) : null };
    },
    onMutate: () => {
      setLoaded(null);
      setDone(null);
    },
    onSuccess: setLoaded,
  });
  const run = useMutation({
    mutationFn: () => send(loaded?.rows ?? [], false),
    onSuccess: async (report) => {
      setDone(report);
      setLoaded(null);
      await queryClient.invalidateQueries({ queryKey: STUDENTS_KEY });
    },
  });

  const report = loaded?.report ?? null;
  const rowByLine = new Map((loaded?.rows ?? []).map((row) => [row.line, row.data]));
  const refused = report?.lines.filter((line) => line.errors.length > 0) ?? [];
  const reason = (error: { field: string | null; code: string }): string => {
    const key = i18n.exists(`import.errors.${error.code}`)
      ? `import.errors.${error.code}`
      : 'import.errors.FIELD_INVALID';
    const isColumn = IMPORT_COLUMNS.includes(error.field as ImportColumn);
    return isColumn ? `${label(error.field as ImportColumn)} : ${t(key)}` : t(key);
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="card flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">{t('import.fileTitle', { year: year.label })}</h2>
          <p className="text-sm text-fg-muted">{t('import.fileHelp', { limit: ROW_LIMIT })}</p>
        </div>
        <p className="text-sm text-fg-muted">
          {t('import.optional', {
            columns: OPTIONAL_COLUMNS.map((column) => label(column)).join(', '),
          })}
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <button
            type="button"
            className="flex items-center gap-2 rounded-full border-[1.5px] border-input-border bg-surface px-3.5 py-2 text-sm font-medium hover:bg-surface-2"
            onClick={() =>
              void downloadTemplate(
                IMPORT_COLUMNS.map((column) => label(column)),
                t('import.templateName'),
              )
            }
          >
            <ExportIcon className="size-4" aria-hidden />
            {t('import.template')}
          </button>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={fileId} className="text-sm font-medium">
              {t('import.choose')}
            </label>
            <input
              id={fileId}
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={check.isPending || run.isPending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) check.mutate(file);
                event.target.value = '';
              }}
              className="max-w-full text-sm text-fg-muted file:mr-3 file:rounded-full file:border-[1.5px] file:border-input-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-fg"
            />
          </div>
        </div>
        {check.isPending ? (
          <p role="status" className="text-sm text-fg-muted">
            {t('import.checking')}
          </p>
        ) : null}
        {check.error instanceof ApiError ? <ErrorNote error={check.error} /> : null}
        {check.error && !(check.error instanceof ApiError) ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {t('import.unreadable')}
          </p>
        ) : null}
      </section>

      {loaded && loaded.missing.length > 0 ? (
        <p
          role="alert"
          className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
        >
          {t('import.missing', {
            columns: loaded.missing.map((column) => label(column)).join(', '),
          })}
        </p>
      ) : null}
      {loaded && loaded.missing.length === 0 && loaded.rows.length === 0 ? (
        <p
          role="alert"
          className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
        >
          {t('import.empty')}
        </p>
      ) : null}
      {loaded && loaded.rows.length > ROW_LIMIT ? (
        <p
          role="alert"
          className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
        >
          {t('import.tooMany', { limit: ROW_LIMIT, count: loaded.rows.length })}
        </p>
      ) : null}

      {loaded && report ? (
        <section aria-labelledby="import-report" className="card flex flex-col gap-4 p-5">
          <div>
            <h2 id="import-report" className="text-lg font-semibold">
              {t('import.reportTitle', { file: loaded.fileName })}
            </h2>
            <p className="text-sm text-fg-muted">{t('import.reportHelp')}</p>
          </div>
          <dl className="grid grid-cols-3 gap-3 text-center">
            {(
              [
                ['total', report.total, 'text-fg'],
                ['valid', report.valid, 'text-success'],
                ['invalid', report.invalid, report.invalid > 0 ? 'text-danger' : 'text-fg'],
              ] as const
            ).map(([key, value, tone]) => (
              <div key={key} className="rounded-2xl border-[1.5px] border-border p-3">
                <dt className="text-sm text-fg-muted">{t(`import.counts.${key}`)}</dt>
                <dd className={`font-display text-2xl font-bold ${tone}`}>{value}</dd>
              </div>
            ))}
          </dl>
          {refused.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="pb-2 text-left font-medium">{t('import.refused')}</caption>
                <thead className="text-fg-muted">
                  <tr>
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      {t('import.line')}
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      {t('import.who')}
                    </th>
                    <th scope="col" className="py-1.5 font-medium">
                      {t('import.why')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {refused.map((line) => {
                    const data = rowByLine.get(line.line);
                    return (
                      <tr key={line.line} className="border-t border-border align-top">
                        <td className="py-2 pr-3 tabular-nums">{line.line}</td>
                        <td className="py-2 pr-3">
                          {[data?.firstName, data?.lastName].filter(Boolean).join(' ')}
                        </td>
                        <td className="py-2 text-danger">
                          <ul className="flex flex-col gap-0.5">
                            {line.errors.map((error) => (
                              <li key={`${error.field ?? ''}${error.code}`}>{reason(error)}</li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
          <ErrorNote error={run.error} />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn"
              disabled={report.valid === 0 || run.isPending}
              onClick={() => run.mutate()}
            >
              {t('import.run', { count: report.valid })}
            </button>
            {report.invalid > 0 && report.valid > 0 ? (
              <span className="text-sm text-fg-muted">{t('import.runPartial')}</span>
            ) : null}
          </div>
        </section>
      ) : null}

      {done ? (
        <section role="status" className="card flex max-w-xl flex-col gap-3 p-6">
          <div className="flex items-center gap-2 text-success">
            <OkIcon className="size-5" aria-hidden />
            <h2 className="text-lg font-semibold">{t('import.done', { count: done.created })}</h2>
          </div>
          {done.invalid > 0 ? (
            <p className="text-sm text-fg-muted">{t('import.doneRest', { count: done.invalid })}</p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/** Import of students from an Excel or CSV file (US-09), into the year of the top bar. */
export function ImportPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const years = useYears();
  const year = useActiveYear();

  let body;
  if (!hasPermission(me, 'STUDENT_MANAGE')) body = <EmptyState title={t('import.forbidden')} />;
  else if (!year)
    body = years.isPending ? null : (
      <EmptyState title={t('enrollment.noYear')}>{t('enrollment.noYearHelp')}</EmptyState>
    );
  else if (year.status === 'CLOSED')
    body = (
      <EmptyState title={t('enrollment.closedYear', { year: year.label })}>
        {t('enrollment.closedYearHelp')}
      </EmptyState>
    );
  else body = <Importer key={year.schoolYearId} year={year} />;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Link
          to="/students"
          className="flex items-center gap-1.5 self-start text-sm font-medium text-fg-muted hover:text-fg"
        >
          <BackIcon className="size-4" aria-hidden />
          {t('nav.students')}
        </Link>
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('import.title')}</span>
        </h1>
        <p className="text-fg-muted">{t('import.intro')}</p>
      </header>
      {body}
    </div>
  );
}
