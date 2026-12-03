import { useQuery } from '@tanstack/react-query';

import { authedRequest } from '../auth/session';

export const HR_MODES = ['OBSERVATION', 'ENFORCEMENT'] as const;
export type HrMode = (typeof HR_MODES)[number];
export const FINE_KINDS = ['DAILY_PERCENT', 'FIXED'] as const;
export type FineKind = (typeof FINE_KINDS)[number];
export const MISSED_EXIT_CREDITS = ['SCHEDULE_END', 'PARTIAL', 'NONE'] as const;
export type MissedExitCredit = (typeof MISSED_EXIT_CREDITS)[number];
/** ISO weekdays, Monday first. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** HR rules of a school year (US-34), as the API sends and takes them. */
export interface HrRules {
  mode: HrMode;
  workStartsAt: string;
  workEndsAt: string;
  workingWeekdays: number[];
  fineKind: FineKind;
  missedExitCredit: MissedExitCredit;
  missedExitCreditPercent: number | null;
  missedExitFine: string;
  missedExitFreePerMonth: number;
  missedExitSurchargeFrom: number;
  missedExitSurchargedFine: string;
  absenceJustificationHours: number;
  isSickLeavePaid: boolean;
  secondAbsenceFine: string;
  furtherAbsenceFine: string;
  lateToleranceMinutes: number;
  lateMajorMinutes: number;
  lateFine: string;
  lateCountBeforeSurcharge: number;
  lateSurchargedFine: string;
  isEarlyDepartureLate: boolean;
}

export type HrRuleField = keyof HrRules;

export interface HrRulesView {
  schoolYearId: string;
  rules: HrRules;
  source: 'YEAR' | 'PREVIOUS_YEAR' | 'RECOMMENDED';
  version: number;
  currencyCode: string;
  recommended: HrRules;
}

export interface RuleChange {
  field: HrRuleField;
  before: unknown;
  after: unknown;
}

export interface RulesChangeEntry {
  version: number;
  isReset: boolean;
  changedAt: string;
  changedBy: { userId: string; name: string | null };
  changes: RuleChange[];
}

export interface ScheduleDay {
  weekday: number;
  startsAt: string;
  endsAt: string;
}

export interface EmployeeSchedule {
  staffMemberId: string;
  staffNumber: string;
  fullName: string;
  jobTitle: string;
  followsSchool: boolean;
  days: ScheduleDay[];
}

export const HR_KEY = ['hr'];
const api = (path: string): string => `/api/v1${path}`;

export const useHrRules = (yearId: string | null) =>
  useQuery({
    queryKey: [...HR_KEY, 'rules', yearId],
    enabled: yearId !== null,
    queryFn: () => authedRequest<HrRulesView>(api(`/hr/rules?yearId=${yearId ?? ''}`)),
  });

export const saveRules = (yearId: string, version: number, rules: HrRules): Promise<HrRulesView> =>
  authedRequest(api('/hr/rules'), { method: 'PUT', body: { yearId, version, rules } });

export const resetRules = (yearId: string, version: number): Promise<HrRulesView> =>
  authedRequest(api('/hr/rules/reset'), { method: 'POST', body: { yearId, version } });

export const useRuleChanges = (yearId: string | null) =>
  useQuery({
    queryKey: [...HR_KEY, 'changes', yearId],
    enabled: yearId !== null,
    queryFn: () =>
      authedRequest<{ items: RulesChangeEntry[] }>(api(`/hr/changes?yearId=${yearId ?? ''}`)),
  });

export const useSchedules = () =>
  useQuery({
    queryKey: [...HR_KEY, 'schedules'],
    queryFn: () => authedRequest<{ items: EmployeeSchedule[] }>(api('/hr/schedules')),
  });

export const setSchedule = (
  staffMemberId: string,
  days: ScheduleDay[],
): Promise<EmployeeSchedule> =>
  authedRequest(api(`/staff/${staffMemberId}/schedule`), { method: 'PUT', body: { days } });

const FINE_FIELDS: readonly HrRuleField[] = [
  'missedExitFine',
  'missedExitSurchargedFine',
  'secondAbsenceFine',
  'furtherAbsenceFine',
  'lateFine',
  'lateSurchargedFine',
];

/** Whether a rule field holds a fine, shown as an amount or a percentage. */
export const isFineField = (field: HrRuleField): boolean => FINE_FIELDS.includes(field);
