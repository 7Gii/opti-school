import { describe, expect, it } from 'vitest';

import {
  checkLetter,
  formatRegistrationNumber,
  normalizeRegistrationNumber,
  REGISTRATION_NUMBER,
  yearCode,
} from './registration-number.js';

describe('registration number', () => {
  it('formats the year, the rank on four digits and a check letter', () => {
    const number = formatRegistrationNumber('26', 123);
    expect(number).toMatch(/^260123[A-Z]$/);
    expect(REGISTRATION_NUMBER.test(number)).toBe(true);
    expect(formatRegistrationNumber('26', 12345)).toMatch(/^2612345[A-Z]$/);
  });

  it('changes the letter when a digit is mistyped or two neighbours are swapped', () => {
    expect(checkLetter('260123')).not.toBe(checkLetter('260124'));
    expect(checkLetter('260123')).not.toBe(checkLetter('260132'));
  });

  it('reads the year of the start date and normalizes what is typed', () => {
    expect(yearCode('2026-09-15')).toBe('26');
    expect(normalizeRegistrationNumber('  ab-12 ')).toBe('AB-12');
    expect(REGISTRATION_NUMBER.test('AB')).toBe(false);
    expect(REGISTRATION_NUMBER.test('AB_12')).toBe(false);
  });
});
