import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { type DataColumn, DataTable } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RowAction } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { JustifyIcon } from '../../icons';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import {
  ATTENDANCE_KEY,
  type AttendanceSession,
  type AttendanceStat,
  type AttendanceTotals,
  excuseMark,
  fetchAttendanceStats,
  HALF_DAYS,
  type HalfDay,
  MARK_STATUSES,
  type MarkLine,
  type MarkStatus,
  openSession,
  saveMarks,
  useAcademicChoice,
  useAcademicClasses,
} from './academics-api';
import { AcademicsHeader, ghostButton, Toggle } from './shared';

const today = (): string => new Date().toISOString().slice(0, 10);

/** Excuses an absence or a lateness with its reason, or takes the excuse back (US-53). */
function ExcuseForm({ line, onDone }: { line: MarkLine; onDone: () => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState(line.excuseReason ?? '');
  const change = useMutation({
    mutationFn: (isExcused: boolean) =>
      excuseMark(line.attendanceMarkId ?? '', isExcused, isExcused ? reason.trim() : null),
    onSuccess: onDone,
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (reason.trim().length >= 3) change.mutate(true);
      }}
    >
      <TextField
        label={t('academics.attendance.excuseReason')}
        required
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <ErrorNote error={change.error} />
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="btn"
          disabled={change.isPending || reason.trim().length < 3}
        >
          {t('academics.attendance.excuse')}
        </button>
        {line.isExcused ? (
          <button
            type="button"
            className={ghostButton}
            disabled={change.isPending}
            onClick={() => change.mutate(false)}
          >
            {t('academics.attendance.unexcuse')}
          </button>
        ) : null}
      </div>
    </form>
  );
}

