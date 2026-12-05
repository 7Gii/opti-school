#!/usr/bin/env bash
# Prepares a Dokku host for opti-school (opti-api, opti-web, PostgreSQL 16, Redis 7). Run on the
# Dokku host as root. Safe to run again: existing items are kept, secrets are generated once and
# never overwritten. Adapted from deploy/dokku/setup.sh of SST.
#
#   API_DOMAIN=api.example.org WEB_DOMAIN=app.example.org \
#   LETSENCRYPT_EMAIL=ops@example.org APP_STAGE=staging bash deploy/dokku/setup.sh
#
# The apps carry the opti- prefix: the host may serve other projects (SST), whose apps must
# never be touched.
# LETSENCRYPT_EMAIL is optional: leave it empty on a local host without public DNS (OrbStack).
# APP_STAGE: staging (default) keeps the emulations (test accounts, messages in the logs, local
# files, no antivirus); production removes them and requires BREVO_API_KEY, the GCS bucket and
# the ClamAV antivirus. The script reports what is missing; it never invents it.
set -euo pipefail

: "${API_DOMAIN:?Set API_DOMAIN}"
: "${WEB_DOMAIN:?Set WEB_DOMAIN}"
APP_STAGE="${APP_STAGE:-staging}"
case "$APP_STAGE" in staging|production) ;; *) echo "APP_STAGE must be staging or production"; exit 1 ;; esac
SCHEME=http
[ -n "${LETSENCRYPT_EMAIL:-}" ] && SCHEME=https

API=opti-api
WEB=opti-web
DB=opti-db
REDIS=opti-redis

app() { dokku apps:exists "$1" >/dev/null 2>&1 || dokku apps:create "$1"; }
linked() { dokku "$1":linked "$2" "$3" >/dev/null 2>&1 || dokku "$1":link "$2" "$3"; }

# --- Apps and services ---------------------------------------------------------------
app "$API"
app "$WEB"
# Debian image, not alpine: the postgres plugin creates the TLS certificate with the openssl of
# the service image and hands it to uid 999, which the alpine image lacks (seen on SST).
dokku postgres:exists "$DB" >/dev/null 2>&1 || dokku postgres:create "$DB" --image postgres --image-version 16
dokku redis:exists "$REDIS" >/dev/null 2>&1 || dokku redis:create "$REDIS"
linked postgres "$DB" "$API"      # DATABASE_URL
linked redis "$REDIS" "$API"      # REDIS_URL

# --- Images: each app is built from its own folder, from the main branch --------------
# The builder is pinned to dockerfile: left to detection, Dokku falls back to herokuish as soon
# as it misses the Dockerfile (build-dir not applied), which fails far from the cause ("Unable to
# select a buildpack", or "unknown flag: --build-arg" on the web build options).
for name in "$API" "$WEB"; do dokku git:set "$name" deploy-branch main; done
dokku builder:set "$API" build-dir opti-api
dokku builder:set "$API" selected dockerfile
dokku builder-dockerfile:set "$API" dockerfile-path Dockerfile
dokku builder:set "$WEB" build-dir opti-web
dokku builder:set "$WEB" selected dockerfile
dokku builder-dockerfile:set "$WEB" dockerfile-path Dockerfile

# --- Domains and ports ---------------------------------------------------------------
dokku domains:set "$API" "$API_DOMAIN"
dokku domains:set "$WEB" "$WEB_DOMAIN"
dokku ports:set "$API" http:80:3000
dokku ports:set "$WEB" http:80:80
# Attachments (student photos, expense receipts, staff documents) go up to 10 MiB in one request
# body, above the 1 MB default of nginx (413 before the API ever sees them).
dokku nginx:set "$API" client-max-body-size 12m
if [ "$(dokku ps:report "$API" --deployed 2>/dev/null)" = true ]; then dokku proxy:build-config "$API"; fi

