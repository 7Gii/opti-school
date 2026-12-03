import { describe, expect, it } from 'vitest';

import {
  assertRulesCoherent,
  diffRules,
  normalizeRules,
  RECOMMENDED_RULES,
  RULE_COLUMNS,
} from './hr-rules.js';

describe('HR rules (US-34)', () => {
  it('maps every field of the rules to a column', () => {
    expect(RULE_COLUMNS.map(([field]) => field).toSorted()).toEqual(
      Object.keys(RECOMMENDED_RULES).toSorted(),
    );
  });

  it('accepts the recommended values, which retain nothing', () => {
    expect(() => assertRulesCoherent(RECOMMENDED_RULES)).not.toThrow();
    expect(RECOMMENDED_RULES.mode).toBe('OBSERVATION');
  });

  it('refuses rules that do not hold together', () => {
    expect(() => assertRulesCoherent({ ...RECOMMENDED_RULES, workEndsAt: '07:00' })).toThrow(
      expect.objectContaining({ code: 'HR_RULES_INVALID' }),
    );
    expect(() =>
      assertRulesCoherent({ ...RECOMMENDED_RULES, lateMajorMinutes: 5, lateToleranceMinutes: 10 }),
    ).toThrow(expect.objectContaining({ code: 'HR_RULES_INVALID' }));
    expect(() => assertRulesCoherent({ ...RECOMMENDED_RULES, lateFine: '150' })).toThrow(
      expect.objectContaining({ code: 'HR_RULES_INVALID' }),
    );
    expect(() =>
      assertRulesCoherent({ ...RECOMMENDED_RULES, fineKind: 'FIXED', lateFine: '15000' }),
    ).not.toThrow();
  });

  it('normalizes before comparing, and lists only what changed', () => {
    const next = normalizeRules({
      ...RECOMMENDED_RULES,
      workingWeekdays: [5, 1, 3, 2, 4, 1],
      lateFine: '7.5',
      missedExitCredit: 'NONE',
    });
    expect(next.workingWeekdays).toEqual([1, 2, 3, 4, 5]);
    expect(next.missedExitCreditPercent).toBeNull();
    expect(diffRules(normalizeRules(RECOMMENDED_RULES), next)).toEqual([
      { field: 'missedExitCredit', before: 'PARTIAL', after: 'NONE' },
      { field: 'missedExitCreditPercent', before: 50, after: null },
      { field: 'lateFine', before: '5.00', after: '7.50' },
    ]);
  });
});
