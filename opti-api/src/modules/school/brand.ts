import {
  clampChroma,
  contrast,
  formatOklch,
  hexToOklch,
  type Oklch,
} from '../../common/color/oklch.js';

export type BrandRefusal = 'COLOR_WITHOUT_HUE' | 'CONTRAST_UNREACHABLE';
export type TokenSet = Record<string, string>;
export interface BrandTokens {
  light: TokenSet;
  dark: TokenSet;
}
export type BrandResult =
  { ok: true; tokens: BrandTokens } | { ok: false; reason: BrandRefusal; pair?: string };

/** Ink and pastel of a theme, as in opti-web/scripts/themes.config.mjs. */
export interface ThemeSeed {
  hue: number;
  chroma: number;
  pastel: number;
}

const color = (l: number, c: number, h: number): Oklch => [l, clampChroma(l, c, h), h];
const WHITE: Oklch = [1, 0, 0];
const PAPER = 85;
const STATUS = { success: 155, warning: 65, danger: 22, info: 245 } as const;
// Under this chroma a colour is a grey: it has no hue to build a theme from.
const MIN_CHROMA = 0.02;
const MAX_CHROMA = 0.15;

// Pairs every theme must hold (USR section 10): text 4.5:1, input borders and focus 3:1. Same
// list as PAIRS of opti-web/scripts/themes.config.mjs.
const PAIRS: readonly (readonly [string, string, number])[] = [
  ['fg', 'bg', 4.5],
  ['fg', 'surface', 4.5],
  ['fg', 'surface-2', 4.5],
  ['fg-muted', 'bg', 4.5],
  ['fg-muted', 'surface', 4.5],
  ['fg-muted', 'sidebar', 4.5],
  ['primary', 'surface', 4.5],
  ['primary', 'bg', 4.5],
  ['on-primary', 'primary', 4.5],
  ['on-primary', 'primary-strong', 4.5],
  ['primary-strong', 'primary-soft', 4.5],
  ['pastel-fg', 'pastel', 4.5],
  ['pastel-fg', 'pastel-strong', 4.5],
  ['sidebar-fg', 'sidebar', 4.5],
  ['sidebar-fg', 'sidebar-active', 4.5],
  ['success', 'surface', 4.5],
  ['warning', 'surface', 4.5],
  ['danger', 'surface', 4.5],
  ['info', 'surface', 4.5],
  ['success', 'success-soft', 4.5],
  ['warning', 'warning-soft', 4.5],
  ['danger', 'danger-soft', 4.5],
  ['info', 'info-soft', 4.5],
  ['input-border', 'surface', 3],
  ['focus', 'surface', 3],
  ['focus', 'bg', 3],
];

type Tokens = Record<string, Oklch>;

/** Lightness moved step by step until the test holds; null when the bound is reached first. */
function settle(
  start: number,
  step: number,
  bound: number,
  holds: (l: number) => boolean,
): number | null {
  for (let l = start; step < 0 ? l >= bound : l <= bound; l += step) if (holds(l)) return l;
  return null;
}

function lightTokens({ hue: h, chroma: c, pastel: p }: ThemeSeed): Tokens | null {
  const bg = color(0.98, 0.013, PAPER);
  const pl = settle(
    0.52,
    -0.01,
    0.2,
    (l) => contrast(color(l, c, h), bg) >= 4.7 && contrast(WHITE, color(l, c, h)) >= 4.7,
  );
  if (pl === null) return null;
  const tokens: Tokens = {
    bg,
    surface: color(0.995, 0.005, PAPER),
    'surface-2': color(0.958, 0.016, PAPER),
    fg: color(0.25, 0.035, h),
    'fg-muted': color(0.46, 0.03, h),
    border: color(0.895, 0.018, PAPER),
    'input-border': color(0.6, 0.03, h),
    primary: color(pl, c, h),
    'primary-strong': color(pl - 0.08, c, h),
    'primary-soft': color(0.95, p * 0.45, h),
    'on-primary': WHITE,
    pastel: color(0.88, p, h),
    'pastel-strong': color(0.83, p * 1.2, h),
    'pastel-fg': color(0.27, 0.06, h),
    sidebar: color(0.957, p * 0.4, h),
    'sidebar-active': color(0.88, p, h),
    'sidebar-fg': color(0.25, 0.035, h),
    focus: color(pl, c, h),
    rule: color(0.925, 0.022, 265),
    margin: color(0.84, 0.07, 15),
  };
  for (const [name, hue] of Object.entries(STATUS)) {
    const soft = color(0.945, 0.04, hue);
    const l = settle(0.5, -0.01, 0.2, (value) => contrast(color(value, 0.13, hue), soft) >= 4.7);
    if (l === null) return null;
    tokens[name] = color(l, 0.13, hue);
    tokens[`${name}-soft`] = soft;
  }
  return tokens;
}

