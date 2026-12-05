import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { FileButton } from '../../components/FileButton';
import { SchoolLogo } from '../../components/SchoolLogo';
import { PICTURE_ACCEPT } from '../../lib/pictures';
import { authedRequest, refreshMe } from '../auth/session';
import { LOGO_KEY, PROFILE_KEY, type SchoolProfile, useSchoolLogo } from '../school/school-api';

/** Logo of the school (US-46): a picture reduced by the API, shown in the menu. */
export function LogoForm({ profile }: { profile: SchoolProfile }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const url = useSchoolLogo();
  const change = useMutation({
    mutationFn: (file: File | null) => {
      if (!file) return authedRequest<SchoolProfile>('/api/v1/school/logo', { method: 'DELETE' });
      const body = new FormData();
      body.append('file', file);
      return authedRequest<SchoolProfile>('/api/v1/school/logo', { method: 'POST', body });
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(PROFILE_KEY, saved);
      await refreshMe();
      await queryClient.invalidateQueries({ queryKey: LOGO_KEY });
    },
  });

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-5">
      <div>
        <h3 className="font-semibold">{t('settings.identity.logo.title')}</h3>
        <p id="logo-help" className="text-sm text-fg-muted">
          {t('settings.identity.logo.help')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <SchoolLogo
          url={profile.hasLogo ? url : null}
          alt={t('settings.identity.logo.alt')}
          className="size-20 text-center text-xs text-fg-muted"
        >
          {t('settings.identity.logo.none')}
        </SchoolLogo>
        <div className="flex flex-col gap-2">
          <FileButton
            label={
              change.isPending
                ? t('settings.identity.logo.sending')
                : profile.hasLogo
                  ? t('settings.identity.logo.change')
                  : t('settings.identity.logo.choose')
            }
            accept={PICTURE_ACCEPT}
            disabled={change.isPending}
            describedBy="logo-help"
            onFile={(file) => change.mutate(file)}
          />
          {profile.hasLogo ? (
            <button
              type="button"
              className="self-start rounded-full px-3 py-1.5 text-sm font-medium text-danger hover:bg-danger-soft"
              disabled={change.isPending}
              onClick={() => change.mutate(null)}
            >
              {t('settings.identity.logo.remove')}
            </button>
          ) : null}
        </div>
      </div>
      <ErrorNote error={change.error} />
    </div>
  );
}
