# Règles de code et de collaboration - opti-school

> À lire avant toute action, avec `context.md`. Ces règles complètent `CLAUDE.md` et le USR
> (`specifications.md`). En cas de conflit, `CLAUDE.md` puis le USR l'emportent, et la
> divergence est notée dans `memory.md`. Elles reprennent les règles éprouvées de SST
> (`/Users/gilbertagbodamakou/Documents/DrYou/sst/.ai/rules.md`, lu le 29/11/2026), adaptées à
> un produit de gestion d'école : pas de zone clinique, mais des données de mineurs, de l'argent
> liquide et une caisse à tenir juste.

## 1. Langue

### 1.1 Dans le code (anglais obligatoire)

- Commentaires de code, audit logs, sortie console et logs applicatifs : anglais uniquement.
- Noms de variables, fonctions, classes, fichiers, dossiers, tables, colonnes, routes, clés de
  configuration, événements métier : anglais.
- Valeurs `code` des référentiels, statuts, permissions, rôles : anglais, `UPPER_SNAKE_CASE`
  (`DIRECTOR`, `ACCOUNTANT`, `PAYMENT_VALIDATE`, `PENDING_VALIDATION`).
- Messages d'API : codes d'erreur stables en anglais (`SCHOOL_SUSPENDED`), traduits côté
  client. Jamais de phrase en français codée en dur dans l'API.
- Le vocabulaire métier français du USR se traduit par `glossary.md` (élève -> `student`,
  tuteur -> `guardian`, frais -> `fee`, échéance -> `installment`, recouvrement -> `recovery`,
  repêché -> `conditional_pass`). Un terme absent du glossaire y est ajouté avant d'être codé.

### 1.2 Dans l'interface

- Français par défaut, anglais prêt (clés en anglais, aucun libellé en dur). Détail : `i18n.md`.

### 1.3 Dans l'environnement de travail

- Les réponses aux développeurs sont en français, simples, claires et concises.
- La prose de `.ai/` et de `CLAUDE.md` est en français, les identifiants restent en anglais.

### 1.4 Interdits typographiques

- Aucun émoji dans le code, les commentaires, les logs, les audit logs, l'UI et la doc.
- Aucun tiret cadratin (U+2014) ni demi-cadratin (U+2013) : utiliser `-`. Contrôle en CI (job
  `docs` de `ci.yml`) et à la main :
  `grep -rnP '[\x{2013}\x{2014}]' --include='*.{ts,tsx,js,md,json,sql,yml,sh}' .`

## 2. Nommage

| Élément | Convention | Exemple |
|---|---|---|
| Tables, colonnes, schémas | `snake_case` | `fee_installments`, `tenant_ibrasy` |
| Clés primaires | `<entité>_id` UUID | `student_id`, `payment_id` |
| Variables, fonctions TS | `camelCase` | `validatePayments` |
| Types, classes, composants React | `PascalCase` | `PaymentService`, `ThemePicker` |
| Constantes, valeurs `code`, permissions | `UPPER_SNAKE_CASE` | `PAYMENT_VALIDATE` |
| Fichiers et dossiers | `kebab-case` | `payment.service.ts` |
| Routes REST | pluriel, `kebab-case`, sous `/api/v1` | `/api/v1/fee-types/:feeTypeId` |
| Événements métier (outbox) | `Entity.Action` | `Payment.Validated`, `Installment.Overdue` |
| Clés i18n | `domaine.ecran.element` en anglais | `payments.quick.submit` |
| Variables d'environnement | `UPPER_SNAKE_CASE` | `DATABASE_URL`, `BREVO_API_KEY` |

