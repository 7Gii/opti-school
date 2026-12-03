import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { type DataColumn, DataTable } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { MoneyAmount } from '../../components/MoneyAmount';
import { EmptyState } from '../../components/States';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { formatDate } from '../../lib/format';
import { useActiveYear } from '../structure/structure-api';
import {
  CASH_KEY,
  type CashMovement,
  fetchMovements,
  type MovementTotals,
  useCashSummary,
} from './payments-api';
import { PaymentsTabs } from './PaymentsTabs';

const MOVEMENT_TONES: Record<CashMovement['status'], StatusTone> = {
  PENDING: 'warning',
  VALIDATED: 'success',
  CANCELLED: 'neutral',
};

/** Cash register of the year (US-22) and journal of its movements over a period (US-23). */
export function CashPage() {
  const { t, i18n } = useTranslation();
  const year = useActiveYear();
  const yearId = year?.schoolYearId ?? null;
  const summary = useCashSummary(yearId);
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [totals, setTotals] = useState<MovementTotals[]>([]);
  const currencyCode = summary.data?.currencyCode ?? '';
  const category = (code: string): string =>
    i18n.exists(`cash.categories.${code}`) ? t(`cash.categories.${code}`) : code;
  const month = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }),
    [i18n.language],
  );

  const columns = useMemo<DataColumn<CashMovement>[]>(
    () => [
      {
        id: 'occurredOn',
        header: t('cash.columns.occurredOn'),
        sortable: true,
        cell: (row) => formatDate(row.occurredOn, i18n.language),
        exportValue: (row) => row.occurredOn,
      },
      {
        id: 'direction',
        header: t('cash.columns.direction'),
        sortable: true,
        cell: (row) => (
          <StatusBadge tone={row.direction === 'IN' ? 'success' : 'danger'}>
            {t(`cash.directions.${row.direction}`)}
          </StatusBadge>
        ),
        exportValue: (row) => t(`cash.directions.${row.direction}`),
      },
      {
        id: 'category',
        header: t('cash.columns.category'),
        sortable: true,
        cell: (row) =>
          i18n.exists(`cash.categories.${row.category}`)
            ? t(`cash.categories.${row.category}`)
            : row.category,
        exportValue: (row) =>
          i18n.exists(`cash.categories.${row.category}`)
            ? t(`cash.categories.${row.category}`)
            : row.category,
      },
      {
        id: 'description',
        header: t('cash.columns.description'),
        cell: (row) => row.description,
        exportValue: (row) => row.description,
      },
      {
        id: 'method',
        header: t('cash.columns.method'),
        cell: (row) => t(`payments.methods.${row.method ?? 'UNDEFINED'}`),
        exportValue: (row) => t(`payments.methods.${row.method ?? 'UNDEFINED'}`),
      },
      {
        id: 'amount',
        header: t('cash.columns.amount'),
        sortable: true,
        align: 'right',
        cell: (row) => (
          <MoneyAmount
            amount={row.direction === 'OUT' ? `-${row.amount}` : row.amount}
            currencyCode={currencyCode}
          />
        ),
        exportValue: (row) => (row.direction === 'OUT' ? `-${row.amount}` : row.amount),
      },
      {
        id: 'status',
        header: t('cash.columns.status'),
        sortable: true,
        cell: (row) => (
          <StatusBadge tone={MOVEMENT_TONES[row.status]}>
            {t(`cash.statuses.${row.status}`)}
          </StatusBadge>
        ),
        exportValue: (row) => t(`cash.statuses.${row.status}`),
      },
      {
        id: 'agent',
        header: t('cash.columns.agent'),
        cell: (row) => row.agent,
        exportValue: (row) => row.agent,
      },
    ],
    [t, i18n, currencyCode],
  );

  const figures = summary.data
    ? [
        { key: 'balance', amount: summary.data.balance },
        { key: 'pending', amount: summary.data.pendingInAmount },
        { key: 'todayIn', amount: summary.data.today.inAmount },
        { key: 'todayOut', amount: summary.data.today.outAmount },
        { key: 'monthIn', amount: summary.data.month.inAmount },
        { key: 'monthOut', amount: summary.data.month.outAmount },
      ]
    : [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('cash.title')}</span>
        </h1>
        <p className="text-fg-muted">
          {year ? t('cash.intro', { year: year.label }) : t('classes.introNoYear')}
        </p>
        <PaymentsTabs />
      </header>
      <ErrorNote error={summary.error} />
      {!year ? (
        <div className="card">
          <EmptyState title={t('quickPayment.noOpenYear')} />
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {figures.map((figure) => (
              <div key={figure.key} className="card px-4 py-3">
                <dt className="text-sm text-fg-muted">{t(`cash.figures.${figure.key}`)}</dt>
                <dd className="font-display text-xl font-bold">
                  <MoneyAmount amount={figure.amount} currencyCode={currencyCode} />
                </dd>
              </div>
            ))}
          </dl>

          {summary.data ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <section aria-labelledby="cash-methods" className="card flex flex-col gap-2 p-5">
                <h2 id="cash-methods" className="text-lg font-semibold">
                  {t('cash.byMethod')}
                </h2>
                {summary.data.byMethod.length === 0 ? (
                  <p className="text-sm text-fg-muted">{t('cash.nothingValidated')}</p>
                ) : (
                  <table className="w-full text-sm">
                    <caption className="sr-only">{t('cash.byMethod')}</caption>
                    <tbody>
                      {summary.data.byMethod.map((row) => (
                        <tr key={row.method ?? 'UNDEFINED'} className="border-b border-border">
                          <th scope="row" className="py-1.5 text-left font-normal">
                            {t(`payments.methods.${row.method ?? 'UNDEFINED'}`)}
                          </th>
                          <td className="py-1.5 text-right">
                            <MoneyAmount amount={row.amount} currencyCode={currencyCode} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
              <section aria-labelledby="cash-months" className="card flex flex-col gap-2 p-5">
                <h2 id="cash-months" className="text-lg font-semibold">
                  {t('cash.monthly')}
                </h2>
                {summary.data.monthly.length === 0 ? (
                  <p className="text-sm text-fg-muted">{t('cash.nothingValidated')}</p>
                ) : (
                  <table className="w-full text-sm">
                    <caption className="sr-only">{t('cash.monthly')}</caption>
                    <thead>
                      <tr className="border-b border-border text-left text-fg-muted">
                        <th scope="col" className="py-1.5 font-medium">
                          {t('cash.month')}
                        </th>
                        <th scope="col" className="py-1.5 text-right font-medium">
                          {t('cash.directions.IN')}
                        </th>
                        <th scope="col" className="py-1.5 text-right font-medium">
                          {t('cash.directions.OUT')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.data.monthly.map((row) => (
                        <tr key={row.month} className="border-b border-border last:border-b-0">
                          <th scope="row" className="py-1.5 text-left font-normal">
                            {month.format(new Date(`${row.month}-01T00:00:00`))}
                          </th>
                          <td className="py-1.5 text-right">
                            <MoneyAmount amount={row.inAmount} currencyCode={currencyCode} />
                          </td>
                          <td className="py-1.5 text-right">
                            <MoneyAmount amount={row.outAmount} currencyCode={currencyCode} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          ) : null}

          <DataTable
            title={t('cash.journalTitle', { year: year.label })}
            queryKey={[...CASH_KEY, 'movements', year.schoolYearId, period]}
            fetchPage={async (query) => {
              const page = await fetchMovements(year.schoolYearId, period, query);
              if (!query.exportFormat) setTotals(page.totals);
              return page;
            }}
            columns={columns}
            rowId={(row) => row.cashMovementId}
            searchPlaceholder={t('cash.search')}
            emptyTitle={t('cash.none')}
            emptyHelp={t('cash.noneHelp')}
            filters={
              <div className="flex flex-wrap items-end gap-3">
                <TextField
                  label={t('cash.from')}
                  type="date"
                  value={period.from}
                  max={period.to || undefined}
                  onChange={(event) => setPeriod({ ...period, from: event.target.value })}
                />
                <TextField
                  label={t('cash.to')}
                  type="date"
                  value={period.to}
                  min={period.from || undefined}
                  onChange={(event) => setPeriod({ ...period, to: event.target.value })}
                />
              </div>
            }
          />

          {totals.length > 0 ? (
            <section aria-labelledby="cash-totals" className="card flex flex-col gap-2 p-5">
              <h2 id="cash-totals" className="text-lg font-semibold">
                {t('cash.totalsTitle')}
              </h2>
              <p className="text-sm text-fg-muted">{t('cash.totalsHelp')}</p>
              <table className="w-full text-sm">
                <caption className="sr-only">{t('cash.totalsTitle')}</caption>
                <thead>
                  <tr className="border-b border-border text-left text-fg-muted">
                    <th scope="col" className="py-1.5 font-medium">
                      {t('cash.columns.category')}
                    </th>
                    <th scope="col" className="py-1.5 font-medium">
                      {t('cash.columns.direction')}
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      {t('cash.count')}
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      {t('cash.columns.amount')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {totals.map((row) => (
                    <tr
                      key={`${row.category}-${row.direction}`}
                      className="border-b border-border last:border-b-0"
                    >
                      <th scope="row" className="py-1.5 text-left font-normal">
                        {category(row.category)}
                      </th>
                      <td className="py-1.5">{t(`cash.directions.${row.direction}`)}</td>
                      <td className="py-1.5 text-right tabular-nums">{row.count}</td>
                      <td className="py-1.5 text-right">
                        <MoneyAmount amount={row.amount} currencyCode={currencyCode} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
