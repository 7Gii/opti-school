import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { MoneyAmount } from '../../components/MoneyAmount';
import { SearchableSelect } from '../../components/SearchableSelect';
import { hasPermission, useSession } from '../auth/session';
import { AggregateTable } from '../recovery/AggregateTable';
import { type Aggregate, useFinanceDashboard } from '../recovery/recovery-api';
import { useActiveYear, useSections, useYears } from '../structure/structure-api';

const DISTRIBUTION = [
  { key: 'settled', count: 'settledCount', bar: 'bg-success' },
  { key: 'partial', count: 'partialCount', bar: 'bg-warning' },
  { key: 'unpaid', count: 'unpaidCount', bar: 'bg-danger' },
  { key: 'noFees', count: 'noFeesCount', bar: 'bg-fg-muted' },
] as const;

/** From the gross fees to what is expected: each waiver taken off, the penalties added. */
const cascade = (total: Aggregate) =>
  [
    { key: 'gross', amount: total.grossAmount, sign: '' },
    { key: 'scholarship', amount: total.scholarshipAmount, sign: '-' },
    { key: 'discount', amount: total.discountAmount, sign: '-' },
    { key: 'protection', amount: total.protectionAmount, sign: '-' },
    { key: 'prorata', amount: total.prorataAmount, sign: '-' },
    { key: 'penalty', amount: total.penaltyAmount, sign: '+' },
  ].filter((step) => step.key === 'gross' || Number(step.amount) !== 0);

/** "Effectif comptable" (US-07): headcount and money of the year, aggregates only. */
export function FinanceDashboard() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const years = useYears();
  const year = useActiveYear();
  const sections = useSections();
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [hidesEmpty, setHidesEmpty] = useState(true);
  const finance = useFinanceDashboard(year?.schoolYearId ?? null, sectionId);
  const data = finance.data;
  // Nothing is said of the year before the years are read: no "no year" while they load.
  if (!years.data) return <ErrorNote error={years.error} />;
  // Before the first school year: one line says what will show here, and where to start.
  if (!year)
    return (
      <section
        aria-labelledby="dashboard-no-year"
        className="card flex flex-wrap items-center justify-between gap-3 p-5"
      >
        <div>
          <h2 id="dashboard-no-year" className="text-lg font-semibold">
            {t('dashboard.title')}
          </h2>
          <p className="text-sm text-fg-muted">{t('dashboard.noYearHelp')}</p>
        </div>
        {hasPermission(me, 'SCHOOL_SETTINGS_MANAGE') ? (
          <Link to="/classes" className="btn">
            {t('dashboard.createYear')}
          </Link>
        ) : null}
      </section>
    );
  if (!data) return <ErrorNote error={finance.error} />;
  const { total, currencyCode } = data;
  const classes = data.classes.filter((row) => !hidesEmpty || row.studentCount > 0);
  const headcount = [
    ['students', total.studentCount],
    ['new', total.newCount],
    ['returning', total.returningCount],
    ['scholarship', total.scholarshipCount],
    ['protected', total.protectedCount],
  ] as const;
  const money = [
    ['expected', total.expectedAmount],
    ['paid', total.paidAmount],
    ['remaining', total.remainingAmount],
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t('dashboard.title')}</h2>
          <p className="text-sm text-fg-muted">{t('dashboard.intro', { year: year.label })}</p>
        </div>
        <SearchableSelect
          label={t('recovery.filterSection')}
          hideLabel
          className="w-52"
          placeholder={t('recovery.allSections')}
          clearLabel={t('recovery.allSections')}
          options={(sections.data ?? [])
            .filter((section) => section.isActive)
            .map((section) => ({
              value: section.sectionId,
              label: t(`sections.${section.code}`),
            }))}
          value={sectionId}
          onChange={setSectionId}
        />
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {headcount.map(([key, count]) => (
          <div key={key} className="card px-4 py-3">
            <dt className="text-sm text-fg-muted">{t(`dashboard.headcount.${key}`)}</dt>
            <dd className="font-display text-2xl font-bold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="dashboard-cascade" className="card flex flex-col gap-3 p-5">
          <h3 id="dashboard-cascade" className="text-lg font-semibold">
            {t('dashboard.cascadeTitle')}
          </h3>
          <table className="w-full text-sm">
            <caption className="sr-only">{t('dashboard.cascadeTitle')}</caption>
            <tbody>
              {cascade(total).map((step) => (
                <tr key={step.key} className="border-b border-border">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {t(`dashboard.cascade.${step.key}`)}
                  </th>
                  <td className="py-1.5 text-right">
                    {step.sign ? <span aria-hidden>{step.sign} </span> : null}
                    <MoneyAmount amount={step.amount} currencyCode={currencyCode} />
                  </td>
                </tr>
              ))}
              {money.map(([key, amount]) => (
                <tr key={key} className="border-b border-border last:border-b-0">
                  <th scope="row" className="py-1.5 text-left font-semibold">
                    {t(`dashboard.cascade.${key}`)}
                  </th>
                  <td className="py-1.5 text-right font-semibold">
                    <MoneyAmount amount={amount} currencyCode={currencyCode} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-sm text-fg-muted">{t('dashboard.rate', { rate: total.rate })}</p>
        </section>

        <section aria-labelledby="dashboard-situations" className="card flex flex-col gap-3 p-5">
          <h3 id="dashboard-situations" className="text-lg font-semibold">
            {t('dashboard.distributionTitle')}
          </h3>
          <ul className="flex flex-col gap-3">
            {DISTRIBUTION.map((part) => {
              const count = total[part.count];
              const share = total.studentCount ? (count * 100) / total.studentCount : 0;
              return (
                <li key={part.key} className="flex flex-col gap-1 text-sm">
                  <span className="flex justify-between gap-3">
                    <span>{t(`dashboard.distribution.${part.key}`)}</span>
                    <span className="font-medium tabular-nums">{count}</span>
                  </span>
                  <span aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-2">
                    <span
                      className={`block h-full rounded-full ${part.bar}`}
                      style={{ width: `${share}%` }}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
          {hasPermission(me, 'RECOVERY_READ') ? (
            <Link
              to="/recovery"
              className="text-sm font-medium text-primary-strong hover:underline"
            >
              {t('dashboard.toRecovery')}
            </Link>
          ) : null}
        </section>
      </div>

      {data.sections.length > 1 ? (
        <section aria-labelledby="dashboard-sections" className="card flex flex-col gap-2 p-5">
          <h3 id="dashboard-sections" className="text-lg font-semibold">
            {t('recovery.bySection')}
          </h3>
          <AggregateTable
            caption={t('recovery.bySection')}
            firstColumn={t('recovery.columns.section')}
            currencyCode={currencyCode}
            rows={data.sections.map((row) => ({
              ...row,
              id: row.sectionId,
              label: t(`sections.${row.sectionCode}`),
            }))}
          />
        </section>
      ) : null}

      <section aria-labelledby="dashboard-classes" className="card flex flex-col gap-2 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="dashboard-classes" className="text-lg font-semibold">
            {t('recovery.byClass')}
          </h3>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={hidesEmpty}
              onChange={(event) => setHidesEmpty(event.target.checked)}
            />
            {t('dashboard.hideEmpty')}
          </label>
        </div>
        {classes.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('dashboard.noClass')}</p>
        ) : (
          <AggregateTable
            caption={t('recovery.byClass')}
            firstColumn={t('recovery.columns.class')}
            currencyCode={currencyCode}
            rows={classes.map((row) => ({ ...row, id: row.classId, label: row.className }))}
          />
        )}
      </section>
    </div>
  );
}
