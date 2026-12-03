import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { StatusBadge } from '../../components/StatusBadge';
import { formatBytes } from '../settings/StorageCard';

import { fetchStorage } from './atlas-api';

/** State of the storage in four steps and consumption of each school (US-48). */
export function AtlasStoragePage() {
  const { t, i18n } = useTranslation();
  const storage = useQuery({ queryKey: ['atlas-storage'], queryFn: fetchStorage, staleTime: 0 });
  const number = new Intl.NumberFormat(i18n.language);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold">
          <span className="highlight">{t('atlas.storage.title')}</span>
        </h1>
        <p className="mt-2 text-sm text-fg-muted">{t('atlas.storage.intro')}</p>
      </div>
      <ErrorNote error={storage.error} />
      {storage.isPending ? (
        <p className="text-fg-muted" role="status">
          {t('app.loading')}
        </p>
      ) : null}
      {storage.data ? (
        <>
          <section aria-labelledby="check-title" className="card flex flex-col gap-3 p-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="check-title" className="text-lg font-semibold">
                {t('atlas.storage.check')}
              </h2>
              <StatusBadge tone={storage.data.check.ok ? 'success' : 'danger'}>
                {storage.data.check.ok ? t('atlas.storage.ok') : t('atlas.storage.failed')}
              </StatusBadge>
              <span className="text-sm text-fg-muted">
                {t('atlas.storage.driver', { driver: storage.data.check.driver })}
              </span>
            </div>
            <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {storage.data.check.steps.map((item, index) => (
                <li
                  key={item.step}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm"
                >
                  <span>{`${index + 1}. ${t(`atlas.storage.steps.${item.step}`)}`}</span>
                  <StatusBadge tone={item.ok ? 'success' : 'danger'}>
                    {item.ok ? t('atlas.storage.ok') : t('atlas.storage.failed')}
                  </StatusBadge>
                </li>
              ))}
            </ol>
          </section>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-sm">
              <caption className="sr-only">{t('atlas.storage.bySchool')}</caption>
              <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    {t('atlas.schools.school')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    {t('settings.storage.files')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    {t('settings.storage.volume')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {storage.data.schools.map((school) => (
                  <tr key={school.schoolId} className="border-b border-border last:border-b-0">
                    <th scope="row" className="px-4 py-3 font-semibold">
                      {school.name}
                      <span className="block text-xs font-normal text-fg-muted">{school.code}</span>
                    </th>
                    <td className="px-4 py-3">{number.format(school.fileCount)}</td>
                    <td className="px-4 py-3">{formatBytes(school.usedBytes, i18n.language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
