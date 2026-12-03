import { PageHeader, type PageTab } from '../../components/PageHeader';
import { useSession } from '../auth/session';
import { canManageMessaging, canManageSchool } from './settings-access';

/** Title and tabs of the configuration: an account only sees the tabs it may open. */
export function SettingsHeader({ introKey }: { introKey: string }) {
  const me = useSession((state) => state.me);
  const tabs: PageTab[] = [
    { to: '/settings', labelKey: 'settings.tabs.preferences', end: true },
    ...(canManageSchool(me) ? [{ to: '/settings/school', labelKey: 'settings.tabs.school' }] : []),
    ...(canManageMessaging(me)
      ? [{ to: '/settings/messaging', labelKey: 'settings.tabs.messaging' }]
      : []),
  ];
  return (
    <PageHeader
      titleKey="settings.title"
      introKey={introKey}
      tabs={tabs}
      tabsLabelKey="settings.tabs.label"
    />
  );
}
