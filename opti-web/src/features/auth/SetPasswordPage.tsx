import { PublicFrame } from '../../components/PublicFrame';
import { SetPasswordForm } from '../../components/SetPasswordForm';
import { setPasswordFromLink } from './session';

/** Invitation or forgotten password of a school account: the link sets the password once. */
export function SetPasswordPage() {
  return (
    <PublicFrame>
      <SetPasswordForm save={setPasswordFromLink} loginPath="/login" />
    </PublicFrame>
  );
}
