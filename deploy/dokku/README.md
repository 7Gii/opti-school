# Déploiement Dokku - opti-school

Seule cible de préproduction et de production (`.ai/rules.md` §7), reprise de SST. Hôte : une
VM Compute Engine (GCP uniquement), Ubuntu 24.04, disque chiffré.

## 1. Préparer l'hôte

1. VM 2 vCPU, 4 Go (+3 Go en production pour ClamAV), IP fixe, région `europe-west1`
   (hypothèse, à confirmer).
2. Installer Dokku (v0.38.x) et les plugins postgres, redis, letsencrypt.
3. DNS : `api.<domaine>` et `app.<domaine>` vers l'IP de la VM.

## 2. Créer les apps

```bash
API_DOMAIN=api.<domaine> WEB_DOMAIN=app.<domaine> \
LETSENCRYPT_EMAIL=<e-mail> APP_STAGE=staging bash deploy/dokku/setup.sh
```

Le script est idempotent : apps `opti-api`, `opti-web`, services `opti-db` (PostgreSQL 16, image
Debian) et `opti-redis`, liens, dossiers de build, domaines, ports, taille d'envoi, secret
`JWT_SECRET` (créé une seule fois), variables. Il dit ce qui manque, il ne l'invente jamais.

## 3. Déployer

Avant le premier déploiement, contrôler le builder de chaque app :

```bash
dokku builder:report opti-api    # attendu : build dir opti-api, selected dockerfile
dokku builder:report opti-web    # attendu : build dir opti-web, selected dockerfile
```

Un build qui part « from herokuish » (« Unable to select a buildpack », ou « unknown flag:
--build-arg » pour le web) veut dire que ces réglages manquent : relancer `setup.sh` (§2).

```bash
dokku git:sync --build opti-api <dépôt> main    # l'API d'abord : ses migrations tournent au démarrage
dokku git:sync --build opti-web <dépôt> main
dokku letsencrypt:enable opti-api && dokku letsencrypt:enable opti-web
dokku run opti-api node dist/db/seed.js          # préproduction seulement : école DEMO
```

Vérifier : `GET https://api.<domaine>/health`, `GET /health/tenant` avec `X-School-Code: demo`,
`GET /api/v1/app-info` (émulations à `false` en production).

## 4. Production

`APP_STAGE=production` retire toutes les émulations ; l'API refuse de démarrer sans
`JWT_SECRET` (32 caractères au moins), `STORAGE_DRIVER=gcs` et `MANAGED_GCS_BUCKET`,
`BREVO_API_KEY`, `CLAMAV_HOST`, `TURNSTILE_SITE_KEY` et `TURNSTILE_SECRET_KEY`.

Cloudflare Turnstile protège `/register` (décision du 05/12/2026). Dans le tableau de bord
Cloudflare, Turnstile, ajouter un widget en mode « Managed » pour le domaine du web, puis :

```bash
dokku config:set opti-api TURNSTILE_SITE_KEY=<clé du site> TURNSTILE_SECRET_KEY=<clé secrète>
```

La clé du site est publique : le web la lit dans `GET /api/v1/app-info`, sans nouveau build.

## 5. Fichiers : le bucket de SST

Même bucket GCS que SST (USR §9), objets sous `opti-school/org/<code>/...` :

1. Créer un compte de service propre à opti-school.
2. Lui donner `roles/storage.objectAdmin` sur le bucket **avec une condition IAM** limitée au
   préfixe : `resource.name.startsWith("projects/_/buckets/<bucket>/objects/opti-school/")`, et
   `roles/iam.serviceAccountTokenCreator` sur lui-même (liens signés).
3. `dokku config:set opti-api STORAGE_DRIVER=gcs MANAGED_GCS_BUCKET=<bucket> STORAGE_KEY_PREFIX=opti-school/`
   et, sans compte de service attaché à la VM, `MANAGED_GCS_KEY_JSON=<clé en base64>`.
4. Vérifier avec `dokku run opti-api node dist/db/admin-cli.js storage-check` (Lot 0, étape 0.5).
5. Messagerie : `dokku config:set opti-api BREVO_SMS_SENDER=... BREVO_WHATSAPP_SENDER=... BREVO_WHATSAPP_TEMPLATE_IDS=PAYMENT_REMINDER=12,...`, puis saisir les tarifs dans Atlas (Tarifs). `API_PUBLIC_URL` doit être l'adresse publique de l'API : Brevo y rappelle le statut des SMS.
6. Inscription libre : `/register` est toujours ouvert, à tous les pays du catalogue (`opti-api/src/common/countries.ts`), et c'est la seule façon d'ouvrir une école (Atlas n'en crée pas). Aucune variable à poser. Il n'y a ni pays ni indicatif par défaut : chaque école a le sien.

## 6. Antivirus (production)

Le réseau se pose avant `git:from-image` : `network:set` ne s'applique qu'au déploiement
suivant, et `git:from-image` déploie tout de suite. Les contrôles de Dokku sont coupés pour
ClamAV : il n'écoute qu'après le chargement de ses signatures (jusqu'à 6 minutes, selon le
`HEALTHCHECK` de l'image), bien après le délai du contrôle de port.

```bash
dokku apps:create opti-clamav
dokku domains:disable opti-clamav
dokku checks:disable opti-clamav
dokku network:create opti-internal
dokku network:set opti-clamav attach-post-create opti-internal
dokku network:set opti-api attach-post-create opti-internal
dokku git:from-image opti-clamav clamav/clamav:1.4
dokku config:set opti-api CLAMAV_HOST=opti-clamav.web CLAMAV_PORT=3310
```

Au premier démarrage, ClamAV télécharge ses signatures : il ne répond qu'après quelques
minutes (`dokku logs opti-clamav -t` affiche alors « clamd started »). L'API démarre sans lui ;
seul l'envoi de fichiers l'attend. ClamAV garde environ 1,5 Go de mémoire et en prend jusqu'au
double quand il recharge ses signatures : d'où les 3 Go de plus de la VM (§1).

## 7. Pas de déploiement par la CI

La CI (`.github/workflows/ci.yml`) ne fait que les contrôles. Le déploiement en préproduction et
en production est lancé à la main par Gii, selon le §3 (décision du 03/12/2026). `/health`
renvoie le commit déployé (`GIT_REV`, posé par Dokku).
