import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { StatusBadge } from '../../components/StatusBadge';
import { AddIcon, SearchIcon } from '../../icons';
import { countryName, formatDate } from '../../lib/format';
import { useDebounced } from '../../lib/use-debounced';

import { fetchDashboard, SCHOOL_STATUSES, type SchoolStatus, STATUS_TONES } from './atlas-api';

/** Dashboard of Atlas (US-56): one line per school, counts by status, search and filter. */
export function AtlasSchoolsPage() {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<SchoolStatus | null>(null);
  const settledSearch = useDebounced(search.trim());
  const dashboard = useQuery({
    queryKey: ['atlas-schools', settledSearch, status],
    queryFn: () => fetchDashboard(settledSearch, status),
    placeholderData: keepPreviousData,
  });
  const schools = dashboard.data?.schools ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            <span className="highlight">{t('atlas.schools.title')}</span>
          </h1>
          <p className="mt-2 text-sm text-fg-muted">{t('atlas.schools.intro')}</p>
        </div>
        <Link to="/atlas/schools/new" className="btn">
          <AddIcon className="size-4" aria-hidden />
          {t('atlas.schools.new')}
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">{t('atlas.schools.search')}</span>
          <SearchIcon
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted"
            aria-hidden
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('atlas.schools.search')}
            maxLength={100}
            className="w-full rounded-full border-[1.5px] border-input-border bg-surface py-2 pl-9 pr-4 text-sm text-fg placeholder:text-fg-muted"
          />
        </label>
        <div
          role="radiogroup"
          aria-label={t('atlas.schools.status')}
          className="flex flex-wrap gap-0.5 rounded-2xl border border-border bg-surface p-1"
        >
          {[null, ...SCHOOL_STATUSES].map((value) => (
            <button
              key={value ?? 'ALL'}
              type="button"
              role="radio"
              aria-checked={status === value}
              onClick={() => setStatus(value)}
              className={`rounded-full px-3 py-1.5 text-sm ${status === value ? 'bg-pastel font-medium text-pastel-fg' : 'text-fg-muted hover:text-fg'}`}
            >
              {value ? t(`atlas.status.${value}`) : t('atlas.schools.all')}
              {value && dashboard.data ? ` (${dashboard.data.counts[value]})` : ''}
            </button>
          ))}
        </div>
      </div>

      <ErrorNote error={dashboard.error} />

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[46rem] text-left text-sm">
          <caption className="sr-only">{t('atlas.schools.title')}</caption>
          <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.schools.school')}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.schools.country')}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.schools.status')}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.schools.origin')}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.schools.registered')}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.schools.lastActivity')}
              </th>
            </tr>
          </thead>
          <tbody>
            {schools.map((school) => (
              <tr key={school.schoolId} className="border-b border-border last:border-b-0">
                <th scope="row" className="px-4 py-3 font-normal">
                  <Link
                    to={`/atlas/schools/${school.schoolId}`}
                    className="font-semibold text-primary underline"
                  >
                    {school.name}
                  </Link>
                  <span className="block text-xs text-fg-muted">{school.code}</span>
                </th>
                <td className="px-4 py-3">{countryName(school.countryCode, i18n.language)}</td>
                <td className="px-4 py-3">
                  <StatusBadge tone={STATUS_TONES[school.status]}>
                    {t(`atlas.status.${school.status}`)}
                  </StatusBadge>
                </td>
                <td className="px-4 py-3">{t(`atlas.origin.${school.registeredVia}`)}</td>
                <td className="px-4 py-3">{formatDate(school.createdAt, i18n.language)}</td>
                <td className="px-4 py-3">
                  {formatDate(school.lastActivityAt, i18n.language) ?? t('atlas.schools.never')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {dashboard.data && schools.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-fg-muted">{t('atlas.schools.empty')}</p>
        ) : null}
        {dashboard.isPending ? (
          <p className="px-4 py-8 text-center text-sm text-fg-muted" role="status">
            {t('app.loading')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
