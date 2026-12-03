---
name: database-conventions
description: Conventions PostgreSQL d'opti-school pour toute création ou modification de schéma, table, colonne, index, contrainte, migration, seed ou requête SQL, dans public et dans les schémas tenant_<code>. Utiliser ce skill dès que la tâche touche la base, même indirectement ("ajoute un champ à l'élève", "stocke la date d'échéance", "on garde un historique des paiements"). Il garantit les quatre champs d'audit, is_active sur les référentiels, les clés UUID, le snake_case anglais du glossaire, les montants NUMERIC avec devise, les deux jeux de migrations public et tenant, les journaux append-only et la mise à jour de .ai/database.md.
---

# Database conventions opti-school

## Avant de commencer

Lire `.ai/database.md`, `.ai/architecture.md` §2 et `.ai/glossary.md`. Toute écriture de données
suit `.ai/rules.md` §15 (schéma réel lu, aucune valeur inventée, transaction unique, dry-run,
relecture). Toute modification de schéma met à jour `.ai/database.md` et `.ai/memory.md` §3.

## Règles de toute table

1. `created_at`, `created_by`, `updated_at`, `updated_by` sans exception (`UUID`, acteur ou
   `SYSTEM_ACTOR_ID`).
2. `is_active BOOLEAN NOT NULL DEFAULT TRUE` sur les référentiels ; jamais de `DELETE` métier.
3. Clé primaire `<entité>_id UUID DEFAULT gen_random_uuid()`.
4. Anglais uniquement, `snake_case`, termes du glossaire ; contenu affiché en `name_fr`.
5. Statuts en `VARCHAR` + `CHECK`, valeurs `UPPER_SNAKE_CASE` ; pas d'`ENUM`.
6. `DATE` -> `_on`, `TIMESTAMPTZ` -> `_at`, montants `NUMERIC(14,2)` + `currency_code CHAR(3)`.
7. Clés étrangères indexées, sans `CASCADE` ni `SET NULL` ; noms `fk_`, `uq_`, `ix_`, `ck_`, `tr_`.
8. Classe de données (`D0_PUBLIC` à `D4_AGGREGATED`) en `COMMENT ON TABLE`.
9. Journaux, grands livres, mouvements de caisse : append-only par `public.forbid_update_delete()`.
10. Unicité par contrainte (index partiel si besoin), jamais par un `SELECT` préalable.

## Deux jeux de migrations

- `opti-api/migrations/public/NNNN_x.sql` : plateforme.
- `opti-api/migrations/tenant/NNNN_x.sql` : appliqué à chaque école ; aucun nom de schéma,
  `public.` pour les objets de la plateforme.
- Une migration appliquée ne se modifie jamais ; un changement destructif se fait en deux temps.

## Requêtes

- Seulement dans un repository, toujours par `withTenant` ou `withPublic` (jamais
  `db/connection.ts`).
- Paramètres `$1`, jamais de concaténation ; `RETURNING` après chaque écriture.
- Lecture suivie d'une écriture dépendante : `SELECT ... FOR UPDATE`.

## Avant de livrer

Test d'intégration qui relit la base, `database.md` à jour, `memory.md` §3 à jour.
