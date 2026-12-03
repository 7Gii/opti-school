---
name: design-system
description: Système de design d'opti-school. Utiliser ce skill avant tout travail visuel, nouveau composant, nouvel écran, thème, jeton, couleur, typographie, espacement, mode sombre, couleur de marque de l'école, ou dès qu'une demande parle de "design", "look", "style", "charte", "maquette" ou "plus moderne". Il impose les jetons sémantiques, les 10 thèmes générés et contrôlés, la couleur de marque dérivée en jetons, et la procédure maquette, code, documentation.
---

# Design system opti-school

## Sources de vérité

1. `opti-web/scripts/themes.config.mjs` (10 thèmes : code, teinte, chroma ; paires de contraste).
2. `opti-web/scripts/generate-themes.mjs` -> `src/theme/themes/<code>.css` (ne jamais éditer à
   la main), `src/theme/tokens.css` (exposition à Tailwind).
3. `.ai/ui-ux.md` §2 et USR §10.

## Direction visuelle : « Cahier d'écolier » (29/11/2026)

Nostalgie de l'école, pastels, simple et minimaliste, jeune. Clair = feuille crème lignée écrite à
l'encre ; sombre = tableau noir écrit à la craie ; un thème = une fourniture (une encre et son
pastel). Quatre gestes seulement : `.paper`, `.highlight`, `.btn`, `.hand` (`.ai/ui-ux.md` §2).
Refuser : dégradés, ombres floues, illustrations, couleurs vives saturées, plus d'une note
manuscrite par écran, un cinquième geste décoratif.

## Règles

- Un composant ne lit que des jetons sémantiques ; un thème ne fait que les redéfinir.
- Nouveau jeton : ajouté au générateur (clair et sombre), à `tokens.css`, à `PAIRS` s'il porte du
  texte, puis `npm run themes:generate && npm run theme:check`.
- Statuts (`success`, `warning`, `danger`, `info`) : même teinte dans tous les thèmes.
- Couleur de marque de l'école (étape 0.8) : convertie en oklch, jetons `primary`,
  `primary-strong`, `primary-soft`, `pastel`, `pastel-fg`, `sidebar` dérivés et ajustés jusqu'à 4,5:1, sinon refus.
- Le logo de l'école s'affiche sur une tuile neutre identique dans tous les thèmes.

## Procédure

Maquette (Claude Design ou capture annotée) -> code avec les composants partagés -> captures
clair et sombre dans deux thèmes -> `ui-ux.md` mis à jour.
