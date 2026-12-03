import { useTranslation } from 'react-i18next';

import { ModeSwitch } from '../../components/ModeSwitch';
import { Pencil } from '../../components/Pencil';
import { OkIcon } from '../../icons';
import { useAppearance } from '../../stores/appearance.store';
import { BRAND_THEME, resolveMode } from '../../theme/themes';
import { SettingsHeader } from './SettingsHeader';
import { useThemeChoices } from './theme-choices';

/**
 * Configuration, first tab: the preferences of the account (theme and display mode, USR section
 * 10). The settings of the school have their own tabs (SettingsHeader).
 */
export function SettingsPage() {
  const { t } = useTranslation();
  const theme = useAppearance((state) => state.theme);
  const setTheme = useAppearance((state) => state.setTheme);
  const mode = useAppearance((state) => state.mode);
  const followsSchool = useAppearance((state) => state.followsSchool);
  const followSchool = useAppearance((state) => state.followSchool);
  const { codes, hasBrand } = useThemeChoices();
  const paintedMode = resolveMode(mode, window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="flex flex-col gap-8">
      <SettingsHeader introKey="settings.intro" />

      <section aria-labelledby="themes-title" className="flex flex-col gap-3">
        <div>
          <h2 id="themes-title" className="text-lg font-semibold">
            {t('appearance.themes')}
          </h2>
          <p className="text-sm text-fg-muted">{t('appearance.themeHelp')}</p>
        </div>
        <div
          role="radiogroup"
          aria-labelledby="themes-title"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
        >
          {[...(hasBrand ? ([BRAND_THEME] as const) : []), ...codes].map((code) => {
            const isSelected =
              code === BRAND_THEME ? followsSchool : !followsSchool && theme === code;
            return (
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => (code === BRAND_THEME ? followSchool() : setTheme(code))}
                data-theme={code}
                data-mode={paintedMode}
                className={`flex flex-col gap-3 rounded-2xl border-[1.5px] bg-surface p-3.5 text-left text-fg transition-transform hover:-translate-y-0.5 ${isSelected ? 'border-fg shadow-[3px_3px_0_var(--fg)]' : 'border-border'}`}
              >
                {/* Each card paints its own theme, in the current mode, through data-theme. */}
                <Pencil className="w-full" />
                <span className="flex items-center justify-between gap-2">
                  <span className="font-display font-semibold">{t(`themes.${code}`)}</span>
                  {isSelected ? (
                    <OkIcon className="size-4 text-primary" aria-label={t('appearance.selected')} />
                  ) : (
                    <span className="size-3 rounded-full bg-pastel" aria-hidden />
                  )}
                </span>
                <span className="text-xs leading-snug text-fg-muted">
                  {t(`themeHints.${code}`)}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="mode-title" className="flex flex-col gap-3">
        <div>
          <h2 id="mode-title" className="text-lg font-semibold">
            {t('appearance.mode')}
          </h2>
          <p className="text-sm text-fg-muted">{t('appearance.modeHelp')}</p>
        </div>
        <ModeSwitch />
      </section>

      <section aria-labelledby="preview-title" className="card flex flex-col gap-4 p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="preview-title" className="text-lg font-semibold">
            {t('appearance.preview.title')}
          </h2>
          <span className="hand -rotate-3">{t('appearance.preview.note')}</span>
        </div>
        <p className="text-sm text-fg-muted">{t('appearance.preview.line')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-sm font-medium text-success">
            {t('appearance.preview.paid')}
          </span>
          <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-sm font-medium text-warning">
            {t('appearance.preview.partial')}
          </span>
          <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-sm font-medium text-danger">
            {t('appearance.preview.unpaid')}
          </span>
          <span className="rounded-full bg-info-soft px-2.5 py-0.5 text-sm font-medium text-info">
            {t('appearance.preview.info')}
          </span>
        </div>
        <div>
          <button type="button" className="btn">
            {t('appearance.preview.button')}
          </button>
        </div>
      </section>
    </div>
  );
}
