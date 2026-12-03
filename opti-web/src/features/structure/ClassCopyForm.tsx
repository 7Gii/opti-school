import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { ApiError } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { ACADEMICS_KEY } from '../academics/academics-api';
import { FEE_GRID_KEY } from '../fees/fees-api';
import {
  CLASSES_KEY,
  type ClassCopyPlan,
  type ClassCopyResult,
  copyClasses,
  fetchClassCopy,
  type SchoolYear,
  YEARS_KEY,
} from './structure-api';

const outlineButton =
  'rounded-full border-[1.5px] border-input-border px-3 py-1 text-sm hover:bg-surface-2';

const FEE_TONES: Record<ClassCopyPlan['feeTypes'][number]['state'], StatusTone> = {
  NEW: 'info',
  EXISTING: 'neutral',
  CONFLICT: 'danger',
};

/** One fee type of the copy: created, reused or left out, with its due date in the new year. */
function FeeTypeLine({
  feeType,
  target,
}: {
  feeType: ClassCopyPlan['feeTypes'][number];
  target: string;
}) {
  const { t, i18n } = useTranslation();
  const detail =
    feeType.state === 'CONFLICT'
      ? t('classes.copy.feeConflict', { target })
      : feeType.state === 'EXISTING'
        ? null
        : feeType.dueOn
          ? t('classes.copy.dueOn', { date: formatDate(feeType.dueOn, i18n.language) })
          : feeType.isDueDateDropped
            ? t('classes.copy.dueDropped')
            : t('classes.copy.noDueDate');
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5">
      <span className="flex min-w-40 flex-1 flex-col">
        <span className="text-sm font-medium">
          {feeType.name}{' '}
          <span className="font-normal text-fg-muted">
            · {t(`fees.categories.${feeType.category}`)}
          </span>
        </span>
        {detail ? <span className="text-xs text-fg-muted">{detail}</span> : null}
      </span>
      {feeType.isDueDateDropped && feeType.state === 'NEW' ? (
        <StatusBadge tone="warning">{t('classes.copy.dueToSet')}</StatusBadge>
      ) : null}
      <StatusBadge tone={FEE_TONES[feeType.state]}>
        {t(`classes.copy.feeStates.${feeType.state}`, { target })}
      </StatusBadge>
    </li>
  );
}

/**
 * Copy of the classes of the previous year into this one (decision of 01/12/2026). Every class
 * that can be copied starts ticked; the user unticks the ones rejected, then confirms. Nothing is
 * written before the confirmation.
 */
