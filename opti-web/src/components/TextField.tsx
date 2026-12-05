import { type InputHTMLAttributes, useId } from 'react';

import { FieldInput } from './FieldInput';
import { RequiredMark } from './RequiredMark';

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  help?: string;
  /** Message of a refused value, already translated; said next to the field and read aloud. */
  error?: string | null;
}

/**
 * Labelled input on the sheet; FormField wraps the same with the validation of a form. A
 * `required` field shows the star after its label.
 */
export function TextField({ label, help, error, className = '', ...input }: TextFieldProps) {
  const id = useId();
  const describedBy = [error ? `${id}-error` : null, help ? `${id}-help` : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {input.required ? <RequiredMark /> : null}
      </label>
      <FieldInput
        id={id}
        aria-describedby={describedBy || undefined}
        aria-invalid={error ? true : undefined}
        className={`rounded-xl border-[1.5px] bg-surface px-3.5 py-2.5 text-fg placeholder:text-fg-muted ${error ? 'border-danger' : 'border-input-border'} ${className}`}
        {...input}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
      {help ? (
        <p id={`${id}-help`} className="text-xs text-fg-muted">
          {help}
        </p>
      ) : null}
    </div>
  );
}
