import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

/** The screens of the expenses: entry and validation, analysis, expense types. */
export function ExpensesTabs() {
  const { t } = useTranslation();
  const tabs = [
    { to: '/expenses', key: 'list', end: true },
    { to: '/expenses/analysis', key: 'analysis', end: false },
    { to: '/expenses/types', key: 'types', end: false },
  ];
  return (
    <nav aria-label={t('expenses.tabs.label')} className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            `rounded-full border-[1.5px] px-3.5 py-1.5 text-sm ${isActive ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`
          }
        >
          {t(`expenses.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}

/** Title, intro and tabs shared by the screens of the expenses. */
export function ExpensesHeader({ titleKey, introKey }: { titleKey: string; introKey: string }) {
  const { t } = useTranslation();
  return (
    <header className="flex flex-col gap-3">
      <h1 className="text-3xl font-bold">
        <span className="highlight">{t(titleKey)}</span>
      </h1>
      <p className="text-fg-muted">{t(introKey)}</p>
      <ExpensesTabs />
    </header>
  );
}
