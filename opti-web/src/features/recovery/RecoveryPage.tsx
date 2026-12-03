import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ChoicePills } from '../../components/ChoicePills';
import { type DataColumn, DataTable } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState } from '../../components/States';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { RemindIcon, ViewIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear, useSections } from '../structure/structure-api';
import { AggregateTable } from './AggregateTable';
import {
  fetchRecoveryStudents,
  RECOVERY_KEY,
  type RecoveryFilters,
  type RecoveryStudent,
  type ReminderTarget,
  type Situation,
  SITUATIONS,
  useRecoveryOverview,
} from './recovery-api';
import { ReminderForm } from './ReminderForm';

export const SITUATION_TONES: Record<Situation, StatusTone> = {
  UNPAID: 'danger',
  PARTIAL: 'warning',
  SETTLED: 'success',
  NO_FEES: 'neutral',
};
type SituationChoice = Situation | 'ALL';
const CHOICES: SituationChoice[] = ['ALL', ...SITUATIONS];
/**
 * Recovery of the year (US-24, US-25): money by section, class and fee type, the students by
 * situation, and the reminders to their guardians (US-26).
 */
export function RecoveryPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const yearId = year?.schoolYearId ?? null;
  const sections = useSections();
  const [filters, setFilters] = useState<RecoveryFilters>({
    classId: null,
    sectionId: null,
    feeTypeId: null,
    situation: null,
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [hidesEmpty, setHidesEmpty] = useState(true);
  const [reminder, setReminder] = useState<{ title: string; target: ReminderTarget } | null>(null);
  const overview = useRecoveryOverview(yearId, filters.sectionId);
  const canRemind = year?.status !== 'CLOSED' && hasPermission(me, 'RECOVERY_REMIND');
  const currencyCode = overview.data?.currencyCode ?? '';
  const set = (change: Partial<RecoveryFilters>): void => {
    setFilters({ ...filters, ...change });
    setSelected([]);
  };
  const listRef = useRef<HTMLDivElement>(null);
  // The list of the students stands under the three summaries: filtering it without showing it
  // would look like a button that does nothing.
  const showClass = (shownClassId: string): void => {
    set({ classId: shownClassId });
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    listRef.current?.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    listRef.current?.focus({ preventScroll: true });
  };
  const toggle = (enrollmentId: string): void =>
    setSelected((ids) =>
      ids.includes(enrollmentId) ? ids.filter((id) => id !== enrollmentId) : [...ids, enrollmentId],
    );
  const feeTarget = filters.feeTypeId ? { feeTypeId: filters.feeTypeId } : {};

  const columns = useMemo<DataColumn<RecoveryStudent>[]>(
    () => [
      ...(canRemind
        ? [
            {
              id: 'select',
              header: t('recovery.columns.select'),
              cell: (row: RecoveryStudent) =>
                row.situation === 'UNPAID' || row.situation === 'PARTIAL' ? (
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={selected.includes(row.enrollmentId)}
                    onChange={() => toggle(row.enrollmentId)}
                    aria-label={t('recovery.selectNamed', { name: row.studentName })}
                  />
                ) : null,
            },
          ]
        : []),
      {
        id: 'student',
        header: t('recovery.columns.student'),
        sortable: true,
        cell: (row) => (
          <Link to={`/students/${row.studentId}`} className="font-medium hover:underline">
            {row.studentName}
          </Link>
        ),
        exportValue: (row) => row.studentName,
      },
      {
        id: 'registrationNumber',
        header: t('students.columns.registrationNumber'),
        cell: (row) => <span className="tabular-nums">{row.registrationNumber}</span>,
        exportValue: (row) => row.registrationNumber,
      },
      {
        id: 'class',
        header: t('recovery.columns.class'),
        sortable: true,
        cell: (row) => row.className,
        exportValue: (row) => row.className,
      },
      {
        id: 'guardianPhone',
        header: t('recovery.columns.guardianPhone'),
        cell: (row) => <span className="tabular-nums">{row.guardianPhone}</span>,
        exportValue: (row) => row.guardianPhone,
      },
      {
        id: 'expected',
        header: t('recovery.columns.expected'),
        sortable: true,
        align: 'right',
        cell: (row) => <MoneyAmount amount={row.expectedAmount} currencyCode={currencyCode} />,
        exportValue: (row) => row.expectedAmount,
      },
      {
        id: 'paid',
        header: t('recovery.columns.paid'),
        sortable: true,
        align: 'right',
        cell: (row) => <MoneyAmount amount={row.paidAmount} currencyCode={currencyCode} />,
        exportValue: (row) => row.paidAmount,
      },
      {
        id: 'remaining',
        header: t('recovery.columns.remaining'),
        sortable: true,
        align: 'right',
        cell: (row) => <MoneyAmount amount={row.remainingAmount} currencyCode={currencyCode} />,
        exportValue: (row) => row.remainingAmount,
      },
      {
        id: 'nextDueOn',
        header: t('recovery.columns.nextDueOn'),
        cell: (row) => formatDate(row.nextDueOn, i18n.language),
        exportValue: (row) => row.nextDueOn,
      },
      {
        id: 'situation',
        header: t('recovery.columns.situation'),
        cell: (row) => (
          <StatusBadge tone={SITUATION_TONES[row.situation]}>
            {t(`recovery.situations.${row.situation}`)}
          </StatusBadge>
        ),
        exportValue: (row) => t(`recovery.situations.${row.situation}`),
      },
    ],
    [t, i18n.language, canRemind, selected, currencyCode],
  );

  if (!year)
    return (
      <div className="card">
        <EmptyState title={t('quickPayment.noOpenYear')} />
      </div>
    );
  const data = overview.data;
  const classes = data?.classes ?? [];
  const shown = classes.filter((row) => !hidesEmpty || row.studentCount > 0);
  const classId = classes.some((item) => item.classId === filters.classId) ? filters.classId : null;
  const active: RecoveryFilters = { ...filters, classId };
  const figures = data
    ? ([
        ['expected', data.total.expectedAmount],
        ['paid', data.total.paidAmount],
        ['remaining', data.total.remainingAmount],
      ] as const)
    : [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">
            <span className="highlight">{t('recovery.title')}</span>
          </h1>
          <p className="mt-2 text-fg-muted">{t('recovery.intro', { year: year.label })}</p>
        </div>
        <SearchableSelect
          label={t('recovery.filterSection')}
          hideLabel
          className="w-52"
          placeholder={t('recovery.allSections')}
          clearLabel={t('recovery.allSections')}
          options={(sections.data ?? [])
            .filter((section) => section.isActive)
            .map((section) => ({
              value: section.sectionId,
              label: t(`sections.${section.code}`),
            }))}
          value={filters.sectionId}
          onChange={(value) => set({ sectionId: value, classId: null })}
        />
      </header>
      <ErrorNote error={overview.error ?? sections.error} />

      {data ? (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {figures.map(([key, amount]) => (
              <div key={key} className="card px-4 py-3">
                <dt className="text-sm text-fg-muted">{t(`recovery.figures.${key}`)}</dt>
                <dd className="font-display text-xl font-bold">
                  <MoneyAmount amount={amount} currencyCode={currencyCode} />
                </dd>
              </div>
            ))}
            <div className="card px-4 py-3">
              <dt className="text-sm text-fg-muted">{t('recovery.figures.rate')}</dt>
              <dd className="font-display text-xl font-bold tabular-nums">{data.total.rate} %</dd>
            </div>
          </dl>

          {data.sections.length > 1 ? (
            <section aria-labelledby="recovery-sections" className="card flex flex-col gap-2 p-5">
              <h2 id="recovery-sections" className="text-lg font-semibold">
                {t('recovery.bySection')}
              </h2>
              <AggregateTable
                caption={t('recovery.bySection')}
                firstColumn={t('recovery.columns.section')}
                currencyCode={currencyCode}
                rows={data.sections.map((row) => ({
                  ...row,
                  id: row.sectionId,
                  label: t(`sections.${row.sectionCode}`),
                }))}
              />
            </section>
          ) : null}

          <section aria-labelledby="recovery-classes" className="card flex flex-col gap-2 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="recovery-classes" className="text-lg font-semibold">
                {t('recovery.byClass')}
              </h2>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={hidesEmpty}
                  onChange={(event) => setHidesEmpty(event.target.checked)}
                />
                {t('dashboard.hideEmpty')}
              </label>
            </div>
            {shown.length === 0 ? (
              <p className="text-sm text-fg-muted">{t('recovery.noClass')}</p>
            ) : (
              <AggregateTable
                caption={t('recovery.byClass')}
                firstColumn={t('recovery.columns.class')}
                currencyCode={currencyCode}
                hasActions
                rows={shown.map((row) => ({
                  ...row,
                  id: row.classId,
                  label: row.className,
                  action: (
                    <RowActions>
                      <RowAction
                        icon={ViewIcon}
                        label={t('recovery.showNamed', { name: row.className })}
                        onClick={() => showClass(row.classId)}
                      />
                      {canRemind && row.unpaidCount + row.partialCount > 0 ? (
                        <RowAction
                          icon={RemindIcon}
                          label={t('recovery.remindNamed', { name: row.className })}
                          onClick={() =>
                            setReminder({
                              title: t('reminders.titleClass', { name: row.className }),
                              target: { classId: row.classId },
                            })
                          }
                        />
                      ) : null}
                    </RowActions>
                  ),
                }))}
              />
            )}
          </section>

          {data.feeTypes.length > 0 ? (
            <section aria-labelledby="recovery-fees" className="card flex flex-col gap-2 p-5">
              <h2 id="recovery-fees" className="text-lg font-semibold">
                {t('recovery.byFeeType')}
              </h2>
              <AggregateTable
                caption={t('recovery.byFeeType')}
                firstColumn={t('recovery.columns.feeType')}
                currencyCode={currencyCode}
                rows={data.feeTypes.map((row) => ({ ...row, id: row.feeTypeId, label: row.name }))}
              />
            </section>
          ) : null}

          <ChoicePills
            label={t('recovery.filterSituation')}
            options={CHOICES.map((value) => ({
              value,
              label:
                value === 'ALL' ? t('recovery.allSituations') : t(`recovery.situations.${value}`),
            }))}
            value={filters.situation ?? 'ALL'}
            onChange={(value) => set({ situation: value === 'ALL' ? null : value })}
          />
          {/* "See the students" of a class lands here: the list is far below its button. */}
          <div ref={listRef} tabIndex={-1} className="scroll-mt-4 outline-none">
            <DataTable
              title={t('recovery.listTitle', { year: year.label })}
              queryKey={[...RECOVERY_KEY, 'students', year.schoolYearId, active]}
              fetchPage={(query) => fetchRecoveryStudents(year.schoolYearId, active, query)}
              columns={columns}
              rowId={(row) => row.enrollmentId}
              searchPlaceholder={t('recovery.search')}
              emptyTitle={t('recovery.none')}
              filters={
                <div className="flex flex-wrap items-center gap-3">
                  <SearchableSelect
                    label={t('students.filterClass')}
                    hideLabel
                    className="w-48"
                    placeholder={t('students.allClasses')}
                    clearLabel={t('students.allClasses')}
                    options={classes.map((item) => ({
                      value: item.classId,
                      label: item.className,
                      hint: t(`sections.${item.sectionCode}`),
                    }))}
                    value={classId}
                    onChange={(value) => set({ classId: value })}
                  />
                  <SearchableSelect
                    label={t('recovery.filterFeeType')}
                    hideLabel
                    className="w-52"
                    placeholder={t('recovery.allFeeTypes')}
                    clearLabel={t('recovery.allFeeTypes')}
                    options={data.feeTypes.map((item) => ({
                      value: item.feeTypeId,
                      label: item.name,
                    }))}
                    value={filters.feeTypeId}
                    onChange={(value) => set({ feeTypeId: value })}
                  />
                </div>
              }
              actions={
                canRemind ? (
                  selected.length > 0 ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        setReminder({
                          title: t('reminders.titleSelection', { count: selected.length }),
                          target: { enrollmentIds: selected, ...feeTarget },
                        })
                      }
                    >
                      {t('recovery.remindSelected', { count: selected.length })}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        setReminder({
                          title: classId
                            ? t('reminders.titleClass', {
                                name: classes.find((item) => item.classId === classId)?.className,
                              })
                            : t('reminders.titleAll'),
                          target: { ...(classId ? { classId } : {}), ...feeTarget },
                        })
                      }
                    >
                      {classId ? t('recovery.remindClass') : t('recovery.remindAll')}
                    </button>
                  )
                ) : null
              }
            />
          </div>
        </>
      ) : null}

      {reminder ? (
        <Modal title={reminder.title} onClose={() => setReminder(null)}>
          <ReminderForm
            yearId={year.schoolYearId}
            target={reminder.target}
            onDone={() => {
              setReminder(null);
              setSelected([]);
            }}
          />
        </Modal>
      ) : null}
    </div>
  );
}
