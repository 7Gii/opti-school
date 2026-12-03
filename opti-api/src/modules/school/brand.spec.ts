import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { contrast, hexToOklch, type Oklch } from '../../common/color/oklch.js';
import { deriveBrandTokens, deriveTheme } from './brand.js';

const parse = (value: string): Oklch => {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
  if (!match) throw new Error(`Not an oklch colour: ${value}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

describe('brand colour (TP-20)', () => {
  it('reads a hexadecimal colour', () => {
    const [l, c] = hexToOklch('#ffffff');
    expect(l).toBeCloseTo(1, 3);
    expect(c).toBeLessThan(0.001);
    const [, chroma, hue] = hexToOklch('#ff0000');
    expect(chroma).toBeCloseTo(0.2577, 3);
    expect(hue).toBeCloseTo(29.23, 1);
  });

  it('derives the same tokens as the generator of the ten themes', () => {
    // Guard against drift: opti-web generates encre.css from the same seed.
    const css = readFileSync(
      new URL('../../../../opti-web/src/theme/themes/encre.css', import.meta.url),
      'utf8',
    );
    const [lightBlock = '', darkBlock = ''] = css.split("[data-mode='dark']");
    const read = (block: string): Record<string, string> =>
      Object.fromEntries(
        [...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((match): [string, string] => [
          match[1] ?? '',
          match[2] ?? '',
        ]),
      );
    const derived = deriveTheme({ hue: 262, chroma: 0.13, pastel: 0.075 });
    if (!derived.ok) throw new Error('encre must derive');
    // Compared as numbers: the style sheet drops the trailing zeros.
    const numbers = (tokens: Record<string, string>): Record<string, Oklch> =>
      Object.fromEntries(Object.entries(tokens).map(([name, value]) => [name, parse(value)]));
    expect(numbers(derived.tokens.light)).toEqual(numbers(read(lightBlock)));
    expect(numbers(derived.tokens.dark)).toEqual(numbers(read(darkBlock)));
  });

  it.each(['#0b6e4f', '#c1121f', '#ffd60a', '#7b2cbf', '#00b4d8', '#3a0ca3', '#f4a261'])(
    'keeps the text legible in light and in dark for %s',
    (hex) => {
      const result = deriveBrandTokens(hex);
      if (!result.ok) throw new Error(`${hex} refused: ${result.reason}`);
      for (const tokens of [result.tokens.light, result.tokens.dark]) {
        const of = (name: string): Oklch => parse(tokens[name] ?? '');
        expect(contrast(of('primary'), of('surface'))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(of('on-primary'), of('primary'))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(of('sidebar-fg'), of('sidebar'))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(of('pastel-fg'), of('pastel'))).toBeGreaterThanOrEqual(4.5);
      }
      // The ink keeps the hue of the brand colour.
      const [, , hue] = hexToOklch(hex);
      expect(parse(result.tokens.light.primary ?? '')[2]).toBeCloseTo(hue, 0);
    },
  );

  it.each(['#000000', '#ffffff', '#808080', '#f5f5f4'])(
    'refuses %s, a colour without hue',
    (hex) => {
      expect(deriveBrandTokens(hex)).toEqual({ ok: false, reason: 'COLOR_WITHOUT_HUE' });
    },
  );
});
