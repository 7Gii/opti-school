import { useId } from 'react';

import { RequiredMark } from './RequiredMark';

interface ChoicePillsProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  error?: string;
  /** Shows the star of a required field after the label. */
  required?: boolean;
}

/** One choice among a few, all visible: a row of pills that behaves as a radio group. */
export function ChoicePills<T extends string>({
  label,
  options,
  value,
  onChange,
  error,
  required = false,
}: ChoicePillsProps<T>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <span id={id} className="text-sm font-medium">
        {label}
        {required ? <RequiredMark /> : null}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={id}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="flex flex-wrap gap-2"
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={`rounded-full border-[1.5px] px-3.5 py-2 text-sm ${value === option.value ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface text-fg hover:bg-surface-2'}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
