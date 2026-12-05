import { ForgotPasswordForm } from '../../components/ForgotPasswordForm';
import { PublicFrame } from '../../components/PublicFrame';
import { requestPasswordReset } from './session';

/** Forgotten password of a school account: a link of 1 hour by e-mail. */
export function ForgotPasswordPage() {
  return (
    <PublicFrame>
      <ForgotPasswordForm request={requestPasswordReset} loginPath="/login" />
    </PublicFrame>
  );
}
