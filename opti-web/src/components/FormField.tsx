import { type InputHTMLAttributes, useId } from 'react';
import { type FieldError } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { FieldInput } from './FieldInput';
import { RequiredMark } from './RequiredMark';

interface FormFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  help?: string;
  /** Error of React Hook Form; its message is a translation key under "validation". */
  error?: FieldError;
}

/**
 * Labelled input of a form checked by zod through React Hook Form: spread register() on it and
 * pass the error of the field. The message is said next to the field and to screen readers. A
 * `required` field shows the star after its label; the check itself stays the one of zod.
 */
export function FormField({ label, help, error, className = '', ...input }: FormFieldProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const wanted = `validation.${error?.message ?? ''}`;
  const key: string = i18n.exists(wanted) ? wanted : 'validation.invalid';
  const message = error ? t(key) : null;
  const describedBy = [message ? `${id}-error` : null, help ? `${id}-help` : null]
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
        aria-invalid={message ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={`rounded-xl border-[1.5px] bg-surface px-3.5 py-2.5 text-fg placeholder:text-fg-muted ${message ? 'border-danger' : 'border-input-border'} ${className}`}
        {...input}
      />
      {message ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {message}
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
