import { describe, expect, it } from 'vitest';

import { assertClockToken, clockStep, clockToken, QR_STEP_SECONDS } from './clock-token.js';

const SCHOOL = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const NOW = Date.parse('2026-11-30T08:00:30Z');
const minutes = (count: number): number => count * QR_STEP_SECONDS * 1000;
const code = (error: unknown): unknown => (error as { code?: string }).code;

function codeOf(run: () => void): unknown {
  try {
    run();
    return null;
  } catch (error) {
    return code(error);
  }
}

describe('QR token of the entrance (US-36)', () => {
  it('opens the clocking of its school for three minutes', () => {
    const token = clockToken(SCHOOL, clockStep(NOW));
    expect(codeOf(() => assertClockToken(SCHOOL, token, NOW))).toBeNull();
    expect(codeOf(() => assertClockToken(SCHOOL, token, NOW + minutes(2)))).toBeNull();
    expect(codeOf(() => assertClockToken(SCHOOL, token, NOW + minutes(3)))).toBe(
      'CLOCK_QR_EXPIRED',
    );
    expect(codeOf(() => assertClockToken(SCHOOL, token, NOW - minutes(1)))).toBe(
      'CLOCK_QR_EXPIRED',
    );
  });

  it('changes every minute and refuses another school or a forged token', () => {
    const step = clockStep(NOW);
    expect(clockToken(SCHOOL, step)).not.toBe(clockToken(SCHOOL, step + 1));
    expect(codeOf(() => assertClockToken(OTHER, clockToken(SCHOOL, step), NOW))).toBe(
      'CLOCK_QR_INVALID',
    );
    const forged = `${String(step)}.${clockToken(SCHOOL, step - 1).split('.')[1] ?? ''}`;
    expect(codeOf(() => assertClockToken(SCHOOL, forged, NOW))).toBe('CLOCK_QR_INVALID');
    expect(codeOf(() => assertClockToken(SCHOOL, 'nonsense', NOW))).toBe('CLOCK_QR_INVALID');
  });
});
