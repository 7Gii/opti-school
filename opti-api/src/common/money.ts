/**
 * Amounts travel as decimal strings and are compared as whole cents in BigInt: never a
 * JavaScript float (rules.md section 16).
 */
export function toCents(amount: string): bigint {
  const [units = '0', decimals = ''] = amount.split('.');
  return BigInt(units) * 100n + BigInt(decimals.padEnd(2, '0').slice(0, 2) || '0');
}

export function fromCents(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const absolute = cents < 0n ? -cents : cents;
  return `${sign}${String(absolute / 100n)}.${String(absolute % 100n).padStart(2, '0')}`;
}
