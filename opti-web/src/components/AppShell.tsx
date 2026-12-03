import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';

import { arrangeMenu, groupOf, NAV_GROUPS, NAV_ITEMS } from '../app/navigation';
import { hasPermission, useSession } from '../features/auth/session';
import { useSchoolLogo } from '../features/school/school-api';
import { YearPicker } from '../features/structure/YearPicker';
import { BrandIcon, CloseIcon, MenuIcon } from '../icons';
import { useScrollLock } from '../lib/use-scroll-lock';
import { AccountMenu } from './AccountMenu';
import { SchoolLogo } from './SchoolLogo';

/**
 * The notebook: a pastel cover on the left (navigation), the ruled sheet on the right. The
 * cover folds into a drawer below 1024 px.
 */
export function AppShell() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // Below 1024 px the menu is a drawer over the page: the page does not scroll under it. A
  // window widened past that size has no drawer any more, so it is closed and the page freed.
  useScrollLock(open);
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)');
    const close = (): void => {
      if (wide.matches) setOpen(false);
    };
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);
  const me = useSession((state) => state.me);
  const logoUrl = useSchoolLogo();
  // The entries the account may open, in the order of the application. The account no longer
  // arranges its menu (Gii, 30/11/2026): an order or hidden entries saved before are not applied,
  // so that nothing stays hidden without a way to bring it back.
  const items = arrangeMenu(NAV_ITEMS, [], (permission) => hasPermission(me, permission));

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2"
      >
        {t('app.skipToContent')}
      </a>
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-62 flex-col overflow-y-auto overscroll-contain border-r border-border bg-sidebar text-sidebar-fg transition-transform lg:static lg:overflow-visible lg:w-auto lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex items-start justify-between px-5 pb-4 pt-5">
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <SchoolLogo url={logoUrl} className="size-10" />
            ) : (
              <span className="grid size-10 shrink-0 -rotate-6 place-items-center rounded-xl border-[1.5px] border-pastel-fg bg-pastel text-pastel-fg">
                <BrandIcon className="size-5" aria-hidden />
              </span>
            )}
            <span className="flex flex-col">
              <span className="font-display text-lg font-bold leading-tight">{t('app.name')}</span>
              <span className="hand">{me?.school.name ?? t('app.tagline')}</span>
            </span>
          </div>
          <button
            type="button"
            className="rounded p-1 lg:hidden"
            onClick={() => setOpen(false)}
            aria-label={t('app.closeMenu')}
          >
            <CloseIcon className="size-5" aria-hidden />
          </button>
        </div>
        <nav className="flex flex-col gap-4 px-3 pb-4">
          {/* Daily work first, then what is set once: a block without entry is not drawn. */}
          {NAV_GROUPS.map((group) => {
            const entries = items.filter((item) => groupOf(item) === group);
            if (entries.length === 0) return null;
            return (
              <div
                key={group}
                role="group"
                aria-labelledby={`nav-group-${group}`}
                className="flex flex-col gap-0.5"
              >
                <p
                  id={`nav-group-${group}`}
                  className="px-3.5 pb-1 text-xs font-semibold text-sidebar-fg/80"
                >
                  {t(`nav.groups.${group}`)}
                </p>
                {entries.map((item) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    end={item.path === '/'}
                    onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-full px-3.5 py-2 text-sm ${isActive ? 'bg-sidebar-active font-semibold' : 'hover:bg-sidebar-active/50'}`
                    }
                  >
                    <item.icon className="size-4 shrink-0" aria-hidden />
                    {t(item.labelKey)}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-fg/30 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      )}
      <div className="paper flex min-w-0 flex-col">
        <header className="flex h-16 items-center justify-between px-4 sm:px-6 lg:pl-16">
          <button
            type="button"
            className="rounded-full border border-border bg-surface p-2 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label={t('app.openMenu')}
          >
            <MenuIcon className="size-5" aria-hidden />
          </button>
          <div className="ml-auto flex items-center gap-3">
            <YearPicker />
            <AccountMenu />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-10 sm:px-6 lg:px-16">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
