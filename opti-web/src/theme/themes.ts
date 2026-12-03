/**
 * Codes of the 10 themes, in catalogue order (public.themes, USR section 10). Each one is a
 * school supply: an ink and its pastel on cream paper, chalk on a blackboard in dark mode.
 */
export const THEME_CODES = [
  'encre',
  'violette',
  'gomme',
  'recre',
  'crayon',
  'surligneur',
  'tableau',
  'craie',
  'cartable',
  'ardoise',
] as const;

export type ThemeCode = (typeof THEME_CODES)[number];
export type DisplayMode = 'light' | 'dark' | 'system';

export const DEFAULT_THEME: ThemeCode = 'encre';

export function isThemeCode(value: unknown): value is ThemeCode {
  return typeof value === 'string' && (THEME_CODES as readonly string[]).includes(value);
}

/** Resolves the mode actually painted: system follows prefers-color-scheme. */
export function resolveMode(mode: DisplayMode, prefersDark: boolean): 'light' | 'dark' {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

/** Theme derived from the brand colour of the school; its tokens come with the session. */
export const BRAND_THEME = 'marque' as const;
