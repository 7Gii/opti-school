import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RequiredMark } from '../../components/RequiredMark';
import { ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { ApiError } from '../../lib/api';
import { ghostButton, Toggle } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import {
  FINE_KINDS,
  HR_KEY,
  HR_MODES,
  type HrRuleField,
  type HrRules,
  type HrRulesView,
  MISSED_EXIT_CREDITS,
  resetRules,
  saveRules,
  useHrRules,
  WEEKDAYS,
} from './hr-api';
import { HrHeader } from './HrHeader';

/** The rules as the form holds them: every number as typed, the rest as it is. */
type Draft = { [K in HrRuleField]: HrRules[K] extends number | null ? string : HrRules[K] };
type Errors = Partial<Record<HrRuleField, string>>;

const INTEGER_BOUNDS: Partial<Record<HrRuleField, readonly [number, number]>> = {
  missedExitCreditPercent: [1, 99],
  missedExitFreePerMonth: [0, 31],
  missedExitSurchargeFrom: [1, 31],
  absenceJustificationHours: [0, 720],
  lateToleranceMinutes: [0, 240],
  lateMajorMinutes: [1, 480],
  lateCountBeforeSurcharge: [0, 31],
};
const FINES: readonly HrRuleField[] = [
  'missedExitFine',
  'missedExitSurchargedFine',
  'secondAbsenceFine',
  'furtherAbsenceFine',
  'lateFine',
  'lateSurchargedFine',
];

function toDraft(rules: HrRules): Draft {
  const draft = { ...rules } as unknown as Record<string, unknown>;
  for (const field of Object.keys(INTEGER_BOUNDS))
    draft[field] = rules[field as HrRuleField] === null ? '' : String(rules[field as HrRuleField]);
  return draft as Draft;
}

/** Checks the draft as the server will, and gives the rules to send or the fields to fix. */
function fromDraft(draft: Draft): { rules: HrRules | null; errors: Errors } {
  const errors: Errors = {};
  const values = { ...draft } as unknown as Record<string, unknown>;
  for (const [field, [min, max]] of Object.entries(INTEGER_BOUNDS)) {
    if (field === 'missedExitCreditPercent' && draft.missedExitCredit !== 'PARTIAL') {
      values[field] = null;
      continue;
    }
    const text = String(draft[field as HrRuleField]).trim();
    const value = Number(text);
    if (!/^\d+$/.test(text) || value < min || value > max) errors[field as HrRuleField] = 'integer';
    else values[field] = value;
  }
  for (const field of FINES) {
    const text = String(draft[field]).trim().replace(',', '.');
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) errors[field] = 'fine';
    else if (draft.fineKind === 'DAILY_PERCENT' && Number(text) > 100) errors[field] = 'percent';
    else values[field] = text;
  }
  if (draft.workEndsAt <= draft.workStartsAt) errors.workEndsAt = 'hours';
  if (draft.workingWeekdays.length === 0) errors.workingWeekdays = 'weekdays';
  if (
    !errors.lateMajorMinutes &&
    Number(draft.lateMajorMinutes) <= Number(draft.lateToleranceMinutes)
  )
    errors.lateMajorMinutes = 'major';
  return Object.keys(errors).length
    ? { rules: null, errors }
    : { rules: values as unknown as HrRules, errors };
}

