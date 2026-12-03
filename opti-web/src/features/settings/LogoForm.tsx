import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { SchoolLogo } from '../../components/SchoolLogo';
import { authedRequest, refreshMe } from '../auth/session';
import { LOGO_KEY, PROFILE_KEY, type SchoolProfile, useSchoolLogo } from '../school/school-api';

/** Logo of the school (US-46): a PNG or JPEG picture, reduced by the API, shown in the menu. */
export function LogoForm({ profile }: { profile: SchoolProfile }) {
  const { t } = useTranslation();
  const id = useId();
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
        <p className="text-sm text-fg-muted">{t('settings.identity.logo.help')}</p>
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
          <label htmlFor={id} className="text-sm font-medium">
            {t('settings.identity.logo.choose')}
          </label>
          <input
            id={id}
            type="file"
            accept="image/png,image/jpeg"
            disabled={change.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) change.mutate(file);
              event.target.value = '';
            }}
            className="max-w-full text-sm text-fg-muted file:mr-3 file:rounded-full file:border-[1.5px] file:border-input-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-fg"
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
