import { useTranslation } from 'react-i18next';

import { ForgotPasswordForm } from '../../components/ForgotPasswordForm';
import { PublicFrame } from '../../components/PublicFrame';
import { SetPasswordForm } from '../../components/SetPasswordForm';
import { requestPasswordReset, resetPassword } from './atlas-session';

/** Forgotten password of an operator: a link of 1 hour by e-mail, to an active account only. */
export function AtlasForgotPasswordPage() {
  const { t } = useTranslation();
  return (
    <PublicFrame tagline={t('atlas.tagline')}>
      <ForgotPasswordForm request={requestPasswordReset} loginPath="/atlas/login" />
    </PublicFrame>
  );
}

/** The operator sets its new password from the reset link; every session of it ends. */
export function AtlasResetPasswordPage() {
  const { t } = useTranslation();
  return (
    <PublicFrame tagline={t('atlas.tagline')}>
      <SetPasswordForm save={resetPassword} loginPath="/atlas/login" />
    </PublicFrame>
  );
}
