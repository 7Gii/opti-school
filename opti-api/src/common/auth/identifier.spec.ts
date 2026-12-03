import { describe, expect, it } from 'vitest';

import { identifierHash, normalizeIdentifier } from './identifier.js';

describe('normalizeIdentifier', () => {
  it('lowers an e-mail', () => {
    expect(normalizeIdentifier(' Ada@Example.ORG ')).toEqual({
      kind: 'EMAIL',
      value: 'ada@example.org',
    });
  });

  it('reads a phone with or without its prefix as the same number', () => {
    const expected = { kind: 'PHONE' as const, value: '+224620000001' };
    expect(normalizeIdentifier('+224 620 00 00 01')).toEqual(expected);
    expect(normalizeIdentifier('00224620000001')).toEqual(expected);
    expect(normalizeIdentifier('620-00-00-01')).toEqual(expected);
    expect(identifierHash(expected)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses what is neither', () => {
    expect(normalizeIdentifier('ada@')).toBeNull();
    expect(normalizeIdentifier('12')).toBeNull();
    expect(normalizeIdentifier('not a phone')).toBeNull();
  });
});
