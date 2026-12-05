# opti-school - Global Rules

## OBLIGATION ABSOLUE - Lire `.ai/` avant toute action

> **Avant d'écrire du code, de répondre à une question, ou de faire quoi que ce soit sur ce projet, tu DOIS lire le dossier `.ai/` et son contenu.**
> **C'est une obligation sans discussion. Aucune exception.**

### Procédure obligatoire

1. **Lire `.ai/README.md`** pour comprendre l'index des fichiers.
2. **Lire les fichiers pertinents** selon la tâche :
   - Travail backend -> `context.md` + `rules.md` + `architecture.md` + `database.md` + `memory.md`
   - Travail frontend -> `context.md` + `rules.md` + `ui-ux.md` + `i18n.md` + `memory.md`
   - Question générale -> `context.md` + `rules.md` + `memory.md`
   - Analyse, modélisation, cadrage -> en plus, `specifications.md` (le USR, cible fonctionnelle) et `glossary.md`
   - Lot de développement -> en plus, `specifications.md` (user stories du lot), `delivery-plan.md` (détail du lot) et `test-plan.md` (recette)
3. **En cas de doute sur un fichier** -> le lire, ne JAMAIS supposer.

### Contenu du dossier `.ai/`

| Fichier | Raison d'existence |
|---------|-------------------|
| `specifications.md` | USR d'opti-school (29/11/2026) : acteurs, écrans, user stories US-01 à US-56, exigences non fonctionnelles, modèle de données, API, thèmes, déploiement, décisions. **La bible du projet.** Copie du document Claude Docs, qui reste la version éditée avec Gii. |
| `README.md` | Index du dossier, explique chaque fichier et quand le lire. |
| `context.md` | Contexte projet : qu'est-ce qu'**opti-school**, stack, structure, commandes, ports, environnement local Docker, avancement. |
| `architecture.md` | Monolithe modulaire, multi-tenant PostgreSQL (`public`, `tenant_<code>`), autorisation, audit, fichiers, messagerie, thèmes, structure des paquets, variables d'environnement. |
| `database.md` | Conventions de schéma et dictionnaire de données. |
| `rules.md` | Règles de code : English-first, nommage, qualité, audit, multi-tenant, auth, argent, déploiement Dokku, émulations, permissions, machines à états, données des élèves. |
| `ui-ux.md` | Standards UI/UX : thèmes, navigation par permissions, combos recherchables, registre d'icônes, formulaires, tableaux, accessibilité. |
| `i18n.md` | Français par défaut et langue de référence, anglais prêt. |
| `glossary.md` | Termes métier français -> identifiants anglais. |
| `delivery-plan.md` | Plan de livraison par lot : contenu, stories, recette, critères d'entrée et de sortie. |
| `test-plan.md` | Plan de recette numéroté (TP-xx), relié aux stories et aux lots. |
| `memory.md` | Décisions clés datées, problèmes connus, statut des migrations, décisions en attente. |

---

## RÈGLES CRITIQUES OPTI-SCHOOL

### Ne JAMAIS supprimer le dossier `.ai/`
Le dossier `.ai/` et ce fichier `CLAUDE.md` sont les **seules sources de vérité** du projet.
**Ne JAMAIS les supprimer, les déplacer, ou les ignorer.** En cas de doute, **demander à l'utilisateur**.

### English-first (priorité maximale)
Tout le code, les noms de variables, de fonctions, de fichiers, les descriptions d'audit log, les valeurs `code` (rôles `DIRECTOR`, `ACCOUNTANT`, permissions `PAYMENT_VALIDATE`, statuts `PENDING_VALIDATION`) doivent être en anglais. Le vocabulaire métier français se traduit par `.ai/glossary.md`. Voir `.ai/rules.md` §1.

### Base de données : anglais uniquement (règle inviolable)
Tout ce qui définit la base est en anglais, et uniquement en anglais : schémas, tables, colonnes, vues, index, contraintes, fonctions, déclencheurs, migrations, valeurs `code` et clés JSON stockées. Ni français, ni mélange des deux (`is_actif`, `date_paiement`, `qte` sont interdits). Seul le contenu affiché aux personnes (`name_fr`, saisies) peut être en français. Détail : `.ai/rules.md` §2.1.

### Audit logs et commentaires en anglais (obligatoire)
Les **commentaires de code** et les **audit logs** sont rédigés en **anglais, obligatoirement**, sans exception et sans émoji. La sortie console et les logs applicatifs suivent la même règle.

### Langue de travail
Dans l'environnement de travail (réponses aux développeurs, explications, comptes rendus), répondre en **français**, de façon **simple, claire et concise**, sauf si un développeur demande de changer de langue.

### Respecter la spécification (`specifications.md`)
Tout travail doit être conforme au USR. Rien ne doit être fait « à la va-vite ». Si une story est mal définie ou manque de détails, **demander des clarifications** avant de commencer. Une décision nouvelle de Gii est d'abord notée dans `memory.md`, puis reportée dans le USR (Claude Docs) et dans `specifications.md`.

### Données des élèves et du personnel
Les élèves sont des mineurs. Nom, photo, téléphone du tuteur, notes, absences, situation de paiement et salaire ne sortent jamais dans un log, un message d'erreur, une clé de cache partagée, un export non autorisé ni le stockage du navigateur. L'assistant IA ne reçoit que des agrégats. Un SMS ou un WhatsApp au tuteur ne porte que ce que son modèle déclare. Détail : `.ai/rules.md` §14.

