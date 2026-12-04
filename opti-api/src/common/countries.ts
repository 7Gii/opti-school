import { env } from '../../config/env.js';

export interface Country {
  code: string;
  timezone: string;
  currencyCode: string;
  callingCode: string;
}

// What a school inherits from its country. A country joins the list before it can be opened
// with OPEN_COUNTRIES; its name is translated by the web app (Intl.DisplayNames).
const COUNTRIES: Country[] = [
  { code: 'GN', timezone: 'Africa/Conakry', currencyCode: 'GNF', callingCode: '224' },
  { code: 'BJ', timezone: 'Africa/Porto-Novo', currencyCode: 'XOF', callingCode: '229' },
  { code: 'BF', timezone: 'Africa/Ouagadougou', currencyCode: 'XOF', callingCode: '226' },
  { code: 'CI', timezone: 'Africa/Abidjan', currencyCode: 'XOF', callingCode: '225' },
  { code: 'ML', timezone: 'Africa/Bamako', currencyCode: 'XOF', callingCode: '223' },
  { code: 'NE', timezone: 'Africa/Niamey', currencyCode: 'XOF', callingCode: '227' },
  { code: 'SN', timezone: 'Africa/Dakar', currencyCode: 'XOF', callingCode: '221' },
  { code: 'TG', timezone: 'Africa/Lome', currencyCode: 'XOF', callingCode: '228' },
];

export const findCountry = (code: string): Country | undefined =>
  COUNTRIES.find((country) => country.code === code);

/** Countries open to the public registration (OPEN_COUNTRIES). */
export function openCountries(): Country[] {
  const open = new Set(env().OPEN_COUNTRIES.split(','));
  return COUNTRIES.filter((country) => open.has(country.code));
}

/** Every country Atlas may open a school in. */
export const knownCountries = (): Country[] => COUNTRIES;
