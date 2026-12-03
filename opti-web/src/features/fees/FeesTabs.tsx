import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

const TABS = [
  { to: '/fees', key: 'grid', end: true },
  { to: '/fees/waivers', key: 'waivers', end: false },
] as const;

/** The two screens of the fees: the grid, and the waivers with the prorata. */
export function FeesTabs() {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('fees.tabs.label')} className="flex flex-wrap gap-2">
      {TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            `rounded-full border-[1.5px] px-3.5 py-1.5 text-sm ${isActive ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`
          }
        >
          {t(`fees.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}
