/** Name of a country in the language of the screen, from its ISO 3166-1 alpha-2 code. */
export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Name of a currency in the language of the screen, from its ISO 4217 code; empty if unknown. */
export function currencyName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'currency' }).of(code);
    return name && name !== code ? name : '';
  } catch {
    return '';
  }
}

export function formatDate(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
}

export function formatAmount(amount: number, currencyCode: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: currencyCode }).format(
    amount,
  );
}

/**
 * Amount with its ISO currency code after it, grouped by thousands: "150 000 GNF". The decimals
 * are those of the currency (none for GNF or XOF).
 */
export function formatMoney(amount: number | string, currencyCode: string, locale: string): string {
  let digits = 2;
  try {
    digits =
      new Intl.NumberFormat(locale, { style: 'currency', currency: currencyCode }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    // An unknown code keeps two decimals.
  }
  const number = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number(amount));
  // A no-break space keeps the amount and its currency on one line.
  return `${number}\u00a0${currencyCode}`;
}
