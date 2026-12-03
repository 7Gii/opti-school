import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { hasPermission, useSession } from '../auth/session';

/** The screens of the academics: grades, results and report cards, attendance, rules. */
export function AcademicsTabs() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const tabs = [
    { to: '/academics', key: 'grades', end: true },
    { to: '/academics/results', key: 'results', end: false },
    { to: '/academics/attendance', key: 'attendance', end: false },
    ...(hasPermission(me, 'ACADEMICS_OVERSEE')
      ? [{ to: '/academics/settings', key: 'settings', end: false }]
      : []),
  ];
  return (
    <nav aria-label={t('academics.tabs.label')} className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            `rounded-full border-[1.5px] px-3.5 py-1.5 text-sm ${isActive ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`
          }
        >
          {t(`academics.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}
