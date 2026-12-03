---
name: ui-guidelines
description: Standards UI/UX d'opti-school (back-office responsive d'école et console Atlas). Utiliser ce skill pour toute création, modification ou revue d'écran, composant, formulaire, modale, tableau, navigation, icône, texte d'interface ou message d'erreur, même si la demande dit seulement "ajoute un champ" ou "corrige le bouton". Il garantit les combos recherchables, les icônes d'un registre unique, les jetons de thème, aucun statut porté par la seule couleur, le français et l'anglais, le responsive dès 360 px et aucune erreur technique visible.
---

# UI guidelines opti-school

Source de vérité : `.ai/ui-ux.md`. Les règles non négociables y sont listées (§1) ; les rappeler
à chaque écran :

- Jetons de thème seulement, contrôlés par `npm run theme:check`.
- Statut = libellé + couleur (`StatusBadge`), jamais la couleur seule.
- Combos recherchables, icônes de `src/icons.ts`, clés i18n FR et EN.
- Listes : `DataTable` commun (recherche, tri, pagination serveur, exports, filtre par année).
- Montants : `MoneyAmount` (devise de l'école), dates `jj/mm/aaaa`.
- Photos et téléphones des tuteurs selon la permission ; rien de personnel dans une URL.
- Responsive dès 360 px, tiroir sous 1024 px, focus visible, rôles ARIA.
- Erreurs : message traduit du code, jamais de détail technique.
- Écrans hors périmètre (Forum, Poste, Validation, Pénalités de retard, Dérogations, Transfert,
  Radiation) : ne pas les créer.