export function ClassCopyForm({
  year,
  onCancel,
  onDone,
}: {
  year: SchoolYear;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const plan = useQuery({
    queryKey: [...CLASSES_KEY, 'copy', year.schoolYearId],
    queryFn: () => fetchClassCopy(year.schoolYearId),
  });
  const [rejected, setRejected] = useState<string[]>([]);
  const [result, setResult] = useState<ClassCopyResult | null>(null);
  const copy = useMutation({
    mutationFn: (body: { sourceYearId: string; classIds: string[] }) =>
      copyClasses(year.schoolYearId, body),
    onSuccess: async (done) => {
      setResult(done);
      await Promise.all(
        [CLASSES_KEY, YEARS_KEY, FEE_GRID_KEY, ACADEMICS_KEY].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
    // The previous year or its classes changed meanwhile: the list is read again.
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'CLASS_COPY_STALE') void plan.refetch();
    },
  });

  const data = plan.data;
  if (result)
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm">
          {t('classes.copy.done', { count: result.created, target: year.label })}{' '}
          {result.feeTypesCreated
            ? t('classes.copy.doneFeeTypes', { count: result.feeTypesCreated })
            : null}{' '}
          {result.skipped ? t('classes.copy.doneSkipped', { count: result.skipped }) : null}
        </p>
        <div>
          <button type="button" className="btn" onClick={onDone}>
            {t('common.close')}
          </button>
        </div>
      </div>
    );
  if (!data) return <ErrorNote error={plan.error} />;
  if (!data.sourceYear) return <p className="text-sm">{t('classes.copy.noSource')}</p>;

  const source = data.sourceYear;
  const ready = data.classes.filter((line) => line.state === 'READY');
  const chosen = ready.filter((line) => !rejected.includes(line.classId));
  const toggle = (classId: string): void =>
    setRejected((current) =>
      current.includes(classId) ? current.filter((id) => id !== classId) : [...current, classId],
    );
  const kept = [
    t('classes.copy.keepsClass'),
    ...(data.includesSubjects ? [t('classes.copy.keepsSubjects')] : []),
    ...(data.includesFees ? [t('classes.copy.keepsFees')] : []),
  ];
  const keeps = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(kept);

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen.length)
          copy.mutate({
            sourceYearId: source.schoolYearId,
            classIds: chosen.map((line) => line.classId),
          });
      }}
    >
      <p className="text-sm text-fg-muted">
        {t('classes.copy.intro', { source: source.label, target: year.label, keeps })}
      </p>
      {data.classes.length === 0 ? (
        <p className="text-sm">{t('classes.copy.noClass', { source: source.label })}</p>
      ) : (
        <>
          <div className="flex gap-2">
            <button type="button" className={outlineButton} onClick={() => setRejected([])}>
              {t('fees.grid.tickAll')}
            </button>
            <button
              type="button"
              className={outlineButton}
              onClick={() => setRejected(ready.map((line) => line.classId))}
            >
              {t('fees.grid.tickNone')}
            </button>
          </div>
          <fieldset className="flex max-h-72 flex-col overflow-y-auto">
            <legend className="sr-only">
              {t('classes.copy.classes', { source: source.label })}
            </legend>
            {data.classes.map((line) => {
              const isReady = line.state === 'READY';
              const isChosen = isReady && !rejected.includes(line.classId);
              return (
                <label
                  key={line.classId}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 hover:bg-surface-2"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--accent)]"
                    aria-label={t('classes.copy.tick', { name: line.name })}
                    checked={isChosen}
                    disabled={!isReady}
                    onChange={() => toggle(line.classId)}
                  />
                  <span className="flex min-w-40 flex-1 flex-col">
                    <span className="text-sm font-medium">{line.name}</span>
                    <span className="text-xs text-fg-muted">
                      {line.levelName} · {t(`sections.${line.sectionCode}`)}
                      {line.capacity
                        ? ` · ${t('classes.copy.capacity', { count: line.capacity })}`
                        : null}
                      {isReady
                        ? ` · ${t('classes.copy.subjects', { count: line.subjectCount })} · ${t(
                            'classes.copy.fees',
                            { count: line.feeCount },
                          )}`
                        : null}
                    </span>
                  </span>
                  <StatusBadge
                    tone={
                      isChosen ? 'success' : line.state === 'LEVEL_INACTIVE' ? 'warning' : 'neutral'
                    }
                  >
                    {t(
                      `classes.copy.states.${isReady ? (isChosen ? 'CHOSEN' : 'REJECTED') : line.state}`,
                    )}
                  </StatusBadge>
                </label>
              );
            })}
          </fieldset>
        </>
      )}
      {data.includesFees && data.feeTypes.length ? (
        <section aria-labelledby="class-copy-fees" className="flex flex-col gap-1">
          <h3 id="class-copy-fees" className="text-sm font-semibold">
            {t('classes.copy.feeTypes')}
          </h3>
          <ul className="flex flex-col">
            {data.feeTypes.map((feeType) => (
              <FeeTypeLine key={feeType.name} feeType={feeType} target={year.label} />
            ))}
          </ul>
        </section>
      ) : null}
      <p className="border-t border-border pt-4 text-sm">
        {t('classes.copy.summary', { count: chosen.length })}{' '}
        {ready.length - chosen.length
          ? t('classes.copy.summaryRejected', { count: ready.length - chosen.length })
          : null}
      </p>
      <ErrorNote error={copy.error} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn" disabled={copy.isPending || chosen.length === 0}>
          {t('classes.copy.submit', { count: chosen.length })}
        </button>
        <button type="button" className={outlineButton} onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
