import { useTranslation } from 'react-i18next';

import { DarkModeIcon, LightModeIcon, SystemModeIcon } from '../icons';
import { useAppearance } from '../stores/appearance.store';
import { type DisplayMode } from '../theme/themes';

const MODES: { mode: DisplayMode; icon: typeof LightModeIcon }[] = [
  { mode: 'light', icon: LightModeIcon },
  { mode: 'dark', icon: DarkModeIcon },
  { mode: 'system', icon: SystemModeIcon },
];

/**
 * Light (paper), dark (blackboard) or automatic. Stacked, each choice is a tile with its icon
 * above its label and the three share the width: the row fits a narrow menu.
 */
export function ModeSwitch({ isStacked = false }: { isStacked?: boolean }) {
  const { t } = useTranslation();
  const mode = useAppearance((state) => state.mode);
  const setMode = useAppearance((state) => state.setMode);

  return (
    <div
      role="radiogroup"
      aria-label={t('appearance.mode')}
      className={
        isStacked
          ? 'grid grid-cols-3 gap-1 rounded-2xl border border-border bg-surface p-1'
          : 'inline-flex gap-0.5 self-start rounded-full border border-border bg-surface p-1'
      }
    >
      {MODES.map(({ mode: value, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          onClick={() => setMode(value)}
          className={`flex items-center ${isStacked ? 'flex-col justify-center gap-1 rounded-xl px-1 py-2 text-xs' : 'gap-1.5 rounded-full px-2.5 py-1.5 text-sm'} ${mode === value ? 'bg-pastel font-medium text-pastel-fg' : 'text-fg-muted hover:text-fg'}`}
        >
          <Icon className="size-4" aria-hidden />
          <span>{t(`appearance.modes.${value}`)}</span>
        </button>
      ))}
    </div>
  );
}
