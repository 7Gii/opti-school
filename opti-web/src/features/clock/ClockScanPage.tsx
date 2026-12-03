import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { OkIcon } from '../../icons';
import { CLOCK_KEY, scanClock } from './clock-api';
import { ClockHeader } from './ClockHeader';

/**
 * Landing of a scan (US-36): the phone opened the link of the QR code of the day; the session
 * of the person clocks it in or out, once, and says which.
 */
export function ClockScanPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const sent = useRef(false);
  const scan = useMutation({
    mutationFn: () => scanClock(token),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CLOCK_KEY }),
  });
  const { mutate } = scan;
  useEffect(() => {
    // Once only: a second call would be a second scan (the development mode runs effects twice).
    if (sent.current || !token) return;
    sent.current = true;
    mutate();
  }, [token, mutate]);
  return (
    <div className="flex flex-col gap-6">
      <ClockHeader titleKey="clock.scan.title" introKey="clock.scan.intro" />
      <section className="card flex flex-col items-start gap-3 p-5" aria-live="polite">
        {!token ? <p>{t('clock.scan.noToken')}</p> : null}
        {scan.isPending ? <p role="status">{t('clock.scan.pending')}</p> : null}
        {scan.data ? (
          <p className="flex items-center gap-2 text-lg font-semibold text-success">
            <OkIcon className="size-6" aria-hidden />
            {t(`clock.scan.done.${scan.data.kind}`, { time: scan.data.time })}
          </p>
        ) : null}
        <ErrorNote error={scan.error} />
        <Link to="/clock" className="text-sm font-medium underline underline-offset-2">
          {t('clock.scan.back')}
        </Link>
      </section>
    </div>
  );
}
