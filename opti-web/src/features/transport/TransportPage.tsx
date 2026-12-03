import { useTranslation } from 'react-i18next';

import { EmptyState, ErrorState } from '../../components/States';
import { hasPermission, useSession } from '../auth/session';
import { SubscriptionsPanel } from '../services/SubscriptionsPanel';
import { useActiveYear } from '../structure/structure-api';
import { useMyRoutes } from './transport-api';
import { TransportHeader } from './TransportHeader';

/** The routes a driver drives and the students to pick up today (US-41). */
function MyRoutes({ yearId }: { yearId: string }) {
  const { t } = useTranslation();
  const routes = useMyRoutes(yearId, true);
  if (routes.error)
    return <ErrorState error={routes.error} onRetry={() => void routes.refetch()} />;
  const items = routes.data?.items;
  if (!items) return null;
  if (items.length === 0)
    return (
      <section className="card">
        <EmptyState title={t('transport.mine.none')}>{t('transport.mine.noneHelp')}</EmptyState>
      </section>
    );
  return (
    <div className="flex flex-col gap-4">
      {items.map((route) => (
        <section key={route.busRouteId} className="card flex flex-col gap-3 p-4 sm:p-5">
          <h2 className="font-display text-lg font-semibold">
            {route.name} · {route.busName}
          </h2>
          <ol className="flex flex-col gap-3">
            {route.stops.map((stop) => {
              const riders = route.riders.filter((rider) => rider.busStopId === stop.busStopId);
              return (
                <li key={stop.busStopId} className="rounded-xl bg-surface-2 px-4 py-3">
                  <p className="font-medium">
                    {stop.rank}. {stop.name}
                    {stop.morningAt ? (
                      <span className="ml-2 text-sm text-fg-muted tabular-nums">
                        {stop.morningAt}
                      </span>
                    ) : null}
                  </p>
                  {riders.length ? (
                    <ul className="mt-1 text-sm">
                      {riders.map((rider) => (
                        <li key={`${rider.studentName}:${rider.className}`}>
                          {rider.studentName}{' '}
                          <span className="text-fg-muted">· {rider.className}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {route.riders.some((rider) => rider.busStopId === null) ? (
            <div className="text-sm">
              <p className="font-medium">{t('transport.mine.noStop')}</p>
              <ul>
                {route.riders
                  .filter((rider) => rider.busStopId === null)
                  .map((rider) => (
                    <li key={`${rider.studentName}:${rider.className}`}>
                      {rider.studentName} <span className="text-fg-muted">· {rider.className}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}

/** Bus subscriptions of the year (US-42), or the routes of the driver signed in. */
export function TransportPage() {
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const canManage = hasPermission(me, 'TRANSPORT_MANAGE');
  return (
    <div className="flex flex-col gap-6">
      <TransportHeader
        titleKey={canManage ? 'transport.subscriptions.title' : 'transport.mine.title'}
        introKey={canManage ? 'transport.subscriptions.intro' : 'transport.mine.intro'}
      />
      {year ? (
        canManage ? (
          <SubscriptionsPanel
            yearId={year.schoolYearId}
            services={['TRANSPORT']}
            canManage={year.status !== 'CLOSED'}
          />
        ) : (
          <MyRoutes yearId={year.schoolYearId} />
        )
      ) : null}
    </div>
  );
}
