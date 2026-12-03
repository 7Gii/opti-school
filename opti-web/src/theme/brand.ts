import { type CSSProperties } from 'react';

import { BRAND_THEME } from './themes';

export interface BrandTokens {
  light: Record<string, string>;
  dark: Record<string, string>;
}

const STYLE_ID = 'brand-theme';
// The values come from the API; only token names and oklch() colours reach the style sheet.
const NAME = /^[a-z][a-z0-9-]*$/;
const VALUE = /^oklch\([0-9. ]+\)$/;

const safeEntries = (tokens: Record<string, string>): [string, string][] =>
  Object.entries(tokens).filter(([name, value]) => NAME.test(name) && VALUE.test(value));

/** Narrows what the session carries; anything else is no brand theme. */
export function readBrandTokens(value: unknown): BrandTokens | null {
  if (!value || typeof value !== 'object') return null;
  const { light, dark } = value as Partial<BrandTokens>;
  if (!light || !dark || typeof light !== 'object' || typeof dark !== 'object') return null;
  return { light, dark };
}

const block = (selector: string, tokens: Record<string, string>): string =>
  `${selector}{${safeEntries(tokens)
    .map(([name, value]) => `--${name}:${value}`)
    .join(';')}}`;

/** Writes (or withdraws) the style sheet of the brand theme, keyed like the ten others. */
export function installBrandTheme(tokens: BrandTokens | null): void {
  const existing = document.getElementById(STYLE_ID);
  if (!tokens) {
    existing?.remove();
    return;
  }
  const style = existing ?? document.createElement('style');
  style.id = STYLE_ID;
  const selector = `[data-theme='${BRAND_THEME}']`;
  style.textContent =
    block(selector, tokens.light) + block(`${selector}[data-mode='dark']`, tokens.dark);
  if (!existing) document.head.append(style);
}

/** Tokens as inline variables, to preview a colour before it is saved. */
export const tokensToStyle = (tokens: Record<string, string>): CSSProperties =>
  Object.fromEntries(safeEntries(tokens).map(([name, value]) => [`--${name}`, value]));
