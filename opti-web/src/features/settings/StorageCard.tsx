import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { authedRequest } from '../auth/session';

interface StorageUsage {
  usedBytes: number;
  fileCount: number;
}

const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

/** 1536 -> "1,5 ko" in the language of the screen. */
export function formatBytes(bytes: number, locale: string): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: UNITS[unit],
    unitDisplay: 'short',
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
}

/** Volume and number of files of the school (US-48), for whoever manages its settings. */
export function StorageCard() {
  const { t, i18n } = useTranslation();
  const usage = useQuery({
    queryKey: ['storage-usage'],
    queryFn: () => authedRequest<StorageUsage>('/api/v1/files/usage'),
  });

  return (
    <section aria-labelledby="storage-title" className="card flex flex-col gap-3 p-5">
      <div>
        <h2 id="storage-title" className="text-lg font-semibold">
          {t('settings.storage.title')}
        </h2>
        <p className="text-sm text-fg-muted">{t('settings.storage.help')}</p>
      </div>
      <ErrorNote error={usage.error} />
      {usage.data ? (
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[11rem_1fr]">
          <dt className="text-fg-muted">{t('settings.storage.files')}</dt>
          <dd className="font-medium">
            {new Intl.NumberFormat(i18n.language).format(usage.data.fileCount)}
          </dd>
          <dt className="text-fg-muted">{t('settings.storage.volume')}</dt>
          <dd className="font-medium">{formatBytes(usage.data.usedBytes, i18n.language)}</dd>
        </dl>
      ) : null}
    </section>
  );
}
