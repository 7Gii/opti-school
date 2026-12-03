---
name: reactjs-guidelines
description: Conventions React de l'application web opti-school (back-office de l'école et console Atlas). Utiliser ce skill dès qu'un fichier .tsx est créé ou modifié, ou que la tâche touche une page, un composant, un hook, un store, la navigation par permissions, le client API, un formulaire, un tableau, l'i18n côté client ou Vite, même si la demande dit seulement "ajoute une page". Il impose la structure par fonctionnalité, TanStack Query, les erreurs par code, l'absence de données personnelles dans le stockage du navigateur et les jetons de thème.
---

# React guidelines opti-school

## Structure

```text
opti-web/src/
  app/          App, router, navigation
  components/   composants partagés (AppShell, ModeSwitch, DataTable...)
  features/<module>/   pages, composants et hooks du module
  i18n/         fr.json, en.json
  lib/          client API, formats
  stores/       Zustand (apparence ; session à l'étape 0.4)
  theme/        tokens.css, themes/*.css (générés), themes.ts
  icons.ts      registre unique des icônes
```

## Règles

- Données serveur par TanStack Query (clé avec l'identifiant de l'utilisateur dès l'étape 0.4,
  cache vidé au changement de compte).
- Client API `lib/api.ts` : l'erreur porte le code de l'API, l'écran le traduit (`errors.<CODE>`).
- Stockage du navigateur : seulement thème et mode (`opti-appearance`) ; jamais un jeton, une
  donnée d'élève ou de personnel.
- Couleurs : jetons de thème uniquement (`bg-surface`, `text-fg-muted`...), jamais une couleur
  Tailwind brute.
- Icônes : `src/icons.ts` seulement.
- Formulaires : React Hook Form + zod ; tableaux : `DataTable` commun (étape 0.9).
- Menu construit depuis les permissions de `GET /me` (étape 0.4).
- Tests Vitest + Testing Library pour chaque page ; `npm run typecheck && npm run lint && npm test
  && npm run i18n:check && npm run theme:check` avant de livrer.
