import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { hasPermission, useSession } from '../auth/session';

/** The screens of the students: the list, the re-enrollment, the conditional passes. */
export function StudentsTabs() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const tabs = [
    { to: '/students', key: 'list', end: true },
    ...(hasPermission(me, 'STUDENT_MANAGE')
      ? [{ to: '/students/reenrollment', key: 'reenrollment', end: false }]
      : []),
    { to: '/students/conditional-passes', key: 'conditional', end: false },
  ];
  return (
    <nav aria-label={t('students.tabs.label')} className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            `rounded-full border-[1.5px] px-3.5 py-1.5 text-sm ${isActive ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`
          }
        >
          {t(`students.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}
