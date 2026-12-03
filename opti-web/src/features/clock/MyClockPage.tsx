import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { Modal } from '../../components/Modal';
import { ErrorState } from '../../components/States';
import { formatDate } from '../../lib/format';
import { ghostButton } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import { useMyClock } from './clock-api';
import { ClockHeader } from './ClockHeader';
import { ManualClockForm } from './ClockForms';

/** One's own clocking (US-36): today, the month, and how to scan; the office tools when allowed. */
export function MyClockPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const mine = useMyClock(year?.schoolYearId ?? null);
  const [isEntering, setIsEntering] = useState(false);
  const canManage = hasPermission(me, 'CLOCK_MANAGE');
  const data = mine.data;
  return (
    <div className="flex flex-col gap-6">
      <ClockHeader
        titleKey="clock.mine.title"
        introKey="clock.mine.intro"
        actions={
          canManage ? (
            <>
              <Link to="/clock/qr" className="btn">
                {t('clock.mine.showQr')}
              </Link>
              <button type="button" className={ghostButton} onClick={() => setIsEntering(true)}>
                {t('clock.manual.open')}
              </button>
            </>
          ) : null
        }
      />
      {mine.error ? <ErrorState error={mine.error} onRetry={() => void mine.refetch()} /> : null}
      {data ? (
        data.hasStaffSheet ? (
          <>
            <section className="card flex flex-col gap-3 p-5">
              <h2 className="font-display text-lg font-semibold">
                {t('clock.mine.today', { date: formatDate(data.today, i18n.language) })}
              </h2>
              <dl className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ['arrival', data.arrival],
                    ['departure', data.departure],
                  ] as const
                ).map(([key, time]) => (
                  <div key={key} className="rounded-xl bg-surface-2 px-4 py-3">
                    <dt className="text-sm text-fg-muted">{t(`clock.mine.${key}`)}</dt>
                    <dd className="text-2xl font-bold tabular-nums">
                      {time ?? t('clock.mine.notYet')}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="hand text-lg text-fg-muted">{t('clock.mine.howTo')}</p>
            </section>
            {data.month ? (
              <section
                aria-label={t('clock.mine.month')}
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
              >
                {(['clockedDays', 'lateCount', 'absenceCount', 'missedExitCount'] as const).map(
                  (key) => (
                    <div key={key} className="card flex flex-col gap-1 p-4">
                      <p className="text-sm text-fg-muted">{t(`clock.kpis.${key}`)}</p>
                      <p className="text-xl font-bold tabular-nums">{data.month?.[key]}</p>
                    </div>
                  ),
                )}
              </section>
            ) : null}
          </>
        ) : (
          <p className="card p-5 text-sm">{t('clock.mine.noSheet')}</p>
        )
      ) : null}
      {isEntering ? (
        <Modal title={t('clock.manual.title')} onClose={() => setIsEntering(false)}>
          <ManualClockForm onDone={() => setIsEntering(false)} />
        </Modal>
      ) : null}
    </div>
  );
}
