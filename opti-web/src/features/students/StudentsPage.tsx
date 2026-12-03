import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { type DataColumn, DataTable } from '../../components/DataTable';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import {
  AddIcon,
  CallIcon,
  ImportIcon,
  NextIcon,
  PreviousIcon,
  ViewIcon,
  WhatsAppIcon,
} from '../../icons';
import { hasPermission, useSession } from '../auth/session';
import { CLASSES_KEY, fetchClasses, useActiveYear, useYears } from '../structure/structure-api';
import {
  fetchStudents,
  GENDERS,
  NO_FILTER,
  type StudentCounts,
  type StudentFilters,
  type StudentListItem,
  STUDENTS_KEY,
  whatsAppLink,
} from './students-api';
import { StudentCards } from './StudentCards';
import { StudentsTabs } from './StudentsTabs';

const linkButton =
  'flex items-center gap-2 rounded-full border-[1.5px] border-input-border bg-surface px-3.5 py-2 text-sm font-medium hover:bg-surface-2';
const iconLink = 'rounded-full p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg';

/**
 * Students of the school year chosen in the top bar (US-12): filters, counters, and the class
 * by class walk of US-13 through the previous and next buttons.
 */
export function StudentsPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const canManage = hasPermission(me, 'STUDENT_MANAGE');
  const years = useYears();
  const year = useActiveYear();
  const [filters, setFilters] = useState<StudentFilters>(NO_FILTER);
  const [counts, setCounts] = useState<StudentCounts | null>(null);
  const yearId = year?.schoolYearId ?? null;
  const classes = useQuery({
    queryKey: [...CLASSES_KEY, 'options', yearId],
    queryFn: () =>
      fetchClasses(yearId ?? '', null, {
        search: '',
        sort: null,
        direction: 'asc',
        page: 1,
        pageSize: 100,
      }),
    enabled: yearId !== null,
  });
  const classList = classes.data?.items ?? [];
  // A class of another year is forgotten when the year of the top bar changes.
  const classId = classList.some((item) => item.classId === filters.classId)
    ? filters.classId
    : null;
  const active: StudentFilters = { ...filters, classId };
  const set = (change: Partial<StudentFilters>): void => setFilters({ ...active, ...change });
  const classIndex = classList.findIndex((item) => item.classId === classId);
  const step = (by: number): void => {
    const next =
      classList[classIndex === -1 ? (by > 0 ? 0 : classList.length - 1) : classIndex + by];
    if (next) set({ classId: next.classId });
  };
  const date = useMemo(() => new Intl.DateTimeFormat(i18n.language), [i18n.language]);

  const columns = useMemo<DataColumn<StudentListItem>[]>(
    () => [
      {
        id: 'name',
        header: t('students.columns.name'),
        sortable: true,
        cell: (row) => (
          <span className="flex flex-wrap items-center gap-2">
            <Link to={`/students/${row.studentId}`} className="font-medium hover:underline">
              {row.lastName} {row.firstName}
            </Link>
            {row.kind === 'NEW' ? <StatusBadge tone="info">{t('students.new')}</StatusBadge> : null}
            {row.isBoarding ? (
              <StatusBadge tone="neutral">{t('students.boarding')}</StatusBadge>
            ) : null}
          </span>
        ),
        exportValue: (row) => `${row.lastName} ${row.firstName}`,
      },
      {
        id: 'registrationNumber',
        header: t('students.columns.registrationNumber'),
        sortable: true,
        cell: (row) => <span className="tabular-nums">{row.registrationNumber}</span>,
        exportValue: (row) => row.registrationNumber,
      },
      {
        id: 'class',
        header: t('students.columns.class'),
        sortable: true,
        cell: (row) => row.className,
        exportValue: (row) => row.className,
      },
      {
        id: 'gender',
        header: t('students.columns.gender'),
        cell: (row) => t(`genders.${row.gender}`),
        exportValue: (row) => t(`genders.${row.gender}`),
      },
      {
        id: 'bornOn',
        header: t('students.columns.bornOn'),
        sortable: true,
        cell: (row) => date.format(new Date(`${row.bornOn}T00:00:00`)),
        exportValue: (row) => row.bornOn,
      },
      {
        id: 'guardian',
        header: t('students.columns.guardian'),
        cell: (row) => (
          <span className="flex flex-col">
            <span>{row.guardianName}</span>
            <span className="text-xs tabular-nums text-fg-muted">{row.guardianPhone}</span>
          </span>
        ),
        exportValue: (row) => row.guardianName,
      },
      {
        // The phone is called from the actions; the exports still carry it in its own column.
        id: 'guardianPhone',
        header: t('students.columns.guardianPhone'),
        cell: () => null,
        exportValue: (row) => row.guardianPhone,
        exportOnly: true,
      },
      {
        id: 'status',
        header: t('students.columns.status'),
        cell: (row) => (
          <StatusBadge tone={row.status === 'ACTIVE' ? 'success' : 'neutral'}>
            {t(`students.statuses.${row.status}`)}
          </StatusBadge>
        ),
        exportValue: (row) => t(`students.statuses.${row.status}`),
      },
      {
        id: 'actions',
        header: t('table.actions'),
        align: 'right',
        cell: (row) => (
          <RowActions>
            <RowAction
              icon={ViewIcon}
              label={t('students.openFile', { name: `${row.lastName} ${row.firstName}` })}
              to={`/students/${row.studentId}`}
            />
            {row.guardianPhone ? (
              <>
                <RowAction
                  icon={CallIcon}
                  label={t('students.call', { name: row.guardianName })}
                  href={`tel:${row.guardianPhone}`}
                />
                <RowAction
                  icon={WhatsAppIcon}
                  label={t('students.whatsApp', { name: row.guardianName })}
                  href={whatsAppLink(row.guardianPhone)}
                  newTab
                />
              </>
            ) : null}
          </RowActions>
        ),
      },
    ],
    [t, date],
  );

  const toggle = (key: 'isBoarding' | 'isIncomplete', label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-4"
        checked={active[key]}
        onChange={(event) => set({ [key]: event.target.checked })}
      />
      {label}
    </label>
  );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">
            <span className="highlight">{t('students.title')}</span>
          </h1>
          <p className="mt-2 text-fg-muted">
            {year ? t('students.introYear', { year: year.label }) : t('students.intro')}
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/students/import" className={linkButton}>
              <ImportIcon className="size-4" aria-hidden />
              {t('students.import')}
            </Link>
            <Link to="/students/new" className="btn flex items-center gap-2">
              <AddIcon className="size-4" aria-hidden />
              {t('students.enroll')}
            </Link>
          </div>
        ) : null}
      </header>
      <StudentsTabs />

      {year ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(['total', 'active', 'inactive', 'boarding'] as const).map((key) => (
              <div key={key} className="card px-4 py-3">
                <dt className="text-sm text-fg-muted">{t(`students.counts.${key}`)}</dt>
                <dd className="font-display text-2xl font-bold tabular-nums">
                  {counts ? counts[key] : '-'}
                </dd>
              </div>
            ))}
          </dl>
          <DataTable
            title={t('students.listTitle', { year: year.label })}
            queryKey={[...STUDENTS_KEY, year.schoolYearId, active]}
            fetchPage={async (query) => {
              const page = await fetchStudents(year.schoolYearId, active, query);
              if (!query.exportFormat) setCounts(page.counts);
              return page;
            }}
            columns={columns}
            rowId={(row) => row.studentId}
            searchPlaceholder={t('students.search')}
            emptyTitle={t('students.none')}
            emptyHelp={canManage ? t('students.noneHelp') : undefined}
            renderCards={(rows) => (
              <StudentCards title={t('students.listTitle', { year: year.label })} rows={rows} />
            )}
            filters={
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className={iconLink}
                    onClick={() => step(-1)}
                    disabled={classList.length === 0 || classIndex === 0}
                    aria-label={t('students.previousClass')}
                    title={t('students.previousClass')}
                  >
                    <PreviousIcon className="size-4" aria-hidden />
                  </button>
                  <SearchableSelect
                    label={t('students.filterClass')}
                    hideLabel
                    className="w-48"
                    placeholder={t('students.allClasses')}
                    clearLabel={t('students.allClasses')}
                    options={classList.map((item) => ({
                      value: item.classId,
                      label: item.name,
                      hint: t(`sections.${item.sectionCode}`),
                    }))}
                    value={classId}
                    onChange={(value) => set({ classId: value })}
                  />
                  <button
                    type="button"
                    className={iconLink}
                    onClick={() => step(1)}
                    disabled={classList.length === 0 || classIndex === classList.length - 1}
                    aria-label={t('students.nextClass')}
                    title={t('students.nextClass')}
                  >
                    <NextIcon className="size-4" aria-hidden />
                  </button>
                </div>
                <SearchableSelect
                  label={t('students.filterStatus')}
                  hideLabel
                  className="w-48"
                  placeholder={t('students.allStatuses')}
                  clearLabel={t('students.allStatuses')}
                  options={(['ACTIVE', 'INACTIVE'] as const).map((value) => ({
                    value,
                    label: t(`students.statuses.${value}`),
                  }))}
                  value={active.status}
                  onChange={(value) => set({ status: value as StudentFilters['status'] })}
                />
                <SearchableSelect
                  label={t('students.filterKind')}
                  hideLabel
                  className="w-56"
                  placeholder={t('students.allKinds')}
                  clearLabel={t('students.allKinds')}
                  options={(['NEW', 'RETURNING'] as const).map((value) => ({
                    value,
                    label: t(`students.kinds.${value}`),
                  }))}
                  value={active.kind}
                  onChange={(value) => set({ kind: value as StudentFilters['kind'] })}
                />
                <SearchableSelect
                  label={t('students.filterGender')}
                  hideLabel
                  className="w-48"
                  placeholder={t('students.allGenders')}
                  clearLabel={t('students.allGenders')}
                  options={GENDERS.map((value) => ({ value, label: t(`genders.${value}`) }))}
                  value={active.gender}
                  onChange={(value) => set({ gender: value as StudentFilters['gender'] })}
                />
                {toggle('isBoarding', t('students.onlyBoarding'))}
                {toggle('isIncomplete', t('students.onlyIncomplete'))}
              </div>
            }
          />
        </>
      ) : years.data ? (
        <div className="card">
          <EmptyState title={t('enrollment.noYear')}>{t('enrollment.noYearHelp')}</EmptyState>
        </div>
      ) : null}
    </div>
  );
}