### Refus par défaut et autorisation unique
Toute route est autorisée côté serveur par `authorize` (identité, rôle, mandat, action, périmètre de classe ou de section, module actif, état). Masquer un bouton ne suffit jamais. Jamais de test sur le nom d'un rôle dans un service : toujours une permission du registre. Un compte ne modifie jamais ses mandats ni son propre accès ; ses propres rôles, seulement avec `USER_SELF_ROLES` (directeur) et sans changer ses droits (décision du 05/12/2026). Détail : `.ai/rules.md` §12.

### Multi-tenant
Chaque école a son propre schéma PostgreSQL (`tenant_<code>`). Le schéma `public` ne contient que la plateforme (écoles, comptes Atlas, annuaire de connexion, catalogue des modules et des thèmes, crédit de messages). Ne jamais mélanger `public` et un schéma d'école dans une requête métier ; un seul helper (`withTenant`) pose le `search_path`. Voir `.ai/architecture.md` §2.

### Argent et caisse (règle inviolable)
Montants en `NUMERIC(14,2)` avec leur devise ISO 4217 (`GNF` par défaut), jamais en flottant. Reçus numérotés sans trou, par école et par année. Aucun paiement, aucune dépense, aucun mouvement de caisse n'est supprimé ni modifié après validation : on annule par une contre-passation motivée et auditée. Détail : `.ai/rules.md` §16.

### Intégrité des données et écriture en base (règle inviolable)
Avant toute écriture en base (code, migration de données, seed, import, correction, requête manuelle ou d'un agent IA) : lire le schéma **réel** ; n'inventer aucune valeur ; écrire en **une seule transaction** ; **valider le payload avant** d'écrire (`--dry-run` hors code) ; **relire après** (`RETURNING`, comptes, orphelins) ; ne **jamais** contourner une contrainte. Détail : `.ai/rules.md` §15.

### Audit obligatoire sur toute mutation
Toute création, modification, suppression logique, transition d'état, changement de droits ou de mandat, publication de paramètre, export, encaissement, validation et annulation DOIT écrire un audit log (append-only) avec `created_by` / `updated_by`. Un handler mutant sans audit est un **bug**. Voir `.ai/rules.md` §4.

### Statuts, paramètres et conservation
Chaque objet à statuts a sa machine à états centralisée : transition par méthode de service sous verrou, motif quand il est exigé. Barèmes, échéances, pénalités, règles RH et seuils de passage sont des paramètres de l'école et de l'année, modifiables, jamais des constantes. Aucune suppression physique de donnée métier : on désactive, on archive, on contre-passe. Détail : `.ai/rules.md` §13.

### Déploiement : Dokku (obligatoire)
Toute mise en préproduction ou en production passe par **Dokku**, sur une VM Google Cloud (GCP uniquement) : apps `opti-api` et `opti-web` construites depuis leur `Dockerfile`, `opti-db` et `opti-redis` par les plugins Dokku, `opti-clamav` en production, configuration par `dokku config:set`, HTTPS par Let's Encrypt, migrations appliquées au démarrage. Le préfixe `opti-` est obligatoire (hôte partagé). Détail : `.ai/rules.md` §7 et `deploy/dokku/`.

### Environnement de développement local : Docker Compose
Seuls les services d'infrastructure (PostgreSQL, Redis, ClamAV facultatif) tournent dans Docker via le `docker-compose.yml` racine ; les applications tournent sur l'hôte avec rechargement à chaud. Ports : PostgreSQL 5570, Redis 6510, API 3320, web 5320. Détail dans `.ai/context.md`.

### Émulations
Comptes de test, e-mails, SMS et WhatsApp simulés, stockage local, antivirus facultatif sont des émulations déclarées dans `opti-api/src/config/emulation.ts` et pilotées par `APP_STAGE` : `APP_STAGE=production` les retire toutes. Voir `.ai/rules.md` §11.

### Typographie
Aucun émoji dans le code, les commentaires, les logs, l'UI ou la documentation. Aucun tiret cadratin ni demi-cadratin : utiliser `-`. Contrôle en CI.

---

## SKILLS OBLIGATOIRES

| Skill | Quand l'utiliser |
|-------|-----------------|
| `ui-guidelines` / `reactjs-guidelines` | **Obligatoire** pour tout travail touchant l'UI/UX : composants React, styles, modales, formulaires, tableaux ; combos recherchables, icônes du registre unique, navigation par permissions. |
| `nodejs-guidelines` | **Obligatoire** pour le backend Node.js et Express (couches, API REST `/api/v1`, autorisation, audit, `withTenant`). |
| `database-conventions` | **Obligatoire** pour toute modification ou création de schéma PostgreSQL (champs d'audit, `is_active`, UUID, deux jeux de migrations, montants). |
| `javascript-guidelines` | **Obligatoire** pour tout code JS/TS, sans **aucun émoji**. |
| `design-system` | **Obligatoire** pour tout travail visuel : jetons, 10 thèmes, couleur de marque de l'école, mode sombre, maquette d'un nouvel écran. |

### Règles d'application

1. **Travail Frontend (React)** -> `reactjs-guidelines` + `ui-guidelines` + `javascript-guidelines` ; `design-system` dès que le style, le thème ou la forme d'un écran changent.
2. **Travail Backend (Node.js / PostgreSQL)** -> `nodejs-guidelines` + `database-conventions` + `javascript-guidelines`.
3. Les skills vivent dans `.claude/skills/` et renvoient aux fichiers `.ai/`. Si un skill et un fichier `.ai/` divergent, le fichier `.ai/` fait foi : corriger le skill et le noter dans `.ai/memory.md`.
