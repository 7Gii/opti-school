import { describe, expect, it } from 'vitest';

import { fromCents, toCents } from './money.js';

describe('amounts as whole cents', () => {
  it('reads decimal strings without any float', () => {
    expect(toCents('1500000')).toBe(150000000n);
    expect(toCents('0.1')).toBe(10n);
    expect(toCents('999999999999.99')).toBe(99999999999999n);
    expect(toCents('0.10') + toCents('0.20')).toBe(toCents('0.30'));
  });

  it('writes them back with two decimals', () => {
    expect(fromCents(150000000n)).toBe('1500000.00');
    expect(fromCents(5n)).toBe('0.05');
    expect(fromCents(-250n)).toBe('-2.50');
  });
});
