# Contexte - opti-school

## 1. Le produit

opti-school est une application de gestion d'école multi-établissements, réécriture de
WM-SCHOOL (vue sur l'école G.S IBRASY, Guinée, GNF). Chaque école est un tenant. Les modules :
pilotage, élèves (inscription, réinscription, repêchés), frais et recouvrement, encaissement et
caisse, dépenses, personnel, RH et paie, cantine et garderie, transport, scolarité (notes,
bulletins, appel), plateforme (inscription libre `/register`, console Atlas, thèmes, fichiers,
messagerie). Cible fonctionnelle : `specifications.md`.

Utilisateurs : directeur, comptable, enseignant, personnel non enseignant, chauffeur côté école ;
opérateur de plateforme dans Atlas. Les parents n'ont pas de portail : ils reçoivent SMS et
WhatsApp (Brevo, crédit acheté par l'école sur le compte global).

## 2. Stack

| Couche | Choix |
|---|---|
| API | Node.js 24, Express 5, TypeScript strict, `pg` (SQL à la main, migrations SQL numérotées), zod, pino |
| Web | React 19, Vite, TypeScript, Tailwind 4, React Router, TanStack Query, Zustand, i18next |
| Base | PostgreSQL 16, schéma `public` + un schéma `tenant_<code>` par école |
| Cache | Redis 7 (sessions, limiteur, cache tenant, verrous des tâches) |
| Fichiers | Bucket GCS de SST, préfixe `opti-school/` ; pilote `local` en développement |
| Messages | Brevo (e-mail, SMS, WhatsApp), simulés hors production |
| Déploiement | Docker (un `Dockerfile` par paquet) + Dokku sur VM GCP |

## 3. Structure du dépôt

```text
opti-school/
  CLAUDE.md  README.md  docker-compose.yml  .nvmrc  .gitleaks.toml
  .ai/                      cette documentation
  .claude/skills/           skills obligatoires (repris de SST, adaptés)
  docker/postgres/init.sql  extensions pg_trgm, unaccent
  deploy/dokku/             setup.sh, README.md, OPERATIONS.md
  .github/workflows/ci.yml
  opti-api/                 API Express (src/, migrations/public, migrations/tenant, test/)
  opti-web/                 app React (src/, scripts/theme-check.mjs, scripts/i18n-check.mjs)
```

## 4. Environnement local

Prérequis : Node 24 (`nvm use`), Docker.

| Service | Port hôte |
|---|---|
| PostgreSQL 16 (Docker) | 5570 |
| Redis 7 (Docker) | 6510 |
| ClamAV facultatif (Docker, profil `antivirus`) | 3311 |
| API (hôte) | 3320 |
| Web (hôte) | 5320 |

```bash
docker compose up -d --wait
cd opti-api && cp .env.example .env && npm install
npm run migrate                 # public, puis tenant de chaque école
npm run seed                    # école DEMO (hors production)
npm run dev                     # http://localhost:3320/health
cd ../opti-web && cp .env.example .env && npm install && npm run dev   # http://localhost:5320
```

## 5. Commandes

| Paquet | Commande | Effet |
|---|---|---|
| opti-api | `npm run dev` | API en rechargement à chaud |
| opti-api | `npm run migrate` | migrations `public` puis `tenant` |
| opti-api | `npm run seed` | école `DEMO` provisionnée (refusé en production) |
| opti-api | `npm run seed:students` | environ 50 élèves fictifs par classe de `DEMO`, avec tuteur et portrait dessiné (`-- --dry-run` vérifie sans écrire, `-- --per-class=30` change la taille ; refusé en production) |
| opti-api | `npm test` / `npm run test:integration` | unitaires / intégration (base réelle) |
| opti-api | `npm run admin -- <cmd>` | outil d'exploitation (`storage-check`, `create-platform-user`) |
| opti-web | `npm run dev` | app web |
| opti-web | `npm run theme:check` | contraste des 10 thèmes, clair et sombre |
| opti-web | `npm run i18n:check` | mêmes clés en FR et EN |
| les deux | `npm run typecheck`, `npm run lint`, `npm run build` | contrôles de la CI |

## 6. Avancement

| Lot | État | Date |
|---|---|---|
| Lot 0, étape 0.1 : squelette du dépôt (règles, API, web, infra, CI, Dokku) | Fait | 29/11/2026 |
| Lot 0, étapes 0.3 à 0.9 : connexions, permissions, fichiers, console Atlas, inscription libre, messagerie et crédit, identité de l'école, années et classes, composants communs | Fait | 29/11/2026 |
| Lot 0, étape 0.2 (dépôt, préproduction) | Reportée par Gii | - |
| Lot 1 : élèves, tuteurs, inscriptions, matricule, formulaire d'inscription et photo, import Excel, liste, dossier, modification | Fait | 29/11/2026 |
| Lot 2 : frais et grilles, remises et prorata, paiement rapide et reçus, validation, caisse, recouvrement, rappels et pénalités, tableau de bord financier | Fait | 29/11/2026 |
| Lot 3 : barèmes et périodes, enseignants, évaluations et notes, moyennes et décisions, bulletins PDF, appel et présences, réinscription et admis sous réserve | Fait | 29/11/2026 |
| Lot 4 : dépenses (types, saisie, validation, analyse, rapport mensuel), fiches du personnel, paie mensuelle et bons d'avance | Fait | 29/11/2026 |
| Lot 5 : règles RH versionnées par année, horaires du personnel, pointage (QR du jour, saisie motivée du bureau, justifications), historique, amendes reprises par la paie en mode application, écran des mandats | Fait (QR code dessiné par `uqr`, accordé par Gii le 30/11/2026) | 30/11/2026 |
| Lot 6 : cantine et garderie (tarifs, abonnements, pointage du jour), signalements des parents, transport (flotte, zones, trajets et arrêts, abonnements, carburant, entretien, vue du chauffeur) ; le dû des services passe par le paiement rapide | Fait | 30/11/2026 |
| Lot 7, étape 7.1 : galerie de l'école | Fait | 30/11/2026 |
| Lot 7, étape 7.2 : assistant | En attente de Gii (SDK, clé, accord sur l'envoi d'agrégats) | - |
| Lot 7, étape 7.3 : passage en production | Revue de sécurité du code faite ; déploiement en attente de l'étape 0.2 | - |
| Lot 7, étape 7.4 : clôture de l'année (contrôle et écran de préparation) | Fait | 30/11/2026 |
| Lot 7, étape 7.5 : recopie des classes de l'année précédente (classe par classe, sur confirmation, avec matières et frais) | Fait | 01/12/2026 |

Détail : `delivery-plan.md`.
