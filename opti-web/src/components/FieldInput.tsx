import { type InputHTMLAttributes, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { HidePasswordIcon, ShowPasswordIcon } from '../icons';

/**
 * Input of TextField and FormField. A password gets an eye button that shows what is typed, then
 * hides it again (decision of 05/12/2026); the value stays in the field and goes nowhere else.
 */
export function FieldInput({
  type,
  className = '',
  ...input
}: InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useTranslation();
  const [isShown, setIsShown] = useState(false);
  if (type !== 'password') return <input type={type} className={className} {...input} />;

  const label = isShown ? t('password.hide') : t('password.show');
  const Icon = isShown ? HidePasswordIcon : ShowPasswordIcon;
  return (
    <div className="relative">
      <input
        type={isShown ? 'text' : 'password'}
        className={`w-full pr-11 ${className}`}
        {...input}
      />
      <button
        type="button"
        className="absolute inset-y-0 right-0 flex items-center rounded-r-xl px-3 text-fg-muted hover:text-fg disabled:opacity-50"
        aria-label={label}
        title={label}
        disabled={input.disabled}
        onClick={() => setIsShown((shown) => !shown)}
      >
        <Icon className="size-4" aria-hidden />
      </button>
    </div>
  );
}
