// The 10 themes of opti-school, identity "Cahier d'ecolier" (decision of 29/11/2026): each
// theme is a school supply, an ink (hue, chroma) and its pastel. The CSS of each theme is
// generated from this list (npm run themes:generate) and checked by theme:check.
export const THEMES = [
  { code: 'encre', hue: 262, chroma: 0.13, pastel: 0.075 },
  { code: 'violette', hue: 305, chroma: 0.13, pastel: 0.075 },
  { code: 'gomme', hue: 5, chroma: 0.13, pastel: 0.075 },
  { code: 'recre', hue: 38, chroma: 0.14, pastel: 0.085 },
  { code: 'crayon', hue: 80, chroma: 0.12, pastel: 0.1 },
  { code: 'surligneur', hue: 112, chroma: 0.13, pastel: 0.13 },
  { code: 'tableau', hue: 160, chroma: 0.11, pastel: 0.075 },
  { code: 'craie', hue: 205, chroma: 0.1, pastel: 0.065 },
  { code: 'cartable', hue: 55, chroma: 0.07, pastel: 0.05 },
  { code: 'ardoise', hue: 250, chroma: 0.035, pastel: 0.025 },
];

// Pairs measured by theme:check: [foreground, background, minimum ratio]. Text 4.5:1, borders
// of inputs and the focus ring 3:1 (USR section 10, WCAG 2.1 AA). The ruled lines and the
// margin line of the paper are decoration and carry no text.
export const PAIRS = [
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
