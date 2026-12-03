// Contrast gate of the CI (USR section 10): measures every pair of PAIRS in every theme and
// mode of src/theme/themes/*.css; exits 1 on the first failure list.
import { readFileSync } from 'node:fs';

import { contrast, parseOklch } from './color.mjs';
import { PAIRS, THEMES } from './themes.config.mjs';

const failures = [];
let measured = 0;
for (const { code } of THEMES) {
  const css = readFileSync(new URL(`../src/theme/themes/${code}.css`, import.meta.url), 'utf8');
  const blocks = [...css.matchAll(/\[data-theme='([a-z]+)'\](\[data-mode='dark'\])?\s*\{([^}]*)\}/g)];
  if (blocks.length !== 2) failures.push(`${code}: expected a light and a dark block`);
  for (const [, , dark, body] of blocks) {
    const tokens = Object.fromEntries(
      [...body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, parseOklch(value)]),
    );
    const mode = dark ? 'dark' : 'light';
    for (const [fg, bg, min] of PAIRS) {
      if (!tokens[fg] || !tokens[bg]) {
        failures.push(`${code}/${mode}: missing --${fg} or --${bg}`);
        continue;
      }
      const ratio = contrast(tokens[fg], tokens[bg]);
      measured += 1;
      if (ratio < min) failures.push(`${code}/${mode}: --${fg} on --${bg} = ${ratio.toFixed(2)} < ${min}`);
    }
  }
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`theme:check: ${measured} pairs, ${THEMES.length} themes, light and dark, all pass`);
