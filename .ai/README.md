# Dossier `.ai/` - Base de connaissances opti-school

> OBLIGATION DE LECTURE. Avant toute action sur ce projet (code, réponse, analyse,
> génération de fichiers), lire ce fichier puis les fichiers listés selon la tâche.
> La règle complète est dans `CLAUDE.md` à la racine. Aucune exception.

`.ai/` est, avec `CLAUDE.md`, la seule source de vérité documentaire d'opti-school
(gestion d'école multi-établissements, réécriture de WM-SCHOOL, code `opti`). Prose en
français, identifiants en anglais. Quand le code existe et diverge de cette documentation, le
code fait foi et la documentation est corrigée dans la même séance. Ne jamais supprimer,
déplacer ou ignorer ce dossier. Organisation reprise de SST.

## Organisation

| Fichier | Contenu | Quand le lire |
|---|---|---|
| `context.md` | Ce qu'est opti-school, stack, structure, environnement local, ports, commandes, avancement | Toujours |
| `rules.md` | Langue, nommage, qualité, audit, multi-tenant, auth, Dokku, git, émulations, permissions, machines à états, données des élèves, argent et caisse | Toujours |
| `memory.md` | Décisions datées, problèmes connus, statut des migrations, questions en attente | Toujours, en dernier |
| `specifications.md` | Le USR : acteurs, écrans, user stories US-01 à US-56, exigences non fonctionnelles, modèle de données, API, fichiers, thèmes, déploiement, décisions | Toute tâche fonctionnelle ou de lot |
| `delivery-plan.md` | Plan de livraison par lot et par étape, critères d'entrée et de sortie | Au début et à la fin de chaque lot |
| `test-plan.md` | Scénarios de recette TP-xx reliés aux stories et aux lots | Avant et à la fin de chaque lot |
| `architecture.md` | Monolithe modulaire, schémas `public` et `tenant_<code>`, auth, autorisation, audit, fichiers, messagerie, thèmes, structure des paquets, variables | Backend, structure, déploiement |
| `database.md` | Conventions obligatoires, dictionnaire par schéma, migrations | Backend, migrations |
| `ui-ux.md` | Règles d'interface, thèmes, composants communs, navigation par permissions | Frontend |
| `i18n.md` | Langues, clés, codes d'erreur, formats, contrôle `i18n:check` | Frontend, messages serveur |
| `glossary.md` | Termes métier FR -> EN | Avant de nommer quoi que ce soit |

## Ordre de lecture selon la tâche

- Backend : `context.md`, `rules.md`, `architecture.md`, `database.md`, `memory.md`.
- Frontend : `context.md`, `rules.md`, `ui-ux.md`, `i18n.md`, `memory.md`.
- Question générale : `context.md`, `rules.md`, `memory.md`.
- Lot de développement : en plus, `specifications.md`, `delivery-plan.md`, `test-plan.md`.
- Déploiement : `context.md`, `rules.md` §7 et `deploy/dokku/README.md`.

## Où vit chaque information

| Sujet | Fichier de référence |
|---|---|
| Stories, critères d'acceptation, décisions de Gii | `specifications.md` (copie du USR Claude Docs) |
| Découpage des lots | `delivery-plan.md` ; avancement dans `context.md` |
| Décisions prises en séance | `memory.md` §1 |
| Stack, ports, commandes | `context.md` |
| Tables et colonnes | `database.md` |
| Termes FR -> EN | `glossary.md` |
| Scénarios de recette | `test-plan.md` |
| Déploiement et exploitation | `rules.md` §7, `deploy/dokku/` |

## Entretien du dossier

- Toute décision structurante est consignée dans `memory.md` avec sa date.
- Tout changement de schéma met à jour `database.md` ; tout changement de stack, de port ou de
  commande met à jour `context.md`.
- `specifications.md` ne change que par une décision de Gii, d'abord notée dans `memory.md` et
  reportée dans le USR Claude Docs.
- À la fin de chaque lot : colonne « État » de `test-plan.md`, sections touchées
  d'`architecture.md`, `database.md`, `ui-ux.md`, avancement dans `context.md`.
- Les identifiants (US, TP, D) sont stables : on ne renumérote jamais, on ajoute.
