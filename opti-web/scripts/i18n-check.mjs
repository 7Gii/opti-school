// Same keys in French and English (i18n.md): exits 1 on a key missing in either language.
import { readFileSync } from 'node:fs';

const load = (lang) => JSON.parse(readFileSync(new URL(`../src/i18n/${lang}.json`, import.meta.url), 'utf8'));
const keys = (tree, prefix = '') =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

const fr = new Set(keys(load('fr')));
const en = new Set(keys(load('en')));
const missing = [...[...fr].filter((key) => !en.has(key)).map((key) => `en: ${key}`), ...[...en].filter((key) => !fr.has(key)).map((key) => `fr: ${key}`)];
if (missing.length) {
  console.error(`Missing keys:\n${missing.join('\n')}`);
  process.exit(1);
}
console.log(`i18n:check: ${fr.size} keys, French and English aligned`);
