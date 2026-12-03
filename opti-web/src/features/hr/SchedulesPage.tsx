import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { CopyIcon, EditIcon } from '../../icons';
import { ghostButton, Toggle } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import {
  type EmployeeSchedule,
  HR_KEY,
  type ScheduleDay,
  setSchedule,
  useHrRules,
  useSchedules,
  WEEKDAYS,
} from './hr-api';
import { HrHeader } from './HrHeader';

type DayDraft = { isOn: boolean; startsAt: string; endsAt: string };

const timeInput =
  'w-28 rounded-xl border-[1.5px] border-input-border bg-surface px-2.5 py-1.5 text-sm text-fg disabled:opacity-50';

/** The days of one employee: checked days, their hours, a copy of one day on all the others. */
function ScheduleForm({
  person,
  schoolHours,
  onDone,
}: {
  person: EmployeeSchedule;
  schoolHours: { startsAt: string; endsAt: string };
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [days, setDays] = useState<Record<number, DayDraft>>(() =>
    Object.fromEntries(
      WEEKDAYS.map((weekday) => {
        const own = person.days.find((day) => day.weekday === weekday);
        return [
          weekday,
          {
            isOn: Boolean(own),
            startsAt: own?.startsAt ?? schoolHours.startsAt,
            endsAt: own?.endsAt ?? schoolHours.endsAt,
          },
        ];
      }),
    ),
  );
  const [isChecked, setIsChecked] = useState(false);
  const chosen: ScheduleDay[] = WEEKDAYS.filter((weekday) => days[weekday]?.isOn).map(
    (weekday) => ({
      weekday,
      startsAt: days[weekday]?.startsAt ?? '',
      endsAt: days[weekday]?.endsAt ?? '',
    }),
  );
  const wrong = chosen.filter((day) => !day.startsAt || !day.endsAt || day.endsAt <= day.startsAt);
  const save = useMutation({
    mutationFn: (sent: ScheduleDay[]) => setSchedule(person.staffMemberId, sent),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [...HR_KEY, 'schedules'] });
      onDone();
    },
  });
  const change = (weekday: number, next: Partial<DayDraft>): void =>
    setDays((current) => ({
      ...current,
      [weekday]: { ...(current[weekday] ?? { isOn: false, startsAt: '', endsAt: '' }), ...next },
    }));
  const copyToAll = (weekday: number): void => {
    const source = days[weekday];
    if (!source) return;
    setDays((current) =>
      Object.fromEntries(
        WEEKDAYS.map((day) => [
          day,
          current[day]?.isOn
            ? { ...source, isOn: true }
            : (current[day] ?? { isOn: false, startsAt: '', endsAt: '' }),
        ]),
      ),
    );
  };
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (wrong.length === 0) save.mutate(chosen);
      }}
    >
      <p className="text-sm text-fg-muted">
        {t('hr.schedules.formHelp', { start: schoolHours.startsAt, end: schoolHours.endsAt })}
      </p>
      <ul className="flex flex-col gap-2">
        {WEEKDAYS.map((weekday) => {
          const day = days[weekday];
          const isWrong = isChecked && wrong.some((item) => item.weekday === weekday);
          return (
            <li key={weekday} className="flex flex-wrap items-center gap-2">
              <span className="w-28">
                <Toggle
                  isOn={day?.isOn ?? false}
                  onClick={() => change(weekday, { isOn: !day?.isOn })}
                >
                  {t(`hr.weekdays.${String(weekday)}`)}
                </Toggle>
              </span>
              <input
                type="time"
                className={timeInput}
                aria-label={t('hr.schedules.startsAt', {
                  day: t(`hr.weekdays.${String(weekday)}`),
                })}
                disabled={!day?.isOn}
                value={day?.startsAt ?? ''}
                onChange={(event) => change(weekday, { startsAt: event.target.value })}
              />
              <input
                type="time"
                className={timeInput}
                aria-label={t('hr.schedules.endsAt', { day: t(`hr.weekdays.${String(weekday)}`) })}
                aria-invalid={isWrong ? true : undefined}
                disabled={!day?.isOn}
                value={day?.endsAt ?? ''}
                onChange={(event) => change(weekday, { endsAt: event.target.value })}
              />
              {day?.isOn ? (
                <RowActions>
                  <RowAction
                    icon={CopyIcon}
                    label={t('hr.schedules.copy')}
                    onClick={() => copyToAll(weekday)}
                  />
                </RowActions>
              ) : null}
            </li>
          );
        })}
      </ul>
      {isChecked && wrong.length ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {t('hr.schedules.hoursInvalid')}
        </p>
      ) : null}
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('common.save')}
        </button>
        {person.followsSchool ? null : (
          <button
            type="button"
            className={ghostButton}
            disabled={save.isPending}
            onClick={() => save.mutate([])}
          >
            {t('hr.schedules.backToSchool')}
          </button>
        )}
      </div>
    </form>
  );
}

