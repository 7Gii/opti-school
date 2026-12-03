import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { StatusBadge } from '../../components/StatusBadge';
import { ApiError } from '../../lib/api';
import {
  ACADEMICS_KEY,
  type Appreciation,
  APPRECIATIONS,
  ASSESSMENTS_KEY,
  fetchGradeSheet,
  type GradeInput,
  type GradeLine,
  type GradeSheet,
  type GradeStatus,
  saveGrades,
} from './academics-api';
import { figure, Toggle } from './shared';

interface Entry {
  status: GradeStatus | null;
  value: string;
  appreciation: Appreciation | null;
}
const OTHER_STATUSES = ['ABSENT', 'ABSENT_EXCUSED', 'EXEMPT'] as const;

const toEntry = (line: GradeLine): Entry => ({
  status: line.status,
  value: line.value ? String(Number(line.value)) : '',
  appreciation: line.appreciation,
});

function Sheet({
  sheet,
  canEnter,
  onDone,
}: {
  sheet: GradeSheet;
  canEnter: boolean;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { assessment } = sheet;
  const isNumeric = assessment.scaleMax !== null;
  const scaleMax = Number(assessment.scaleMax ?? 0);
  // The saved lines the entries started from: their versions go back with the save.
  const [lines, setLines] = useState<GradeLine[]>(sheet.lines);
  const [entries, setEntries] = useState<Record<string, Entry>>(() =>
    Object.fromEntries(sheet.lines.map((line) => [line.enrollmentId, toEntry(line)])),
  );
  // Lines someone else saved while they were being entered here, with what was entered here.
  const [overwritten, setOverwritten] = useState<Record<string, Entry>>({});
  const [isReloaded, setIsReloaded] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const isOpen = canEnter && assessment.periodStatus === 'OPEN';
  const set = (enrollmentId: string, entry: Entry): void =>
    setEntries((all) => ({ ...all, [enrollmentId]: entry }));
  const parsed = (text: string): number => Number(text.replace(',', '.'));
  const isWrong = (entry: Entry): boolean =>
    entry.status === 'GRADED' &&
    isNumeric &&
    (!/^\d{1,3}([.,]\d{1,2})?$/.test(entry.value) || parsed(entry.value) > scaleMax);
  const isSame = (a: Entry, b: Entry): boolean =>
    a.status === b.status &&
    (a.status !== 'GRADED' ||
      (isNumeric ? parsed(a.value) === parsed(b.value) : a.appreciation === b.appreciation));
  const entryOf = (line: GradeLine): Entry => entries[line.enrollmentId] ?? toEntry(line);
  // Only the lines changed here are sent: a save never rewrites what someone else entered.
  const items: GradeInput[] = lines.flatMap((line) => {
    const entry = entryOf(line);
    if (entry.status === null || isSame(entry, toEntry(line))) return [];
    return [
      {
        enrollmentId: line.enrollmentId,
        status: entry.status,
        ...(entry.status === 'GRADED'
          ? isNumeric
            ? { value: String(parsed(entry.value)) }
            : { appreciation: entry.appreciation }
          : {}),
        version: line.version,
      },
    ];
  });
  const hasError = Object.values(entries).some(isWrong);
  /**
   * Takes the grades saved meanwhile: a line changed here and untouched elsewhere keeps what
   * was entered here; a line saved by someone else shows the saved grade, and what was entered
   * here is recalled under it.
   */
  const rebase = (fresh: GradeSheet): void => {
    const before = new Map(lines.map((line) => [line.enrollmentId, line]));
    const next: Record<string, Entry> = {};
    const lost: Record<string, Entry> = {};
    for (const line of fresh.lines) {
      const read = before.get(line.enrollmentId);
      const entry = entries[line.enrollmentId];
      const saved = toEntry(line);
      const isEdited = read !== undefined && entry !== undefined && !isSame(entry, toEntry(read));
      if (!isEdited) next[line.enrollmentId] = saved;
      else if (read.version === line.version) next[line.enrollmentId] = entry;
      else {
        next[line.enrollmentId] = saved;
        // A grade cleared here is never sent: nothing of it to recall.
        if (entry.status !== null && !isSame(entry, saved)) lost[line.enrollmentId] = entry;
      }
    }
    setLines(fresh.lines);
    setEntries(next);
    setOverwritten((all) => ({ ...all, ...lost }));
    setIsReloaded(true);
  };
  const save = useMutation({
    mutationFn: () => saveGrades(assessment.assessmentId, items),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ACADEMICS_KEY });
      onDone();
    },
    onError: async (error) => {
      if (!(error instanceof ApiError && error.code === 'GRADES_STALE')) return;
      setReloadError(null);
      try {
        rebase(await fetchGradeSheet(assessment.assessmentId));
      } catch (failure) {
        setReloadError(failure);
      }
    },
  });
  const isStale = save.error instanceof ApiError && save.error.code === 'GRADES_STALE';
  const overwrittenCount = Object.keys(overwritten).length;
  const describe = (entry: Entry): string => {
    if (entry.status === null) return '-';
    if (entry.status !== 'GRADED') return t(`academics.gradeStatus.${entry.status}`);
    if (!isNumeric)
      return entry.appreciation ? t(`academics.appreciations.${entry.appreciation}`) : '-';
    return figure(parsed(entry.value), i18n.language);
  };
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hasError && items.length > 0) save.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">
        {isNumeric
          ? t('academics.grades.sheetHelp', { max: figure(assessment.scaleMax, i18n.language) })
          : t('academics.grades.sheetHelpAppreciation')}
      </p>
      {assessment.periodStatus === 'CLOSED' ? (
        <p role="status" className="text-sm font-medium">
          {t('academics.grades.periodClosed')}
        </p>
      ) : null}
      <ul className="flex flex-col divide-y divide-border">
        {lines.map((line) => {
          const entry = entryOf(line);
          const wrong = isWrong(entry);
          const mine = overwritten[line.enrollmentId];
          const isLocked = !isOpen || save.isPending;
          return (
            <li
              key={line.enrollmentId}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5"
            >
              <span className="flex min-w-40 flex-col items-start gap-0.5">
                <span className="font-medium">{line.studentName}</span>
                <span className="text-xs tabular-nums text-fg-muted">
                  {line.registrationNumber}
                </span>
                {mine ? (
                  <>
                    <StatusBadge tone="warning">
                      {t('academics.grades.changedMeanwhile')}
                    </StatusBadge>
                    <span className="text-xs text-fg-muted">
                      {t('academics.grades.yourEntry', { value: describe(mine) })}
                    </span>
                  </>
                ) : null}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {isNumeric ? (
                  <input
                    inputMode="decimal"
                    aria-label={t('academics.grades.gradeOf', { name: line.studentName })}
                    aria-invalid={wrong ? true : undefined}
                    disabled={isLocked}
                    value={entry.status === 'GRADED' ? entry.value : ''}
                    onChange={(event) =>
                      set(line.enrollmentId, {
                        ...entry,
                        value: event.target.value,
                        status: event.target.value === '' ? null : 'GRADED',
                      })
                    }
                    className={`w-20 rounded-xl border-[1.5px] bg-surface px-3 py-1.5 text-right tabular-nums ${wrong ? 'border-danger' : 'border-input-border'}`}
                  />
                ) : (
                  APPRECIATIONS.map((value) => (
                    <Toggle
                      key={value}
                      disabled={isLocked}
                      isOn={entry.status === 'GRADED' && entry.appreciation === value}
                      onClick={() =>
                        set(line.enrollmentId, { status: 'GRADED', value: '', appreciation: value })
                      }
                    >
                      {t(`academics.appreciations.${value}`)}
                    </Toggle>
                  ))
                )}
                {OTHER_STATUSES.map((status) => (
                  <Toggle
                    key={status}
                    disabled={isLocked}
                    isOn={entry.status === status}
                    onClick={() =>
                      set(line.enrollmentId, {
                        status: entry.status === status ? null : status,
                        value: '',
                        appreciation: null,
                      })
                    }
                  >
                    {t(`academics.gradeStatus.${status}`)}
                  </Toggle>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      {hasError ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('academics.grades.outOfScale', { max: figure(assessment.scaleMax, i18n.language) })}
        </p>
      ) : null}
      {isReloaded ? (
        <p
          role="status"
          className="rounded-xl bg-warning-soft px-3 py-2 text-sm font-medium text-warning"
        >
          {overwrittenCount > 0
            ? t('academics.grades.changedNotice', { count: overwrittenCount })
            : t('academics.grades.reloadedNotice')}
        </p>
      ) : null}
      <ErrorNote error={isStale ? reloadError : save.error} />
      {isOpen ? (
        <div>
          <button type="submit" className="btn" disabled={save.isPending || items.length === 0}>
            {t('academics.grades.save')}
          </button>
        </div>
      ) : null}
    </form>
  );
}

/** The grades of one assessment (US-50): a figure in the scale, or absent, excused, exempt. */
export function GradeSheetForm({
  assessmentId,
  canEnter,
  onDone,
}: {
  assessmentId: string;
  canEnter: boolean;
  onDone: () => void;
}) {
  const sheet = useQuery({
    queryKey: [...ASSESSMENTS_KEY, 'sheet', assessmentId],
    queryFn: () => fetchGradeSheet(assessmentId),
    gcTime: 0,
  });
  if (!sheet.data) return <ErrorNote error={sheet.error} />;
  return <Sheet sheet={sheet.data} canEnter={canEnter} onDone={onDone} />;
}
