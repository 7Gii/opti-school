import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { authedRequest } from '../auth/session';
import { DASHBOARD_KEY } from '../recovery/recovery-api';

interface SchoolIndicatorsReply {
  accounts: { active: number; invited: number };
  /** Null when the school has not switched the staff module on. */
  staffCount: number | null;
  sectionCount: number;
  yearCount: number;
}

/**
 * Indicators of the school that need no school year (decision of 05/12/2026): the home page has
 * something to show from the first day. Aggregates only.
 */
export function SchoolIndicators() {
  const { t } = useTranslation();
  const indicators = useQuery({
    queryKey: [...DASHBOARD_KEY, 'school'],
    queryFn: () => authedRequest<SchoolIndicatorsReply>('/api/v1/dashboard/school'),
  });
  const data = indicators.data;
  if (!data) return <ErrorNote error={indicators.error} />;
  const items = [
    ['activeAccounts', data.accounts.active],
    ['invitedAccounts', data.accounts.invited],
    ...(data.staffCount === null ? [] : [['staff', data.staffCount] as const]),
    ['sections', data.sectionCount],
    ['years', data.yearCount],
  ] as const;

  return (
    <section aria-labelledby="school-indicators" className="flex flex-col gap-3">
      <h2 id="school-indicators" className="text-xl font-semibold">
        {t('home.school.title')}
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {items.map(([key, count]) => (
          <div key={key} className="card px-4 py-3">
            <dt className="text-sm text-fg-muted">{t(`home.school.${key}`)}</dt>
            <dd className="font-display text-2xl font-bold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
