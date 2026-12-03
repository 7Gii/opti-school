import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { RowAction, RowActions } from '../../components/RowActions';
import { StatusBadge } from '../../components/StatusBadge';
import { DeactivateIcon, RestoreIcon } from '../../icons';
import { useAppearance } from '../../stores/appearance.store';
import { resolveMode } from '../../theme/themes';

import { changeTheme, fetchThemes } from './atlas-api';

/** Catalogue of the themes (US-56): a withdrawn theme is no longer offered to the schools. */
export function AtlasThemesPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const mode = useAppearance((state) => state.mode);
  const paintedMode = resolveMode(mode, window.matchMedia('(prefers-color-scheme: dark)').matches);
  const themes = useQuery({ queryKey: ['atlas-themes'], queryFn: fetchThemes });
  const change = useMutation({
    mutationFn: (input: { code: string; isActive: boolean }) =>
      changeTheme(input.code, input.isActive),
    onSuccess: (catalogue) => queryClient.setQueryData(['atlas-themes'], catalogue),
  });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold">
          <span className="highlight">{t('atlas.themes.title')}</span>
        </h1>
        <p className="mt-2 text-sm text-fg-muted">{t('atlas.themes.intro')}</p>
      </div>
      <ErrorNote error={themes.error ?? change.error} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(themes.data?.items ?? []).map((theme) => {
          const isDefault = theme.code === themes.data?.defaultTheme;
          return (
            <li key={theme.code} className="card flex items-center gap-3 p-4">
              <span
                data-theme={theme.code}
                data-mode={paintedMode}
                className="size-8 shrink-0 rounded-full border-[1.5px] border-pastel-fg bg-pastel-strong"
                aria-hidden
              />
              <span className="flex flex-1 flex-col">
                <span className="font-semibold">
                  {i18n.language.startsWith('en') ? theme.nameEn : theme.nameFr}
                </span>
                <span className="text-xs text-fg-muted">
                  {isDefault ? t('atlas.themes.default') : theme.code}
                </span>
              </span>
              <StatusBadge tone={theme.isActive ? 'success' : 'neutral'}>
                {theme.isActive ? t('atlas.themes.offered') : t('atlas.themes.withdrawn')}
              </StatusBadge>
              <RowActions>
                <RowAction
                  icon={theme.isActive ? DeactivateIcon : RestoreIcon}
                  label={theme.isActive ? t('atlas.themes.withdraw') : t('atlas.themes.offer')}
                  tone={theme.isActive ? 'danger' : 'default'}
                  disabled={isDefault || change.isPending}
                  onClick={() => change.mutate({ code: theme.code, isActive: !theme.isActive })}
                />
              </RowActions>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
