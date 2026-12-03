import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { MoneyAmount } from '../../components/MoneyAmount';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { Toggle } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { isoDay } from '../expenses/expenses-api';
import { DUES_KEY } from '../fees/fees-api';
import { useActiveYear } from '../structure/structure-api';
import {
  CANTEEN_KEY,
  type DayRow,
  type DayService,
  pointCanteen,
  pointDaycare,
  useCanteenSettings,
  useServiceDay,
} from './canteen-api';
import { CanteenHeader } from './CanteenHeader';

type Draft = Record<string, { isPresent: boolean | null; pickedUpAt: string }>;

const toDraft = (rows: readonly DayRow[]): Draft =>
  Object.fromEntries(
    rows.map((row) => [
      row.enrollmentId,
      { isPresent: row.isPresent, pickedUpAt: row.pickedUpAt ?? '' },
    ]),
  );

/** The list of a day, kept as typed until it is saved. */
function DaySheet({
  service,
  date,
  rows,
  currencyCode,
  canManage,
}: {
  service: DayService;
  date: string;
  rows: DayRow[];
  currencyCode: string;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => toDraft(rows));
  const [isSaved, setIsSaved] = useState(false);
  const change = (id: string, next: Partial<Draft[string]>) => {
    setDraft((current) => ({
      ...current,
      [id]: { ...(current[id] ?? { isPresent: null, pickedUpAt: '' }), ...next },
    }));
    setIsSaved(false);
  };
  const save = useMutation({
    mutationFn: () =>
      service === 'CANTEEN'
        ? pointCanteen(
            date,
            rows.flatMap((row) => {
              const isPresent = draft[row.enrollmentId]?.isPresent;
              return isPresent === null || isPresent === undefined
                ? []
                : [{ enrollmentId: row.enrollmentId, isPresent }];
            }),
          )
        : pointDaycare(
            date,
            rows.flatMap((row) => {
              const time = draft[row.enrollmentId]?.pickedUpAt ?? '';
              if (time === (row.pickedUpAt ?? '')) return [];
              return [{ enrollmentId: row.enrollmentId, pickedUpAt: time || null }];
            }),
          ),
    onSuccess: async () => {
      setIsSaved(true);
      await Promise.all(
        [CANTEEN_KEY, DUES_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
  });
  const hasMarks =
    service === 'CANTEEN'
      ? rows.some((row) => draft[row.enrollmentId]?.isPresent != null)
      : rows.some((row) => (draft[row.enrollmentId]?.pickedUpAt ?? '') !== (row.pickedUpAt ?? ''));
  return (
    <section className="card">
      {canManage && service === 'CANTEEN' ? (
        <div className="flex flex-wrap gap-2 border-b border-border p-4">
          <button
            type="button"
            className="text-sm font-medium underline underline-offset-2"
            onClick={() => rows.forEach((row) => change(row.enrollmentId, { isPresent: true }))}
          >
            {t('canteen.day.allPresent')}
          </button>
        </div>
      ) : null}
      <ul className="divide-y divide-border">
        {rows.map((row) => {
          const mark = draft[row.enrollmentId];
          return (
            <li key={row.enrollmentId} className="flex flex-wrap items-center gap-3 p-4">
              <span className="flex min-w-48 flex-1 flex-col">
                <span className="font-medium">{row.studentName}</span>
                <span className="text-xs text-fg-muted">
                  {row.className} · {t(`services.formulas.${row.formula}`)}
                </span>
              </span>
              {row.reports.length ? (
                <span className="flex flex-1 flex-col gap-1">
                  {row.reports.map((report) => (
                    <span
                      key={report.parentReportId}
                      className="flex flex-wrap items-center gap-2 text-xs"
                    >
                      <StatusBadge tone={report.kind === 'ALLERGY' ? 'danger' : 'warning'}>
                        {t(`canteen.reports.kinds.${report.kind}`)}
                      </StatusBadge>
                      <span>{report.note}</span>
                    </span>
                  ))}
                </span>
              ) : null}
              {service === 'CANTEEN' ? (
                <span
                  className="flex gap-2"
                  role="group"
                  aria-label={t('canteen.day.markNamed', { name: row.studentName })}
                >
                  <Toggle
                    isOn={mark?.isPresent === true}
                    disabled={!canManage}
                    onClick={() => change(row.enrollmentId, { isPresent: true })}
                  >
                    {t('canteen.day.present')}
                  </Toggle>
                  <Toggle
                    isOn={mark?.isPresent === false}
                    disabled={!canManage}
                    onClick={() => change(row.enrollmentId, { isPresent: false })}
                  >
                    {t('canteen.day.absent')}
                  </Toggle>
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <input
                    type="time"
                    className="w-28 rounded-xl border-[1.5px] border-input-border bg-surface px-2.5 py-1.5 text-sm text-fg disabled:opacity-50"
                    aria-label={t('canteen.day.pickedUpNamed', { name: row.studentName })}
                    disabled={!canManage}
                    value={mark?.pickedUpAt ?? ''}
                    onChange={(event) =>
                      change(row.enrollmentId, { pickedUpAt: event.target.value })
                    }
                  />
                  {row.amount ? (
                    <span className="text-xs text-fg-muted">
                      <MoneyAmount amount={row.amount} currencyCode={currencyCode} />
                    </span>
                  ) : null}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {canManage ? (
        <div className="flex flex-col gap-3 border-t border-border p-4">
          <ErrorNote error={save.error} />
          {isSaved ? (
            <p role="status" className="text-sm font-medium text-success">
              {t('canteen.day.saved')}
            </p>
          ) : null}
          <div>
            <button
              type="button"
              className="btn"
              disabled={save.isPending || !hasMarks}
              onClick={() => save.mutate()}
            >
              {t('canteen.day.save')}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Check-in of the day (US-39): canteen attendance or daycare pick-up, with the reports (US-40). */
export function CanteenDayPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const yearId = year?.schoolYearId ?? null;
  const [service, setService] = useState<DayService>('CANTEEN');
  const [date, setDate] = useState(isoDay(new Date()));
  const [classId, setClassId] = useState<string | null>(null);
  const settings = useCanteenSettings(yearId);
  const day = useServiceDay(yearId, service, date, classId);
  const canManage =
    hasPermission(me, 'CANTEEN_MANAGE') && year?.status !== 'CLOSED' && date <= isoDay(new Date());
  return (
    <div className="flex flex-col gap-6">
      <CanteenHeader titleKey="canteen.day.title" introKey="canteen.day.intro" />
      <div className="card flex flex-col gap-4 p-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <TextField
            label={t('canteen.day.date')}
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <SearchableSelect
            label={t('canteen.day.class')}
            options={(settings.data?.classes ?? []).map((item) => ({
              value: item.classId,
              label: item.className,
            }))}
            value={classId}
            onChange={setClassId}
            placeholder={t('canteen.day.allClasses')}
            clearLabel={t('canteen.day.allClasses')}
          />
        </div>
        <ChoicePills
          label={t('services.service')}
          options={(['CANTEEN', 'DAYCARE'] as const).map((value) => ({
            value,
            label: t(`services.names.${value}`),
          }))}
          value={service}
          onChange={setService}
        />
      </div>
      {day.error ? <ErrorState error={day.error} onRetry={() => void day.refetch()} /> : null}
      {day.data ? (
        day.data.rows.length ? (
          <DaySheet
            key={`${service}:${date}:${classId ?? ''}:${String(day.dataUpdatedAt)}`}
            service={service}
            date={date}
            rows={day.data.rows}
            currencyCode={day.data.currencyCode}
            canManage={canManage}
          />
        ) : (
          <section className="card">
            <EmptyState title={t('canteen.day.none')}>{t('canteen.day.noneHelp')}</EmptyState>
          </section>
        )
      ) : null}
    </div>
  );
}
