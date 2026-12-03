import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { SearchableSelect } from '../../components/SearchableSelect';
import { TextField } from '../../components/TextField';
import { isoDay } from '../expenses/expenses-api';
import { PAYROLL_KEY } from '../payroll/payroll-api';
import {
  CLOCK_KEY,
  type ClockKind,
  enterClock,
  justifyAbsence,
  type JustificationKind,
  useClockStaff,
} from './clock-api';

function useClockRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all(
      [CLOCK_KEY, PAYROLL_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  };
}

function ReasonField({
  label,
  value,
  onChange,
  isWrong,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  isWrong: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <TextField
        label={label}
        required
        maxLength={500}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={isWrong ? true : undefined}
      />
      {isWrong ? (
        <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
          {t('validation.reason')}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Entry or correction of a clocking by the office (US-36): always with a reason, which the
 * history shows with the name of who entered it.
 */
export function ManualClockForm({
  initial,
  onDone,
}: {
  initial?: { staffMemberId: string; workedOn: string; kind: ClockKind; time?: string };
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useClockRefresh();
  const staff = useClockStaff();
  const [staffMemberId, setStaffMemberId] = useState<string | null>(initial?.staffMemberId ?? null);
  const [workedOn, setWorkedOn] = useState(initial?.workedOn ?? isoDay(new Date()));
  const [kind, setKind] = useState<ClockKind>(initial?.kind ?? 'ARRIVAL');
  const [time, setTime] = useState(initial?.time ?? '');
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const isValid =
    staffMemberId !== null &&
    /^\d{4}-\d{2}-\d{2}$/.test(workedOn) &&
    /^\d{2}:\d{2}$/.test(time) &&
    reason.trim().length >= 3;
  const save = useMutation({
    mutationFn: () =>
      enterClock({
        staffMemberId: staffMemberId ?? '',
        workedOn,
        kind,
        time,
        reason: reason.trim(),
      }),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (isValid) save.mutate();
      }}
    >
      <SearchableSelect
        label={t('clock.manual.person')}
        required
        options={(staff.data?.items ?? []).map((person) => ({
          value: person.staffMemberId,
          label: person.fullName,
          hint: person.staffNumber,
        }))}
        value={staffMemberId}
        onChange={setStaffMemberId}
        placeholder={t('clock.manual.personPlaceholder')}
        error={isChecked && !staffMemberId ? t('validation.required') : undefined}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('clock.manual.date')}
          required
          type="date"
          max={isoDay(new Date())}
          value={workedOn}
          onChange={(event) => setWorkedOn(event.target.value)}
        />
        <div>
          <TextField
            label={t('clock.manual.time')}
            required
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            aria-invalid={isChecked && !/^\d{2}:\d{2}$/.test(time) ? true : undefined}
          />
          {isChecked && !/^\d{2}:\d{2}$/.test(time) ? (
            <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
              {t('validation.required')}
            </p>
          ) : null}
        </div>
      </div>
      <ChoicePills
        label={t('clock.manual.kind')}
        required
        options={(['ARRIVAL', 'DEPARTURE'] as const).map((value) => ({
          value,
          label: t(`clock.kinds.${value}`),
        }))}
        value={kind}
        onChange={setKind}
      />
      <ReasonField
        label={t('clock.manual.reason')}
        value={reason}
        onChange={setReason}
        isWrong={isChecked && reason.trim().length < 3}
      />
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('clock.manual.submit')}
        </button>
      </div>
    </form>
  );
}

/** Justification of a day of absence, within the delay of the HR rules (US-34). */
export function JustifyForm({
  yearId,
  person,
  absentOn,
  onDone,
}: {
  yearId: string;
  person: { staffMemberId: string; fullName: string };
  absentOn: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useClockRefresh();
  const [kind, setKind] = useState<JustificationKind>('SICK');
  const [note, setNote] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      justifyAbsence({
        yearId,
        staffMemberId: person.staffMemberId,
        absentOn,
        kind,
        note: note.trim(),
      }),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (note.trim().length >= 3) save.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">{t('clock.justify.help')}</p>
      <ChoicePills
        label={t('clock.justify.kind')}
        required
        options={(['SICK', 'OTHER'] as const).map((value) => ({
          value,
          label: t(`clock.justifications.${value}`),
        }))}
        value={kind}
        onChange={setKind}
      />
      <ReasonField
        label={t('clock.justify.note')}
        value={note}
        onChange={setNote}
        isWrong={isChecked && note.trim().length < 3}
      />
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('clock.justify.submit')}
        </button>
      </div>
    </form>
  );
}
