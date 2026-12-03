import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { QrCode } from '../../components/QrCode';
import { ErrorState } from '../../components/States';
import { BackIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { hasPermission, useSession } from '../auth/session';
import { useClockQr } from './clock-api';

/**
 * Screen of the entrance (US-36): the code for the staff to scan with their phone. It stands
 * outside the shell, full screen, and asks the code again every thirty seconds: the code
 * changes every minute, so that a photo of it sent away is soon worth nothing.
 */
export function ClockQrPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const allowed = hasPermission(me, 'CLOCK_MANAGE');
  const qr = useClockQr();
  return (
    <main className="paper flex min-h-dvh flex-col items-center gap-6 p-6 text-center">
      <p className="self-start">
        <Link
          to="/clock"
          className="inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-2"
        >
          <BackIcon className="size-4" aria-hidden />
          {t('clock.qr.back')}
        </Link>
      </p>
      <h1 className="text-3xl font-bold">
        <span className="highlight">{me?.school.name}</span>
      </h1>
      {!allowed ? <p className="text-fg-muted">{t('errors.FORBIDDEN')}</p> : null}
      {qr.error ? <ErrorState error={qr.error} onRetry={() => void qr.refetch()} /> : null}
      {qr.data ? (
        <section className="card flex max-w-xl flex-col items-center gap-4 p-6">
          <p className="text-lg font-semibold">
            {t('clock.qr.validOn', { date: formatDate(qr.data.validOn, i18n.language) })}
          </p>
          <QrCode
            value={qr.data.url}
            label={t('clock.qr.codeLabel')}
            className="aspect-square w-full max-w-sm rounded-xl border-[1.5px] border-border"
          />
          <p className="break-all rounded-xl bg-surface-2 px-4 py-2 font-mono text-xs">
            {qr.data.url}
          </p>
        </section>
      ) : null}
    </main>
  );
}
