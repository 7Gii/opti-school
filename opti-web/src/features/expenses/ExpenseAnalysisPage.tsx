import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { MoneyAmount } from '../../components/MoneyAmount';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState } from '../../components/States';
import { TextField } from '../../components/TextField';
import { formatDate } from '../../lib/format';
import { useDebounced } from '../../lib/use-debounced';
import { ghostButton } from '../academics/shared';
import { useSession } from '../auth/session';
import { downloadExpenseReport } from './expense-report-pdf';
import {
  type ExpenseFilter,
  EXPENSES_KEY,
  fetchExpenses,
  fetchExpenseStats,
  isoDay,
  useExpenseTypes,
} from './expenses-api';
import { ExpensesHeader } from './ExpensesTabs';

const RANGES = ['TODAY', 'WEEK', 'MONTH', 'LAST_MONTH', 'QUARTER', 'YEAR', 'CUSTOM'] as const;
type Range = (typeof RANGES)[number];
const STATUS_CHOICES = ['COUNTED', 'VALIDATED', 'PENDING_VALIDATION'] as const;
type StatusChoice = (typeof STATUS_CHOICES)[number];

/** First and last day of a range that ends today (or of the month before). */
export function rangeDays(
  range: Exclude<Range, 'CUSTOM'>,
  now: Date,
): { from: string; to: string } {
  const day = (year: number, month: number, date: number): Date => new Date(year, month, date);
  const y = now.getFullYear();
  const m = now.getMonth();
  const starts: Record<Exclude<Range, 'CUSTOM'>, Date> = {
    TODAY: now,
    WEEK: day(y, m, now.getDate() - 6),
    MONTH: day(y, m, 1),
    LAST_MONTH: day(y, m - 1, 1),
    QUARTER: day(y, m - (m % 3), 1),
    YEAR: day(y, 0, 1),
  };
  return {
    from: isoDay(starts[range]),
    to: isoDay(range === 'LAST_MONTH' ? day(y, m, 0) : now),
  };
}

/** One figure of the analysis on its own card. */
function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="card flex flex-col gap-1 p-4">
      <p className="text-sm text-fg-muted">{label}</p>
      <p className="text-xl font-bold">{children}</p>
    </div>
  );
}

