import { useTranslation } from 'react-i18next';

import { hasPermission, useSession } from '../auth/session';
import { FinanceDashboard } from './FinanceDashboard';
import { SchoolIndicators } from './SchoolIndicators';

/**
 * Home: for those who read the dashboard, the indicators of the school, which need no school
 * year, then the finance dashboard of the year (US-07).
 */
export function HomePage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const firstName = me?.user.firstName;
  const hasDashboard = hasPermission(me, 'DASHBOARD_READ');

  return (
    <div className="flex flex-col gap-8">
      <header>
        <p className="hand">{firstName ? `${t('home.hello')} ${firstName}` : t('home.hello')}</p>
        <h1 className="mt-1 text-3xl font-bold">
          <span className="highlight">{t('home.title')}</span>
        </h1>
        {hasDashboard ? null : <p className="mt-3 max-w-2xl text-fg-muted">{t('home.intro')}</p>}
      </header>
      {hasDashboard ? (
        <>
          <SchoolIndicators />
          <FinanceDashboard />
        </>
      ) : null}
    </div>
  );
}
