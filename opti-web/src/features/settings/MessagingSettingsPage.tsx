import { Navigate } from 'react-router';

import { useSession } from '../auth/session';
import { MessagingCard } from './MessagingCard';
import { canManageMessaging } from './settings-access';
import { SettingsHeader } from './SettingsHeader';
import { TemplatesCard } from './TemplatesCard';

/** Configuration, tab "Messaging": credit of the school and templates sent to the guardians. */
export function MessagingSettingsPage() {
  const me = useSession((state) => state.me);
  if (!canManageMessaging(me)) return <Navigate to="/settings" replace />;

  return (
    <div className="flex flex-col gap-8">
      <SettingsHeader introKey="settings.messagingIntro" />
      <MessagingCard />
      <TemplatesCard />
    </div>
  );
}
