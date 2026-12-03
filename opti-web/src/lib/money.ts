/**
 * Amount typed by a person, turned into the decimal string the API takes: spaces between the
 * thousands are dropped and a comma is read as the decimal mark. Null when it is not an amount.
 */
export function parseAmount(text: string): string | null {
  const compact = text.replace(/\s/g, '').replace(',', '.');
  return /^\d{1,12}(\.\d{1,2})?$/.test(compact) ? compact : null;
}

/** Amount of the API as a person types it: no useless decimals ("150000.00" gives "150000"). */
export function editableAmount(amount: string | undefined): string {
  if (!amount) return '';
  return amount.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}

/**
 * Sum of decimal amounts as a decimal string, counted in whole cents so that no float rounding
 * creeps in (rules.md section 16). Each amount is a string parseAmount accepted.
 */
export function sumAmounts(amounts: string[]): string {
  const cents = amounts.reduce((total, amount) => {
    const [whole = '0', fraction = ''] = amount.split('.');
    return total + BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  }, 0n);
  const fraction = (cents % 100n).toString().padStart(2, '0');
  return `${(cents / 100n).toString()}.${fraction}`;
}
