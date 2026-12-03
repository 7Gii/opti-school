import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import {
  BRAND_THEME,
  DEFAULT_THEME,
  type DisplayMode,
  isThemeCode,
  resolveMode,
  type ThemeCode,
} from '../theme/themes';

interface AppearanceState {
  theme: ThemeCode;
  mode: DisplayMode;
  /**
   * True when the account follows the brand colour of its school instead of one of the ten
   * themes. Not remembered in the browser: the tokens come with the session.
   */
  followsSchool: boolean;
  followSchool: () => void;
  setTheme: (theme: ThemeCode) => void;
  setMode: (mode: DisplayMode) => void;
}

const prefersDark = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;

/** Paints the theme on <html>; the CSS of each theme keys on these two attributes. */
export function applyAppearance(theme: ThemeCode, mode: DisplayMode, followsSchool = false): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', followsSchool ? BRAND_THEME : theme);
  root.setAttribute('data-mode', resolveMode(mode, prefersDark()));
}

/**
 * Theme and mode of the user. Kept in localStorage (the only browser storage allowed, rules.md
 * section 6) so index.html can paint them before React; the account copy comes with Lot 0
 * step 0.4 (PATCH /me).
 */
export const useAppearance = create<AppearanceState>()(
  persist(
    (set) => ({
      theme: DEFAULT_THEME,
      mode: 'system',
      followsSchool: false,
      followSchool: () => set({ followsSchool: true }),
      setTheme: (theme) => set({ theme, followsSchool: false }),
      setMode: (mode) => set({ mode }),
    }),
    {
      name: 'opti-appearance',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ theme: state.theme, mode: state.mode }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<AppearanceState>;
        return {
          ...current,
          theme: isThemeCode(saved.theme) ? saved.theme : current.theme,
          mode:
            saved.mode === 'light' || saved.mode === 'dark' || saved.mode === 'system'
              ? saved.mode
              : current.mode,
        };
      },
    },
  ),
);
