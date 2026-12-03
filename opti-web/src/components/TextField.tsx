import { type InputHTMLAttributes, useId } from 'react';

import { RequiredMark } from './RequiredMark';

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  help?: string;
}

/**
 * Labelled input on the sheet; FormField wraps the same with the validation of a form. A
 * `required` field shows the star after its label.
 */
export function TextField({ label, help, className = '', ...input }: TextFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {input.required ? <RequiredMark /> : null}
      </label>
      <input
        id={id}
        aria-describedby={help ? `${id}-help` : undefined}
        className={`rounded-xl border-[1.5px] border-input-border bg-surface px-3.5 py-2.5 text-fg placeholder:text-fg-muted ${className}`}
        {...input}
      />
      {help ? (
        <p id={`${id}-help`} className="text-xs text-fg-muted">
          {help}
        </p>
      ) : null}
    </div>
  );
}
