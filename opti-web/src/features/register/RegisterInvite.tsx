import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { AddIcon } from '../../icons';
import { getJson } from '../../lib/api';

/**
 * Invitation to create a school, under the sign-in forms. Shown only where the platform lets
 * schools register themselves (SELF_REGISTRATION_ENABLED); atlas adds the way to the school
 * sign-in, for whoever reached the console of the platform by mistake.
 */
export function RegisterInvite({ fromAtlas = false }: { fromAtlas?: boolean }) {
  const { t } = useTranslation();
  const info = useQuery({
    queryKey: ['app-info'],
    queryFn: () => getJson<{ selfRegistration?: { enabled: boolean } }>('/api/v1/app-info'),
    retry: false,
  });
  const canRegister = info.data?.selfRegistration?.enabled === true;
  if (!canRegister && !fromAtlas) return null;

  return (
    <section
      aria-labelledby="register-invite"
      className="card flex flex-wrap items-center justify-between gap-3 p-5"
    >
      <div>
        <h2 id="register-invite" className="text-sm font-semibold">
          {canRegister ? t('login.registerTitle') : t('login.schoolTitle')}
        </h2>
        <p className="mt-1 text-xs text-fg-muted">
          {canRegister ? t('login.registerHelp') : t('login.schoolHelp')}
        </p>
        {fromAtlas ? (
          <Link to="/login" className="mt-2 inline-block text-sm text-primary underline">
            {t('login.schoolSignIn')}
          </Link>
        ) : null}
      </div>
      {canRegister ? (
        <Link to="/register" className="btn">
          <AddIcon className="size-4" aria-hidden />
          {t('login.register')}
        </Link>
      ) : null}
    </section>
  );
}
