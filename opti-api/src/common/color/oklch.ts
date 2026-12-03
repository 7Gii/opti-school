// OKLCH <-> sRGB and WCAG contrast. Same formulas as opti-web/scripts/color.mjs (Bjorn
// Ottosson's OKLab, WCAG 2.1 relative luminance): the brand theme derived here must measure
// exactly like the ten themes generated there.

export type Oklch = readonly [lightness: number, chroma: number, hue: number];

export function oklchToLinearSrgb([l, c, hDeg]: Oklch): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ ** 3;
  const M = m_ ** 3;
  const S = s_ ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

const inGamut = (color: Oklch): boolean =>
  oklchToLinearSrgb(color).every((value) => value >= -0.0005 && value <= 1.0005);

/** Largest chroma <= c that stays inside sRGB at this lightness and hue. */
export function clampChroma(l: number, c: number, h: number): number {
  let chroma = c;
  while (chroma > 0 && !inGamut([l, chroma, h])) chroma = Math.max(0, chroma - 0.002);
  return chroma;
}

export function luminance(color: Oklch): number {
  const [r, g, b] = oklchToLinearSrgb(color).map((value) => Math.min(1, Math.max(0, value))) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Oklch, b: Oklch): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const formatOklch = ([l, c, h]: Oklch): string =>
  `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${Number(h.toFixed(1))})`;

/** "#rrggbb" to OKLCH; the hue is 0 for a grey. */
export function hexToOklch(hex: string): Oklch {
  const channel = (offset: number): number => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const r = channel(1);
  const g = channel(3);
  const b = channel(5);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const chroma = Math.hypot(a, bb);
  const hue = chroma < 1e-6 ? 0 : ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
  return [lightness, chroma, hue];
}
