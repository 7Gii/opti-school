import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { hasPermission, useSession } from '../auth/session';

/** The screens of the payments: quick payment, receipts to validate, cash register. */
export function PaymentsTabs() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const tabs = [
    ...(hasPermission(me, 'PAYMENT_RECORD') ? [{ to: '/payments', key: 'quick', end: true }] : []),
    { to: '/payments/receipts', key: 'receipts', end: false },
    { to: '/payments/cash', key: 'cash', end: false },
  ];
  return (
    <nav aria-label={t('payments.tabs.label')} className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            `rounded-full border-[1.5px] px-3.5 py-1.5 text-sm ${isActive ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`
          }
        >
          {t(`payments.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}
