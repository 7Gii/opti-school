export interface Country {
  code: string;
  timezone: string;
  currencyCode: string;
  callingCode: string;
}

// What a school inherits from its country: time zone, currency, and the calling code given to a
// phone number typed without its international prefix. There is no default country: each school
// names its own (decision of 04/12/2026). Its name is translated by the web app
// (Intl.DisplayNames). Every country of the catalogue is open to the public registration.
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

/** Every country a school may be opened in, by Atlas or by the public registration. */
export const knownCountries = (): Country[] => COUNTRIES;
