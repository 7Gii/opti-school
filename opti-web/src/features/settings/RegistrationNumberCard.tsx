import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { authedRequest, refreshMe } from '../auth/session';
import {
  fetchProfile,
  PROFILE_KEY,
  type RegistrationNumberMode,
  type SchoolProfile,
} from '../school/school-api';

const MODES: readonly RegistrationNumberMode[] = ['GENERATED', 'FREE'];

/** Registration number of the students (US-08): numbered by the school, or typed at enrollment. */
export function RegistrationNumberCard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: fetchProfile });
  const save = useMutation({
    mutationFn: (registrationNumberMode: RegistrationNumberMode) =>
      authedRequest<SchoolProfile>('/api/v1/school', {
        method: 'PATCH',
        body: { registrationNumberMode },
      }),
    onSuccess: async (saved) => {
      queryClient.setQueryData(PROFILE_KEY, saved);
      await refreshMe();
    },
  });
  const current = profile.data?.registrationNumberMode;

  return (
    <section aria-labelledby="registration-number-title" className="card flex flex-col gap-4 p-5">
      <div>
        <h2 id="registration-number-title" className="text-lg font-semibold">
          {t('settings.registrationNumber.title')}
        </h2>
        <p className="text-sm text-fg-muted">{t('settings.registrationNumber.help')}</p>
      </div>
      <ErrorNote error={profile.error ?? save.error} />
      {current ? (
        <div
          role="radiogroup"
          aria-labelledby="registration-number-title"
          className="grid gap-3 sm:grid-cols-2"
        >
          {MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={current === mode}
              disabled={save.isPending}
              onClick={() => {
                if (current !== mode) save.mutate(mode);
              }}
              className={`flex flex-col gap-1 rounded-2xl border-[1.5px] bg-surface p-3.5 text-left ${current === mode ? 'border-fg shadow-[3px_3px_0_var(--fg)]' : 'border-border hover:bg-surface-2'}`}
            >
              <span className="font-display font-semibold">
                {t(`settings.registrationNumber.modes.${mode}`)}
              </span>
              <span className="text-sm text-fg-muted">
                {t(`settings.registrationNumber.hints.${mode}`)}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {save.isSuccess ? (
        <span role="status" className="text-sm text-fg-muted">
          {t('settings.registrationNumber.saved')}
        </span>
      ) : null}
    </section>
  );
}
