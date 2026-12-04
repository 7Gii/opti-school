import { describe, expect, it } from 'vitest';

import { identifierHash, normalizeIdentifier } from './identifier.js';

describe('normalizeIdentifier', () => {
  it('lowers an e-mail', () => {
    expect(normalizeIdentifier(' Ada@Example.ORG ', null)).toEqual({
      kind: 'EMAIL',
      value: 'ada@example.org',
    });
  });

  it('reads a phone with its prefix, or without it in the country of the school', () => {
    const expected = { kind: 'PHONE' as const, value: '+224620000001' };
    expect(normalizeIdentifier('+224 620 00 00 01', null)).toEqual(expected);
    expect(normalizeIdentifier('00224620000001', null)).toEqual(expected);
    expect(normalizeIdentifier('620-00-00-01', '224')).toEqual(expected);
    expect(identifierHash(expected)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives a number without prefix the calling code of the school, never a default one', () => {
    expect(normalizeIdentifier('77 123 45 67', '221')).toEqual({
      kind: 'PHONE',
      value: '+221771234567',
    });
    // A number typed with its prefix keeps it, whatever the country of the school.
    expect(normalizeIdentifier('+224 620 00 00 01', '221')?.value).toBe('+224620000001');
    expect(normalizeIdentifier('620 00 00 01', null)).toBeNull();
  });

  it('refuses what is neither', () => {
    expect(normalizeIdentifier('ada@', '224')).toBeNull();
    expect(normalizeIdentifier('12', '224')).toBeNull();
    expect(normalizeIdentifier('not a phone', '224')).toBeNull();
  });
});
