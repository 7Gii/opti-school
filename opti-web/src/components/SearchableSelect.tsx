import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChevronDownIcon, OkIcon } from '../icons';
import { RequiredMark } from './RequiredMark';

export interface SelectOption {
  value: string;
  label: string;
  /** Second line of the option, such as the section of a level. */
  hint?: string;
}

interface SearchableSelectProps {
  label: string;
  options: SelectOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
  /** Adds a first choice that clears the value (a filter). */
  clearLabel?: string;
  error?: string;
  /** Hides the label from the eye, for a filter whose placeholder says enough. */
  hideLabel?: boolean;
  /** Shows the star of a required field after the label. */
  required?: boolean;
  /** Said when the list itself is empty, instead of "no result", such as what to do first. */
  emptyLabel?: string;
  className?: string;
}

const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * A choice in a list one can search (ui-ux.md rule 3): a click, a letter or an arrow opens the
 * list; type to narrow, arrows to move, Enter to choose, Escape to close. The accents are
 * ignored by the search.
 */
export function SearchableSelect({
  label,
  options,
  value,
  onChange,
  placeholder,
  clearLabel,
  error,
  hideLabel = false,
  required = false,
  emptyLabel,
  className = '',
}: SearchableSelectProps) {
  const { t } = useTranslation();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState(0);
  const selected = options.find((option) => option.value === value) ?? null;
  const needle = fold(search.trim());
  const choices: (SelectOption | null)[] = [
    ...(clearLabel ? [null] : []),
    ...options.filter(
      (option) => fold(option.label).includes(needle) || fold(option.hint ?? '').includes(needle),
    ),
  ];
  const active = Math.min(cursor, Math.max(choices.length - 1, 0));

  const close = (): void => {
    setIsOpen(false);
    setSearch('');
  };
  const choose = (option: SelectOption | null): void => {
    onChange(option?.value ?? null);
    close();
  };
  const optionId = (index: number): string => `${id}-option-${index}`;

  return (
    <div className={`relative flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-sm font-medium'}>
        {label}
        {required && !hideLabel ? <RequiredMark /> : null}
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={isOpen && choices.length > 0 ? optionId(active) : undefined}
          aria-invalid={error ? true : undefined}
          aria-required={required || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          autoComplete="off"
          value={isOpen ? search : (selected?.label ?? '')}
          placeholder={selected?.label ?? placeholder ?? t('common.choose')}
          // The focus alone opens nothing: a sheet gives it to its first field, and a list
          // dropped over the form before any gesture hides what follows.
          onClick={() => setIsOpen(true)}
          onBlur={close}
          onChange={(event) => {
            setSearch(event.target.value);
            setCursor(0);
            setIsOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!isOpen) return setIsOpen(true);
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setCursor((active + step + choices.length) % Math.max(choices.length, 1));
            } else if (event.key === 'Enter' && isOpen) {
              event.preventDefault();
              const choice = choices[active];
              if (choice !== undefined) choose(choice);
            } else if (event.key === 'Escape' && isOpen) {
              event.stopPropagation();
              close();
            }
            return undefined;
          }}
          className="w-full rounded-xl border-[1.5px] border-input-border bg-surface py-2.5 pl-3.5 pr-9 text-fg placeholder:text-fg-muted"
        />
        <ChevronDownIcon
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted"
          aria-hidden
        />
        {isOpen ? (
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            className="card absolute z-20 mt-1 max-h-60 w-full overflow-y-auto p-1 shadow-[3px_3px_0_var(--fg)]"
          >
            {choices.length === 0 ? (
              <li className="px-3 py-2 text-sm text-fg-muted">
                {options.length === 0 && emptyLabel ? emptyLabel : t('common.noResult')}
              </li>
            ) : null}
            {choices.map((option, index) => {
              const isSelected = (option?.value ?? null) === value;
              return (
                <li
                  key={option?.value ?? ''}
                  id={optionId(index)}
                  role="option"
                  aria-selected={isSelected}
                  // Before the blur of the input, so the choice is not lost with the focus.
                  onMouseDown={(event) => {
                    event.preventDefault();
                    choose(option);
                  }}
                  onMouseEnter={() => setCursor(index)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${index === active ? 'bg-pastel text-pastel-fg' : ''}`}
                >
                  <span className="flex flex-col">
                    <span className={option ? '' : 'text-fg-muted'}>
                      {option?.label ?? clearLabel}
                    </span>
                    {option?.hint ? (
                      <span className="text-xs opacity-80">{option.hint}</span>
                    ) : null}
                  </span>
                  {isSelected ? <OkIcon className="size-4 shrink-0" aria-hidden /> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
