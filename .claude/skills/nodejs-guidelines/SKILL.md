---
name: nodejs-guidelines
description: Conventions du backend opti-school en Node.js, Express 5 et TypeScript. Utiliser ce skill pour tout travail sur l'API, route, contrôleur, service, repository, middleware, authentification téléphone ou e-mail, sessions JWT et Redis, permissions et mandats, audit, machine à états, tâche planifiée, boîte d'envoi, Brevo (e-mail, SMS, WhatsApp), fichiers, configuration, Dockerfile de l'API, et tout accès PostgreSQL multi-tenant (withPublic, withTenant). L'invoquer même si la demande dit seulement "ajoute un endpoint" ou "corrige le reçu". Il impose les couches, le refus par défaut, l'audit sur toute mutation, les erreurs par code, la validation zod et les règles d'argent.
---

# Node.js / Express guidelines opti-school

## Avant de commencer

Lire `.ai/context.md`, `.ai/rules.md`, `.ai/architecture.md`, `.ai/database.md`,
`.ai/memory.md`, et les stories du USR concernées.

## Couches et squelette d'un module

```text
src/modules/<module>/
  <module>.routes.ts       Router Express, guards, appel du contrôleur
  <module>.controller.ts   validation zod, mapping requête/réponse
  <module>.service.ts      métier, transaction, autorisation, audit
  <module>.repository.ts   SQL seulement
  <objet>.status.ts        machine à états (si statuts)
  <module>.service.spec.ts tests unitaires
```

## Accès aux données

- `withTenant(req.tenant, (db) => ...)` pour une école, `withPublic(fn)` pour la plateforme ;
  chacun ouvre une transaction. Jamais de `search_path` ailleurs, jamais de schéma en dur.
- L'école vient du jeton (`resolveTenant`), jamais d'un paramètre du client.

## Autorisation

`requirePermission(PERMISSION, scopeResolver)` sur chaque route ; `authorize` dans le service
pour l'objet. Refus par défaut, même `NOT_FOUND` pour hors périmètre. Jamais de test sur un nom
de rôle.

## Audit

`record(db, entry)` dans la transaction de la mutation, `recordPlatform` pour Atlas. Description
en anglais, sans donnée personnelle. Un handler mutant sans audit est un bug.

## Argent

Montants en chaîne décimale (`NUMERIC` renvoyé en string par `pg`), jamais en `number` pour un
calcul ; reçus numérotés sous verrou ; contre-passation au lieu de modification
(`.ai/rules.md` §16).

## Validation et erreurs

zod à la frontière ; `AppError(code, status)` ; codes stables en anglais ; aucun message
technique pour l'utilisateur.

## Appels externes

Brevo, GCS, ClamAV : jamais dans une transaction ; par `outbox_events` et une tâche idempotente ;
délai, nouvelles tentatives, coupe-circuit.

## Configuration

Nouvelle variable : `config/env.ts` (zod, exigence en production), `.env.example`,
`.ai/architecture.md` §9. Nouvelle émulation : `config/emulation.ts` + test + `rules.md` §11.

## Tests

Unitaires sur les services ; intégration sur la base réelle (`npm run test:integration`) avec
tests négatifs (autre école, autre classe, rôle non autorisé, module inactif).

## Avant de livrer

`npm run typecheck && npm run lint && npm test && npm run test:integration && npm run build`.
