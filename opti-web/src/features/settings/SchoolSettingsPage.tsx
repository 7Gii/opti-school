import { Navigate } from 'react-router';

import { useSession } from '../auth/session';
import { IdentityCard } from './IdentityCard';
import { RegistrationNumberCard } from './RegistrationNumberCard';
import { canManageSchool } from './settings-access';
import { SettingsHeader } from './SettingsHeader';
import { StorageCard } from './StorageCard';

/** Configuration, tab "School": identity, registration numbers and storage of the school. */
export function SchoolSettingsPage() {
  const me = useSession((state) => state.me);
  // The API refuses these settings anyway: the tab only sends the account back to its own.
  if (!canManageSchool(me)) return <Navigate to="/settings" replace />;

  return (
    <div className="flex flex-col gap-8">
      <SettingsHeader introKey="settings.schoolIntro" />
      <IdentityCard />
      <RegistrationNumberCard />
      <StorageCard />
    </div>
  );
}
