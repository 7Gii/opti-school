import { useQuery } from '@tanstack/react-query';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';
import { type HrMode } from '../hr/hr-api';
import { type PayrollGroup, type StaffKind } from '../staff/staff-api';

export type ClockKind = 'ARRIVAL' | 'DEPARTURE';
export type ClockSource = 'QR_SCAN' | 'MANUAL';
export type JustificationKind = 'SICK' | 'OTHER';
export const HISTORY_SITUATIONS = [
  'PRESENT',
  'LATE',
  'ABSENT',
  'EXCUSED',
  'MISSED_EXIT',
  'EARLY_DEPARTURE',
] as const;
export type HistorySituation = (typeof HISTORY_SITUATIONS)[number];
export type DaySituation = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED' | 'PENDING';
export type HistoryView = 'SUMMARY' | 'DAILY';

export interface ClockPerson {
  staffMemberId: string;
  staffNumber: string;
  fullName: string;
  kind: StaffKind;
  payrollGroup: PayrollGroup;
}

export interface ClockMark {
  time: string;
  source: ClockSource;
  enteredBy: string | null;
  reason: string | null;
}

export interface SummaryRow extends ClockPerson {
  followsTimetable: boolean;
  expectedDays: number;
  clockedDays: number;
  lateCount: number;
  majorLateCount: number;
  absenceCount: number;
  excusedCount: number;
  missedExitCount: number;
  earlyDepartureCount: number;
  workedMinutes: number;
  /** Sent only to who reads the payroll. */
  fineAmount?: string | null;
}

export interface DailyRow extends ClockPerson {
  date: string;
  situation: DaySituation;
  expectedStartsAt: string | null;
  expectedEndsAt: string | null;
  arrival: ClockMark | null;
  departure: ClockMark | null;
  lateMinutes: number;
  isLate: boolean;
  isMajorLate: boolean;
  isMissedExit: boolean;
  isEarlyDeparture: boolean;
  workedMinutes: number;
  justification: { kind: JustificationKind; note: string } | null;
  fineAmount?: string | null;
}

export interface ClockHistory<T> {
  mode: HrMode;
  currencyCode: string;
  kpis: {
    clockedDays: number;
    lateCount: number;
    absenceCount: number;
    missedExitCount: number;
    fineAmount?: string | null;
  };
  items: T[];
  total: number;
}

export interface HistoryFilters {
  yearId: string;
  from: string;
  to: string;
  staffMemberId?: string;
  payrollGroup?: PayrollGroup;
  situation?: HistorySituation;
}

export interface MyClock {
  hasStaffSheet: boolean;
  today: string;
  arrival: string | null;
  departure: string | null;
  month: {
    clockedDays: number;
    lateCount: number;
    absenceCount: number;
    missedExitCount: number;
  } | null;
}

export interface ClockResult {
  clockEventId: string;
  staffMemberId: string;
  workedOn: string;
  kind: ClockKind;
  time: string;
}

export const CLOCK_KEY = ['clock'];
const api = (path: string): string => `/api/v1${path}`;

export const useMyClock = (yearId: string | null) =>
  useQuery({
    queryKey: [...CLOCK_KEY, 'me', yearId],
    enabled: yearId !== null,
    queryFn: () => authedRequest<MyClock>(api(`/clock/me?yearId=${yearId ?? ''}`)),
  });

export const useClockQr = () =>
  useQuery({
    queryKey: [...CLOCK_KEY, 'qr'],
    // The code changes every minute: asked again every thirty seconds, never kept in a cache.
    refetchInterval: 30 * 1000,
    gcTime: 0,
    queryFn: () =>
      authedRequest<{ validOn: string; token: string; url: string; refreshInSeconds: number }>(
        api('/clock/qr'),
      ),
  });

export const useClockStaff = () =>
  useQuery({
    queryKey: [...CLOCK_KEY, 'staff'],
    queryFn: () => authedRequest<{ items: ClockPerson[] }>(api('/clock/staff')),
  });

export const scanClock = (token: string): Promise<ClockResult> =>
  authedRequest(api('/clock/scan'), { method: 'POST', body: { token } });

export const enterClock = (body: {
  staffMemberId: string;
  workedOn: string;
  kind: ClockKind;
  time: string;
  reason: string;
}): Promise<ClockResult> => authedRequest(api('/clock'), { method: 'POST', body });

export const justifyAbsence = (body: {
  yearId: string;
  staffMemberId: string;
  absentOn: string;
  kind: JustificationKind;
  note: string;
}) => authedRequest(api('/clock/justifications'), { method: 'POST', body });

/** One page of the history; the filters and the name searched travel in the body. */
export function fetchHistory<T>(
  view: HistoryView,
  filters: HistoryFilters,
  query: ListQuery,
): Promise<ClockHistory<T>> {
  return authedRequest(api('/clock/history/query'), {
    method: 'POST',
    body: {
      ...filters,
      view,
      search: query.search || undefined,
      page: query.page,
      pageSize: query.pageSize,
      export: query.exportFormat,
    },
  });
}

/** Hours and minutes of a duration in minutes: 475 gives 7 h 55. */
export const hoursOf = (minutes: number): string =>
  `${String(Math.floor(minutes / 60))} h ${String(minutes % 60).padStart(2, '0')}`;
