import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { RequiredMark } from '../../components/RequiredMark';
import { TextField } from '../../components/TextField';
import { THEME_CODES } from '../../theme/themes';
import { authedRequest, refreshMe } from '../auth/session';
import { fetchProfile, PROFILE_KEY, type SchoolProfile } from '../school/school-api';
import { BrandColorForm } from './BrandColorForm';
import { LogoForm } from './LogoForm';

const pill = (isOn: boolean): string =>
  `rounded-full border-[1.5px] px-3 py-1.5 text-sm ${isOn ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface text-fg hover:bg-surface-2'}`;

function ThemesForm({ profile }: { profile: SchoolProfile }) {
  const { t } = useTranslation();
  const offeredId = useId();
  const defaultId = useId();
  const queryClient = useQueryClient();
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [defaultTheme, setDefaultTheme] = useState(profile.defaultTheme);
  const [allowed, setAllowed] = useState(profile.allowedThemes);
  const offered = THEME_CODES.filter((code) => allowed.length === 0 || allowed.includes(code));

  const save = useMutation({
    mutationFn: () =>
      authedRequest<SchoolProfile>('/api/v1/school', {
        method: 'PATCH',
        body: { displayName, defaultTheme, allowedThemes: allowed },
      }),
    onSuccess: async (saved) => {
      queryClient.setQueryData(PROFILE_KEY, saved);
      await refreshMe();
    },
  });

  const toggle = (code: string): void => {
    const next = allowed.includes(code)
      ? allowed.filter((item) => item !== code)
      : THEME_CODES.filter((item) => item === code || allowed.includes(item));
    setAllowed(next);
    // The default theme is always one the school offers.
    if (next.length > 0 && !next.includes(defaultTheme)) setDefaultTheme(next[0] ?? defaultTheme);
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <TextField
        label={t('settings.identity.name')}
        value={displayName}
        onChange={(event) => setDisplayName(event.target.value)}
        minLength={2}
        maxLength={200}
        required
      />
      <div className="flex flex-col gap-1.5">
        <span id={offeredId} className="text-sm font-medium">
          {t('settings.identity.offered')}
        </span>
        <div role="group" aria-labelledby={offeredId} className="flex flex-wrap gap-2">
          {THEME_CODES.map((code) => (
            <button
              key={code}
              type="button"
              role="checkbox"
              aria-checked={allowed.includes(code)}
              onClick={() => toggle(code)}
              className={pill(allowed.includes(code))}
            >
              {t(`themes.${code}`)}
            </button>
          ))}
        </div>
        <p className="text-xs text-fg-muted">{t('settings.identity.offeredHelp')}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <span id={defaultId} className="text-sm font-medium">
          {t('settings.identity.defaultTheme')}
          <RequiredMark />
        </span>
        <div
          role="radiogroup"
          aria-labelledby={defaultId}
          aria-required
          className="flex flex-wrap gap-2"
        >
          {offered.map((code) => (
            <button
              key={code}
              type="button"
              role="radio"
              aria-checked={defaultTheme === code}
              onClick={() => setDefaultTheme(code)}
              className={pill(defaultTheme === code)}
            >
              {t(`themes.${code}`)}
            </button>
          ))}
        </div>
        <p className="text-xs text-fg-muted">{t('settings.identity.defaultHelp')}</p>
      </div>
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('settings.identity.save')}
        </button>
        {save.isSuccess ? (
          <span role="status" className="text-sm text-fg-muted">
            {t('settings.identity.saved')}
          </span>
        ) : null}
      </div>
    </form>
  );
}

/** Identity of the school (US-45, US-46): name, themes, brand colour and logo. */
export function IdentityCard() {
  const { t } = useTranslation();
  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: fetchProfile });

  return (
    <section aria-labelledby="identity-title" className="card flex flex-col gap-6 p-5">
      <div>
        <h2 id="identity-title" className="text-lg font-semibold">
          {t('settings.identity.title')}
        </h2>
        <p className="text-sm text-fg-muted">{t('settings.identity.help')}</p>
      </div>
      <ErrorNote error={profile.error} />
      {profile.data ? (
        <>
          <ThemesForm profile={profile.data} />
          <BrandColorForm profile={profile.data} />
          <LogoForm profile={profile.data} />
        </>
      ) : null}
    </section>
  );
}
