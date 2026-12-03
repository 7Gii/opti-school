import { PageHeader } from '../../components/PageHeader';
import { hasPermission, useSession } from '../auth/session';

/** Title and tabs of the transport; a driver only has its own routes. */
export function TransportHeader({ titleKey, introKey }: { titleKey: string; introKey: string }) {
  const me = useSession((state) => state.me);
  const tabs = hasPermission(me, 'TRANSPORT_MANAGE')
    ? [
        { to: '/transport', labelKey: 'transport.tabs.subscriptions', end: true },
        { to: '/transport/routes', labelKey: 'transport.tabs.routes' },
        { to: '/transport/fleet', labelKey: 'transport.tabs.fleet' },
      ]
    : [];
  return (
    <PageHeader
      titleKey={titleKey}
      introKey={introKey}
      tabsLabelKey="transport.tabs.label"
      tabs={tabs}
    />
  );
}
