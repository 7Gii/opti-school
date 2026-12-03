import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { countryName, currencyName } from '../lib/format';
import { CountryFlag } from './CountryFlag';
import { RequiredMark } from './RequiredMark';

export interface CountryChoice {
  /** ISO 3166-1 alpha-2 code. */
  code: string;
  /** ISO 4217 code of the currency a school of this country keeps its accounts in. */
  currencyCode: string;
}

interface CountryPickerProps {
  label: string;
  countries: CountryChoice[];
  value: string;
  onChange: (code: string) => void;
  /** Shows the star of a required field after the label. */
  required?: boolean;
}

/**
 * Countries as pills with their flag, narrowed by a search on their translated name. The
 * currency is not a choice: it comes with the country, and is shown under the list.
 */
export function CountryPicker({
  label,
  countries,
  value,
  onChange,
  required = false,
}: CountryPickerProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [search, setSearch] = useState('');
  const needle = search.trim().toLocaleLowerCase(i18n.language);
  const options = countries
    .map((country) => ({ ...country, name: countryName(country.code, i18n.language) }))
    .filter(
      (item) =>
        item.code === value ||
        item.name.toLocaleLowerCase(i18n.language).includes(needle) ||
        item.code.toLowerCase() === needle,
    )
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  const chosen = countries.find((country) => country.code === value);

  return (
    <div className="flex flex-col gap-1.5">
      <span id={id} className="text-sm font-medium">
        {label}
        {required ? <RequiredMark /> : null}
      </span>
      {countries.length > 5 ? (
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t('common.searchCountry')}
          placeholder={t('common.searchCountry')}
          className="rounded-xl border-[1.5px] border-input-border bg-surface px-3.5 py-2 text-sm text-fg placeholder:text-fg-muted"
        />
      ) : null}
      <div
        role="radiogroup"
        aria-labelledby={id}
        aria-required={required || undefined}
        className="flex flex-wrap gap-2"
      >
        {options.map((item) => (
          <button
            key={item.code}
            type="button"
            role="radio"
            aria-checked={item.code === value}
            onClick={() => onChange(item.code)}
            className={`flex items-center gap-2 rounded-full border-[1.5px] px-3 py-1.5 text-sm ${item.code === value ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface text-fg hover:bg-surface-2'}`}
          >
            <CountryFlag code={item.code} />
            {item.name}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="min-h-5 text-sm text-fg-muted">
        {chosen ? (
          <>
            {t('common.schoolCurrency')}{' '}
            <span className="font-semibold text-fg">{chosen.currencyCode}</span>{' '}
            {currencyName(chosen.currencyCode, i18n.language)}
          </>
        ) : null}
      </p>
    </div>
  );
}
