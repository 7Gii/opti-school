# Architecture - opti-school

> Cible technique. Le USR (`specifications.md` §6 à §12) décrit le besoin ; ce fichier décrit
> ce qui est construit et comment. Repris de l'architecture de SST, sans zone clinique.

## 1. Monolithe modulaire

Un dépôt, deux paquets déployables (`opti-api`, `opti-web`). L'API est un monolithe découpé en
modules (`src/modules/<module>`), chacun en couches `routes -> controller -> service ->
repository`. Un module ne lit jamais les tables d'un autre : il appelle son service.

## 2. Multi-tenant

| Schéma | Contenu |
|---|---|
| `public` | `schools`, `platform_users`, `platform_audit_logs`, `themes`, `module_catalog`, `login_directory`, `message_credit_ledger`, `schema_migrations` |
| `tenant_<code>` | toutes les données d'une école : `school_profile`, `users`, `audit_logs`, puis élèves, frais, paiements, etc. ; `schema_migrations` propre |

Code réalisé (étape 0.1) :

- `db/schema-names.ts` : `SCHOOL_CODE_PATTERN` (`^[A-Z][A-Z0-9_]{2,19}$`), `tenantSchemaFor`,
  `quoteTenantSchema` (seule porte d'entrée d'un nom de schéma dans du SQL).
- `db/connection.ts` : `inTransaction(schema, fn)` ouvre une transaction et pose
  `SET LOCAL search_path` (remis à zéro au `COMMIT` ou `ROLLBACK`). Importé seulement par `db/`
  (règle ESLint).
- `db/tenant.ts` : `withPublic(fn)` et `withTenant(tenant, fn)`, les deux seules portes pour le
  code métier.
- `db/migrate.ts` : deux jeux `migrations/public` et `migrations/tenant`, verrou consultatif
  `pg_advisory_xact_lock`, `migrateAll()` au démarrage (public puis chaque école
  `PROVISIONING`, `ACTIVE` ou `SUSPENDED`).
- `modules/schools/provisioning.service.ts` : `provisionSchool` en quatre transactions
  (école `PROVISIONING` + audit, schéma + migrations tenant, profil + audit, `ACTIVE` + audit).
  Un échec laisse l'école en `PROVISIONING`, visible dans Atlas.

À venir (étape 0.4) : middleware `resolveTenant` (école du jeton, cache Redis 60 s, refus
`SCHOOL_SUSPENDED`), en-tête `X-School-Code` réservé aux routes Atlas et de santé.

## 3. Requête HTTP

Chaîne cible : `helmet` -> `cors` -> `correlationId` -> `rateLimit` -> `authenticate` ->
`resolveTenant` -> `requireModule` -> `requirePermission` -> validation zod -> handler dans
`withTenant`. Réalisé : `helmet`, `cors`, `correlationId`, JSON, `routeNotFound`, `errorHandler`
(codes stables `{ code, message, details? }`).

Routes réalisées : `GET /health`, `GET /health/tenant` (`X-School-Code`),
`GET /api/v1/app-info`, `GET /api/v1/themes`, routes Atlas et routes d'école de la section 4.

## 4. Authentification et autorisation (étapes 0.3 et 0.4)

