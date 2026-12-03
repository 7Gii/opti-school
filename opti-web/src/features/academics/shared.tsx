import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useActiveYear } from '../structure/structure-api';
import { AcademicsTabs } from './AcademicsTabs';

export const ghostButton =
  'rounded-full border-[1.5px] border-input-border bg-surface px-3.5 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-50';
export const dangerButton =
  'rounded-full border-[1.5px] border-danger px-3.5 py-2 text-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-50';

/** A figure of the academics as a person reads it: two decimals at most, a dash when empty. */
export const figure = (value: number | string | null | undefined, locale: string): string =>
  value === null || value === undefined
    ? '-'
    : Number(value).toLocaleString(locale, { maximumFractionDigits: 2 });

/** A toggle among a few on one line of a grid: pressed or not, never by colour alone. */
export function Toggle({
  isOn,
  onClick,
  children,
  disabled = false,
}: {
  isOn: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-full border-[1.5px] px-2.5 py-1 text-xs disabled:opacity-50 ${isOn ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`}
    >
      {children}
    </button>
  );
}

/** Title, year and tabs shared by the screens of the academics. */
export function AcademicsHeader({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation();
  const year = useActiveYear();
  return (
    <header className="flex flex-col gap-3">
      <h1 className="text-3xl font-bold">
        <span className="highlight">{t(titleKey)}</span>
      </h1>
      <p className="text-fg-muted">
        {year ? t('academics.intro', { year: year.label }) : t('classes.introNoYear')}
      </p>
      <AcademicsTabs />
    </header>
  );
}