/** Hours of the employees (US-35); without hours of their own they follow the school. */
export function SchedulesPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const schedules = useSchedules();
  const rules = useHrRules(year?.schoolYearId ?? null);
  const [editing, setEditing] = useState<EmployeeSchedule | null>(null);
  const canManage = hasPermission(me, 'HR_RULES_MANAGE');
  const schoolHours = {
    startsAt: rules.data?.rules.workStartsAt ?? '08:00',
    endsAt: rules.data?.rules.workEndsAt ?? '16:00',
  };
  const items = schedules.data?.items ?? [];
  return (
    <div className="flex flex-col gap-6">
      <HrHeader titleKey="hr.schedules.title" introKey="hr.schedules.intro" />
      {schedules.error ? (
        <ErrorState error={schedules.error} onRetry={() => void schedules.refetch()} />
      ) : null}
      {schedules.data ? (
        <section className="card">
          {items.length ? (
            <ul className="divide-y divide-border">
              {items.map((person) => (
                <li key={person.staffMemberId} className="flex flex-wrap items-center gap-3 p-4">
                  <span className="flex min-w-48 flex-1 flex-col">
                    <span className="font-medium">{person.fullName}</span>
                    <span className="text-xs text-fg-muted">
                      <span className="tabular-nums">{person.staffNumber}</span> · {person.jobTitle}
                    </span>
                  </span>
                  <span className="flex flex-1 flex-wrap items-center gap-2 text-sm">
                    {person.followsSchool ? (
                      <StatusBadge tone="neutral">
                        {t('hr.schedules.followsSchool', {
                          start: schoolHours.startsAt,
                          end: schoolHours.endsAt,
                        })}
                      </StatusBadge>
                    ) : (
                      person.days.map((day) => (
                        <span
                          key={day.weekday}
                          className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs"
                        >
                          {t(`hr.weekdaysShort.${String(day.weekday)}`)} {day.startsAt}-{day.endsAt}
                        </span>
                      ))
                    )}
                  </span>
                  {canManage ? (
                    <RowActions>
                      <RowAction
                        icon={EditIcon}
                        label={t('hr.schedules.editNamed', { name: person.fullName })}
                        onClick={() => setEditing(person)}
                      />
                    </RowActions>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={t('hr.schedules.none')}>{t('hr.schedules.noneHelp')}</EmptyState>
          )}
        </section>
      ) : null}
      <p className="text-sm text-fg-muted">{t('hr.schedules.teachers')}</p>
      {editing ? (
        <Modal
          title={t('hr.schedules.formTitle', { name: editing.fullName })}
          onClose={() => setEditing(null)}
        >
          <ScheduleForm
            person={editing}
            schoolHours={schoolHours}
            onDone={() => setEditing(null)}
          />
        </Modal>
      ) : null}
    </div>
  );
}