Voir `rules.md` §6 et §12. Briques communes (`common/auth/`, faites à l'étape 0.3) :

| Fichier | Rôle |
|---|---|
| `password.ts` | argon2id de `node:crypto` (Node 24), format PHC, politique 10 à 128 caractères |
| `tokens.ts` | access token JWT HS256 de 15 min (`kind`, `userId`, `schoolId`) |
| `sessions.ts` | refresh token opaque, haché dans Redis (30 jours), à usage unique, révocable par compte |
| `rate-limiter.ts` | 5 tentatives par 15 min par IP et par compte, `TOO_MANY_ATTEMPTS` + `Retry-After` |
| `one-time.ts` | code du second facteur (6 chiffres, 10 min, 5 essais) et liens à usage unique |
| `authenticate.ts` | `requirePlatformUser` : refuse tout jeton `SCHOOL_USER` sur `/atlas/*` |
| `common/mail/mailer.ts` | e-mail transactionnel Brevo (`textContent` et `htmlContent`), ou journal sous l'émulation `mailLog` |
| `common/mail/layout.ts` | `renderMail` : mise en page commune des e-mails (décision du 05/12/2026), HTML aux couleurs du thème `encre` (styles en ligne, valeurs échappées, liens http(s) seulement) et texte tirés du même contenu ; code à usage unique en grand, groupé par trois |
| `common/links.ts` | `schoolSignInUrl(code)` : connexion d'une école, `WEB_APP_URL/ecole/<code>`, lien des e-mails de l'école |
| `common/storage/picture.ts` | `reducePicture` : image envoyée (PNG, JPEG, WEBP, GIF, AVIF lus par leur signature) réduite et stockée en PNG ou JPEG ; refus `PICTURE_TYPE_REFUSED` ou `PICTURE_UNREADABLE` |

Routes Atlas (`modules/atlas-auth`, préfixe `/api/v1/atlas`) : `POST /auth/login` (mot de passe,
renvoie `mfaRequired` et `challengeId`), `POST /auth/mfa/verify`, `POST /auth/refresh`,
`POST /auth/logout`, `POST /auth/invitation/accept`, `POST /auth/forgot-password` (même 204 que
l'adresse ait un compte ou non, lien de 1 heure à un compte actif), `POST /auth/reset-password`
(lien à usage unique, ferme toutes les sessions), `GET /me` ; sous l'émulation `testAccounts`
seulement : `GET /auth/test-accounts`, `POST /auth/test-login`. Le refresh token ne voyage que
dans le cookie `opti_atlas_refresh` (`HttpOnly`, `SameSite=Strict`, chemin `/api/v1/atlas/auth`).
`requirePlatformUser` relit le compte à chaque requête : un opérateur désactivé est refusé tout
de suite (401), sans attendre la fin de son jeton de 15 minutes.

Opérateurs (décision du 05/12/2026, `modules/atlas-auth/operators.*`) : `GET /operators`,
`POST /operators` (invitation, lien de 3 jours), `POST /operators/:platformUserId/invitation`
(compte `INVITED` seulement), `POST /operators/:platformUserId/disable` et `/enable` (retour à
`ACTIVE`, ou `INVITED` sans mot de passe). Personne ne change son propre accès
(`OPERATOR_SELF_CHANGE`) ; la plateforme garde toujours un opérateur actif (`LAST_OPERATOR`,
sous verrou) ; une désactivation ferme les sessions ; un lien d'invitation ne rend jamais un
compte désactivé. Le premier opérateur d'une installation vient des variables
`ATLAS_BOOTSTRAP_*` (`bootstrap.service.ts`, au démarrage après les migrations, sous verrou
consultatif) : tant qu'aucun opérateur réel (hors `@opti.test`) n'existe, le compte est créé
`INVITED` et reçoit son lien ; tant qu'il n'a pas choisi son mot de passe, chaque démarrage
renvoie un lien ; ensuite les variables sont ignorées. `admin-cli create-platform-user` reste
disponible.

Comptes d'école (étape 0.4) :

| Fichier | Rôle |
|---|---|
| `common/auth/identifier.ts` | e-mail, seul identifiant à la connexion (décision du 04/12/2026), haché pour `public.login_directory` ; téléphone (E.164), coordonnée : un numéro saisi sans indicatif prend celui du pays de l'école (`SchoolContext.callingCode`), aucun pays par défaut |
| `common/auth/permissions.ts` | registre unique : permissions (module, classe, périmètres), matrice des 5 rôles, permissions prêtées par un mandat |
| `common/auth/authorize.ts` | `decide` et `authorize` : refus par défaut, module actif de l'école exigé |
| `common/auth/school-context.ts` | école de la session lue dans `public.schools`, cache Redis 60 s |
| `common/auth/authenticate.ts` | `requireSchoolUser` (école du jeton, `SCHOOL_SUSPENDED`, compte actif, rôles et mandats en vigueur), `requirePermission` (écrit `ACCESS_DENIED` sur une permission sensible), `requireModule` |

Fiche du personnel et compte (décision de Gii du 30/11/2026) : aucune fiche en poste sans compte
et aucun compte invité sans fiche. `POST /staff` et `PATCH /staff/:id` rattachent le compte déjà
connu sous le téléphone ou l'e-mail de la fiche, sinon créent un compte invité avec le seul rôle de
base de la catégorie (`TEACHER` ou `NON_TEACHING_STAFF`), dans la transaction de la fiche
(`staff.service` : `insertStaffSheet`, `ensureAccount`) ; l'invitation part après la transaction.
La fiche porte l'e-mail du compte : `POST /staff` l'exige, et une fiche ancienne sans e-mail ni
compte connu répond `EMAIL_REQUIRED` à sa prochaine modification.
`POST /users` et `PUT /users/:id/roles` rattachent la fiche ouverte sous le téléphone, sinon en
créent une avec le corps `sheet` (`gender`, `jobTitle`, `phone` si le compte n'en a pas,
`sectionId` pour un enseignant) et répondent `STAFF_SHEET_REQUIRED` tant qu'il manque
(`staff/staff-account.service`). `GET /users` donne `staffMemberId`. Un téléphone ou un e-mail
tenu par un autre compte déjà rattaché répond `IDENTIFIER_TAKEN`.

Routes (`modules/auth`, `modules/users`, `modules/mandates`, préfixe `/api/v1`) :
`POST /auth/login` (renvoie `next` : `SESSION`, `MFA` ou `CHOOSE_SCHOOL` ; avec `schoolCode`, venu de
la page `/ecole/<code>`, seule cette école est essayée), `GET /auth/schools/:code` (public, limité :
nom d'une école ouverte pour sa page de connexion, sinon `NOT_FOUND`),
`POST /auth/choose-school`, `POST /auth/mfa/verify`, `POST /auth/refresh`, `POST /auth/logout`,
`POST /auth/forgot-password`, `POST /auth/set-password`, `GET /me`, `PATCH /me` (thème et mode),
`GET /users`, `POST /users` (invitation), `PUT /users/:id/roles`, `POST /users/:id/disable`, `/enable` et `/invitation` (jamais sur son propre compte ; un directeur actif reste toujours ; `PUT /users/:id/roles` sur soi-même avec `USER_SELF_ROLES` seulement, sans changer ses droits : décision du 05/12/2026), `GET /mandates`, `POST /mandates`,
`POST /mandates/:id/revoke` ; sous l'émulation `testAccounts` : `GET /auth/test-accounts`,
`POST /auth/test-login` (école `demo`). Cookie `opti_refresh`, chemin `/api/v1/auth`.

Le second facteur par e-mail est demandé au directeur et au comptable (hypothèse de `rules.md`
§6, à confirmer). Tout compte a un e-mail (décision du 04/12/2026, `tenant/0016`) : l'invitation
et le lien de mot de passe oublié partent toujours par e-mail, jamais par SMS.

### Fichiers (étape 0.5)

`common/storage/` : `storage.ts` (contrat `put` sans écrasement, `get`, `exists`, `remove`,
`signedDownloadUrl`, `ensureConfigured`, `checkAccess`, chaque appel derrière le coupe-circuit
de `breaker.ts`), `local.driver.ts` (développement : fichiers sous `STORAGE_LOCAL_DIR`, lien
signé HMAC servi par l'API), `gcs.driver.ts` (bucket de SST, `ifGenerationMatch: 0`, lien signé
V4), `keys.ts` (`opti-school/org/<code>/<classe>/<entité>/<id>/<fichier>.<ext>`, chaque segment
contrôlé), `file-type.ts` (type réel par signature : PDF, JPEG, PNG, DOCX, XLSX),
`antivirus.ts` (ClamAV `INSTREAM`).

Routes (`modules/files`) : `POST /files` (multipart : `dataClass`, `entity`, `entityId`,
`file`), `GET /files/:id/download-url`, `DELETE /files/:id`, `GET /files/usage`,
`GET /atlas/storage` (diagnostic en quatre étapes et consommation de chaque école) ;
`GET /files/local-download` sous l'émulation `localStorageDriver` seulement. Commande
`admin-cli storage-check`. La clé du bucket ne sort jamais de l'API.

### Console Atlas et inscription libre (étape 0.6)

Console (`modules/atlas`, préfixe `/api/v1/atlas`, `requirePlatformUser` sur toutes les routes) :
`GET /schools?search=&status=` (une ligne par école et le compte par statut), `GET /schools/:id`
(fiche : comptes, fichiers, volume, migrations, solde du crédit = somme du grand livre),
`POST /schools` (provisionnement puis directeur invité par lien), `PATCH /schools/:id`
(`status` `ACTIVE` ou `SUSPENDED` avec `reason` obligatoire, `enabledModules` ; les modules du
socle restent actifs ; `forgetSchool` applique le changement aux sessions aussitôt),
`GET /modules`, `GET /countries`, `GET /themes`, `PATCH /themes/:code` (le thème par défaut ne
se retire pas). Chaque action écrit `platform_audit_logs`.

Inscription libre (`modules/registration`, US-55) : `GET /auth/register/code-available?code=`
(60 essais par 15 min et par IP) et `POST /auth/register` (5 essais par 15 min, par IP et par
e-mail). C'est la seule façon d'ouvrir une école : Atlas n'en crée pas, et la page est toujours
ouverte, sans drapeau (décision du 04/12/2026). Provisionnement avec l'origine
`SELF_REGISTRATION` (`SEED` pour l'école DEMO ; `ATLAS` ne reste en base que pour les écoles
ouvertes avant) ; le directeur est actif avec le mot de passe choisi ; la réponse dit si l'e-mail de bienvenue est parti. En-tête
`Idempotency-Key` : la réponse est gardée 24 h dans Redis et rejouée, un envoi encore en cours
répond `REQUEST_IN_PROGRESS`. Tous les pays du catalogue sont ouverts, un autre est refusé
(`COUNTRY_NOT_OPEN`) ; `GET /app-info` les annonce (`selfRegistration.countries` :
`{ code, currencyCode }` par pays, pour montrer la devise avant la création). Le catalogue
`common/countries.ts` donne à l'école le fuseau, la devise et l'indicatif de son pays : le pays est
obligatoire à la création (`provisionSchool`, `COUNTRY_UNKNOWN` hors catalogue), il n'y a pas de
pays par défaut, et ni la devise ni le fuseau ne se saisissent (décision du 04/12/2026).
Captcha : Cloudflare Turnstile (décision du 05/12/2026). `GET /app-info` donne la clé du site
(`selfRegistration.captchaSiteKey`, `null` sous l'émulation `captchaOptional`) ; le web affiche
le widget (`components/Turnstile.tsx`, action `register`) et envoie `captchaToken` ;
`common/captcha/turnstile.ts` le vérifie auprès de `siteverify` après le limiteur
(`CAPTCHA_REQUIRED`, `CAPTCHA_FAILED`, `CAPTCHA_UNAVAILABLE` si Cloudflare ne répond pas : la
vérification ne s'ouvre jamais par défaut). Un jeton ne sert qu'une fois : le web en redemande un
après tout refus. Le code d'école est en minuscules (décision du 05/12/2026, `public/0006`) :
l'API abaisse un code tapé en majuscules (`normalizeSchoolCode`).

En local, `npm run dev`, `migrate`, `seed` et `admin` lisent `opti-api/.env`
(`--env-file-if-exists`).

### Dépenses, personnel et paie (Lot 4)

Modules `expenses` (`expense-type.service.ts`, `expense.service.ts`), `staff` et `payroll`.
Tout ce qui sort de la caisse écrit un `cash_movements` dans la transaction de son objet :
dépense à la validation, paie et avance à leur création, et un mouvement inverse à chaque
contre-passation. Les déclencheurs `guard_expense` et `guard_payroll_payment` interdisent de
réécrire une dépense validée ou les chiffres d'une paie. La paie verrouille la fiche
(`lockStaff`) pour qu'une paie et une avance de la même personne ne se croisent pas. Le salaire
n'est renvoyé par les routes du personnel qu'à qui a `PAYROLL_READ`.

### Galerie (Lot 7)

`modules/gallery` : `GET /gallery/photos?yearId=&classId=&scope=` (`GALLERY_READ`),
`POST /gallery/photos` (multipart, `GALLERY_MANAGE`), `POST /gallery/photos/:id/withdraw`. La
photo est redressée, réduite à 1600 px et rangée en JPEG sans métadonnées (classe `content`,
entité `gallery_photo`). `file.service.ts` accepte désormais des droits par entité
(`ENTITY_PERMISSIONS`) : une photo de galerie obéit à `GALLERY_*`, un bulletin reste à la
scolarité ; `downloadLinks` signe une page de fichiers avec un seul audit. Web : `/gallery`.

### Services : cantine, garderie, transport (Lot 6)

Le dû d'un service n'est jamais stocké. `services/service-periods.ts` (fonctions pures) donne les
périodes dues d'un abonnement (semaine coupée le dimanche, mois civil, trimestre de trois mois
civils, année d'un coup ; une période commencée est due en entier, jusqu'à la fin de
l'abonnement ou de l'année) et le montant d'une journée de garderie selon sa tranche.
`services/service-charges.ts` additionne les périodes au prix convenu, les jours de cantine
présents d'un abonnement au jour et les journées de garderie. `fees/dues.service.ts` ajoute une
ligne par service (type de frais du service de l'année, créé avec le premier abonnement par
`ensureServiceFeeType`) : le paiement rapide, la répartition par `fee_type_id`, le reçu et la
caisse fonctionnent sans changement ; `selectDues` prend désormais le fuseau de l'école. La grille,
le recouvrement, les rappels et les pénalités lisent la vue `enrollment_fee_lines`, qui ne voit pas
les services. `assertServiceNotOverpaid` refuse tout changement (fin d'abonnement, jour remis
absent, garderie retirée) qui laisserait un service devoir moins que ce qui est payé ou en attente.

Modules : `services` (`POST /subscriptions/query`, `POST /subscriptions`,
`POST /subscriptions/:id/end`, `GET /subscriptions/:id/follow-up` ; droit décidé selon le service),
`canteen` (`GET /canteen/settings`, `POST`/`PATCH /canteen/categories`, `PUT /canteen/classes`,
`PUT /daycare/brackets`, `POST /canteen/day/query`, `PUT /canteen/checkins`,
`PUT /daycare/checkins`, `POST /parent-reports/query`, `POST /parent-reports`,
`POST /parent-reports/:id/close` ; `CANTEEN_READ` / `CANTEEN_MANAGE`), `transport`
(`GET`/`POST`/`PATCH /buses`, `GET /transport/drivers`, `GET`/`POST`/`PATCH /bus-zones`,
`GET`/`POST`/`PATCH /bus-routes` avec les arrêts, `POST /transport/copy-tariffs`,
`GET /transport/my-routes` pour le chauffeur (`TRANSPORT_READ`, ses seuls trajets), `GET /buses/:id/logs`, `POST /buses/:id/fuel`,
`POST /buses/:id/maintenance`, `POST /fuel-logs/:id/cancel`, `POST /maintenance-logs/:id/cancel` ;
`TRANSPORT_MANAGE` ; la liste des abonnés, leur suivi et tous les trajets demandent
`TRANSPORT_OVERSEE`, que le chauffeur n'a pas). `staff.service.ts` porte `assertNotOwnSheet` :
personne ne change pour soi-même pointage, justification, horaire, salaire ni avance.
`year.service.ts` porte `assertYearOpen` (paie, avance, justification).

Web : `features/canteen` (`/canteen` pointage du jour, `/canteen/subscriptions`,
`/canteen/reports`, `/canteen/tariffs`), `features/transport` (`/transport` abonnements ou trajets
du chauffeur, `/transport/routes`, `/transport/fleet`), `features/services/SubscriptionsPanel.tsx`
(liste, abonnement, suivi, fin) partagé ; `/services` redirige vers `/canteen`.

### RH, horaires, pointage et mandats (Lot 5)

Module `hr` : `hr-rules.ts` (modèle, valeurs recommandées, normalisation, cohérence, écart entre
deux versions), `hr-rules.service.ts` (`rulesInForce` : dernière version de l'année, sinon de
l'année précédente, sinon valeurs recommandées ; publication sous verrou de l'année avec contrôle
de la version lue ; historique calculé par écart entre versions), `schedule.service.ts`. Routes :
`GET/PUT /hr/rules`, `POST /hr/rules/reset`, `GET /hr/changes` (`?yearId=`), `GET /hr/schedules`,
`PUT /staff/:id/schedule` (`HR_RULES_READ` / `HR_RULES_MANAGE`).

Module `clock` : `clock-day.ts` porte le calcul en fonctions pures (situation d'un jour, amendes
d'un mois avec rangs remis à zéro chaque mois, montant d'une amende en centimes `BigInt`, jours
ouvrés d'un mois) ; `clock-token.ts` signe le jeton du QR (HMAC de l'école et de la minute,
clé dérivée de `JWT_SECRET`, aléatoire par processus hors production ; un jeton vaut 3 minutes,
l'écran d'entrée le redemande toutes les 30 secondes) ; `clock.service.ts` lit les événements en vigueur, les horaires, les
justifications et les jours d'ouverture, puis calcule à la demande (rien n'est stocké). Un jour
sans aucune arrivée dans l'école est un jour fermé, jamais une absence. Routes : `GET /clock/me`,
`POST /clock/scan` (`CLOCK_SELF`), `GET /clock/qr`, `POST /clock`, `POST /clock/justifications`
(`CLOCK_MANAGE`), `GET /clock/staff`, `POST /clock/history/query` (`CLOCK_READ` ; les amendes
seulement avec `PAYROLL_READ`). La paie (`payroll.service.ts`) prend les jours ouvrés des règles,
expose le relevé du mois par personne et retient les amendes en mode `ENFORCEMENT` seulement, avec
la version des règles sur la paie.

Mandats : `GET /mandates` renvoie aussi les noms (titulaire, auteur, révocation) et les modules
mandatables actifs de l'école ; un compte ne révoque pas un mandat dont il est titulaire. Le
mandat `STAFF` prête aussi `CLOCK_READ`.

Web : `features/hr` (`/hr`, `/hr/schedules`, `/hr/changes`), `features/clock` (`/clock`,
`/clock/history`, `/clock/scan`, et `/clock/qr` plein écran hors de la coquille),
`features/mandates` (`/mandates`) ; `components/PageHeader.tsx` (titre et onglets d'un module).
`RequireSession` garde l'écran demandé (`state.from`, en mémoire) pour y revenir après la
connexion : le lien d'un QR scanné sans session n'est pas perdu.

### Scolarité (Lot 3)

Module `academics` : `scope.ts` donne les classes qu'un compte lit (toutes avec
`ACADEMICS_OVERSEE`, sinon celles de ses `teaching_assignments`) ; chaque service passe par
`readableClass`. `averages.ts` porte le calcul en fonctions pures ; `average.service.ts` calcule
une classe une fois (`computeClass`) pour les moyennes, les bulletins, la réinscription et les
admis sous réserve. Les bulletins sont rendus par `report-card.pdf.ts` (pdfkit) et rangés par
`uploadFile` ; leur lien de téléchargement vérifie en plus la classe pour un enseignant.

## 5. Audit

`common/audit/audit.ts` : `record(db, entry)` (journal de l'école) et `recordPlatform(db,
entry)` (journal de la plateforme), dans la transaction de la mutation. `audit_logs` et
`platform_audit_logs` refusent `UPDATE`, `DELETE` et `TRUNCATE` (déclencheur
`public.forbid_update_delete`). Acteur des tâches : `SYSTEM_ACTOR_ID`
(`00000000-0000-0000-0000-000000000000`).

## 6. Fichiers

USR §9 : bucket de SST, clé `opti-school/org/<code>/<classe>/<entité>/<id>/<fichier>.<ext>`,
pilotes `gcs` et `local`, ClamAV, liens signés 15 min. Variables déjà validées par
`config/env.ts` (`STORAGE_*`, `MANAGED_GCS_*`). Pilotes : étape 0.5.

## 7. Messagerie

Étape 0.7 (USR §12). Un seul compte Brevo pour la plateforme ; chaque école a son crédit.

| Élément | Rôle |
|---|---|
| `common/messaging/brevo.ts` | `sendMessage` : SMS (`/v3/transactionalSMS/send`, statut de remise rappelé sur `webUrl`) et WhatsApp (`/v3/whatsapp/sendMessage`, modèle approuvé obligatoire : `BREVO_WHATSAPP_TEMPLATE_IDS=TYPE=id,...`). Refus de Brevo = `MESSAGE_REFUSED` (définitif), panne = `SERVICE_UNAVAILABLE` (nouvelle tentative). Émulation `messagingLog` : rien ne part, le journal ne nomme que le type |
| `modules/messaging/template-kinds.ts` | registre des types de message et de leurs variables déclarées ; l'école réécrit le texte (`message_templates`), jamais la liste des variables (`TEMPLATE_VARIABLE_UNKNOWN`) |
| `modules/messaging/units.ts` | unités facturées : segments SMS (160/153, 70/67 hors alphabet GSM), 1 par WhatsApp ; calcul en centièmes |
| `modules/messaging/credit.service.ts` | solde = somme de `public.message_credit_ledger` sous verrou consultatif par école ; tarifs `public.message_rates` (pays, canal) ; recharge Atlas (une référence ne crédite qu'une fois) ; seuil d'alerte et e-mail aux comptes qui gèrent les réglages |
| `modules/messaging/message.service.ts` | `queueMessages` : rendu, numéros invalides écartés, refus `CREDIT_INSUFFICIENT`, puis débit, `message_logs` et `outbox_events` dans une seule transaction ; `processOutbox` (tâche toutes les 5 s, `FOR UPDATE SKIP LOCKED`, 3 tentatives, remboursement à l'échec) ; `recordDeliveryStatus` (webhook) |

Routes : `GET /school/messaging/credit`, `PUT /school/messaging/credit/alert`,
`GET /messaging/templates`, `PUT /messaging/templates/:code` (`body` nul = texte par défaut),
`POST /messages` (`dryRun` pour le coût estimé), `GET /messages`, toutes sous le module
`MESSAGING` ; `POST /messaging/webhooks/brevo?s=&m=&k=` (public, adresse signée par HMAC) ;
Atlas : `POST /atlas/schools/:id/credits`, `GET/PUT /atlas/message-rates`.

Un envoi et son remboursement portent l'identifiant du message en `reference` (index uniques
partiels) : un débit et au plus un remboursement par message. Seuls la mise en file et les
remboursements écrivent l'audit ; `SENT` et `DELIVERED` se lisent dans `message_logs`.

## 8. Thèmes

Identité « Cahier d'écolier » (`ui-ux.md` §2). `opti-web/scripts/themes.config.mjs` liste les 10 thèmes (code, teinte et chroma de l'encre, chroma du pastel).
`npm run themes:generate` écrit `src/theme/themes/<code>.css` (clair et sombre, luminosité du
primaire ajustée jusqu'à 4,7:1) ; `npm run theme:check` mesure 26 paires par thème et par mode
(520 mesures) en CI. `src/theme/tokens.css` expose les jetons à Tailwind (`bg-surface`,
`text-fg`, `bg-primary`...). `index.html` pose `data-theme` et `data-mode` avant le premier rendu ;
le store `stores/appearance.store.ts` garde le choix (localStorage) et l'applique à chaud. Couleur
de marque de l'école : étape 0.8.

Identité de l'école (étape 0.8, `modules/school`) : `PUT /school/brand` dérive de la couleur
(`#rrggbb`) un thème complet clair et sombre (`brand.ts`, même calcul que
`opti-web/scripts/generate-themes.mjs`, un test garde les deux alignés) et vérifie toutes les
paires de contraste ; sinon refus `BRAND_COLOR_REFUSED` (422) avec `details.reason`
(`COLOR_WITHOUT_HUE`, `CONTRAST_UNREACHABLE`). `dryRun` répond sans enregistrer (aperçu).
`PATCH /school` règle le nom, le thème par défaut et les thèmes permis (recopiés dans
`public.schools`). `POST /school/logo` réduit l'image (PNG, JPEG, WEBP, GIF ou AVIF, `reducePicture`) à 256 px en PNG et la
range en classe `branding` ; `GET /school/logo-url` sert le lien signé à tout compte. `GET /me`
porte `allowedThemes`, `brandTokens`, `hasLogo`. Côté web, le thème `marque` est une feuille de
style injectée depuis ces jetons (`theme/brand.ts`, seuls des `oklch()` y entrent) ; un compte
sans thème choisi suit la couleur de l'école (`themeCode` nul). Le téléchargement local répond
`Cross-Origin-Resource-Policy: same-site` pour que le web affiche les images de l'API.

### Structure de l'école et liste commune (étape 0.9)

`modules/structure` : `GET /years` pour tout compte de l'école (année de la barre haute),
`GET /sections` et `GET /classes` avec `CLASS_READ` (direction, comptable, enseignant, mandat
scolarité ; refusé au chauffeur et au personnel non enseignant) ;
création et changements réservés à `SCHOOL_SETTINGS_MANAGE`. Machine à états d'une année
(`year.service.ts`) : `PLANNED` vers `OPEN` si aucune autre n'est ouverte, `OPEN` vers `CLOSED`
avec motif, sous verrou ; `assertYearWritable` refuse toute écriture dans une année clôturée
(`SCHOOL_YEAR_CLOSED`) et sert aux lots suivants.

Clôture d'une année (étape 7.4, `year-closing.service.ts`) : `GET /years/:id/closing-check`
(`SCHOOL_SETTINGS_MANAGE`) relève les points dans l'ordre de l'opération, chaque module comptant
ses propres données (`countPendingPayments`, `countPendingExpenses`, `countOpenPeriods`,
`payrollClosingFigures`, `countNotReenrolled`). Reçus et dépenses en attente et périodes de notes
ouvertes bloquent ; paie du dernier mois, avances, réinscriptions et date de fin avertissent.
Une période ne bloque que si elle est active et que sa section a une classe active dans l'année :
ce sont les seules qui portent des notes et que l'écran des résultats d'une classe peut clôturer.
Une période retirée des règles (inactive, jamais clôturée) ou d'une section sans classe cette
année-là ne compte pas (correction du 01/12/2026, recette sur l'école RECETTE).
`POST /years/:id/close` reprend ce relevé sous le verrou des années (`lockYears`), dans la
transaction de la clôture (`applyYearStatus`), et refuse par `SCHOOL_YEAR_CLOSE_BLOCKED` (409,
`details.blockers` : codes et nombres, sans donnée personnelle). L'année suivante s'ouvre à la
main.

Recopie des classes (étape 7.5, `class-copy.service.ts`, `SCHOOL_SETTINGS_MANAGE`) :
`GET /years/:yearId/class-copy` rend le plan depuis l'année qui précède (`sourceYear`, `null`
pour la première année) : classes actives `READY`, `ALREADY_PRESENT` (même nom, sans la casse) ou
`LEVEL_INACTIVE`, nombre de matières et de lignes de frais repris, et types de frais `NEW`,
`EXISTING` ou `CONFLICT` (`planFeeTypeCopy`). Les matières ne suivent que si l'acteur a
`ACADEMICS_MANAGE` et hors d'une section dont une période est clôturée ; les frais que s'il a
`FEE_MANAGE` (`includesSubjects`, `includesFees`). L'échéance avance du nombre de mois entre les
deux débuts d'année ; au-delà de 120 jours hors de l'année cible, elle est vidée avec son rappel
et sa pénalité. `POST /years/:yearId/class-copy` (`{ sourceYearId, classIds }`) relit le plan sous
le verrou de l'année cible (`FOR UPDATE`, qui écarte les créations concurrentes), refuse une
source qui n'est plus l'année précédente (`CLASS_COPY_STALE`) ou une classe hors de cette source
(`CLASS_UNKNOWN`), puis crée dans la même transaction les types de frais, les classes, leurs
matières et leur grille, chacun avec son audit (`copiedFromClassId`, `copiedFromFeeTypeId`).

Duplication d'une classe dans son année (05/12/2026, `duplicateClass` dans
`class-copy.service.ts`, `SCHOOL_SETTINGS_MANAGE`) : `POST /classes/:classId/duplicate`
(`{ name, capacity? }`, capacité de la source si absente) crée sous le verrou de l'année (`FOR
UPDATE`, année clôturée refusée) une classe du même niveau, puis lui recopie les matières et leurs
coefficients (`ACADEMICS_MANAGE`, hors section dont une période est clôturée) et la grille de frais
sur les mêmes types de frais (`FEE_MANAGE`), avec les mêmes fonctions et le même audit que la
recopie (`copiedFromClassId`, description « same year »). Ni élèves ni enseignants. Réponse
`{ classId, name, subjectCount, feeCount }` ; `CLASS_EXISTS`, `LEVEL_INACTIVE`, 404 pour une classe
inconnue ou retirée.
Réponse `{ created, skipped, feeTypesCreated }`.

Modèle de toute liste (US-04), posé par `GET /classes` : `search`, `sort`, `direction`, `page`,
`pageSize` (10, 25, 50, 100) traités par le serveur, réponse `{ items, total }` ; le paramètre
`export` (`COPY`, `CSV`, `XLSX`, `PDF`, `PRINT`) renvoie toutes les lignes filtrées (10 000 au
plus) et écrit un audit `EXPORT`. Le web met en forme (`lib/export.ts`) : les bibliothèques
Excel et PDF ne sont chargées qu'au premier export, et un texte qui commence par `=`, `+`, `-`
ou `@` est neutralisé. `PATCH /me` accepte `menu` (`order`, `hidden`).

### Élèves (étape 1.1)

`modules/students` : `POST /students` (`STUDENT_MANAGE`) inscrit un nouvel élève dans une classe
et écrit ensemble l'élève, le tuteur, leur lien et l'inscription de l'année (`kind` `NEW`) ;
`GET /students/:id` (`STUDENT_READ`) rend le dossier ; `POST /guardians/lookup` retrouve un
tuteur par son numéro (dans le corps, jamais dans l'URL). Matricule selon
`school_profile.registration_number_mode` (`PATCH /school`, porté par `GET /me`) : `GENERATED`
donne année sur deux chiffres, rang sur quatre chiffres au moins et lettre de contrôle
(`registration-number.ts`, compteur `registration_number_sequences`, profil verrouillé pendant le
tirage) ; `FREE` exige un matricule saisi, rangé en majuscules. Un numéro de tuteur déjà connu
répond `GUARDIAN_EXISTS` avec `details.guardianId` : le formulaire rattache alors le tuteur
existant. L'audit d'un élève ne porte que des identifiants.

Étape 1.2 : `POST` et `DELETE /students/:id/photo` (`STUDENT_MANAGE`), `GET
/students/:id/photo-url` (`STUDENT_READ`, lien signé), `POST /students/photo-urls`
(`STUDENT_READ`, 1 à 100 identifiants dans le corps : les liens des photos d'une page de la liste en
cartes, un seul audit `READ` ; un élève inconnu ou sans photo est laissé de côté). La photo est réduite à 512 px, aplatie et
rangée en JPEG sans métadonnées, classe `students`. Web : `features/students`
(`/students`, `/students/new`), formulaire React Hook Form + zod ; le numéro du tuteur est
cherché à la sortie du champ et un tuteur connu est rattaché (`ChoicePills` rejoint les
composants communs).

Étape 1.3 : `POST /students/import` (`STUDENT_MANAGE`) reçoit `{ yearId, dryRun, rows }`, 1 000
lignes au plus, lues dans le navigateur (`import-file.ts` : Excel par `read-excel-file`, CSV, en-têtes
du modèle en français ou en anglais, dates et codes normalisés). `import.service.ts` vérifie chaque
ligne (zod, classe par son nom, numéro du tuteur, matricule selon le mode, doublon dans l'école ou
le fichier) ; `dryRun` n'écrit rien ; sinon les lignes valides sont créées dans une seule
transaction, les autres rendues avec leur raison (`field`, `code`). Un élève de mêmes nom, prénom
et date de naissance est refusé (`STUDENT_EXISTS`) : renvoyer un fichier ne crée pas de doublon.

Étape 1.4 : `POST /students/query` (`STUDENT_READ`) est la liste des élèves d'une année, sur le
modèle de `GET /classes` mais en `POST` : un nom ou un numéro cherché ne passe jamais dans une
URL (journaux des mandataires, historique du navigateur). Réponse `{ items, total, counts }`
(affichés, actifs, inactifs, internat) ; `export` audité avec les filtres. `PATCH /students/:id`
(`STUDENT_MANAGE`) change l'identité, le tuteur principal (partagé par la fratrie) et
l'inscription d'une année ouverte (classe de la même année, statut, internat) ; l'audit liste
`changedFields`, sans valeur personnelle. Web : `/students` (liste, compteurs, classe précédente
et suivante), `/students/:id` (dossier, photo, appel et WhatsApp du tuteur, modification).

### Finances (Lot 2)

`modules/fees` : types de frais et grille par classe (`FEE_READ`, `FEE_MANAGE`), remises et
prorata (`waiver.service.ts`, `WAIVER_GRANT`), et le dû (`dues.service.ts`, `GET
/enrollments/:id/dues`) lu dans la vue `enrollment_fee_lines` : rien n'est stocké, le dû suit la
grille, les remises, les pénalités et les reçus. `modules/payments` : `POST /payments`
(`PAYMENT_RECORD`) verrouille l'inscription (`FOR UPDATE`), refuse ce qui dépasse le reste (reçus
en attente compris), tire le numéro du reçu sous verrou et écrit le paiement, ses lignes et le
mouvement de caisse en attente ; `POST /payments/validate` (`PAYMENT_VALIDATE`) valide un lot ;
`POST /payments/:id/cancel` annule avant validation (`PAYMENT_RECORD`) ou contre-passe après
(`PAYMENT_REVERSE`, sortie de caisse) ; `POST /payments/query` liste. `modules/cash` : résumé et
journal (`PAYMENT_READ`), solde recalculé des mouvements validés. `modules/recovery` : agrégats
par section, classe et frais (`GET /recovery/overview`, et `GET /dashboard/finance` sous
`DASHBOARD_READ`), élèves par situation (`POST /recovery/students/query`), relances (`POST
/recovery/reminders`, `RECOVERY_REMIND`, `dryRun` pour le coût) et tâches quotidiennes
(`runDailyFeeTasks` : pénalités puis rappels, lancées toutes les heures par `startFeeScheduler`).
Les montants voyagent en chaînes décimales (`common/money.ts`, centimes en `BigInt`), jamais en
flottant. Web : `features/fees`, `features/payments` (`/payments`, `/payments/receipts`,
`/payments/cash`), `features/recovery` (`/recovery`), tableau de bord sur l'accueil
(`features/home/FinanceDashboard.tsx`).

## 9. Configuration

`config/env.ts` (zod) : valeurs locales par défaut, refus de démarrer en production sans
`JWT_SECRET` (32+), `STORAGE_DRIVER=gcs`, `MANAGED_GCS_BUCKET`, `BREVO_API_KEY`, `CLAMAV_HOST`,
`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`.
`config/emulation.ts` : drapeaux de `rules.md` §11, exposés par `/api/v1/app-info`.

| Variable | Défaut local | Rôle |
|---|---|---|
| `APP_STAGE` | `development` | émulations |
| `NODE_ENV` | `development` | `production` sur Dokku |
| `PORT` | 3320 | port de l'API (3000 dans l'image) |
| `LOG_LEVEL` | `info` | niveau des journaux pino |
| `DATABASE_URL`, `DATABASE_POOL_MAX` | `postgres://postgres:supersecret@localhost:5570/opti`, 10 | base (URL posée par `postgres:link`) |
| `REDIS_URL` | `redis://localhost:6510` | sessions, limiteur (posée par `redis:link`) |
| `CORS_ORIGIN`, `WEB_APP_URL` | `http://localhost:5320` | web |
| `API_PUBLIC_URL` | `http://localhost:3320` | adresse publique de l'API : liens du pilote `local`, webhook de Brevo |
| `JWT_SECRET` | aucun | jetons |
| `STORAGE_DRIVER`, `STORAGE_LOCAL_DIR`, `STORAGE_KEY_PREFIX` | `local`, `./storage`, `opti-school/` | fichiers |
| `MANAGED_GCS_BUCKET`, `MANAGED_GCS_KEY_JSON`, `STORAGE_URL_TTL_SECONDS`, `FILE_MAX_SIZE_MB` | -, -, 900, 10 | bucket de SST |
| `BREVO_API_KEY`, `BREVO_FROM`, `BREVO_SMS_SENDER`, `BREVO_WHATSAPP_SENDER`, `BREVO_WHATSAPP_TEMPLATE_IDS` | aucun | messages |
| `CLAMAV_HOST`, `CLAMAV_PORT` | aucun, 3310 | antivirus |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | aucun | Cloudflare Turnstile de `/register` ; la clé du site part au web par `/app-info` |
| `ATLAS_BOOTSTRAP_EMAIL`, `ATLAS_BOOTSTRAP_FIRST_NAME`, `ATLAS_BOOTSTRAP_LAST_NAME` | aucun | premier opérateur Atlas, invité au démarrage tant qu'aucun opérateur réel n'existe (noms exigés avec l'e-mail ; jamais de mot de passe) |
| `DEFAULT_THEME` | `encre` | thème de repli |
| `APP_VERSION` / `GIT_REV` | `dev` | version renvoyée par `/health` |
| `VITE_API_URL` (web, au build) | `http://localhost:3320` | adresse de l'API vue par le navigateur |

## 10. Déploiement

`rules.md` §7, `deploy/dokku/README.md`. Image API `node:24-bookworm-slim` multi-étapes,
utilisateur `node`, migrations copiées ; image web build Vite puis `nginx:1.27-alpine`
(`docker/nginx.conf` : assets en cache un an, `index.html` jamais, repli SPA).
