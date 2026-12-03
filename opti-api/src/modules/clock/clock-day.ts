import { toCents } from '../../common/money.js';
import { type HrRules } from '../hr/hr-rules.js';

/** What a day was for a person (US-36): the situation of the history filter. */
export type DaySituation =
  | 'PRESENT'
  | 'LATE'
  | 'ABSENT'
  | 'EXCUSED'
  /** Today, not clocked in yet, or clocked in and not out yet. */
  | 'PENDING'
  /** Nobody of the school clocked in that day: the school was closed. */
  | 'CLOSED'
  /** Not a working day of the person, and not clocked in. */
  | 'NOT_EXPECTED';

export interface ExpectedHours {
  startMinute: number;
  endMinute: number;
}

export interface DayFacts {
  date: string;
  /** Hours the person had to work that day, or null when not expected. */
  expected: ExpectedHours | null;
  arrivalMinute: number | null;
  departureMinute: number | null;
  justification: 'SICK' | 'OTHER' | null;
  isClosedDay: boolean;
  /** The day is over in the time zone of the school. */
  isOver: boolean;
}

export interface DayOutcome {
  date: string;
  situation: DaySituation;
  lateMinutes: number;
  isLate: boolean;
  isMajorLate: boolean;
  earlyMinutes: number;
  isEarlyDeparture: boolean;
  isMissedExit: boolean;
  /** Minutes of work credited: clocked, or what the rules give a day without clock-out. */
  creditedMinutes: number;
  /** The day comes off the salary (US-32): unjustified, justified, or sick when not paid. */
  isDeductibleAbsence: boolean;
}

type DayRules = Pick<
  HrRules,
  | 'lateToleranceMinutes'
  | 'lateMajorMinutes'
  | 'missedExitCredit'
  | 'missedExitCreditPercent'
  | 'isSickLeavePaid'
>;

const blank = (date: string, situation: DaySituation): DayOutcome => ({
  date,
  situation,
  lateMinutes: 0,
  isLate: false,
  isMajorLate: false,
  earlyMinutes: 0,
  isEarlyDeparture: false,
  isMissedExit: false,
  creditedMinutes: 0,
  isDeductibleAbsence: false,
});

function missedExitCredit(rules: DayRules, arrival: number, end: number): number {
  const span = Math.max(0, end - arrival);
  if (rules.missedExitCredit === 'SCHEDULE_END') return span;
  if (rules.missedExitCredit === 'PARTIAL')
    return Math.round((span * (rules.missedExitCreditPercent ?? 0)) / 100);
  return 0;
}

/** Situation of one day of one person under the rules of the year (US-34, US-36). */
export function evaluateDay(facts: DayFacts, rules: DayRules): DayOutcome {
  const { date, expected, arrivalMinute: arrival, departureMinute: departure } = facts;
  if (arrival === null) {
    if (!expected) return blank(date, 'NOT_EXPECTED');
    if (!facts.isOver) return blank(date, 'PENDING');
    if (facts.justification)
      return {
        ...blank(date, 'EXCUSED'),
        isDeductibleAbsence: facts.justification === 'OTHER' || !rules.isSickLeavePaid,
      };
    if (facts.isClosedDay) return blank(date, 'CLOSED');
    return { ...blank(date, 'ABSENT'), isDeductibleAbsence: true };
  }
  if (!expected) {
    // A day worked outside the schedule: credited, never an anomaly.
    const worked = departure === null ? 0 : Math.max(0, departure - arrival);
    return { ...blank(date, 'PRESENT'), creditedMinutes: worked };
  }
  const lateMinutes = Math.max(0, arrival - expected.startMinute);
  const isLate = lateMinutes > rules.lateToleranceMinutes;
  const isMajorLate = lateMinutes > rules.lateMajorMinutes;
  if (departure === null) {
    const outcome: DayOutcome = {
      ...blank(date, isLate ? 'LATE' : 'PRESENT'),
      lateMinutes,
      isLate,
      isMajorLate,
    };
    // Still at work today: the clock-out may come.
    if (!facts.isOver) return outcome;
    return {
      ...outcome,
      isMissedExit: true,
      creditedMinutes: missedExitCredit(rules, arrival, expected.endMinute),
    };
  }
  const earlyMinutes = Math.max(0, expected.endMinute - departure);
  return {
    ...blank(date, isLate ? 'LATE' : 'PRESENT'),
    lateMinutes,
    isLate,
    isMajorLate,
    earlyMinutes,
    isEarlyDeparture: earlyMinutes > rules.lateToleranceMinutes,
    creditedMinutes: Math.max(0, departure - arrival),
  };
}

