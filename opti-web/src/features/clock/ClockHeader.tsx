import { type ReactNode } from 'react';

import { PageHeader, type PageTab } from '../../components/PageHeader';
import { hasPermission, useSession } from '../auth/session';

/** Title and tabs of the clocking: one's own day, and the history for who reads it. */
export function ClockHeader({
  titleKey,
  introKey,
  actions,
}: {
  titleKey: string;
  introKey: string;
  actions?: ReactNode;
}) {
  const me = useSession((state) => state.me);
  const tabs: PageTab[] = [
    ...(hasPermission(me, 'CLOCK_SELF')
      ? [{ to: '/clock', labelKey: 'clock.tabs.mine', end: true }]
      : []),
    ...(hasPermission(me, 'CLOCK_READ')
      ? [{ to: '/clock/history', labelKey: 'clock.tabs.history' }]
      : []),
  ];
  return (
    <PageHeader
      titleKey={titleKey}
      introKey={introKey}
      tabs={tabs}
      tabsLabelKey="clock.tabs.label"
      actions={actions}
    />
  );
}
