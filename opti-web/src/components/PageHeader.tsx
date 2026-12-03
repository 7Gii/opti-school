import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

export interface PageTab {
  to: string;
  labelKey: string;
  /** Matches the path exactly, for the first tab of a module. */
  end?: boolean;
}

/** Title with its highlight, intro, and the tabs of the screens of one module. */
export function PageHeader({
  titleKey,
  introKey,
  tabs = [],
  tabsLabelKey,
  actions,
}: {
  titleKey: string;
  introKey: string;
  tabs?: PageTab[];
  tabsLabelKey?: string;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t(titleKey)}</span>
        </h1>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      <p className="text-fg-muted">{t(introKey)}</p>
      {tabs.length > 1 ? (
        <nav aria-label={t(tabsLabelKey ?? titleKey)} className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `rounded-full border-[1.5px] px-3.5 py-1.5 text-sm ${isActive ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`
              }
            >
              {t(tab.labelKey)}
            </NavLink>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
