import { AppError } from '../../common/errors/app-error.js';

export const HR_MODES = ['OBSERVATION', 'ENFORCEMENT'] as const;
export type HrMode = (typeof HR_MODES)[number];
export const FINE_KINDS = ['FIXED', 'DAILY_PERCENT'] as const;
export type FineKind = (typeof FINE_KINDS)[number];
export const MISSED_EXIT_CREDITS = ['SCHEDULE_END', 'PARTIAL', 'NONE'] as const;
export type MissedExitCredit = (typeof MISSED_EXIT_CREDITS)[number];

/**
 * HR rules of a school year (US-34). Fines are decimal strings: an amount in the currency of
 * the school when fineKind is FIXED, a percentage of the daily salary when DAILY_PERCENT.
 */
export interface HrRules {
  mode: HrMode;
  /** Hours of the school (HH:MM), followed by an employee without a schedule of its own. */
  workStartsAt: string;
  workEndsAt: string;
  /** ISO weekdays worked (1 = Monday); they also give the working days of a month. */
  workingWeekdays: number[];
  fineKind: FineKind;
  /** What a day without clock-out is worth: up to the end of the schedule, a part, nothing. */
  missedExitCredit: MissedExitCredit;
  missedExitCreditPercent: number | null;
  missedExitFine: string;
  /** Missed clock-outs of a month that are not fined. */
  missedExitFreePerMonth: number;
  /** Rank in the month from which a missed clock-out takes the surcharged fine. */
  missedExitSurchargeFrom: number;
  missedExitSurchargedFine: string;
  absenceJustificationHours: number;
  isSickLeavePaid: boolean;
  secondAbsenceFine: string;
  /** Fine of the third unjustified absence of a month and of every one after it. */
  furtherAbsenceFine: string;
  lateToleranceMinutes: number;
  lateMajorMinutes: number;
  lateFine: string;
  /** Lates of a month fined at the normal rate before the surcharged fine applies. */
  lateCountBeforeSurcharge: number;
  lateSurchargedFine: string;
  isEarlyDepartureLate: boolean;
}

export type HrRuleField = keyof HrRules;

/**
 * Recommended values (button of US-34). They are a proposal, never a constant of the
 * computation: the school publishes its own rules per year. The observation mode retains
 * nothing until the school chooses the enforcement mode. Fines are a part of the daily salary,
 * so the proposal suits every currency.
 */
export const RECOMMENDED_RULES: HrRules = {
  mode: 'OBSERVATION',
  workStartsAt: '08:00',
  workEndsAt: '16:00',
  workingWeekdays: [1, 2, 3, 4, 5],
  fineKind: 'DAILY_PERCENT',
  missedExitCredit: 'PARTIAL',
  missedExitCreditPercent: 50,
  missedExitFine: '10.00',
  missedExitFreePerMonth: 2,
  missedExitSurchargeFrom: 5,
  missedExitSurchargedFine: '20.00',
  absenceJustificationHours: 48,
  isSickLeavePaid: true,
  secondAbsenceFine: '25.00',
  furtherAbsenceFine: '50.00',
  lateToleranceMinutes: 10,
  lateMajorMinutes: 30,
  lateFine: '5.00',
  lateCountBeforeSurcharge: 3,
  lateSurchargedFine: '10.00',
  isEarlyDepartureLate: true,
};

/** Field of the API and its column, in the order of the screen. */
export const RULE_COLUMNS: readonly (readonly [HrRuleField, string])[] = [
  ['mode', 'mode'],
  ['workStartsAt', 'work_starts_at'],
  ['workEndsAt', 'work_ends_at'],
  ['workingWeekdays', 'working_weekdays'],
  ['fineKind', 'fine_kind'],
  ['missedExitCredit', 'missed_exit_credit'],
  ['missedExitCreditPercent', 'missed_exit_credit_percent'],
  ['missedExitFine', 'missed_exit_fine'],
  ['missedExitFreePerMonth', 'missed_exit_free_per_month'],
  ['missedExitSurchargeFrom', 'missed_exit_surcharge_from'],
  ['missedExitSurchargedFine', 'missed_exit_surcharged_fine'],
  ['absenceJustificationHours', 'absence_justification_hours'],
  ['isSickLeavePaid', 'is_sick_leave_paid'],
  ['secondAbsenceFine', 'second_absence_fine'],
  ['furtherAbsenceFine', 'further_absence_fine'],
  ['lateToleranceMinutes', 'late_tolerance_minutes'],
  ['lateMajorMinutes', 'late_major_minutes'],
  ['lateFine', 'late_fine'],
  ['lateCountBeforeSurcharge', 'late_count_before_surcharge'],
  ['lateSurchargedFine', 'late_surcharged_fine'],
  ['isEarlyDepartureLate', 'is_early_departure_late'],
];

const FINE_FIELDS: readonly HrRuleField[] = [
  'missedExitFine',
  'missedExitSurchargedFine',
  'secondAbsenceFine',
  'furtherAbsenceFine',
  'lateFine',
  'lateSurchargedFine',
];

/** Fine written with two decimals, so that two versions compare as text. */
export const normalizeAmount = (value: string): string => {
  const [units = '0', decimals = ''] = value.trim().split('.');
  return `${String(BigInt(units))}.${decimals.padEnd(2, '0').slice(0, 2)}`;
};

/** Same rules with every value in its canonical form (sorted weekdays, two decimals). */
export function normalizeRules(rules: HrRules): HrRules {
  const normalized: HrRules = {
    ...rules,
    workingWeekdays: [...new Set(rules.workingWeekdays)].toSorted((a, b) => a - b),
    missedExitCreditPercent:
      rules.missedExitCredit === 'PARTIAL' ? rules.missedExitCreditPercent : null,
  };
  for (const field of FINE_FIELDS)
    (normalized as unknown as Record<string, string>)[field] = normalizeAmount(
      normalized[field] as string,
    );
  return normalized;
}

const invalid = (field: HrRuleField, rule: string): AppError =>
  new AppError('HR_RULES_INVALID', 400, `Invalid HR rule ${field}`, { field, rule });

/** Checks the rules together, beyond the shape checked at the border (zod). */
export function assertRulesCoherent(rules: HrRules): void {
  if (rules.workEndsAt <= rules.workStartsAt) throw invalid('workEndsAt', 'AFTER_START');
  if (rules.lateMajorMinutes <= rules.lateToleranceMinutes)
    throw invalid('lateMajorMinutes', 'ABOVE_TOLERANCE');
  if (rules.missedExitCredit === 'PARTIAL' && rules.missedExitCreditPercent === null)
    throw invalid('missedExitCreditPercent', 'REQUIRED');
  if (rules.fineKind === 'DAILY_PERCENT')
    for (const field of FINE_FIELDS)
      if (Number(rules[field]) > 100) throw invalid(field, 'PERCENT_MAX');
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export interface RuleChange {
  field: HrRuleField;
  before: unknown;
  after: unknown;
}

/** Fields that differ between two versions, in the order of the screen. */
export function diffRules(before: HrRules, after: HrRules): RuleChange[] {
  return RULE_COLUMNS.filter(([field]) => !same(before[field], after[field])).map(([field]) => ({
    field,
    before: before[field],
    after: after[field],
  }));
}

/** Minutes since midnight of a time written HH:MM. */
export const minutesOf = (time: string): number => {
  const [hours = '0', minutes = '0'] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
};
