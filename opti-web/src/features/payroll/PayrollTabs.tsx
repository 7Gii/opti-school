import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

/** Title, intro and tabs shared by the screens of the payroll: monthly pay, salary advances. */
export function PayrollHeader({ titleKey, introKey }: { titleKey: string; introKey: string }) {
  const { t } = useTranslation();
  const tabs = [
    { to: '/payroll', key: 'month', end: true },
    { to: '/payroll/advances', key: 'advances', end: false },
  ];
  return (
    <header className="flex flex-col gap-3">
      <h1 className="text-3xl font-bold">
        <span className="highlight">{t(titleKey)}</span>
      </h1>
      <p className="text-fg-muted">{t(introKey)}</p>
      <nav aria-label={t('payroll.tabs.label')} className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `rounded-full border-[1.5px] px-3.5 py-1.5 text-sm ${isActive ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`
            }
          >
            {t(`payroll.tabs.${tab.key}`)}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