function Section({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <section className="card flex flex-col gap-4 p-4 sm:p-5">
      <div>
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        {help ? <p className="text-sm text-fg-muted">{help}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Problem({ code }: { code: string | undefined }) {
  const { t } = useTranslation();
  if (!code) return null;
  return (
    <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
      {t(`hr.rules.problems.${code}`)}
    </p>
  );
}

/** The form of the rules, started from what the server holds for the year. */
function RulesForm({ view, canManage }: { view: HrRulesView; canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => toDraft(view.rules));
  const [errors, setErrors] = useState<Errors>({});
  const [isResetAsked, setIsResetAsked] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const set = <K extends HrRuleField>(field: K, value: Draft[K]): void => {
    setDraft((current) => ({ ...current, [field]: value }));
    setIsSaved(false);
  };
  const done = async (next: HrRulesView): Promise<void> => {
    queryClient.setQueryData([...HR_KEY, 'rules', view.schoolYearId], next);
    setDraft(toDraft(next.rules));
    setIsSaved(true);
    setIsResetAsked(false);
    await queryClient.invalidateQueries({ queryKey: [...HR_KEY, 'changes'] });
  };
  const save = useMutation({
    mutationFn: (rules: HrRules) => saveRules(view.schoolYearId, view.version, rules),
    onSuccess: done,
  });
  const reset = useMutation({
    mutationFn: () => resetRules(view.schoolYearId, view.version),
    onSuccess: done,
  });
  // The server names the field it refused; the form shows it next to that field.
  const refused =
    save.error instanceof ApiError && save.error.code === 'HR_RULES_INVALID'
      ? (save.error.details as { field?: HrRuleField } | undefined)?.field
      : undefined;
  const fineHelp =
    draft.fineKind === 'DAILY_PERCENT'
      ? t('hr.rules.fineUnit.DAILY_PERCENT')
      : t('hr.rules.fineUnit.FIXED', { currency: view.currencyCode });
  const field = (name: HrRuleField, help?: string) => (
    <div>
      <TextField
        label={t(`hr.rules.fields.${name}`)}
        required={canManage}
        inputMode={FINES.includes(name) ? 'decimal' : 'numeric'}
        value={String(draft[name])}
        onChange={(event) => set(name, event.target.value as Draft[typeof name])}
        aria-invalid={errors[name] || refused === name ? true : undefined}
        help={help ?? (FINES.includes(name) ? fineHelp : undefined)}
      />
      <Problem code={errors[name] ?? (refused === name ? 'refused' : undefined)} />
    </div>
  );
  const yesNo = (name: 'isSickLeavePaid' | 'isEarlyDepartureLate') => (
    <ChoicePills
      label={t(`hr.rules.fields.${name}`)}
      required={canManage}
      options={[
        { value: 'yes', label: t('hr.rules.yes') },
        { value: 'no', label: t('hr.rules.no') },
      ]}
      value={draft[name] ? 'yes' : 'no'}
      onChange={(value) => set(name, value === 'yes')}
    />
  );
  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        const checked = fromDraft(draft);
        setErrors(checked.errors);
        if (checked.rules) save.mutate(checked.rules);
      }}
    >
      <p className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
        <StatusBadge tone={view.source === 'YEAR' ? 'info' : 'neutral'}>
          {view.source === 'YEAR'
            ? t('hr.rules.version', { version: view.version })
            : t(`hr.rules.source.${view.source}`)}
        </StatusBadge>
        {view.source === 'YEAR' ? null : t(`hr.rules.sourceHelp.${view.source}`)}
      </p>
      <fieldset disabled={!canManage} className="flex flex-col gap-5">
        <legend className="sr-only">{t('hr.rules.title')}</legend>
        <Section title={t('hr.rules.sections.mode')} help={t(`hr.rules.modeHelp.${draft.mode}`)}>
          <ChoicePills
            label={t('hr.rules.fields.mode')}
            required={canManage}
            options={HR_MODES.map((value) => ({ value, label: t(`hr.modes.${value}`) }))}
            value={draft.mode}
            onChange={(value) => set('mode', value)}
          />
          <ChoicePills
            label={t('hr.rules.fields.fineKind')}
            required={canManage}
            options={FINE_KINDS.map((value) => ({
              value,
              label: t(`hr.rules.fineKinds.${value}`, { currency: view.currencyCode }),
            }))}
            value={draft.fineKind}
            onChange={(value) => set('fineKind', value)}
          />
        </Section>
        <Section title={t('hr.rules.sections.hours')} help={t('hr.rules.hoursHelp')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={t('hr.rules.fields.workStartsAt')}
              required={canManage}
              type="time"
              value={draft.workStartsAt}
              onChange={(event) => set('workStartsAt', event.target.value)}
            />
            <div>
              <TextField
                label={t('hr.rules.fields.workEndsAt')}
                required={canManage}
                type="time"
                value={draft.workEndsAt}
                onChange={(event) => set('workEndsAt', event.target.value)}
                aria-invalid={errors.workEndsAt ? true : undefined}
              />
              <Problem code={errors.workEndsAt} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">
              {t('hr.rules.fields.workingWeekdays')}
              {canManage ? <RequiredMark /> : null}
            </span>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((weekday) => (
                <Toggle
                  key={weekday}
                  isOn={draft.workingWeekdays.includes(weekday)}
                  disabled={!canManage}
                  onClick={() =>
                    set(
                      'workingWeekdays',
                      draft.workingWeekdays.includes(weekday)
                        ? draft.workingWeekdays.filter((day) => day !== weekday)
                        : [...draft.workingWeekdays, weekday].sort((a, b) => a - b),
                    )
                  }
                >
                  {t(`hr.weekdays.${String(weekday)}`)}
                </Toggle>
              ))}
            </div>
            <Problem code={errors.workingWeekdays} />
          </div>
        </Section>
        <Section title={t('hr.rules.sections.missedExit')} help={t('hr.rules.missedExitHelp')}>
          <ChoicePills
            label={t('hr.rules.fields.missedExitCredit')}
            required={canManage}
            options={MISSED_EXIT_CREDITS.map((value) => ({
              value,
              label: t(`hr.rules.credits.${value}`),
            }))}
            value={draft.missedExitCredit}
            onChange={(value) => set('missedExitCredit', value)}
          />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {draft.missedExitCredit === 'PARTIAL' ? field('missedExitCreditPercent') : null}
            {field('missedExitFine')}
            {field('missedExitFreePerMonth', t('hr.rules.help.missedExitFreePerMonth'))}
            {field('missedExitSurchargeFrom', t('hr.rules.help.missedExitSurchargeFrom'))}
            {field('missedExitSurchargedFine')}
          </div>
        </Section>
        <Section title={t('hr.rules.sections.absences')} help={t('hr.rules.absencesHelp')}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {field('absenceJustificationHours', t('hr.rules.help.absenceJustificationHours'))}
            {field('secondAbsenceFine')}
            {field('furtherAbsenceFine')}
          </div>
          {yesNo('isSickLeavePaid')}
        </Section>
        <Section title={t('hr.rules.sections.lates')} help={t('hr.rules.latesHelp')}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {field('lateToleranceMinutes')}
            {field('lateMajorMinutes', t('hr.rules.help.lateMajorMinutes'))}
            {field('lateFine')}
            {field('lateCountBeforeSurcharge', t('hr.rules.help.lateCountBeforeSurcharge'))}
            {field('lateSurchargedFine')}
          </div>
          {yesNo('isEarlyDepartureLate')}
        </Section>
      </fieldset>
      {canManage ? (
        <div className="flex flex-col gap-3">
          {Object.keys(errors).length ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {t('hr.rules.fix')}
            </p>
          ) : null}
          <ErrorNote error={save.error} />
          {isSaved ? (
            <p role="status" className="text-sm font-medium text-success">
              {t('hr.rules.saved')}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn" disabled={save.isPending}>
              {t('hr.rules.save')}
            </button>
            <button type="button" className={ghostButton} onClick={() => setIsResetAsked(true)}>
              {t('hr.rules.reset')}
            </button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-fg-muted">{t('hr.rules.readOnly')}</p>
      )}
      {isResetAsked ? (
        <Modal title={t('hr.rules.resetTitle')} onClose={() => setIsResetAsked(false)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm">{t('hr.rules.resetHelp')}</p>
            <ErrorNote error={reset.error} />
            <div>
              <button
                type="button"
                className="btn"
                disabled={reset.isPending}
                onClick={() => reset.mutate()}
              >
                {t('hr.rules.resetConfirm')}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </form>
  );
}

/** HR rules of the school year (US-34): mode, hours, missed clock-outs, absences, lates. */
export function HrRulesPage() {
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const rules = useHrRules(year?.schoolYearId ?? null);
  const canManage = hasPermission(me, 'HR_RULES_MANAGE') && year?.status !== 'CLOSED';
  return (
    <div className="flex flex-col gap-6">
      <HrHeader titleKey="hr.rules.title" introKey="hr.rules.intro" />
      {rules.error ? <ErrorState error={rules.error} onRetry={() => void rules.refetch()} /> : null}
      {rules.data ? (
        // A new version or another year starts the form again from what the server holds.
        <RulesForm
          key={`${rules.data.schoolYearId}:${String(rules.data.version)}`}
          view={rules.data}
          canManage={canManage}
        />
      ) : null}
    </div>
  );
}
