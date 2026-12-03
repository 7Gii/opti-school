import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type InputHTMLAttributes, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { RowAction } from '../../components/RowActions';
import { AddIcon, RemoveIcon } from '../../icons';
import { useYears } from '../structure/structure-api';
import { ACADEMICS_KEY, saveGrading, type ScaleKind, type SectionGrading } from './academics-api';
import { figure, ghostButton } from './shared';

interface PeriodDraft {
  name: string;
  weight: string;
  startsOn: string;
  endsOn: string;
}
const MAX_PERIODS = 6;
const EMPTY_PERIOD: PeriodDraft = { name: '', weight: '1', startsOn: '', endsOn: '' };
const plain = (value: string | null | undefined): string =>
  value === null || value === undefined ? '' : String(Number(value));
const isFigure = (text: string): boolean => /^\d{1,3}([.,]\d{1,2})?$/.test(text.trim());
const toNumber = (text: string): number => Number(text.trim().replace(',', '.'));

const inputClass = (isInvalid: boolean): string =>
  `rounded-lg border-[1.5px] bg-surface px-2.5 py-1.5 text-sm text-fg placeholder:text-fg-muted ${isInvalid ? 'border-danger' : 'border-input-border'}`;

/** A short figure on one line: its label, the field, then its unit ("/ 20", "%"). */
function FigureField({
  label,
  value,
  unit,
  note,
  error,
  onChange,
}: {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  error?: string | null;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <input
          id={id}
          required
          inputMode="decimal"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`w-16 text-right tabular-nums ${inputClass(Boolean(error))}`}
        />
        {unit ? <span className="text-sm text-fg-muted">{unit}</span> : null}
        {note ? <span className="text-xs text-fg-muted">{note}</span> : null}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A field of a period row: its column header names it on screen, its label for a reader. */
function PeriodInput({
  isInvalid,
  errorId,
  className = '',
  ...input
}: { isInvalid: boolean; errorId: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      required
      aria-invalid={isInvalid ? true : undefined}
      aria-describedby={isInvalid ? errorId : undefined}
      className={`${inputClass(isInvalid)} ${className}`}
      {...input}
    />
  );
}

/**
 * Grading rules of a section for the year (US-49), kept short: the grading on one line, the
 * figures of the average and of the passing, then one row per period. A wrong field says why
 * under itself or under its row; the server checks that the periods follow each other.
 */
export function RulesForm({
  yearId,
  section,
  onDone,
}: {
  yearId: string;
  section: SectionGrading;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const rowId = useId();
  const year = useYears().data?.find((candidate) => candidate.schoolYearId === yearId);
  const rules = section.rules;
  const [scaleKind, setScaleKind] = useState<ScaleKind>(rules?.scaleKind ?? 'NUMERIC');
  const [scaleMax, setScaleMax] = useState(plain(rules?.scaleMax) || '20');
  const [homework, setHomework] = useState(plain(rules?.homeworkWeight) || '40');
  const [pass, setPass] = useState(plain(rules?.passThreshold) || '10');
  const [conditional, setConditional] = useState(plain(rules?.conditionalThreshold) || '9');
  const [periods, setPeriods] = useState<PeriodDraft[]>(
    section.periods.length > 0
      ? section.periods.map((period) => ({
          name: period.name,
          weight: plain(period.weight),
          startsOn: period.startsOn,
          endsOn: period.endsOn,
        }))
      : [EMPTY_PERIOD],
  );
  const [isChecked, setIsChecked] = useState(false);
  const isNumeric = scaleKind === 'NUMERIC';

  // What is wrong with each figure, or null; shown once the user tried to save.
  const max = isFigure(scaleMax) ? toNumber(scaleMax) : null;
  const figureErrors = {
    scaleMax: max === null || max <= 0 ? t('academics.settings.errors.scaleMax') : null,
    homework:
      !isFigure(homework) || toNumber(homework) > 100 ? t('academics.settings.errors.share') : null,
    pass:
      !isFigure(pass) || (max !== null && toNumber(pass) > max)
        ? t('academics.settings.errors.threshold', { max: scaleMax })
        : null,
    conditional:
      !isFigure(conditional) || toNumber(conditional) <= 0
        ? t('academics.settings.errors.threshold', { max: scaleMax })
        : isFigure(pass) && toNumber(conditional) > toNumber(pass)
          ? t('academics.settings.errors.conditional')
          : null,
  };
  const periodErrors = periods.map((period) => ({
    name: period.name.trim() === '',
    weight: !isFigure(period.weight) || toNumber(period.weight) <= 0,
    startsOn: period.startsOn === '',
    endsOn: period.endsOn === '',
    order: period.startsOn !== '' && period.endsOn !== '' && period.endsOn <= period.startsOn,
  }));
  // One line under a row says everything that is wrong with it.
  const rowMessage = (errors: (typeof periodErrors)[number] | undefined): string | null => {
    if (!isChecked || !errors) return null;
    const messages = [
      errors.name || errors.startsOn || errors.endsOn ? t('validation.required') : null,
      errors.weight ? t('academics.settings.errors.weight') : null,
      errors.order ? t('validation.endAfterStart') : null,
    ].filter(Boolean);
    return messages.length ? messages.join(' ') : null;
  };
  const isValid =
    (!isNumeric || Object.values(figureErrors).every((error) => error === null)) &&
    periodErrors.every((errors) => Object.values(errors).every((error) => !error));
  const shown = (error: string | null): string | null => (isChecked ? error : null);
  const edit = (index: number, change: Partial<PeriodDraft>): void =>
    setPeriods((all) => all.map((item, at) => (at === index ? { ...item, ...change } : item)));

  const save = useMutation({
    mutationFn: () =>
      saveGrading({
        yearId,
        sectionId: section.sectionId,
        scaleKind,
        scaleMax: isNumeric ? String(toNumber(scaleMax)) : null,
        homeworkWeight: isNumeric ? String(toNumber(homework)) : null,
        examWeight: isNumeric ? String(100 - toNumber(homework)) : null,
        passThreshold: isNumeric ? String(toNumber(pass)) : null,
        conditionalThreshold: isNumeric ? String(toNumber(conditional)) : null,
        periods: periods.map((period, index) => ({
          rank: index + 1,
          name: period.name.trim(),
          weight: String(toNumber(period.weight)),
          startsOn: period.startsOn,
          endsOn: period.endsOn,
        })),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ACADEMICS_KEY });
      onDone();
    },
  });
  const outOf = `/ ${scaleMax || '-'}`;
  const header = 'text-xs font-medium text-fg-muted';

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
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <ChoicePills
          label={t('academics.settings.scaleKind')}
          options={(['NUMERIC', 'APPRECIATION'] as const).map((value) => ({
            value,
            label: t(`academics.settings.scaleKinds.${value}`),
          }))}
          value={scaleKind}
          onChange={setScaleKind}
        />
        {isNumeric ? (
          <div className="pb-1.5">
            <FigureField
              label={t('academics.settings.scaleMax')}
              value={scaleMax}
              error={shown(figureErrors.scaleMax)}
              onChange={setScaleMax}
            />
          </div>
        ) : null}
      </div>

      {isNumeric ? (
        <div className="grid gap-x-6 gap-y-3 border-t border-border pt-4 sm:grid-cols-2">
          <FigureField
            label={t('academics.settings.homeworkWeight')}
            unit="%"
            value={homework}
            note={
              isFigure(homework) && toNumber(homework) <= 100
                ? t('academics.settings.examWeight', {
                    value: figure(100 - toNumber(homework), i18n.language),
                  })
                : undefined
            }
            error={shown(figureErrors.homework)}
            onChange={setHomework}
          />
          <span aria-hidden className="hidden sm:block" />
          <FigureField
            label={t('academics.settings.passThreshold')}
            unit={outOf}
            value={pass}
            error={shown(figureErrors.pass)}
            onChange={setPass}
          />
          <FigureField
            label={t('academics.settings.conditionalThreshold')}
            unit={outOf}
            value={conditional}
            error={shown(figureErrors.conditional)}
            onChange={setConditional}
          />
        </div>
      ) : null}

      <fieldset className="flex flex-col gap-2 border-t border-border pt-4">
        <legend className="float-left mb-1 w-full font-semibold">
          {t('academics.settings.periods')}
        </legend>
        <div aria-hidden className="hidden gap-2 sm:flex">
          <span className={`w-5 ${header}`} />
          <span className={`flex-1 ${header}`}>{t('academics.settings.periodName')}</span>
          <span className={`w-14 ${header}`}>{t('academics.settings.periodWeight')}</span>
          <span className={`w-36 ${header}`}>{t('academics.settings.periodStart')}</span>
          <span className={`w-36 ${header}`}>{t('academics.settings.periodEnd')}</span>
          <span className="w-8" />
        </div>
        <ol className="flex flex-col gap-2">
          {periods.map((period, index) => {
            const rank = index + 1;
            const errors = periodErrors[index];
            const message = rowMessage(errors);
            const errorId = `${rowId}-${rank}-error`;
            const isShown = (flag: boolean | undefined): boolean => isChecked && Boolean(flag);
            return (
              // The rank is the identity of a period being drafted.
              <li key={index} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-5 text-sm font-semibold tabular-nums">{rank}.</span>
                  <PeriodInput
                    aria-label={t('academics.settings.periodNameOf', { rank })}
                    placeholder={t('academics.settings.periodNameHint', { rank })}
                    maxLength={40}
                    className="min-w-32 flex-1"
                    value={period.name}
                    isInvalid={isShown(errors?.name)}
                    errorId={errorId}
                    onChange={(event) => edit(index, { name: event.target.value })}
                  />
                  <PeriodInput
                    aria-label={t('academics.settings.periodWeightOf', { rank })}
                    inputMode="decimal"
                    className="w-14 text-right tabular-nums"
                    value={period.weight}
                    isInvalid={isShown(errors?.weight)}
                    errorId={errorId}
                    onChange={(event) => edit(index, { weight: event.target.value })}
                  />
                  <PeriodInput
                    aria-label={t('academics.settings.periodStartOf', { rank })}
                    type="date"
                    min={year?.startsOn}
                    max={year?.endsOn}
                    className="w-36"
                    value={period.startsOn}
                    isInvalid={isShown(errors?.startsOn)}
                    errorId={errorId}
                    onChange={(event) => edit(index, { startsOn: event.target.value })}
                  />
                  <PeriodInput
                    aria-label={t('academics.settings.periodEndOf', { rank })}
                    type="date"
                    min={period.startsOn || year?.startsOn}
                    max={year?.endsOn}
                    className="w-36"
                    value={period.endsOn}
                    isInvalid={isShown(errors?.endsOn || errors?.order)}
                    errorId={errorId}
                    onChange={(event) => edit(index, { endsOn: event.target.value })}
                  />
                  <span className="flex w-8 justify-center">
                    {periods.length > 1 ? (
                      <RowAction
                        icon={RemoveIcon}
                        tone="danger"
                        label={t('academics.settings.removePeriodRank', { rank })}
                        onClick={() => setPeriods((all) => all.filter((_, at) => at !== index))}
                      />
                    ) : null}
                  </span>
                </div>
                {message ? (
                  <p id={errorId} role="alert" className="pl-7 text-xs font-medium text-danger">
                    {message}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
        {periods.length < MAX_PERIODS ? (
          <div>
            <button
              type="button"
              className={`${ghostButton} inline-flex items-center gap-1.5 py-1.5`}
              onClick={() => setPeriods((all) => [...all, EMPTY_PERIOD])}
            >
              <AddIcon className="size-4" aria-hidden />
              {t('academics.settings.addPeriod')}
            </button>
          </div>
        ) : null}
      </fieldset>

      {isChecked && !isValid ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('academics.settings.rulesInvalid')}
        </p>
      ) : null}
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}
