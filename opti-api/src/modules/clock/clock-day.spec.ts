import { describe, expect, it } from 'vitest';

import { RECOMMENDED_RULES } from '../hr/hr-rules.js';
import {
  datesBetween,
  type DayFacts,
  evaluateDay,
  fineCents,
  monthFines,
  weekdayOf,
  workingDaysOfMonth,
} from './clock-day.js';

const rules = { ...RECOMMENDED_RULES, missedExitCreditPercent: 50 };
const hours = { startMinute: 8 * 60, endMinute: 16 * 60 };
const day = (more: Partial<DayFacts> = {}): DayFacts => ({
  date: '2026-11-02',
  expected: hours,
  arrivalMinute: null,
  departureMinute: null,
  justification: null,
  isClosedDay: false,
  isOver: true,
  ...more,
});

describe('evaluateDay (US-34, US-36)', () => {
  it('reads an absence, an excused one, a closed school and a day not worked', () => {
    expect(evaluateDay(day(), rules)).toMatchObject({
      situation: 'ABSENT',
      isDeductibleAbsence: true,
    });
    expect(evaluateDay(day({ justification: 'SICK' }), rules)).toMatchObject({
      situation: 'EXCUSED',
      isDeductibleAbsence: false,
    });
    expect(
      evaluateDay(day({ justification: 'SICK' }), { ...rules, isSickLeavePaid: false }),
    ).toMatchObject({ isDeductibleAbsence: true });
    expect(evaluateDay(day({ justification: 'OTHER' }), rules).isDeductibleAbsence).toBe(true);
    expect(evaluateDay(day({ isClosedDay: true }), rules).situation).toBe('CLOSED');
    expect(evaluateDay(day({ expected: null }), rules).situation).toBe('NOT_EXPECTED');
    expect(evaluateDay(day({ isOver: false }), rules).situation).toBe('PENDING');
  });

  it('keeps a late within the tolerance on time, and marks a major late', () => {
    expect(evaluateDay(day({ arrivalMinute: 490, departureMinute: 960 }), rules)).toMatchObject({
      situation: 'PRESENT',
      lateMinutes: 10,
      isLate: false,
      creditedMinutes: 470,
    });
    expect(evaluateDay(day({ arrivalMinute: 491, departureMinute: 960 }), rules)).toMatchObject({
      situation: 'LATE',
      isLate: true,
      isMajorLate: false,
    });
    expect(evaluateDay(day({ arrivalMinute: 511, departureMinute: 960 }), rules).isMajorLate).toBe(
      true,
    );
  });

  it('credits a missed clock-out by the rules once the day is over', () => {
    const missed = day({ arrivalMinute: 480 });
    expect(evaluateDay(missed, rules)).toMatchObject({ isMissedExit: true, creditedMinutes: 240 });
    expect(
      evaluateDay(missed, { ...rules, missedExitCredit: 'SCHEDULE_END' }).creditedMinutes,
    ).toBe(480);
    expect(evaluateDay(missed, { ...rules, missedExitCredit: 'NONE' }).creditedMinutes).toBe(0);
    expect(evaluateDay({ ...missed, isOver: false }, rules)).toMatchObject({
      situation: 'PRESENT',
      isMissedExit: false,
    });
  });

  it('marks an early departure beyond the tolerance', () => {
    expect(evaluateDay(day({ arrivalMinute: 480, departureMinute: 900 }), rules)).toMatchObject({
      isEarlyDeparture: true,
      earlyMinutes: 60,
    });
    expect(
      evaluateDay(day({ arrivalMinute: 480, departureMinute: 955 }), rules).isEarlyDeparture,
    ).toBe(false);
  });

  it('credits a day worked outside the schedule without any anomaly', () => {
    expect(
      evaluateDay(day({ expected: null, arrivalMinute: 600, departureMinute: 720 }), rules),
    ).toMatchObject({ situation: 'PRESENT', creditedMinutes: 120, isLate: false });
  });
});

describe('monthFines (US-34)', () => {
  const late = (date: string, arrival = 500) =>
    evaluateDay(day({ date, arrivalMinute: arrival, departureMinute: 960 }), rules);

  it('fines the lates, then the surcharged ones, and a major late at once', () => {
    const charges = monthFines(
      [late('2026-11-02'), late('2026-11-03'), late('2026-11-04'), late('2026-11-05')],
      rules,
    );
    expect(charges.map((charge) => charge.value)).toEqual(['5.00', '5.00', '5.00', '10.00']);
    expect(monthFines([late('2026-11-02', 540)], rules)[0]?.value).toBe('10.00');
  });

  it('counts an early departure as a late only when the rules say so', () => {
    const early = evaluateDay(day({ arrivalMinute: 480, departureMinute: 900 }), rules);
    expect(monthFines([early], rules).map((charge) => charge.cause)).toEqual(['EARLY_DEPARTURE']);
    expect(monthFines([early], { ...rules, isEarlyDepartureLate: false })).toEqual([]);
  });

  it('leaves the first absence and the free missed clock-outs without fine', () => {
    const absent = (date: string) => evaluateDay(day({ date }), rules);
    expect(
      monthFines([absent('2026-11-02'), absent('2026-11-03'), absent('2026-11-04')], rules).map(
        (charge) => charge.value,
      ),
    ).toEqual(['25.00', '50.00']);
    const missed = (date: string) => evaluateDay(day({ date, arrivalMinute: 480 }), rules);
    const dates = ['02', '03', '04', '05', '06'].map((d) => missed(`2026-11-${d}`));
    // Two free, the third and fourth fined, the fifth surcharged.
    expect(monthFines(dates, rules).map((charge) => [charge.rank, charge.value])).toEqual([
      [3, '10.00'],
      [4, '10.00'],
      [5, '20.00'],
    ]);
  });
});

describe('fine amounts and calendar', () => {
  it('turns a fine into cents, fixed or in percent of the daily salary', () => {
    expect(fineCents('5000', 'FIXED', { baseSalary: null, workingDays: 21 })).toBe(500000n);
    // 2 100 000 / 21 days = 100 000 a day; 10 % = 10 000.
    expect(fineCents('10.00', 'DAILY_PERCENT', { baseSalary: '2100000', workingDays: 21 })).toBe(
      1000000n,
    );
    expect(fineCents('10', 'DAILY_PERCENT', { baseSalary: null, workingDays: 21 })).toBeNull();
    // Rounded half up at the end: 1 000 / 3 days x 5 % = 16.666...
    expect(fineCents('5', 'DAILY_PERCENT', { baseSalary: '1000', workingDays: 3 })).toBe(1667n);
  });

  it('counts the working days of a month and walks the dates', () => {
    expect(workingDaysOfMonth('2026-11', [1, 2, 3, 4, 5])).toBe(21);
    expect(workingDaysOfMonth('2026-11', [1, 2, 3, 4, 5, 6])).toBe(25);
    expect(weekdayOf('2026-11-30')).toBe(1);
    expect(weekdayOf('2026-11-29')).toBe(7);
    expect(datesBetween('2026-11-29', '2026-12-01')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ]);
  });
});
