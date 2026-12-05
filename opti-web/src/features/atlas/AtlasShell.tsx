import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Outlet } from 'react-router';

import { AccountMenu } from '../../components/AccountMenu';
import {
  AccountsIcon,
  BrandIcon,
  RatesIcon,
  SchoolIcon,
  StorageIcon,
  ThemesIcon,
} from '../../icons';

import { restoreSession, signOut, useAtlasSession } from './atlas-session';

const SECTIONS = [
  { to: '/atlas', end: true, label: 'atlas.nav.schools', icon: SchoolIcon },
  { to: '/atlas/themes', end: false, label: 'atlas.nav.themes', icon: ThemesIcon },
  { to: '/atlas/rates', end: false, label: 'atlas.nav.rates', icon: RatesIcon },
  { to: '/atlas/storage', end: false, label: 'atlas.nav.storage', icon: StorageIcon },
  { to: '/atlas/operators', end: false, label: 'atlas.nav.operators', icon: AccountsIcon },
] as const;

/** Frame of the Atlas console (US-56): its own navigation, apart from the shell of the schools. */
export function AtlasShell() {
  const { t } = useTranslation();
  const status = useAtlasSession((state) => state.status);
  const user = useAtlasSession((state) => state.user);

  useEffect(() => {
    void restoreSession();
  }, []);

  if (status === 'signedOut') return <Navigate to="/atlas/login" replace />;

  return (
    <div className="paper flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-xl focus:bg-surface focus:px-3 focus:py-2"
      >
        {t('app.skipToContent')}
      </a>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6 lg:pl-16">
        <div className="flex items-center gap-3">
          <span className="grid size-10 -rotate-6 place-items-center rounded-xl border-[1.5px] border-pastel-fg bg-pastel text-pastel-fg">
            <BrandIcon className="size-5" aria-hidden />
          </span>
          <span className="flex flex-col">
            <span className="font-display text-lg font-bold leading-tight">{t('app.name')}</span>
            <span className="hand">{t('atlas.tagline')}</span>
          </span>
        </div>
        {/* As in a school: the name and the sign-out live in the menu of the badge. */}
        <AccountMenu platform={{ user, onSignOut: () => void signOut() }} />
        <nav aria-label={t('atlas.nav.label')} className="flex w-full flex-wrap gap-1.5">
          {SECTIONS.map(({ to, end, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm ${isActive ? 'bg-pastel font-semibold text-pastel-fg' : 'bg-surface text-fg-muted hover:text-fg'}`
              }
            >
              <Icon className="size-4" aria-hidden />
              {t(label)}
            </NavLink>
          ))}
        </nav>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-4 sm:px-6 lg:pl-16">
        {status === 'signedIn' ? (
          <Outlet />
        ) : (
          <p className="text-fg-muted" role="status">
            {t('app.loading')}
          </p>
        )}
      </main>
    </div>
  );
}