# --- Configuration: secrets are generated once ---------------------------------------
current() { dokku config:get "$API" "$1" 2>/dev/null || true; }
# Signs the access tokens. Rotating it invalidates the access tokens in flight, nothing else.
[ -n "$(current JWT_SECRET)" ] || dokku config:set --no-restart "$API" JWT_SECRET="$(openssl rand -base64 48)" >/dev/null
dokku config:set --no-restart "$API" NODE_ENV=production APP_STAGE="$APP_STAGE" CORS_ORIGIN="$SCHEME://$WEB_DOMAIN" >/dev/null
# Invitation and password reset links open the web app.
dokku config:set --no-restart "$API" WEB_APP_URL="$SCHEME://$WEB_DOMAIN" >/dev/null
# Public address of the API: download links of the local storage driver and the Brevo delivery
# webhook are built on it. Its default (localhost) breaks both on a host.
dokku config:set --no-restart "$API" API_PUBLIC_URL="$SCHEME://$API_DOMAIN" >/dev/null
if [ "$APP_STAGE" = production ]; then
  [ -n "$(current BREVO_API_KEY)" ] || echo "Production needs Brevo (e-mails, SMS, WhatsApp): dokku config:set --no-restart $API BREVO_API_KEY=<key> BREVO_FROM=\"opti-school <no-reply@<domain>>\" BREVO_SMS_SENDER=<name> BREVO_WHATSAPP_SENDER=<number>"
  [ -n "$(current CLAMAV_HOST)" ] || echo "Production needs the antivirus: deploy the opti-clamav app, then dokku config:set --no-restart $API CLAMAV_HOST=opti-clamav.web CLAMAV_PORT=3310 (README section 6)."
  [ -n "$(current TURNSTILE_SECRET_KEY)" ] || echo "Production needs Cloudflare Turnstile on /register: dokku config:set --no-restart $API TURNSTILE_SITE_KEY=<site key> TURNSTILE_SECRET_KEY=<secret key>"
fi
# First Atlas operator, invited at start-up while no real operator exists (OPERATIONS.md section 4).
[ -n "$(current ATLAS_BOOTSTRAP_EMAIL)" ] || echo "First Atlas operator: dokku config:set --no-restart $API ATLAS_BOOTSTRAP_EMAIL=<address> ATLAS_BOOTSTRAP_FIRST_NAME=<first name> ATLAS_BOOTSTRAP_LAST_NAME=<last name>"

# --- File storage: the SST bucket (prefix opti-school/) or a host folder on staging ----
# MANAGED_GCS_BUCKET given: Google Cloud Storage, with the service account of the VM or the key
# set afterwards in MANAGED_GCS_KEY_JSON (README section 5). A storage already configured is
# never changed; the API refuses to start in production without one.
if [ -n "${MANAGED_GCS_BUCKET:-}" ]; then
  dokku config:set --no-restart "$API" STORAGE_DRIVER=gcs MANAGED_GCS_BUCKET="$MANAGED_GCS_BUCKET" STORAGE_KEY_PREFIX=opti-school/ >/dev/null
elif [ -z "$(current STORAGE_DRIVER)" ]; then
  if [ "$APP_STAGE" = staging ]; then
    dokku storage:info opti-api-files >/dev/null 2>&1 || dokku storage:create opti-api-files --chown heroku
    dokku storage:mount "$API" opti-api-files --container-dir /app/storage
    dokku config:set --no-restart "$API" STORAGE_DRIVER=local STORAGE_LOCAL_DIR=/app/storage >/dev/null
  else
    echo "Production needs the bucket: run again with MANAGED_GCS_BUCKET=<bucket of SST> (README section 5)."
  fi
fi

# The web app reads the API URL at build time.
dokku docker-options:clear "$WEB" build
dokku docker-options:add "$WEB" build "--build-arg VITE_API_URL=$SCHEME://$API_DOMAIN"

# --- HTTPS (public host only) --------------------------------------------------------
if [ -n "${LETSENCRYPT_EMAIL:-}" ]; then
  dokku plugin:list | grep -q letsencrypt || dokku plugin:install https://github.com/dokku/dokku-letsencrypt.git
  dokku letsencrypt:set --global email "$LETSENCRYPT_EMAIL"
  echo "After the first deployment: dokku letsencrypt:enable $API && dokku letsencrypt:enable $WEB && dokku letsencrypt:cron-job --add"
fi

echo "Ready. Deploy with: dokku git:sync --build $API <repo> main && dokku git:sync --build $WEB <repo> main"
echo "Staging only: create the DEMO school once with dokku run $API node dist/db/seed.js"
echo "Copy JWT_SECRET to the vault now (OPERATIONS.md section 3)."