/** The roll call of a class for a half day (US-53). */
function RollCall({ classId, isYearOpen }: { classId: string; isYearOpen: boolean }) {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const [heldOn, setHeldOn] = useState(today());
  const [halfDay, setHalfDay] = useState<HalfDay>('MORNING');
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [marks, setMarks] = useState<Record<string, MarkStatus>>({});
  const [excused, setExcused] = useState<MarkLine | null>(null);
  const load = (opened: AttendanceSession): void => {
    setSession(opened);
    setMarks(
      Object.fromEntries(
        opened.lines.flatMap((line) => (line.status ? [[line.enrollmentId, line.status]] : [])),
      ),
    );
  };
  const open = useMutation({
    mutationFn: () => openSession({ classId, heldOn, halfDay }),
    onSuccess: load,
  });
  const save = useMutation({
    mutationFn: () =>
      saveMarks(
        session?.attendanceSessionId ?? '',
        Object.entries(marks).map(([enrollmentId, status]) => ({ enrollmentId, status })),
      ),
    onSuccess: load,
  });
  const canCall =
    isYearOpen && (hasPermission(me, 'ATTENDANCE_ENTER') || hasPermission(me, 'ACADEMICS_MANAGE'));
  const canExcuse = isYearOpen && hasPermission(me, 'ATTENDANCE_EXCUSE');
  const reset = (): void => {
    setSession(null);
    save.reset();
  };
  const isCurrent =
    session?.classId === classId && session.heldOn === heldOn && session.halfDay === halfDay;
  const alerts = save.data?.alerts;
  return (
    <section className="card flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-end gap-4">
        <TextField
          label={t('academics.attendance.day')}
          type="date"
          max={today()}
          value={heldOn}
          onChange={(event) => {
            setHeldOn(event.target.value);
            reset();
          }}
        />
        <ChoicePills
          label={t('academics.attendance.halfDay')}
          options={HALF_DAYS.map((value) => ({
            value,
            label: t(`academics.attendance.halfDays.${value}`),
          }))}
          value={halfDay}
          onChange={(value) => {
            setHalfDay(value);
            reset();
          }}
        />
        {canCall && !isCurrent ? (
          <button
            type="button"
            className="btn"
            disabled={open.isPending || heldOn === ''}
            onClick={() => open.mutate()}
          >
            {t('academics.attendance.open')}
          </button>
        ) : null}
      </div>
      <ErrorNote error={open.error ?? save.error} />
      {session && isCurrent ? (
        <>
          {session.lines.length === 0 ? (
            <EmptyState title={t('academics.results.noStudent')} />
          ) : (
            <>
              <div>
                <button
                  type="button"
                  className={ghostButton}
                  onClick={() =>
                    setMarks(
                      Object.fromEntries(
                        session.lines.map((line) => [
                          line.enrollmentId,
                          marks[line.enrollmentId] ?? 'PRESENT',
                        ]),
                      ),
                    )
                  }
                >
                  {t('academics.attendance.allPresent')}
                </button>
              </div>
              <ul className="flex flex-col divide-y divide-border">
                {session.lines.map((line) => (
                  <li
                    key={line.enrollmentId}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5"
                  >
                    <span className="flex min-w-40 flex-col">
                      <span className="font-medium">{line.studentName}</span>
                      <span className="text-xs tabular-nums text-fg-muted">
                        {line.registrationNumber}
                      </span>
                    </span>
                    <span
                      role="group"
                      aria-label={t('academics.attendance.markOf', { name: line.studentName })}
                      className="flex flex-wrap items-center gap-2"
                    >
                      {MARK_STATUSES.map((status) => (
                        <Toggle
                          key={status}
                          isOn={marks[line.enrollmentId] === status}
                          onClick={() =>
                            setMarks((all) => ({ ...all, [line.enrollmentId]: status }))
                          }
                        >
                          {t(`academics.attendance.marks.${status}`)}
                        </Toggle>
                      ))}
                      {line.isExcused ? (
                        <StatusBadge tone="info">{t('academics.attendance.excused')}</StatusBadge>
                      ) : null}
                      {canExcuse &&
                      line.attendanceMarkId &&
                      line.status !== 'PRESENT' &&
                      line.status !== null ? (
                        <RowAction
                          icon={JustifyIcon}
                          label={t('academics.attendance.excuseNamed', {
                            name: line.studentName,
                          })}
                          onClick={() => setExcused(line)}
                        />
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
              {save.isSuccess ? (
                <p role="status" className="text-sm font-medium">
                  {t('academics.attendance.saved')}
                  {alerts && alerts.queued > 0
                    ? ` ${t('academics.attendance.alerted', { count: alerts.queued })}`
                    : ''}
                </p>
              ) : null}
              {alerts?.blockedBy ? (
                <p role="alert" className="text-sm font-medium text-danger">
                  {t('academics.attendance.alertBlocked')}
                </p>
              ) : null}
              {canCall ? (
                <div>
                  <button
                    type="button"
                    className="btn"
                    disabled={save.isPending || Object.keys(marks).length === 0}
                    onClick={() => save.mutate()}
                  >
                    {t('academics.attendance.save')}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </>
      ) : (
        <p className="text-sm text-fg-muted">
          {t(canCall ? 'academics.attendance.openHelp' : 'academics.attendance.readOnly')}
        </p>
      )}
      {excused ? (
        <Modal
          title={t('academics.attendance.excuseTitle', { name: excused.studentName })}
          onClose={() => setExcused(null)}
        >
          <ExcuseForm
            line={excused}
            onDone={() => {
              setExcused(null);
              open.mutate();
            }}
          />
        </Modal>
      ) : null}
    </section>
  );
}

/** Absences and lateness by student over a span of days (US-54). */
function AttendanceStats({ yearId, classId }: { yearId: string; classId: string | null }) {
  const { t } = useTranslation();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [totals, setTotals] = useState<AttendanceTotals | null>(null);
  const columns = useMemo<DataColumn<AttendanceStat>[]>(
    () => [
      {
        id: 'student',
        header: t('academics.attendance.columns.student'),
        sortable: true,
        cell: (row) => (
          <span className="flex flex-col">
            <span className="font-medium">{row.studentName}</span>
            <span className="text-xs tabular-nums text-fg-muted">{row.registrationNumber}</span>
          </span>
        ),
        exportValue: (row) => row.studentName,
      },
      {
        id: 'class',
        header: t('academics.attendance.columns.class'),
        sortable: true,
        cell: (row) => row.className,
        exportValue: (row) => row.className,
      },
      {
        id: 'absences',
        header: t('academics.attendance.columns.absences'),
        sortable: true,
        align: 'right',
        cell: (row) => row.absenceCount,
        exportValue: (row) => row.absenceCount,
      },
      {
        id: 'unexcused',
        header: t('academics.attendance.columns.unexcused'),
        sortable: true,
        align: 'right',
        cell: (row) => row.unexcusedCount,
        exportValue: (row) => row.unexcusedCount,
      },
      {
        id: 'lates',
        header: t('academics.attendance.columns.lates'),
        sortable: true,
        align: 'right',
        cell: (row) => row.lateCount,
        exportValue: (row) => row.lateCount,
      },
      {
        id: 'rate',
        header: t('academics.attendance.columns.rate'),
        align: 'right',
        cell: (row) => (row.presenceRate === null ? '-' : `${row.presenceRate} %`),
        exportValue: (row) => row.presenceRate,
      },
    ],
    [t],
  );
  return (
    <>
      {totals ? (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ['absences', totals.absenceCount],
              ['unexcused', totals.unexcusedCount],
              ['lates', totals.lateCount],
              ['rate', totals.presenceRate === null ? '-' : `${totals.presenceRate} %`],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="card px-4 py-3">
              <dt className="text-sm text-fg-muted">{t(`academics.attendance.columns.${key}`)}</dt>
              <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <DataTable
        title={t('academics.attendance.statsTitle')}
        queryKey={[...ATTENDANCE_KEY, 'stats', yearId, classId, from, to]}
        fetchPage={async (query) => {
          const page = await fetchAttendanceStats(yearId, { classId, from, to }, query);
          if (!query.exportFormat) setTotals(page.totals);
          return page;
        }}
        columns={columns}
        rowId={(row) => row.enrollmentId}
        searchPlaceholder={t('academics.attendance.search')}
        emptyTitle={t('academics.attendance.noStat')}
        filters={
          <div className="flex flex-wrap items-end gap-3">
            <TextField
              label={t('academics.attendance.from')}
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
            <TextField
              label={t('academics.attendance.to')}
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </div>
        }
      />
    </>
  );
}

/** Attendance (US-53, US-54): the roll call of a half day, and the counts by student. */
export function AttendancePage() {
  const { t } = useTranslation();
  const year = useActiveYear();
  const queryClient = useQueryClient();
  const classes = useAcademicClasses(year?.schoolYearId ?? null);
  const choice = useAcademicChoice();
  const [view, setView] = useState<'CALL' | 'STATS'>('CALL');
  const [isEveryClass, setIsEveryClass] = useState(false);
  const schoolClass =
    classes.data?.find((item) => item.classId === choice.classId) ?? classes.data?.[0] ?? null;
  return (
    <div className="flex flex-col gap-6">
      <AcademicsHeader titleKey="academics.attendance.pageTitle" />
      <ErrorNote error={classes.error} />
      {classes.data?.length === 0 ? (
        <div className="card">
          <EmptyState title={t('academics.noClass')}>{t('academics.noClassHelp')}</EmptyState>
        </div>
      ) : (
        <div className="card flex flex-wrap items-end gap-4 p-4">
          <ChoicePills
            label={t('academics.attendance.view')}
            options={(['CALL', 'STATS'] as const).map((value) => ({
              value,
              label: t(`academics.attendance.views.${value}`),
            }))}
            value={view}
            onChange={(value) => {
              setView(value);
              void queryClient.invalidateQueries({ queryKey: ATTENDANCE_KEY });
            }}
          />
          <SearchableSelect
            className="min-w-56"
            label={t('academics.class')}
            options={(classes.data ?? []).map((item) => ({
              value: item.classId,
              label: item.className,
              hint: t(`sections.${item.sectionCode}`),
            }))}
            value={view === 'STATS' && isEveryClass ? null : (schoolClass?.classId ?? null)}
            onChange={(classId) => {
              setIsEveryClass(classId === null);
              if (classId) choice.choose({ classId, periodId: null });
            }}
            clearLabel={view === 'STATS' ? t('academics.attendance.everyClass') : undefined}
          />
        </div>
      )}
      {year && schoolClass && view === 'CALL' ? (
        <RollCall
          key={schoolClass.classId}
          classId={schoolClass.classId}
          isYearOpen={year.status !== 'CLOSED'}
        />
      ) : null}
      {year && schoolClass && view === 'STATS' ? (
        <AttendanceStats
          yearId={year.schoolYearId}
          classId={isEveryClass ? null : schoolClass.classId}
        />
      ) : null}
    </div>
  );
}
