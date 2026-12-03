import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { BrandIcon } from '../icons';

/**
 * Sheet of the screens that stand outside a shell: sign-in, invitation, forgotten password. No
 * account badge here: nobody is signed in yet (Gii, 2026-11-29).
 */
export function PublicFrame({ children, tagline }: { children: ReactNode; tagline?: string }) {
  const { t } = useTranslation();
  return (
    <div className="paper flex min-h-dvh flex-col">
      <header className="flex h-16 items-center px-4 sm:px-6 lg:pl-16">
        <div className="flex items-center gap-3">
          <span className="grid size-10 -rotate-6 place-items-center rounded-xl border-[1.5px] border-pastel-fg bg-pastel text-pastel-fg">
            <BrandIcon className="size-5" aria-hidden />
          </span>
          <span className="flex flex-col">
            <span className="font-display text-lg font-bold leading-tight">{t('app.name')}</span>
            <span className="hand">{tagline ?? t('app.tagline')}</span>
          </span>
        </div>
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 pb-10 pt-8 sm:pt-16">
        {children}
      </main>
    </div>
  );
}
