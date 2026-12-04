import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { AddIcon } from '../../icons';

/**
 * Invitation to create a school, under the sign-in forms. /register is the only way a school is
 * opened, so it is always offered (decision of 04/12/2026); atlas adds the way to the school
 * sign-in, for whoever reached the console of the platform by mistake.
 */
export function RegisterInvite({ fromAtlas = false }: { fromAtlas?: boolean }) {
  const { t } = useTranslation();

  return (
    <section
      aria-labelledby="register-invite"
      className="card flex flex-wrap items-center justify-between gap-3 p-5"
    >
      <div>
        <h2 id="register-invite" className="text-sm font-semibold">
          {t('login.registerTitle')}
        </h2>
        <p className="mt-1 text-xs text-fg-muted">{t('login.registerHelp')}</p>
        {fromAtlas ? (
          <Link to="/login" className="mt-2 inline-block text-sm text-primary underline">
            {t('login.schoolSignIn')}
          </Link>
        ) : null}
      </div>
      <Link to="/register" className="btn">
        <AddIcon className="size-4" aria-hidden />
        {t('login.register')}
      </Link>
    </section>
  );
}
