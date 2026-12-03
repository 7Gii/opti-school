---
name: javascript-guidelines
description: Règles d'écriture du code JavaScript et TypeScript sur tous les paquets opti-school (API, web, scripts). Utiliser ce skill à chaque création ou modification d'un fichier .ts, .tsx, .js ou .mjs, même pour une ligne. TypeScript strict sans any, nommage anglais tiré du glossaire, commentaires en anglais qui expliquent le pourquoi, aucun émoji ni tiret cadratin, modules courts, async/await sans promesse flottante, erreurs typées, pas de console.log hors outils en ligne de commande.
---

# JavaScript / TypeScript guidelines opti-school

- TypeScript strict (`strict`, `noUncheckedIndexedAccess`), pas de `any`, pas de `!` non nul.
- Noms en anglais tirés de `.ai/glossary.md` ; `camelCase`, `PascalCase`, `UPPER_SNAKE_CASE`,
  fichiers en `kebab-case` (composants React en `PascalCase.tsx`).
- Commentaires en anglais, sur le pourquoi ; aucun émoji, aucun tiret cadratin ni
  demi-cadratin (contrôle CI).
- Un module = une responsabilité ; fonctions courtes ; imports de types avec `type`.
- `async`/`await`, aucune promesse flottante (`no-floating-promises`), erreurs typées
  (`AppError` côté API, `ApiError` côté web).
- Pas de `console` : logger pino côté API ; seuls les outils `src/db/*-cli.ts` et les scripts
  impriment.
- Données immuables par défaut (`const`, `toSorted`, copies).
- Formatage Prettier (`.prettierrc`), lint ESLint du paquet.