export type FineCause = 'MISSED_EXIT' | 'ABSENCE' | 'LATE' | 'EARLY_DEPARTURE';

export interface FineCharge {
  date: string;
  cause: FineCause;
  /** Rank of the anomaly in its month, which decides free, normal or surcharged. */
  rank: number;
  /** Rule value applied: an amount or a percentage of the daily salary. */
  value: string;
}

type MonthRules = Pick<
  HrRules,
  | 'lateMajorMinutes'
  | 'missedExitFine'
  | 'missedExitFreePerMonth'
  | 'missedExitSurchargeFrom'
  | 'missedExitSurchargedFine'
  | 'secondAbsenceFine'
  | 'furtherAbsenceFine'
  | 'lateFine'
  | 'lateCountBeforeSurcharge'
  | 'lateSurchargedFine'
  | 'isEarlyDepartureLate'
>;

/**
 * Fines of one month of one person (US-34), the days given in order and all in that month:
 * missed clock-outs after the free ones, then surcharged from their rank; the second
 * unjustified absence, then the third and each one after; lates up to the count, then
 * surcharged, a major late surcharged at once, and an early departure counted as a late when
 * the rules say so. The ranks restart every month.
 */
export function monthFines(days: readonly DayOutcome[], rules: MonthRules): FineCharge[] {
  const charges: FineCharge[] = [];
  let missedExits = 0;
  let absences = 0;
  let lates = 0;
  const late = (date: string, cause: FineCause, isMajor: boolean): void => {
    lates += 1;
    const surcharged = isMajor || lates > rules.lateCountBeforeSurcharge;
    charges.push({
      date,
      cause,
      rank: lates,
      value: surcharged ? rules.lateSurchargedFine : rules.lateFine,
    });
  };
  for (const day of days) {
    if (day.situation === 'ABSENT') {
      absences += 1;
      if (absences >= 2)
        charges.push({
          date: day.date,
          cause: 'ABSENCE',
          rank: absences,
          value: absences === 2 ? rules.secondAbsenceFine : rules.furtherAbsenceFine,
        });
    }
    if (day.isLate) late(day.date, 'LATE', day.isMajorLate);
    if (day.isEarlyDeparture && rules.isEarlyDepartureLate)
      late(day.date, 'EARLY_DEPARTURE', day.earlyMinutes > rules.lateMajorMinutes);
    if (day.isMissedExit) {
      missedExits += 1;
      if (missedExits > rules.missedExitFreePerMonth)
        charges.push({
          date: day.date,
          cause: 'MISSED_EXIT',
          rank: missedExits,
          value:
            missedExits >= rules.missedExitSurchargeFrom
              ? rules.missedExitSurchargedFine
              : rules.missedExitFine,
        });
    }
  }
  return charges.filter((charge) => toCents(charge.value) > 0n);
}

/**
 * Amount of a fine in cents. In percent of the daily salary, the day is the salary divided by
 * the working days of the month; rounded half up at the end only. Null when the salary is
 * unknown and the fine depends on it.
 */
export function fineCents(
  value: string,
  fineKind: HrRules['fineKind'],
  salary: { baseSalary: string | null; workingDays: number },
): bigint | null {
  if (fineKind === 'FIXED') return toCents(value);
  if (!salary.baseSalary || salary.workingDays <= 0) return null;
  const divisor = BigInt(salary.workingDays) * 10_000n;
  return (toCents(salary.baseSalary) * toCents(value) + divisor / 2n) / divisor;
}

/** Days of a month (YYYY-MM-DD) whose ISO weekday is worked: the working days of the pay. */
export function workingDaysOfMonth(month: string, weekdays: readonly number[]): number {
  const [year = 0, monthIndex = 1] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  let count = 0;
  for (let day = 1; day <= last; day += 1) {
    const weekday = new Date(Date.UTC(year, monthIndex - 1, day)).getUTCDay() || 7;
    if (weekdays.includes(weekday)) count += 1;
  }
  return count;
}

/** ISO weekday (1 = Monday) of a date written YYYY-MM-DD. */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** Dates from one day to another, both included, written YYYY-MM-DD. */
export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (
    let day = new Date(`${from}T00:00:00Z`);
    day <= new Date(`${to}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1)
  )
    dates.push(day.toISOString().slice(0, 10));
  return dates;
}