/** Rows whose bar says the share of the largest amount; the figure stays written beside it. */
function Bars({
  rows,
  currencyCode,
}: {
  rows: { key: string; label: string; hint?: string; amount: string }[];
  currencyCode: string;
}) {
  const largest = Math.max(...rows.map((row) => Number(row.amount)), 1);
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => (
        <li key={row.key} className="flex flex-col gap-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span>
              {row.label}
              {row.hint ? <span className="ml-2 text-xs text-fg-muted">{row.hint}</span> : null}
            </span>
            <MoneyAmount
              amount={row.amount}
              currencyCode={currencyCode}
              className="font-semibold"
            />
          </div>
          <div className="h-2 rounded-full bg-surface-2" aria-hidden>
            <div
              className="h-2 rounded-full bg-pastel-fg"
              style={{ width: `${Math.max((Number(row.amount) / largest) * 100, 1)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Analysis of the expenses (US-29): range, type, status and text, then the monthly report. */
export function ExpenseAnalysisPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const types = useExpenseTypes();
  const [range, setRange] = useState<Range>('MONTH');
  const [custom, setCustom] = useState(() => rangeDays('MONTH', new Date()));
  const [typeId, setTypeId] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusChoice>('COUNTED');
  const [text, setText] = useState('');
  const [month, setMonth] = useState(() => isoDay(new Date()).slice(0, 7));
  const search = useDebounced(text.trim(), 300);
  const days = range === 'CUSTOM' ? custom : rangeDays(range, new Date());
  const filter: ExpenseFilter = {
    from: days.from,
    to: days.to,
    ...(typeId ? { expenseTypeId: typeId } : {}),
    ...(status === 'COUNTED' ? {} : { status }),
    ...(search ? { search } : {}),
  };
  const stats = useQuery({
    queryKey: [...EXPENSES_KEY, 'stats', filter],
    enabled: days.from <= days.to,
    queryFn: () => fetchExpenseStats(filter),
  });
  const report = useMutation({
    mutationFn: async () => {
      const [year, monthIndex] = month.split('-').map(Number) as [number, number];
      const period = {
        from: `${month}-01`,
        to: isoDay(new Date(year, monthIndex, 0)),
      };
      const [monthStats, list] = await Promise.all([
        fetchExpenseStats(period),
        fetchExpenses(period, {
          page: 1,
          pageSize: 100,
          search: '',
          sort: 'spentOn',
          direction: 'asc',
          exportFormat: 'PDF',
        }),
      ]);
      const word = (key: string): string => t(`expenses.report.${key}`);
      await downloadExpenseReport(
        {
          schoolName: me?.school.name ?? '',
          monthLabel: new Intl.DateTimeFormat(i18n.language, {
            month: 'long',
            year: 'numeric',
          }).format(new Date(year, monthIndex - 1, 1)),
          fileName: `${word('fileName')}-${month}.pdf`,
          stats: monthStats,
          expenses: list.items.filter(
            (item) => item.status === 'VALIDATED' || item.status === 'PENDING_VALIDATION',
          ),
          statusLabel: (expense) => t(`expenses.status.${expense.status}`),
        },
        {
          title: word('title'),
          total: t('expenses.analysis.total'),
          validated: t('expenses.analysis.validated'),
          pending: t('expenses.analysis.pending'),
          count: t('expenses.analysis.count'),
          byType: t('expenses.analysis.byType'),
          account: word('account'),
          type: t('expenses.columns.type'),
          amount: t('expenses.columns.amount'),
          details: word('details'),
          date: t('expenses.columns.spentOn'),
          description: t('expenses.columns.description'),
          status: t('expenses.columns.status'),
        },
        i18n.language,
      );
    },
  });
  const data = stats.data;
  const money = (amount: string) =>
    data ? <MoneyAmount amount={amount} currencyCode={data.currencyCode} /> : null;
  return (
    <div className="flex flex-col gap-6">
      <ExpensesHeader titleKey="expenses.analysis.title" introKey="expenses.analysis.intro" />
      <div className="card flex flex-col gap-4 p-4">
        <ChoicePills
          label={t('expenses.analysis.range')}
          options={RANGES.map((value) => ({ value, label: t(`expenses.ranges.${value}`) }))}
          value={range}
          onChange={setRange}
        />
        {range === 'CUSTOM' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={t('expenses.analysis.from')}
              type="date"
              value={custom.from}
              onChange={(event) => setCustom({ ...custom, from: event.target.value })}
            />
            <TextField
              label={t('expenses.analysis.to')}
              type="date"
              value={custom.to}
              onChange={(event) => setCustom({ ...custom, to: event.target.value })}
            />
          </div>
        ) : (
          <p className="text-sm text-fg-muted">
            {t('expenses.analysis.rangeDays', {
              from: formatDate(days.from, i18n.language),
              to: formatDate(days.to, i18n.language),
            })}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <SearchableSelect
            label={t('expenses.form.type')}
            options={(types.data ?? []).map((type) => ({
              value: type.expenseTypeId,
              label: type.name,
              hint: type.accountCode,
            }))}
            value={typeId}
            onChange={setTypeId}
            clearLabel={t('expenses.analysis.allTypes')}
          />
          <TextField
            label={t('expenses.analysis.text')}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <ChoicePills
          label={t('expenses.filterStatus')}
          options={STATUS_CHOICES.map((value) => ({
            value,
            label:
              value === 'COUNTED' ? t('expenses.analysis.counted') : t(`expenses.status.${value}`),
          }))}
          value={status}
          onChange={setStatus}
        />
      </div>
      <ErrorNote error={stats.error} />
      {data && data.count === 0 ? (
        <div className="card">
          <EmptyState title={t('expenses.analysis.none')} />
        </div>
      ) : null}
      {data && data.count > 0 ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Tile label={t('expenses.analysis.total')}>{money(data.totalAmount)}</Tile>
            <Tile label={t('expenses.analysis.validated')}>{money(data.validatedAmount)}</Tile>
            <Tile label={t('expenses.analysis.pending')}>{money(data.pendingAmount)}</Tile>
            <Tile label={t('expenses.analysis.average')}>{money(data.averageAmount)}</Tile>
            <Tile label={t('expenses.analysis.largest')}>{money(data.largestAmount)}</Tile>
            <Tile label={t('expenses.analysis.count')}>{data.count}</Tile>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="card flex flex-col gap-4 p-4">
              <h2 className="text-lg font-semibold">{t('expenses.analysis.byType')}</h2>
              <Bars
                currencyCode={data.currencyCode}
                rows={data.byType.map((type) => ({
                  key: type.expenseTypeId,
                  label: type.name,
                  hint: t('expenses.analysis.entries', { count: type.count }),
                  amount: type.amount,
                }))}
              />
            </section>
            <section className="card flex flex-col gap-4 p-4">
              <h2 className="text-lg font-semibold">{t('expenses.analysis.evolution')}</h2>
              <Bars
                currencyCode={data.currencyCode}
                rows={data.evolution.map((point) => ({
                  key: point.period,
                  label:
                    point.period.length === 7
                      ? new Intl.DateTimeFormat(i18n.language, {
                          month: 'long',
                          year: 'numeric',
                        }).format(new Date(`${point.period}-01`))
                      : (formatDate(point.period, i18n.language) ?? point.period),
                  amount: point.amount,
                }))}
              />
            </section>
          </div>
          <section className="card flex flex-col gap-4 p-4">
            <h2 className="text-lg font-semibold">{t('expenses.analysis.top')}</h2>
            <ol className="flex flex-col divide-y divide-border">
              {data.top.map((expense) => (
                <li
                  key={expense.expenseId}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm"
                >
                  <span className="flex flex-col">
                    <span className="font-medium">{expense.description}</span>
                    <span className="text-xs text-fg-muted">
                      {expense.typeName} · {formatDate(expense.spentOn, i18n.language)}
                    </span>
                  </span>
                  <MoneyAmount
                    amount={expense.amount}
                    currencyCode={data.currencyCode}
                    className="font-semibold"
                  />
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : null}
      <section className="card flex flex-col gap-3 p-4">
        <h2 className="text-lg font-semibold">{t('expenses.report.title')}</h2>
        <p className="text-sm text-fg-muted">{t('expenses.report.help')}</p>
        <div className="flex flex-wrap items-end gap-3">
          <TextField
            label={t('expenses.report.month')}
            required
            type="month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          />
          <button
            type="button"
            className={ghostButton}
            disabled={report.isPending || !/^\d{4}-\d{2}$/.test(month)}
            onClick={() => report.mutate()}
          >
            {t('expenses.report.download')}
          </button>
        </div>
        <ErrorNote error={report.error} />
      </section>
    </div>
  );
}
