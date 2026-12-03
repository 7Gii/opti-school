import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { z } from 'zod';

import { ErrorNote } from '../../components/ErrorNote';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState } from '../../components/States';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { AddIcon, LockIcon, UnlockIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { authedRequest, useSession } from '../auth/session';
import { type SchoolYear, useYears, YEARS_KEY, type YearStatus } from './structure-api';

const TONES: Record<YearStatus, StatusTone> = {
  PLANNED: 'info',
  OPEN: 'success',
  CLOSED: 'neutral',
};

const yearSchema = z
  .object({
    label: z.string().trim().min(4, 'tooShort').max(20, 'tooLong'),
    startsOn: z.iso.date('required'),
    endsOn: z.iso.date('required'),
  })
  .refine((year) => year.endsOn > year.startsOn, { path: ['endsOn'], message: 'endAfterStart' });
type YearInput = z.infer<typeof yearSchema>;

function YearForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const form = useForm<YearInput>({ resolver: zodResolver(yearSchema) });
  const create = useMutation({
    mutationFn: (year: YearInput) =>
      authedRequest<SchoolYear>('/api/v1/years', { method: 'POST', body: year }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: YEARS_KEY });
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void form.handleSubmit((year) => create.mutate(year))(event)}
    >
      <FormField
        label={t('years.label')}
        help={t('years.labelHelp')}
        required
        error={form.formState.errors.label}
        {...form.register('label')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          type="date"
          label={t('years.startsOn')}
          required
          error={form.formState.errors.startsOn}
          {...form.register('startsOn')}
        />
        <FormField
          type="date"
          label={t('years.endsOn')}
          required
          error={form.formState.errors.endsOn}
          {...form.register('endsOn')}
        />
      </div>
      <ErrorNote error={create.error} />
      <div>
        <button type="submit" className="btn" disabled={create.isPending}>
          {t('years.create')}
        </button>
      </div>
    </form>
  );
}

const closeSchema = z.object({ reason: z.string().trim().min(3, 'tooShort').max(500, 'tooLong') });

type ClosingCode =
  | 'PENDING_PAYMENTS'
  | 'PENDING_EXPENSES'
  | 'OPEN_PERIODS'
  | 'UNPAID_LAST_MONTH'
  | 'PENDING_ADVANCES'
  | 'NOT_REENROLLED'
  | 'BEFORE_END_DATE';

interface ClosingCheck {
  schoolYearId: string;
  endsOn: string;
  lastMonth: string;
  canClose: boolean;
  items: { code: ClosingCode; count: number; isBlocking: boolean }[];
}

/**
 * Steps of the closing, in the order the operation goes (step 7.4): the screen that settles
 * each, and the module it needs. The first three block the closing; the others warn.
 */
const CLOSING_STEPS: { code: ClosingCode; isBlocking: boolean; path?: string; module?: string }[] =
  [
    { code: 'PENDING_PAYMENTS', isBlocking: true, path: '/payments/receipts' },
    { code: 'PENDING_EXPENSES', isBlocking: true, path: '/expenses', module: 'EXPENSES' },
    // A period closes from the results of one of its classes, not from the settings.
    { code: 'OPEN_PERIODS', isBlocking: true, path: '/academics/results', module: 'ACADEMICS' },
    { code: 'UNPAID_LAST_MONTH', isBlocking: false, path: '/payroll', module: 'PAYROLL' },
    { code: 'PENDING_ADVANCES', isBlocking: false, path: '/payroll/advances', module: 'PAYROLL' },
    { code: 'NOT_REENROLLED', isBlocking: false, path: '/students/reenrollment' },
    { code: 'BEFORE_END_DATE', isBlocking: false },
  ];

