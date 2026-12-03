import { useTranslation } from 'react-i18next';

import { PublicFrame } from '../../components/PublicFrame';
import { SetPasswordForm } from '../../components/SetPasswordForm';
import { acceptInvitation } from './atlas-session';

/** The invited operator sets its own password from the one-time link (3 days). */
export function AtlasInvitationPage() {
  const { t } = useTranslation();
  return (
    <PublicFrame tagline={t('atlas.tagline')}>
      <SetPasswordForm save={acceptInvitation} loginPath="/atlas/login" />
    </PublicFrame>
  );
}