function darkTokens({ hue: h, chroma: c, pastel: p }: ThemeSeed): Tokens | null {
  const surface = color(0.235, 0.022, h);
  const pl = settle(0.74, 0.01, 0.95, (l) => contrast(color(l, c, h), surface) >= 4.7);
  if (pl === null) return null;
  const tokens: Tokens = {
    bg: color(0.195, 0.02, h),
    surface,
    'surface-2': color(0.275, 0.024, h),
    fg: color(0.95, 0.012, PAPER),
    'fg-muted': color(0.77, 0.02, h),
    border: color(0.33, 0.022, h),
    'input-border': color(0.57, 0.025, h),
    primary: color(pl, c, h),
    'primary-strong': color(Math.min(pl + 0.06, 0.95), c, h),
    'primary-soft': color(0.31, Math.min(c, 0.05), h),
    'on-primary': color(0.18, 0.02, h),
    pastel: color(0.82, p, h),
    'pastel-strong': color(0.88, p, h),
    'pastel-fg': color(0.2, 0.04, h),
    sidebar: color(0.165, 0.02, h),
    'sidebar-active': color(0.3, Math.min(p, 0.05), h),
    'sidebar-fg': color(0.95, 0.012, PAPER),
    focus: color(pl, c, h),
    rule: color(0.235, 0.02, h),
    margin: color(0.4, 0.07, 15),
  };
  for (const [name, hue] of Object.entries(STATUS)) {
    const soft = color(0.31, 0.05, hue);
    const l = settle(
      0.74,
      0.01,
      0.95,
      (value) =>
        contrast(color(value, 0.12, hue), soft) >= 4.7 &&
        contrast(color(value, 0.12, hue), surface) >= 4.7,
    );
    if (l === null) return null;
    tokens[name] = color(l, 0.12, hue);
    tokens[`${name}-soft`] = soft;
  }
  return tokens;
}

function failingPair(tokens: Tokens): string | null {
  for (const [fg, bg, minimum] of PAIRS) {
    const front = tokens[fg];
    const back = tokens[bg];
    if (!front || !back || contrast(front, back) < minimum) return `${fg}/${bg}`;
  }
  return null;
}

const format = (tokens: Tokens): TokenSet =>
  Object.fromEntries(Object.entries(tokens).map(([name, value]) => [name, formatOklch(value)]));

/** A whole theme, light and dark, from an ink and its pastel; every pair is measured. */
export function deriveTheme(seed: ThemeSeed): BrandResult {
  const light = lightTokens(seed);
  const dark = darkTokens(seed);
  if (!light || !dark) return { ok: false, reason: 'CONTRAST_UNREACHABLE' };
  const pair = failingPair(light) ?? failingPair(dark);
  if (pair) return { ok: false, reason: 'CONTRAST_UNREACHABLE', pair };
  return { ok: true, tokens: { light: format(light), dark: format(dark) } };
}

/**
 * Theme "marque" of a school from its brand colour (USR section 10): the hue and the chroma of
 * the colour become the ink, the lightness is moved until the text holds 4.5:1 in light and in
 * dark. A grey has no hue to keep and is refused, as is a colour no lightness can make legible.
 */
export function deriveBrandTokens(hex: string): BrandResult {
  const [, chroma, hue] = hexToOklch(hex);
  if (chroma < MIN_CHROMA) return { ok: false, reason: 'COLOR_WITHOUT_HUE' };
  const ink = Math.min(chroma, MAX_CHROMA);
  return deriveTheme({
    hue: Number(hue.toFixed(1)),
    chroma: ink,
    pastel: Math.min(Math.max(ink * 0.6, 0.025), 0.1),
  });
}
