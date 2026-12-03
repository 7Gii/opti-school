import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { DataTable, type DataColumn, type ListQuery } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { EditIcon, JustifyIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { hasPermission, useSession } from '../auth/session';
import { isoDay } from '../expenses/expenses-api';
import { PAYROLL_GROUPS, type PayrollGroup } from '../staff/staff-api';
import { useActiveYear } from '../structure/structure-api';
import {
  type ClockHistory,
  type ClockMark,
  type DailyRow,
  fetchHistory,
  HISTORY_SITUATIONS,
  type HistoryFilters,
  type HistorySituation,
  type HistoryView,
  hoursOf,
  type SummaryRow,
  useClockStaff,
} from './clock-api';
import { ClockHeader } from './ClockHeader';
import { JustifyForm, ManualClockForm } from './ClockForms';

type GroupChoice = PayrollGroup | 'ALL';
type Kpis = Pick<ClockHistory<unknown>, 'kpis' | 'mode' | 'currencyCode'>;

/** Situation of a day, always written out next to its colour. */
function useSituation(): (row: DailyRow) => { tone: StatusTone; label: string } {
  const { t } = useTranslation();
  return (row) => {
    if (row.situation === 'LATE')
      return {
        tone: row.isMajorLate ? 'danger' : 'warning',
        label: t(row.isMajorLate ? 'clock.situations.MAJOR_LATE' : 'clock.situations.LATE', {
          minutes: row.lateMinutes,
        }),
      };
    if (row.situation === 'EXCUSED')
      return {
        tone: 'info',
        label: t('clock.situations.EXCUSED', {
          kind: t(`clock.justifications.${row.justification?.kind ?? 'OTHER'}`),
        }),
      };
    const tones: Record<string, StatusTone> = {
      PRESENT: 'success',
      ABSENT: 'danger',
      PENDING: 'neutral',
    };
    return {
      tone: tones[row.situation] ?? 'neutral',
      label: t(`clock.situations.${row.situation}`),
    };
  };
}

function Mark({ mark }: { mark: ClockMark | null }) {
  const { t } = useTranslation();
  if (!mark) return <span className="text-fg-muted">-</span>;
  return (
    <span className="flex flex-col">
      <span className="tabular-nums">{mark.time}</span>
      {mark.source === 'MANUAL' ? (
        <span className="text-xs text-fg-muted">
          {t('clock.history.enteredBy', { name: mark.enteredBy ?? '', reason: mark.reason ?? '' })}
        </span>
      ) : null}
    </span>
  );
}

const markText = (mark: ClockMark | null): string => mark?.time ?? '';

/** History of the clocking (US-36): period, person, group, situation; summary or day by day. */
export function ClockHistoryPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const staff = useClockStaff();
  const situationOf = useSituation();
  const today = isoDay(new Date());
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [staffMemberId, setStaffMemberId] = useState<string | null>(null);
  const [group, setGroup] = useState<GroupChoice>('ALL');
  const [situation, setSituation] = useState<HistorySituation | null>(null);
  const [view, setView] = useState<HistoryView>('SUMMARY');
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [isEntering, setIsEntering] = useState(false);
  const [correcting, setCorrecting] = useState<DailyRow | null>(null);
  const [justifying, setJustifying] = useState<DailyRow | null>(null);
  const canManage = hasPermission(me, 'CLOCK_MANAGE');
  const yearId = year?.schoolYearId ?? null;
  const isPeriodValid =
    /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  const filters: HistoryFilters | null =
    yearId && isPeriodValid
      ? {
          yearId,
          from,
          to,
          ...(staffMemberId ? { staffMemberId } : {}),
          ...(group === 'ALL' ? {} : { payrollGroup: group }),
          ...(situation ? { situation } : {}),
        }
      : null;
  // Asked only once the year and the period are known (the table waits for them).
  const fetchPage = async <T,>(
    shown: HistoryFilters,
    query: ListQuery,
  ): Promise<ClockHistory<T>> => {
    const page = await fetchHistory<T>(view, shown, query);
    if (!query.exportFormat)
      setKpis({ kpis: page.kpis, mode: page.mode, currencyCode: page.currencyCode });
    return page;
  };
  const currency = kpis?.currencyCode ?? '';
  const money = (amount: string | null | undefined) =>
    amount === undefined ? null : amount === null ? (
      '-'
    ) : (
      <MoneyAmount amount={amount} currencyCode={currency} />
    );
  const seesFines = kpis?.kpis.fineAmount !== undefined;
  const person = (row: SummaryRow | DailyRow) => (
    <span className="flex flex-col">
      <span className="font-medium">{row.fullName}</span>
      <span className="text-xs text-fg-muted tabular-nums">{row.staffNumber}</span>
    </span>
  );
  const summaryColumns: DataColumn<SummaryRow>[] = [
    {
      id: 'person',
      header: t('clock.history.columns.person'),
      cell: person,
      exportValue: (row) => row.fullName,
    },
    {
      id: 'staffNumber',
      header: t('clock.history.columns.staffNumber'),
      cell: (row) => <span className="tabular-nums">{row.staffNumber}</span>,
      exportValue: (row) => row.staffNumber,
    },
    {
      id: 'expected',
      header: t('clock.history.columns.expectedDays'),
      align: 'right',
      cell: (row) =>
        row.followsTimetable ? (
          <span className="text-xs text-fg-muted">{t('clock.history.timetable')}</span>
        ) : (
          row.expectedDays
        ),
      exportValue: (row) => (row.followsTimetable ? null : row.expectedDays),
    },
    {
      id: 'clocked',
      header: t('clock.kpis.clockedDays'),
      align: 'right',
      cell: (row) => row.clockedDays,
      exportValue: (row) => row.clockedDays,
    },
    {
      id: 'lates',
      header: t('clock.kpis.lateCount'),
      align: 'right',
      cell: (row) =>
        row.majorLateCount
          ? t('clock.history.latesWithMajor', { lates: row.lateCount, major: row.majorLateCount })
          : row.lateCount,
      exportValue: (row) => row.lateCount,
    },
    {
      id: 'absences',
      header: t('clock.kpis.absenceCount'),
      align: 'right',
      cell: (row) =>
        row.excusedCount
          ? t('clock.history.absencesWithExcused', {
              absences: row.absenceCount,
              excused: row.excusedCount,
            })
          : row.absenceCount,
      exportValue: (row) => row.absenceCount,
    },
    {
      id: 'missed',
      header: t('clock.kpis.missedExitCount'),
      align: 'right',
      cell: (row) => row.missedExitCount,
      exportValue: (row) => row.missedExitCount,
    },
    {
      id: 'early',
      header: t('clock.history.columns.early'),
      align: 'right',
      cell: (row) => row.earlyDepartureCount,
      exportValue: (row) => row.earlyDepartureCount,
    },
    {
      id: 'worked',
      header: t('clock.history.columns.worked'),
      align: 'right',
      cell: (row) => hoursOf(row.workedMinutes),
      exportValue: (row) => hoursOf(row.workedMinutes),
    },
    ...(seesFines
      ? [
          {
            id: 'fines',
            header: t('clock.kpis.fineAmount'),
            align: 'right' as const,
            cell: (row: SummaryRow) => money(row.fineAmount),
            exportValue: (row: SummaryRow) => (row.fineAmount ? Number(row.fineAmount) : null),
          },
        ]
      : []),
  ];
  const dailyColumns: DataColumn<DailyRow>[] = [
    {
      id: 'date',
      header: t('clock.history.columns.date'),
      cell: (row) => formatDate(row.date, i18n.language),
      exportValue: (row) => row.date,
    },
    {
      id: 'person',
      header: t('clock.history.columns.person'),
      cell: person,
      exportValue: (row) => row.fullName,
    },
    {
      id: 'expected',
      header: t('clock.history.columns.expected'),
      cell: (row) =>
        row.expectedStartsAt ? (
          <span className="tabular-nums">
            {row.expectedStartsAt}-{row.expectedEndsAt}
          </span>
        ) : (
          '-'
        ),
      exportValue: (row) =>
        row.expectedStartsAt ? `${row.expectedStartsAt}-${row.expectedEndsAt ?? ''}` : null,
    },
    {
      id: 'arrival',
      header: t('clock.kinds.ARRIVAL'),
      cell: (row) => <Mark mark={row.arrival} />,
      exportValue: (row) => markText(row.arrival),
    },
    {
      id: 'departure',
      header: t('clock.kinds.DEPARTURE'),
      cell: (row) => <Mark mark={row.departure} />,
      exportValue: (row) => markText(row.departure),
    },
    {
      id: 'situation',
      header: t('clock.history.columns.situation'),
      cell: (row) => {
        const shown = situationOf(row);
        return (
          <span className="flex flex-wrap gap-1">
            <StatusBadge tone={shown.tone}>{shown.label}</StatusBadge>
            {row.isMissedExit ? (
              <StatusBadge tone="warning">{t('clock.situations.MISSED_EXIT')}</StatusBadge>
            ) : null}
            {row.isEarlyDeparture ? (
              <StatusBadge tone="warning">{t('clock.situations.EARLY_DEPARTURE')}</StatusBadge>
            ) : null}
          </span>
        );
      },
      exportValue: (row) =>
        [
          situationOf(row).label,
          row.isMissedExit ? t('clock.situations.MISSED_EXIT') : null,
          row.isEarlyDeparture ? t('clock.situations.EARLY_DEPARTURE') : null,
        ]
          .filter(Boolean)
          .join(', '),
    },
    {
      id: 'worked',
      header: t('clock.history.columns.worked'),
      align: 'right',
      cell: (row) => hoursOf(row.workedMinutes),
      exportValue: (row) => hoursOf(row.workedMinutes),
    },
    ...(seesFines
      ? [
          {
            id: 'fines',
            header: t('clock.kpis.fineAmount'),
            align: 'right' as const,
            cell: (row: DailyRow) => money(row.fineAmount),
            exportValue: (row: DailyRow) => (row.fineAmount ? Number(row.fineAmount) : null),
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            id: 'actions',
            header: t('table.actions'),
            align: 'right' as const,
            cell: (row: DailyRow) => (
              <RowActions>
                {row.situation === 'ABSENT' ? (
                  <RowAction
                    icon={JustifyIcon}
                    label={t('clock.justify.named', { name: row.fullName, date: row.date })}
                    onClick={() => setJustifying(row)}
                  />
                ) : null}
                <RowAction
                  icon={EditIcon}
                  label={t('clock.manual.correctNamed', {
                    name: row.fullName,
                    date: row.date,
                  })}
                  onClick={() => setCorrecting(row)}
                />
              </RowActions>
            ),
          },
        ]
      : []),
  ];
  const filterBar = (
    <div className="card flex flex-col gap-4 p-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <TextField
          label={t('clock.history.from')}
          type="date"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
        <TextField
          label={t('clock.history.to')}
          type="date"
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
        <SearchableSelect
          label={t('clock.history.person')}
          options={(staff.data?.items ?? []).map((item) => ({
            value: item.staffMemberId,
            label: item.fullName,
            hint: item.staffNumber,
          }))}
          value={staffMemberId}
          onChange={setStaffMemberId}
          placeholder={t('clock.history.everybody')}
          clearLabel={t('clock.history.everybody')}
        />
        <SearchableSelect
          label={t('clock.history.situation')}
          options={HISTORY_SITUATIONS.map((value) => ({
            value,
            label: t(`clock.filters.${value}`),
          }))}
          value={situation}
          onChange={(value) => setSituation(value as HistorySituation | null)}
          placeholder={t('clock.history.allSituations')}
          clearLabel={t('clock.history.allSituations')}
        />
      </div>
      {isPeriodValid ? null : (
        <p role="alert" className="text-xs font-medium text-danger">
          {t('validation.endAfterStart')}
        </p>
      )}
      <div className="flex flex-wrap gap-6">
        <ChoicePills
          label={t('clock.history.group')}
          options={(['ALL', ...PAYROLL_GROUPS] as const).map((value) => ({
            value,
            label: value === 'ALL' ? t('payroll.allGroups') : t(`staff.groups.${value}`),
          }))}
          value={group}
          onChange={setGroup}
        />
        <ChoicePills
          label={t('clock.history.view')}
          options={(['SUMMARY', 'DAILY'] as const).map((value) => ({
            value,
            label: t(`clock.history.views.${value}`),
          }))}
          value={view}
          onChange={setView}
        />
      </div>
    </div>
  );
  const queryKey = ['clock', 'history', view, filters];
  return (
    <div className="flex flex-col gap-6">
      <ClockHeader
        titleKey="clock.history.title"
        introKey="clock.history.intro"
        actions={
          canManage ? (
            <button type="button" className="btn" onClick={() => setIsEntering(true)}>
              {t('clock.manual.open')}
            </button>
          ) : null
        }
      />
      {filterBar}
      {kpis ? (
        <section aria-label={t('clock.history.kpis')} className="flex flex-col gap-2">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {(['clockedDays', 'lateCount', 'absenceCount', 'missedExitCount'] as const).map(
              (key) => (
                <div key={key} className="card flex flex-col gap-1 p-4">
                  <p className="text-sm text-fg-muted">{t(`clock.kpis.${key}`)}</p>
                  <p className="text-xl font-bold tabular-nums">{kpis.kpis[key]}</p>
                </div>
              ),
            )}
            {kpis.kpis.fineAmount !== undefined ? (
              <div className="card flex flex-col gap-1 p-4">
                <p className="text-sm text-fg-muted">{t('clock.kpis.fineAmount')}</p>
                <p className="text-xl font-bold">{money(kpis.kpis.fineAmount)}</p>
              </div>
            ) : null}
          </div>
          <p className="text-sm text-fg-muted">{t(`clock.history.mode.${kpis.mode}`)}</p>
        </section>
      ) : null}
      {!filters ? null : view === 'SUMMARY' ? (
        <DataTable<SummaryRow>
          key="summary"
          title={t('clock.history.summaryTitle', { from, to })}
          queryKey={queryKey}
          fetchPage={(query) => fetchPage<SummaryRow>(filters, query)}
          columns={summaryColumns}
          rowId={(row) => row.staffMemberId}
          searchPlaceholder={t('clock.history.search')}
          emptyTitle={t('clock.history.none')}
        />
      ) : (
        <DataTable<DailyRow>
          key="daily"
          title={t('clock.history.dailyTitle', { from, to })}
          queryKey={queryKey}
          fetchPage={(query) => fetchPage<DailyRow>(filters, query)}
          columns={dailyColumns}
          rowId={(row) => `${row.staffMemberId}:${row.date}`}
          searchPlaceholder={t('clock.history.search')}
          emptyTitle={t('clock.history.none')}
        />
      )}
      {isEntering || correcting ? (
        <Modal
          title={t(correcting ? 'clock.manual.correctTitle' : 'clock.manual.title')}
          onClose={() => {
            setIsEntering(false);
            setCorrecting(null);
          }}
        >
          <ManualClockForm
            initial={
              correcting
                ? {
                    staffMemberId: correcting.staffMemberId,
                    workedOn: correcting.date,
                    kind: correcting.arrival ? 'DEPARTURE' : 'ARRIVAL',
                    time: correcting.arrival ? (correcting.departure?.time ?? '') : '',
                  }
                : undefined
            }
            onDone={() => {
              setIsEntering(false);
              setCorrecting(null);
            }}
          />
        </Modal>
      ) : null}
      {justifying && yearId ? (
        <Modal
          title={t('clock.justify.title', {
            name: justifying.fullName,
            date: formatDate(justifying.date, i18n.language),
          })}
          onClose={() => setJustifying(null)}
        >
          <JustifyForm
            yearId={yearId}
            person={justifying}
            absentOn={justifying.date}
            onDone={() => setJustifying(null)}
          />
        </Modal>
      ) : null}
    </div>
  );
}
