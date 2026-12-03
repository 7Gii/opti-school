// OKLCH -> sRGB and WCAG contrast, shared by generate-themes.mjs and theme-check.mjs.
// Formulas: Bjorn Ottosson (OKLab), WCAG 2.1 relative luminance.

export function oklchToLinearSrgb(l, c, hDeg) {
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

export function inGamut(l, c, h) {
  return oklchToLinearSrgb(l, c, h).every((v) => v >= -0.0005 && v <= 1.0005);
}

/** Largest chroma <= c that stays inside sRGB at this lightness and hue. */
export function clampChroma(l, c, h) {
  let chroma = c;
  while (chroma > 0 && !inGamut(l, chroma, h)) chroma = Math.max(0, chroma - 0.002);
  return chroma;
}

export function luminance(l, c, h) {
  const [r, g, b] = oklchToLinearSrgb(l, c, h).map((v) => Math.min(1, Math.max(0, v)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const la = luminance(...a);
  const lb = luminance(...b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Parses "oklch(0.5 0.12 235)" into [l, c, h]. */
export function parseOklch(value) {
  const match = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value.trim());
  if (!match) throw new Error(`Not an oklch() colour: ${value}`);
  return match.slice(1, 4).map(Number);
}

export const fmt = ([l, c, h]) => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h})`;
