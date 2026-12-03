import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { signOut, useSession } from '../features/auth/session';
import { AboutIcon, AccountIcon, SettingsIcon, SignOutIcon } from '../icons';
import { AboutDialog } from './AboutDialog';
import { ModeSwitch } from './ModeSwitch';

interface AccountMenuProps {
  /**
   * The account of the Atlas console and its sign-out: Atlas has its own session, apart from the
   * one of a school. It has no configuration screen either, so its menu carries the display
   * mode; a school account sets it in /settings. Atlas keeps one theme: no theme choice here.
   */
  platform?: { user: { firstName: string; lastName: string } | null; onSignOut: () => void };
}

/**
 * Account badge at the far right of the top bar: the initials of the account, and a menu with
 * its name and roles, the configuration, the "About" sheet and the sign-out.
 */
export function AccountMenu({ platform }: AccountMenuProps) {
  const { t } = useTranslation();
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const badgeRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const me = useSession((state) => state.me);
  const account = platform
    ? platform.user && { ...platform.user, detail: t('atlas.operator') }
    : me && {
        firstName: me.user.firstName,
        lastName: me.user.lastName,
        detail: me.roles.map((role) => t(`roles.${role}`)).join(', '),
      };

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const openAbout = () => {
    setIsOpen(false);
    // The menu entry is about to leave the page: the badge takes the focus so the dialog gives
    // it back there when it closes.
    badgeRef.current?.focus();
    setIsAboutOpen(true);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={badgeRef}
        type="button"
        aria-expanded={isOpen}
        aria-controls={menuId}
        aria-label={t('account.menu')}
        title={t('account.menu')}
        onClick={() => setIsOpen(!isOpen)}
        className="grid size-10 place-items-center rounded-full border-[1.5px] border-pastel-fg bg-pastel text-pastel-fg hover:bg-pastel-strong"
      >
        {account ? (
          <span className="font-display text-sm font-bold" aria-hidden>
            {`${account.firstName.charAt(0)}${account.lastName.charAt(0)}`.toUpperCase()}
          </span>
        ) : (
          <AccountIcon className="size-5" aria-hidden />
        )}
      </button>
      {isOpen ? (
        <div
          id={menuId}
          className="card absolute right-0 z-30 mt-2 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-3 p-4 shadow-[3px_3px_0_var(--fg)]"
        >
          {account ? (
            <div className="border-b border-border pb-3">
              <p className="truncate font-semibold">{`${account.firstName} ${account.lastName}`}</p>
              <p className="truncate text-sm text-fg-muted">{account.detail}</p>
            </div>
          ) : null}
          {platform ? (
            <div className="flex flex-col gap-2 border-b border-border pb-3">
              <span className="text-sm text-fg-muted">{t('appearance.mode')}</span>
              <ModeSwitch isStacked />
            </div>
          ) : null}
          <div className="-mx-1 flex flex-col">
            {me && !platform ? (
              <Link
                to="/settings"
                onClick={() => setIsOpen(false)}
                className="group flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium hover:bg-pastel hover:text-pastel-fg"
              >
                <SettingsIcon
                  className="size-4 text-fg-muted group-hover:text-pastel-fg"
                  aria-hidden
                />
                {t('nav.settings')}
              </Link>
            ) : null}
            <button
              type="button"
              onClick={openAbout}
              className="group flex items-center gap-2 rounded-full px-3 py-2 text-left text-sm font-medium hover:bg-pastel hover:text-pastel-fg"
            >
              <AboutIcon className="size-4 text-fg-muted group-hover:text-pastel-fg" aria-hidden />
              {t('account.about')}
            </button>
            {account ? (
              <button
                type="button"
                onClick={() => (platform ? platform.onSignOut() : void signOut())}
                className="group flex items-center gap-2 rounded-full px-3 py-2 text-left text-sm font-medium hover:bg-pastel hover:text-pastel-fg"
              >
                <SignOutIcon
                  className="size-4 text-fg-muted group-hover:text-pastel-fg"
                  aria-hidden
                />
                {t('account.signOut')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {isAboutOpen ? (
        <AboutDialog withSchool={!platform} onClose={() => setIsAboutOpen(false)} />
      ) : null}
    </div>
  );
}
