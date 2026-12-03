import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, useLocation } from 'react-router';

import { restoreSession, saveAppearance, useSession } from './session';
import { useAppearance } from '../../stores/appearance.store';

/**
 * Gate of the school screens: tries the refresh cookie once, sends a visitor without session to
 * the sign-in, and keeps the theme and the mode chosen on the account.
 */
export function RequireSession() {
  const { t } = useTranslation();
  // Kept in the state of the history (memory), never in the storage of the browser.
  const location = useLocation();
  const status = useSession((state) => state.status);
  const theme = useAppearance((state) => state.theme);
  const mode = useAppearance((state) => state.mode);
  const followsSchool = useAppearance((state) => state.followsSchool);

  useEffect(() => {
    void restoreSession();
  }, []);

  useEffect(() => {
    // A failed save changes nothing on screen: the choice stays on this device meanwhile.
    if (status === 'signedIn')
      void saveAppearance(theme, mode, followsSchool).catch(() => undefined);
  }, [status, theme, mode, followsSchool]);

  if (status === 'signedOut')
    return (
      <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
    );
  if (status === 'unknown')
    return (
      <p role="status" className="paper min-h-dvh p-8 text-fg-muted">
        {t('app.loading')}
      </p>
    );
  return <Outlet />;
}