Booléens préfixés par `is_` ou `has_`. Instants en `TIMESTAMPTZ` suffixés `_at`. Dates civiles
(échéance, naissance, jour d'appel) en `DATE` suffixées `_on`.

### 2.1 Base de données : anglais uniquement (règle inviolable)

- Tout ce qui définit la base est en anglais : schémas, tables, colonnes, vues, index,
  contraintes, séquences, fonctions, déclencheurs, noms des migrations, commentaires SQL, valeurs
  `code`, statuts, clés JSON, `action` et `entity` de l'audit.
- Ni français, ni mélange (`is_actif`, `date_paiement`, `montant_total`, `eleve_id` interdits),
  pas d'abréviation française (`qte`, `nb`, `num`).
- Seul le **contenu** destiné aux personnes peut être en français (`name_fr`, saisies, modèles de
  message). Un identifiant français trouvé est un bug, corrigé par une migration de renommage.

## 3. Qualité du code

- TypeScript strict partout (`strict`, `noUncheckedIndexedAccess`), pas de `any` sauf justifié.
- Backend en couches : `routes` -> `controllers` (validation, mapping) -> `services` (métier,
  transactions, audit, autorisation) -> `repositories` (SQL). Aucune requête SQL hors des
  repositories, aucune règle métier dans un contrôleur.
- Validation des entrées à la frontière (`zod`).
- Erreurs : `AppError` avec `code` stable et statut HTTP, un middleware unique. Jamais de stack
  ni de message technique pour l'utilisateur ; même réponse `NOT_FOUND` qu'un objet n'existe pas
  ou qu'il soit hors périmètre.
- Fonctions courtes, un rôle par module, un référentiel partagé pour les codes.
- Commenter le pourquoi, pas le quoi.
- Tests : unitaires sur les services (autorisation, transitions, calculs d'échéance, de
  pénalité, de prorata, de moyenne, de paie), intégration sur les routes critiques avec une base
  de test, tests négatifs d'accès systématiques (autre école, autre classe, rôle non autorisé).
  Pas de livraison d'un encaissement, d'un export ou d'un changement de droits sans test négatif.
- Pas de dépendance ajoutée sans raison écrite.

## 4. Audit obligatoire sur toute mutation

- Toute création, modification, suppression logique, transition d'état, changement de rôle ou
  de mandat, publication de paramètre, export, encaissement, validation, annulation et
  récupération de compte passe par `audit.record` et renseigne `created_by` / `updated_by`
  (ou `SYSTEM` pour les tâches).
- Entrée minimale : `action` (`CREATE`, `UPDATE`, `DELETE`, `STATUS_CHANGE`, `READ`, `EXPORT`,
  `LOGIN`, `LOGIN_FAILED`, `ACCOUNT_RECOVERY`, `PERMISSION_CHANGE`, `CONFIG_PUBLISH`,
  `ACCESS_DENIED`, `BACKDATE`, `REVERSAL`), `outcome` (`SUCCESS`, `DENIED`, `FAILED`), `entity`,
  `entity_id`, `actor_id`, `actor_kind` (`SCHOOL_USER`, `PLATFORM_USER`, `SYSTEM`),
  `data_class`, `description` en anglais, horodatage, `correlation_id`, `reason` quand la règle
  l'exige, ancien et nouveau statut pour une transition.
- Le journal est append-only : un déclencheur refuse `UPDATE` et `DELETE` sur `audit_logs`
  (chaque schéma d'école) et `platform_audit_logs` (`public`). Seul `audit.record` y écrit.
- Une mutation sans audit est détectée par la suite d'intégration (test de couverture d'audit,
  repris de SST) : toute route mutante appelée avec succès laisse une entrée sous son
  `correlation_id`.
- Le journal ne recopie jamais une note, un téléphone, une photo ni un salaire :
  `before_state` et `after_state` sont filtrés par classe de données (§14).

## 5. Multi-tenant et données

- Deux niveaux de schéma : `public` (plateforme : écoles, comptes Atlas, annuaire de connexion,
  catalogue des modules et des thèmes, crédit de messages, pays) et `tenant_<code>` (toutes les
  données d'une école). Jamais les deux dans une requête métier.
- L'école est résolue côté serveur depuis la session (`schoolId` du jeton), jamais depuis une
  valeur libre du client. L'en-tête `X-School-Code` ne sert qu'aux routes Atlas et de santé.
- Un seul helper applique le schéma : `withTenant(tenant, fn)` pose
  `SET search_path TO tenant_<code>, public` dans une transaction sur une connexion dédiée et
  le réinitialise à la libération ; `withPublic(fn)` pour la plateforme. Jamais de
  `search_path` global, jamais de nom de schéma concaténé à la main dans une requête métier.
- Deux jeux de migrations versionnées : `migrations/public/` et `migrations/tenant/` (appliqué à
  chaque école provisionnée et à la création d'une école). Une migration reste compatible avec
  la version précédente de l'API (changement destructif en deux temps).
- Toute ligne métier appartient à son école par son schéma ; aucun lien entre écoles.

## 6. Authentification et sécurité

- `NODE_ENV` (optimisations, format des logs) et `APP_STAGE` (`development`, `staging`,
  `production`) sont distincts. Les émulations dépendent d'`APP_STAGE` seulement.
- Identité : e-mail + mot de passe (décision du 04/12/2026). Tout compte d'école a un e-mail ;
  le téléphone (format E.164) est une coordonnée, jamais un identifiant. Mot de passe de 10 à
  128 caractères, haché en argon2id (`node:crypto`). Même réponse `INVALID_CREDENTIALS` pour un
  e-mail inconnu ou un mauvais mot de passe. Un compte dans plusieurs écoles choisit son
  école après la connexion (`/auth/choose-school`).
- Aucun pays par défaut (décision du 04/12/2026) : chaque école a son pays, dont découlent son
  fuseau, sa devise et l'indicatif donné à un numéro saisi sans préfixe dans l'école.
- Personne ne choisit le mot de passe d'un autre : invitation par lien à usage unique (3 jours),
  mot de passe oublié par lien d'1 h, sans dire si l'e-mail a un compte. Chaque acte est audité.
- Second facteur (**hypothèse à confirmer**) : code à 6 chiffres par e-mail, exigé pour les
  comptes Atlas ; pour les comptes d'école, selon la politique de l'école (défaut : directeur et
  comptable).
- Sessions : access token JWT court (15 min, HS256, `jose`) portant `kind` (`SCHOOL_USER` ou
  `PLATFORM_USER`), `schoolId`, `userId` ; refresh token opaque haché dans Redis, renouvelé à
  chaque usage, révocable. Désactivation d'un compte, retrait de rôle ou nouveau mot de passe
  coupent toutes les sessions.
- Limiteur Redis : 5 tentatives par 15 min par IP et par compte pour la connexion,
  l'inscription libre d'une école (`POST /auth/register`) et la demande de lien ;
  `TOO_MANY_ATTEMPTS` avec `Retry-After`. Limite générale sur `/api/v1` et limite des exports.
- Appels externes (Brevo, GCS, ClamAV) : délai maximal, nouvelles tentatives limitées, coupe-
  circuit ; un envoi différé passe par la boîte d'envoi (`outbox_events`), jamais par une attente
  dans la requête.
- Secrets : aucun dans git (`.env` ignoré, `.env.example` commenté), ni dans un journal. En
  préproduction et production, chaque secret vit dans `dokku config` et une copie au coffre.
- En-têtes et sessions : `helmet`, CSP stricte sur le web ; access token en mémoire, refresh
  token en cookie `Secure`, `HttpOnly`, `SameSite=Strict` limité aux routes d'auth ; aucun
  jeton dans le stockage du navigateur. Seuls le thème et le mode d'affichage y sont gardés
  (§14).
- Pièces jointes : bucket privé de SST, préfixe `opti-school/`, type réel contrôlé, 10 Mo,
  antivirus en production, lien signé de 15 min après contrôle d'autorisation (USR §9).

## 7. Déploiement : Dokku (obligatoire)

- Toute mise en préproduction ou production passe par Dokku sur une VM Compute Engine (GCP
  uniquement), pas d'autre orchestrateur. Le déploiement est lancé à la main par Gii
  (`deploy/dokku/README.md` §3) ; la CI ne déploie jamais (décision du 03/12/2026).
- Une app Dokku par application : `opti-api`, `opti-web`, construites par leur `Dockerfile`
  (`builder:set <app> build-dir <dossier>`), plus `opti-clamav` en production. Le préfixe
  `opti-` est obligatoire : l'hôte peut être partagé avec SST.
- Services : `dokku postgres:create opti-db --image postgres --image-version 16` (image Debian)
  puis `postgres:link` (`DATABASE_URL`), `dokku redis:create opti-redis` puis `redis:link`
  (`REDIS_URL`).
- Configuration par `dokku config:set`, secrets générés une seule fois par
  `deploy/dokku/setup.sh` (idempotent) et jamais réécrits.
- Migrations appliquées au démarrage de l'API ; un retour arrière est un redéploiement du commit
  précédent. HTTPS par `dokku-letsencrypt`, sauvegardes chiffrées quotidiennes
  (`postgres:backup-schedule` vers un bucket de sauvegarde séparé), restauration essayée chaque
  mois.
- Production : bucket, `BREVO_API_KEY`, antivirus et secrets exigés ; l'API refuse de démarrer
  s'il en manque un.
- CI : audit des dépendances, types, lint, tests, contraste des thèmes, clés i18n, scan des
  secrets, typographie. Aucun job de déploiement.

## 8. Git

- Commit et push uniquement sur demande explicite. Messages en anglais, format
  `type(scope): subject` (`feat(payments): add quick payment`).
- Ne jamais committer `.env`, `node_modules`, `dist`, données runtime, captures d'écran de
  WM-SCHOOL (elles contiennent des données réelles).

## 9. Skills obligatoires

| Skill | Tâche |
|---|---|
| `ui-guidelines` | Tout écran, composant, formulaire, modale, tableau, icône, texte d'interface. |
| `reactjs-guidelines` | Tout fichier `.tsx`, hook, store, navigation, client API. |
| `nodejs-guidelines` | Toute route, service, repository, middleware, auth, autorisation, tâche, accès tenant. |
| `database-conventions` | Toute table, colonne, index, migration, seed, requête SQL. |
| `javascript-guidelines` | Tout fichier `.ts` / `.js`, quel que soit le paquet. |
| `design-system` | Thèmes, jetons, couleur de marque, mode sombre, maquette d'un écran. |

## 10. Avant de livrer un changement

- `.ai/` lu et règles appliquées ; stories du USR citées ; scénarios de `test-plan.md` écrits et
  verts, colonne « État » mise à jour.
- Route protégée par `requirePermission` avec son périmètre ; test négatif écrit.
- Transition d'état passée par la machine à états de l'objet, motif exigé quand il le faut.
- Code, commentaires, logs et audit en anglais, sans émoji ni tiret cadratin.
- Toute mutation journalisée avec `created_by` / `updated_by`.
- Ciblage tenant vérifié (aucune donnée d'école dans `public`, aucun schéma en dur).
- Combos recherchables, icônes du registre commun, aucune couleur codée en dur (jetons de thème).
- Clés i18n FR et EN livrées ensemble.
- Migration écrite si le schéma change, `database.md` mis à jour.
- Écriture en base conforme au §15.
- Décision structurante notée dans `memory.md` avec la date.

## 11. Émulations (retirées en production)

Toute émulation est un drapeau de `opti-api/src/config/emulation.ts`, vrai en `development` et
`staging`, faux en `production`, sans autre interrupteur. Les clients lisent les drapeaux par
`GET /api/v1/app-info` (`{ stage, emulation }`).

| Émulation | Hors production | En production |
|---|---|---|
| `testAccounts` | école `demo`, un compte par rôle (`<role>@opti.test`), compte Atlas `atlas@opti.test`, sélecteur sur l'écran de connexion | routes non montées, comptes non créés |
| `mailLog` (sans `BREVO_API_KEY`) | e-mails simulés dans les journaux, liens et codes écrits dans les journaux | refusé : `BREVO_API_KEY` exigée |
| `messagingLog` (sans `BREVO_API_KEY`) | SMS et WhatsApp simulés dans les journaux, crédit débité quand même | refusé : Brevo exigé |
| `mfaOptional` | comptes `@opti.test` dispensés de second facteur | second facteur selon la politique |
| `localStorageDriver` | fichiers sur le disque de l'hôte (`STORAGE_DRIVER=local`) | refusé : `STORAGE_DRIVER=gcs` et `MANAGED_GCS_BUCKET` exigés |
| `antivirusOptional` | sans `CLAMAV_HOST`, pièce marquée `SKIPPED` et servie avec un avertissement | refusé : `CLAMAV_HOST` exigé |
| `captchaOptional` (sans les deux clés Turnstile) | `/register` sans vérification anti-robot, widget masqué | refusé : `TURNSTILE_SITE_KEY` et `TURNSTILE_SECRET_KEY` exigées |

Interdit : décider d'une émulation sur `NODE_ENV`, sur une variable du client (`VITE_*`) ou par
un test codé en dur. Nouvelle émulation : un drapeau, son test (faux en production), une ligne ici.

## 12. Populations, permissions et périmètre

- Deux populations, deux tables : comptes d'école (`<tenant>.users`) et comptes Atlas
  (`public.platform_users`). Le jeton porte `kind`. Une route d'école refuse un jeton
  `PLATFORM_USER` ; les routes `/atlas/*` refusent un jeton `SCHOOL_USER`.
- Rôles de base (USR §2) : `DIRECTOR`, `ACCOUNTANT`, `TEACHER`, `NON_TEACHING_STAFF`, `DRIVER`
  côté école ; `PLATFORM_OPERATOR` côté Atlas. Leur matrice de permissions, fixée dans le code,
  amorce chaque école.
- Ses propres droits : personne ne change son propre accès (désactivation) ni ses mandats. Ses
  propres rôles se changent seulement avec `USER_SELF_ROLES` (le directeur par défaut, jamais
  prêtée par un mandat) et sans changer ses droits : les permissions des rôles avant et après
  sont les mêmes (`OWN_RIGHTS_KEPT` sinon). Un directeur s'ajoute ou se retire donc d'autres
  rôles (Enseignant, Comptable...) et garde le sien ; seul un autre directeur peut le lui
  retirer (décision du 05/12/2026). Sans la permission : `USER_SELF_CHANGE`.
- Mandats (USR, « mandat RH », etc.) : une délégation datée de permissions supplémentaires d'un
  module, donnée par le directeur à un compte, révocable et auditée. Jamais sur son propre
  compte.
- Permissions : constantes anglaises dans un registre unique (`common/auth/permissions.ts`),
  chacune avec son module, sa classe de données et ses périmètres (`SCHOOL`, `SECTION`, `CLASS`,
  `SELF`). Un enseignant n'atteint que ses classes et ses matières.
- Décision unique : `authorize(actor, permission, resource)` combine identité, rôles et mandats
  actifs, périmètre, module actif de l'école et état de l'objet ; refus par défaut. Un refus sur
  une ressource sensible (salaire, export, journal d'audit) écrit `ACCESS_DENIED`.
- Séparation des tâches : un comptable n'annule ni ne valide seul un reçu qu'il a lui-même
  antidaté au-delà du seuil de l'école ; l'annulation d'un paiement validé exige un motif et la
  permission `PAYMENT_REVERSE` (directeur par défaut).
- Les menus de l'app web sont construits depuis les permissions renvoyées par l'API ; un menu
  caché ne remplace jamais le contrôle serveur.

## 13. Machines à états et paramètres

- Chaque objet à statuts (école, compte, inscription, paiement, dépense, période de notes,
  bulletin, appel, abonnement de service, paie mensuelle, message) a un module de statut unique
  (`<objet>.status.ts`) qui déclare statuts, transitions et permissions.
- Une transition est une méthode de service, dans une transaction, sous verrou
  (`SELECT ... FOR UPDATE`), qui relit le statut avant d'agir ; une transition devenue
  impossible répond par un code d'erreur stable.
- Motif obligatoire pour annulation, contre-passation, antidatage, réouverture d'une période,
  remise exceptionnelle, suspension d'un compte.
- Idempotence : un encaissement rejoué par le client porte un `Idempotency-Key` ; validations
  sous verrou ; `version` sur les écritures concurrentes.
- Barèmes, périodes, coefficients, seuils de passage et de repêché, échéances, pénalités,
  prorata, règles RH (retards, heures sup.), délai d'antidatage et seuils d'alerte de crédit
  sont des paramètres de l'école, par année scolaire, modifiables par le directeur (décision du
  29/11/2026) et versionnés ; jamais des constantes de code. Les valeurs par défaut sont celles
  de US-49 et du USR.
- Désactiver un module ou un paramètre ne supprime rien : nouveaux usages bloqués, historique
  lisible.

## 14. Classes de données et conservation

- Toute table et toute pièce jointe porte une classe de données :
  `D0_PUBLIC` (nom de l'école, logo, galerie publiée), `D1_OPERATIONAL` (classes, frais,
  emplois du temps, caisse agrégée), `D2_PERSONAL` (élèves, tuteurs, personnel : identité,
  téléphone, photo, notes, absences, situation de paiement), `D3_HR_PAYROLL` (salaires,
  avances, documents RH), `D4_AGGREGATED` (statistiques sans personne identifiable).
- D2 et D3 jamais dans un log applicatif, un message d'erreur, une clé de cache partagée, une
  notification non prévue par un modèle, l'assistant IA ni le stockage du navigateur.
- Messages aux tuteurs (SMS, WhatsApp) : seulement les variables déclarées par le modèle
  (prénom de l'élève, classe, montant dû, date, lien de bulletin) ; jamais de note détaillée dans
  un SMS ; le bulletin part en PDF par WhatsApp quand l'école l'a choisi (US-52).
- Assistant IA (US-06) : ne reçoit que des agrégats D4 ; aucun nom d'élève.
- Statistiques : calculées sur des vues agrégées dédiées.
- Exports : suivent les permissions de l'écran, audités `EXPORT` avec le périmètre.
- Conservation : aucune suppression physique ni automatique de donnée métier ; un élève, un
  personnel, une classe se désactivent ou s'archivent. Seuls les fichiers d'export expirent
  (7 jours, hypothèse du USR §9).

## 15. Intégrité des données et écriture en base (règle inviolable)

Reprise intégrale de SST `rules.md` §15, sans la zone clinique :

1. **Inspecter le schéma réel avant d'écrire** (`\d+`, `information_schema`, `pg_constraint`,
   puis les migrations, puis `database.md`) ; ne jamais deviner une colonne, un type ou un code.
2. **Aucune valeur inventée** : clés étrangères relues en base dans la même transaction et le bon
   schéma ; montants `NUMERIC` avec devise, jamais en flottant ; `NULL` pour une valeur absente ;
   bornes vérifiées à l'entrée (zod) et en base (`CHECK`) ; totaux et soldes recalculés côté
   serveur ; unicité par contrainte, jamais par un `SELECT` préalable ; aucune valeur de
   remplissage.
3. **Atomicité stricte** : une unité métier dans une seule transaction par `withTenant` ; aucune
   erreur avalée ; aucun appel externe (SMS, e-mail, fichier) dans la transaction ; l'audit et
   l'événement `outbox_events` dans la même transaction que la mutation.
4. **Valider avant d'écrire** : dans le code, payload complet validé avant la première écriture ;
   hors du code (seed, import, correction), mode `--dry-run` terminé par `ROLLBACK`, exécution
   réelle sur une base partagée seulement avec l'accord de Gii.
5. **Relire après écriture** : `RETURNING` dans le code ; comptes, totaux et orphelins hors du
   code, rapportés.
6. **Respect absolu des contraintes** : jamais de `DROP CONSTRAINT`, `NOT VALID`,
   `DISABLE TRIGGER` ni colonne rendue nullable pour faire passer une donnée.

## 16. Argent, reçus et caisse (propre à opti-school)

- Montants `NUMERIC(14,2)` avec `currency_code` (ISO 4217, `GNF` par défaut de l'école),
  transportés en chaîne décimale dans l'API, jamais en `number` JavaScript pour un calcul.
- Reçus numérotés sans trou par école et par année (`receipt_sequences` sous verrou, dans la
  transaction du paiement). Un numéro attribué n'est jamais réutilisé, même après annulation.
- Paiement : `PENDING_VALIDATION` -> `VALIDATED` (validation par lot, US-21) ou `CANCELLED`
  avant validation ; un paiement validé ne se modifie plus : il se contre-passe
  (`REVERSED`, mouvement de caisse opposé, motif, audit `REVERSAL`).
- Antidatage (date de paiement antérieure au jour) : motif, audit `BACKDATE`, au-delà du délai
  de l'école seulement par permission dédiée.
- Solde de caisse = entrées validées - sorties validées, recalculé, jamais stocké sans recalcul.
- Mobile money : mode de paiement et référence facultative, sans intégration d'opérateur.
- Crédit de messages : `public.message_credit_ledger` en append-only (achat, envoi, remboursement),
  solde calculé ; un envoi qui dépasse le solde est refusé (`CREDIT_INSUFFICIENT`).
