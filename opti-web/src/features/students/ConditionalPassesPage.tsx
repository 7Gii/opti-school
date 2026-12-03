import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { useActiveYear } from '../structure/structure-api';
import { fetchConditionalPasses, REENROLLMENT_KEY } from './reenrollment-api';
import { StudentsTabs } from './StudentsTabs';

const th = 'px-2 py-2 font-medium';
const td = 'px-2 py-2.5';

/** Students admitted on condition this year (US-11): what they missed, where they stand. */
export function ConditionalPassesPage() {
  const { t, i18n } = useTranslation();
  const year = useActiveYear();
  const yearId = year?.schoolYearId ?? '';
  const list = useQuery({
    queryKey: [...REENROLLMENT_KEY, 'conditional', yearId],
    enabled: yearId !== '',
    queryFn: () => fetchConditionalPasses(yearId),
  });
  const figure = (value: number | string | null): string =>
    value === null
      ? '-'
      : Number(value).toLocaleString(i18n.language, { maximumFractionDigits: 2 });
  const data = list.data;
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('conditional.title')}</span>
        </h1>
        <p className="text-fg-muted">
          {year ? t('conditional.intro', { year: year.label }) : t('classes.introNoYear')}
        </p>
        <StudentsTabs />
      </header>
      <ErrorNote error={list.error} />
      {data ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {(
              [
                ['total', data.total],
                [
                  'genders',
                  t('conditional.genders', { girls: data.girlCount, boys: data.boyCount }),
                ],
                ['classes', data.classCount],
                ['lowest', figure(data.lowestAverage)],
                ['onTrack', data.onTrackCount],
                ['below', data.belowCount],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="card px-4 py-3">
                <dt className="text-sm text-fg-muted">{t(`conditional.counts.${key}`)}</dt>
                <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <section className="card p-4">
            {data.items.length === 0 ? (
              <EmptyState title={t('conditional.none')}>{t('conditional.noneHelp')}</EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t('conditional.title')}</caption>
                  <thead>
                    <tr className="border-b border-border text-left text-fg-muted">
                      <th scope="col" className={th}>
                        {t('conditional.columns.student')}
                      </th>
                      <th scope="col" className={th}>
                        {t('conditional.columns.class')}
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        {t('conditional.columns.previous')}
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        {t('conditional.columns.gap')}
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        {t('conditional.columns.current')}
                      </th>
                      <th scope="col" className={th}>
                        {t('conditional.columns.standing')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <tr key={item.enrollmentId} className="border-b border-border last:border-0">
                        <th scope="row" className={`${td} text-left`}>
                          <Link
                            to={`/students/${item.studentId}`}
                            className="font-medium hover:underline"
                          >
                            {item.studentName}
                          </Link>
                          <span className="block text-xs font-normal tabular-nums text-fg-muted">
                            {item.registrationNumber}
                          </span>
                        </th>
                        <td className={td}>{item.className}</td>
                        <td className={`${td} text-right tabular-nums`}>
                          {item.previousAverage === null
                            ? '-'
                            : `${figure(item.previousAverage)} / ${figure(item.passThreshold)}`}
                        </td>
                        <td className={`${td} text-right tabular-nums`}>{figure(item.gap)}</td>
                        <td className={`${td} text-right tabular-nums`}>
                          {figure(item.currentAverage)}
                        </td>
                        <td className={td}>
                          {item.isOnTrack === null ? (
                            <StatusBadge tone="neutral">
                              {t('conditional.standing.none')}
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone={item.isOnTrack ? 'success' : 'danger'}>
                              {t(
                                item.isOnTrack
                                  ? 'conditional.standing.onTrack'
                                  : 'conditional.standing.below',
                              )}
                            </StatusBadge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
