import { describe, expect, it } from 'vitest';

import { daycareAmount, owedPeriods } from './service-periods.js';

const YEAR_END = '2027-07-15';

describe('owed periods of a subscription (US-39, US-42)', () => {
  it('owes every month started, the first one in full', () => {
    expect(
      owedPeriods('MONTH', { startsOn: '2026-10-15', endsOn: null }, '2026-12-01', YEAR_END),
    ).toEqual([
      { startsOn: '2026-10-15', endsOn: '2026-10-31' },
      { startsOn: '2026-11-01', endsOn: '2026-11-30' },
      { startsOn: '2026-12-01', endsOn: '2026-12-31' },
    ]);
  });

  it('owes nothing before the start, and stops at the end of the subscription or of the year', () => {
    expect(
      owedPeriods('MONTH', { startsOn: '2026-12-01', endsOn: null }, '2026-11-30', YEAR_END),
    ).toEqual([]);
    expect(
      owedPeriods(
        'MONTH',
        { startsOn: '2026-10-01', endsOn: '2026-11-10' },
        '2027-03-01',
        YEAR_END,
      ),
    ).toEqual([
      { startsOn: '2026-10-01', endsOn: '2026-10-31' },
      { startsOn: '2026-11-01', endsOn: '2026-11-10' },
    ]);
    expect(
      owedPeriods('MONTH', { startsOn: '2027-07-01', endsOn: null }, '2027-09-01', YEAR_END),
    ).toEqual([{ startsOn: '2027-07-01', endsOn: '2027-07-15' }]);
  });

  it('cuts weeks on Sunday, quarters every three months, and the year in one piece', () => {
    // 2026-11-04 is a Wednesday.
    expect(
      owedPeriods('WEEK', { startsOn: '2026-11-04', endsOn: null }, '2026-11-09', YEAR_END),
    ).toEqual([
      { startsOn: '2026-11-04', endsOn: '2026-11-08' },
      { startsOn: '2026-11-09', endsOn: '2026-11-15' },
    ]);
    expect(
      owedPeriods('QUARTER', { startsOn: '2026-10-15', endsOn: null }, '2027-02-01', YEAR_END),
    ).toEqual([
      { startsOn: '2026-10-15', endsOn: '2026-12-31' },
      { startsOn: '2027-01-01', endsOn: '2027-03-31' },
    ]);
    expect(
      owedPeriods('YEAR', { startsOn: '2026-10-01', endsOn: null }, '2026-10-01', YEAR_END),
    ).toEqual([{ startsOn: '2026-10-01', endsOn: YEAR_END }]);
    expect(
      owedPeriods('DAY', { startsOn: '2026-10-01', endsOn: null }, '2026-12-01', YEAR_END),
    ).toEqual([]);
  });
});

describe('daycare bracket (US-38)', () => {
  const brackets = [
    { pickedUpBefore: '18:00', amount: '3000.00' },
    { pickedUpBefore: '17:00', amount: '2000.00' },
  ];

  it('takes the first bracket the child was picked up before, the last one after them all', () => {
    expect(daycareAmount(brackets, '16:30')).toBe('2000.00');
    expect(daycareAmount(brackets, '17:00')).toBe('3000.00');
    expect(daycareAmount(brackets, '19:10')).toBe('3000.00');
    expect(daycareAmount([], '16:30')).toBeNull();
  });
});
