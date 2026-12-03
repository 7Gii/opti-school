import { describe, expect, it } from 'vitest';

import {
  annualAverage,
  decisionOf,
  finalDecision,
  generalAverage,
  type GradeEntry,
  isOnHonorRoll,
  mentionOf,
  ranks,
  subjectAverage,
} from './averages.js';

const RULES = {
  scaleMax: 20,
  homeworkWeight: 40,
  examWeight: 60,
  passThreshold: 10,
  conditionalThreshold: 9,
};
const grade = (kind: GradeEntry['kind'], value: number | null, more = {}): GradeEntry => ({
  kind,
  scaleMax: 20,
  weight: 1,
  status: 'GRADED',
  value,
  ...more,
});

describe('averages', () => {
  it('mixes homework and exams by the shares of the section', () => {
    const entries = [grade('HOMEWORK', 12), grade('HOMEWORK', 16), grade('COMPOSITION', 10)];
    // Homework 14 at 40 %, composition 10 at 60 %.
    expect(subjectAverage(entries, RULES)).toBe(11.6);
  });

  it('brings a grade to the scale of the section and weighs the assessments', () => {
    const entries = [grade('HOMEWORK', 5, { scaleMax: 10 }), grade('HOMEWORK', 20, { weight: 3 })];
    expect(subjectAverage(entries, RULES)).toBe(17.5);
  });

  it('counts an unexcused absence as zero and leaves out an excused one and an exemption', () => {
    expect(
      subjectAverage(
        [
          grade('HOMEWORK', 14),
          grade('HOMEWORK', null, { status: 'ABSENT' }),
          grade('HOMEWORK', null, { status: 'ABSENT_EXCUSED' }),
          grade('HOMEWORK', null, { status: 'EXEMPT' }),
        ],
        RULES,
      ),
    ).toBe(7);
    expect(subjectAverage([grade('EXAM', null, { status: 'EXEMPT' })], RULES)).toBeNull();
  });

  it('lets one group stand alone when the other has no grade', () => {
    expect(subjectAverage([grade('COMPOSITION', 13)], RULES)).toBe(13);
    expect(subjectAverage([grade('HOMEWORK', 8.555)], RULES)).toBe(8.56);
  });

  it('weighs the subjects by coefficient and skips those without an average', () => {
    expect(
      generalAverage([
        { average: 12, coefficient: 3 },
        { average: 8, coefficient: 1 },
        { average: null, coefficient: 5 },
      ]),
    ).toBe(11);
    expect(generalAverage([{ average: null, coefficient: 1 }])).toBeNull();
  });

  it('ranks with ties sharing a rank', () => {
    expect(ranks([12, 15, 12, null, 9])).toEqual([2, 1, 2, null, 4]);
  });

  it('gives the mention by share of the scale', () => {
    expect(mentionOf(8, 10)).toBe('VERY_GOOD');
    expect(mentionOf(14, 20)).toBe('GOOD');
    expect(mentionOf(12, 20)).toBe('FAIRLY_GOOD');
    expect(mentionOf(5, 10)).toBe('PASSABLE');
    expect(mentionOf(9.99, 20)).toBe('INSUFFICIENT');
    expect(isOnHonorRoll(14, 20)).toBe(false);
    expect(isOnHonorRoll(14.01, 20)).toBe(true);
  });

  it('weighs the periods in the annual average and decides the year', () => {
    // Middle school: (T1 + T2 + 2 x T3) / 4.
    const annual = annualAverage([
      { average: 8, weight: 1 },
      { average: 9, weight: 1 },
      { average: 11, weight: 2 },
    ]);
    expect(annual).toBe(9.75);
    expect(decisionOf(annual, RULES)).toBe('CONDITIONAL_PASS');
    expect(decisionOf(10, RULES)).toBe('PASS');
    expect(decisionOf(8.99, RULES)).toBe('REPEAT');
    expect(decisionOf(null, RULES)).toBeNull();
  });

  it('lets the exam prevail over the average, and the council over both', () => {
    expect(finalDecision('REPEAT', 'PASSED', null)).toBe('PASS');
    expect(finalDecision('PASS', 'FAILED', null)).toBe('REPEAT');
    expect(finalDecision('PASS', 'FAILED', 'CONDITIONAL_PASS')).toBe('CONDITIONAL_PASS');
    expect(finalDecision('PASS', null, null)).toBe('PASS');
  });
});