/** "2027-07" as "juillet 2027"; noon keeps the month whatever the time zone of the device. */
const monthLabel = (month: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(
    new Date(`${month}-01T12:00:00`),
  );

/** Prepares the closing of the open year: what is left to do, then the closing itself. */
function ClosingForm({ year, onDone }: { year: SchoolYear; onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const me = useSession((state) => state.me);
  const check = useQuery({
    queryKey: [...YEARS_KEY, 'closing', year.schoolYearId],
    queryFn: () => authedRequest<ClosingCheck>(`/api/v1/years/${year.schoolYearId}/closing-check`),
  });
  const form = useForm<z.infer<typeof closeSchema>>({ resolver: zodResolver(closeSchema) });
  const close = useMutation({
    mutationFn: (body: { reason: string }) =>
      authedRequest<SchoolYear>(`/api/v1/years/${year.schoolYearId}/close`, {
        method: 'POST',
        body,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: YEARS_KEY });
      onDone();
    },
    // A refusal may come from a receipt recorded meanwhile: the list is read again.
    onError: () => void check.refetch(),
  });
  const modules = new Set(me?.school.enabledModules ?? []);
  const isEnabled = (module?: string) => !module || modules.has(module);
  const data = check.data;
  // A step of an inactive module shows only when the year still holds data of it.
  const steps = CLOSING_STEPS.filter(
    (step) =>
      isEnabled(step.module) || data?.items.some((candidate) => candidate.code === step.code),
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-fg-muted">{t('years.closing.intro', { label: year.label })}</p>
      <ErrorNote error={check.error} />
      {data ? (
        <ol className="flex flex-col gap-2" aria-label={t('years.closing.steps')}>
          {steps.map((step, index) => {
            const item = data.items.find((candidate) => candidate.code === step.code);
            const state = !item ? 'DONE' : step.isBlocking ? 'TODO' : 'CHECK';
            const tone: StatusTone =
              state === 'DONE' ? 'success' : state === 'TODO' ? 'danger' : 'warning';
            return (
              <li
                key={step.code}
                className="flex flex-wrap items-start gap-3 rounded-xl bg-surface-2 px-3 py-2.5"
              >
                <span className="w-5 text-sm font-semibold tabular-nums">{index + 1}.</span>
                <span className="flex min-w-48 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-medium">
                    {t(`years.closing.labels.${step.code}`)}
                  </span>
                  {item ? (
                    <span className="text-xs text-fg-muted">
                      {t(`years.closing.details.${step.code}`, {
                        total: item.count,
                        month: monthLabel(data.lastMonth, i18n.language),
                        date: formatDate(data.endsOn, i18n.language),
                      })}
                      {step.path && isEnabled(step.module) ? (
                        <>
                          {' '}
                          <Link to={step.path} className="font-medium underline underline-offset-2">
                            {t('years.closing.go')}
                          </Link>
                        </>
                      ) : null}
                    </span>
                  ) : null}
                </span>
                <StatusBadge tone={tone}>{t(`years.closing.states.${state}`)}</StatusBadge>
              </li>
            );
          })}
        </ol>
      ) : null}
      {data ? (
        <form
          noValidate
          className="flex flex-col gap-4 border-t border-border pt-4"
          onSubmit={(event) => void form.handleSubmit((body) => close.mutate(body))(event)}
        >
          <p className="text-sm">
            {t(data.canClose ? 'years.closing.ready' : 'years.closing.blocked')}{' '}
            <span className="text-fg-muted">{t('years.closing.nextYear')}</span>
          </p>
          <FormField
            label={t('years.closeReason')}
            required
            error={form.formState.errors.reason}
            {...form.register('reason')}
          />
          <ErrorNote error={close.error} />
          <div>
            <button type="submit" className="btn" disabled={close.isPending || !data.canClose}>
              {t('years.confirmClose')}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** School years (US-02): one open at a time, closed with a reason and read-only afterwards. */
export function YearsCard() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const years = useYears();
  const [isAdding, setIsAdding] = useState(false);
  const [closing, setClosing] = useState<SchoolYear | null>(null);
  const open = useMutation({
    mutationFn: (yearId: string) =>
      authedRequest<SchoolYear>(`/api/v1/years/${yearId}/open`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: YEARS_KEY }),
  });
  const hasOpenYear = years.data?.some((year) => year.status === 'OPEN') ?? false;

  return (
    <section aria-labelledby="years-title" className="card flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="years-title" className="text-lg font-semibold">
            {t('years.title')}
          </h2>
          <p className="text-sm text-fg-muted">{t('years.help')}</p>
        </div>
        <button type="button" className="btn" onClick={() => setIsAdding(true)}>
          <AddIcon className="size-4" aria-hidden />
          {t('years.add')}
        </button>
      </div>
      <ErrorNote error={years.error ?? open.error} />
      {years.data?.length === 0 ? (
        <EmptyState title={t('years.none')}>{t('years.noneHelp')}</EmptyState>
      ) : null}
      <ul className="flex flex-col">
        {years.data?.map((year) => (
          <li
            key={year.schoolYearId}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border py-3 last:border-b-0"
          >
            <span className="font-display font-semibold">{year.label}</span>
            <StatusBadge tone={TONES[year.status]}>{t(`years.status.${year.status}`)}</StatusBadge>
            <span className="text-sm text-fg-muted">
              {t('years.period', {
                start: formatDate(year.startsOn, i18n.language),
                end: formatDate(year.endsOn, i18n.language),
              })}
              {' · '}
              {t('years.classCount', { count: year.classCount })}
            </span>
            <span className="ml-auto">
              <RowActions>
                {year.status === 'PLANNED' ? (
                  <RowAction
                    icon={UnlockIcon}
                    label={t('years.open', { label: year.label })}
                    hint={hasOpenYear ? t('years.openBlocked') : undefined}
                    disabled={hasOpenYear || open.isPending}
                    onClick={() => open.mutate(year.schoolYearId)}
                  />
                ) : null}
                {year.status === 'OPEN' ? (
                  <RowAction
                    icon={LockIcon}
                    label={t('years.close', { label: year.label })}
                    tone="danger"
                    onClick={() => setClosing(year)}
                  />
                ) : null}
              </RowActions>
            </span>
            {year.closeReason ? (
              <span className="w-full text-xs text-fg-muted">
                {t('years.closedBecause', { reason: year.closeReason })}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {isAdding ? (
        <Modal title={t('years.add')} onClose={() => setIsAdding(false)}>
          <YearForm onDone={() => setIsAdding(false)} />
        </Modal>
      ) : null}
      {closing ? (
        <Modal
          title={t('years.closing.title', { label: closing.label })}
          onClose={() => setClosing(null)}
        >
          <ClosingForm year={closing} onDone={() => setClosing(null)} />
        </Modal>
      ) : null}
    </section>
  );
}
