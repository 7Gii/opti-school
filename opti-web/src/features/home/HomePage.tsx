import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { AlertIcon, OkIcon } from '../../icons';
import { getJson } from '../../lib/api';
import { hasPermission, useSession } from '../auth/session';
import { FinanceDashboard } from './FinanceDashboard';

interface AppInfo {
  stage: string;
  version: string;
  emulation: Record<string, boolean>;
}

/** Home: the finance dashboard of US-07 for those allowed, then the state of the platform. */
export function HomePage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const firstName = me?.user.firstName;
  const hasDashboard = hasPermission(me, 'DASHBOARD_READ');
  const info = useQuery({
    queryKey: ['app-info'],
    queryFn: () => getJson<AppInfo>('/api/v1/app-info'),
    retry: false,
  });
  const active = info.data
    ? Object.entries(info.data.emulation)
        .filter(([, on]) => on)
        .map(([name]) => name)
    : [];

  return (
    <div className="flex flex-col gap-8">
      <header>
        <p className="hand">{firstName ? `${t('home.hello')} ${firstName}` : t('home.hello')}</p>
        <h1 className="mt-1 text-3xl font-bold">
          <span className="highlight">{t('home.title')}</span>
        </h1>
        {hasDashboard ? null : <p className="mt-3 max-w-2xl text-fg-muted">{t('home.intro')}</p>}
      </header>
      {hasDashboard ? <FinanceDashboard /> : null}
      <section aria-labelledby="api-title" className="card max-w-2xl p-5">
        <h2 id="api-title" className="text-lg font-semibold">
          {t('home.apiStatus')}
        </h2>
        {info.isError && (
          <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-danger-soft px-3 py-1 text-sm font-medium text-danger">
            <AlertIcon className="size-4" aria-hidden />
            {t('home.apiDown')}
          </p>
        )}
        {info.data && (
          <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[11rem_1fr]">
            <dt className="text-fg-muted">{t('home.apiStatus')}</dt>
            <dd>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 font-medium text-success">
                <OkIcon className="size-4" aria-hidden />
                {t('home.apiOk')}
              </span>
            </dd>
            <dt className="text-fg-muted">{t('home.stage')}</dt>
            <dd>{info.data.stage}</dd>
            <dt className="text-fg-muted">{t('home.emulations')}</dt>
            <dd className="flex flex-wrap gap-1.5">
              {active.length
                ? active.map((name) => (
                    <span
                      key={name}
                      className="rounded-full bg-primary-soft px-2 py-0.5 text-primary-strong"
                    >
                      {name}
                    </span>
                  ))
                : t('home.none')}
            </dd>
          </dl>
        )}
      </section>
    </div>
  );
}
