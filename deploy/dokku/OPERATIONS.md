# Exploitation - opti-school

## 1. Mettre à jour

1. Sauvegarde avant toute migration : `dokku postgres:export opti-db > opti-$(date +%F).dump`.
2. Déployer l'API puis le web (`README.md` §3). Les migrations sont compatibles avec la version
   précédente (`.ai/rules.md` §5) : un retour arrière est un redéploiement du commit précédent.

## 2. Sauvegardes

- Quotidiennes et chiffrées : `dokku postgres:backup-auth`, `postgres:backup-set-encryption`,
  `postgres:backup-schedule opti-db "0 2 * * *" <bucket de sauvegarde>` (bucket distinct de celui
  des fichiers).
- Restauration essayée chaque mois sur une base de test, résultat noté dans `.ai/memory.md`.

## 3. Secrets

- `JWT_SECRET` : créé par `setup.sh`, copié au coffre. Rotation : nouvelle valeur par
  `dokku config:set`, les sessions en cours se renouvellent à la connexion suivante.
- `BREVO_API_KEY`, `MANAGED_GCS_KEY_JSON` : au coffre, jamais dans git ni dans un ticket.

## 4. Ouvrir une école

Seulement par l'inscription libre `/register` (US-55), toujours ouverte : Atlas ne crée pas
d'école (décision du 04/12/2026). En préproduction seulement, l'école DEMO :
`dokku run opti-api node dist/db/seed.js`.
Contrôle : `dokku run opti-api node dist/db/admin-cli.js list-schools`.

Premier opérateur Atlas (décision du 05/12/2026), par les variables :

```bash
dokku config:set opti-api ATLAS_BOOTSTRAP_EMAIL=<adresse> ATLAS_BOOTSTRAP_FIRST_NAME=<prénom> ATLAS_BOOTSTRAP_LAST_NAME=<nom>
```

Au redémarrage, tant qu'aucun opérateur réel n'existe, le compte est créé et reçoit par e-mail
un lien valable 3 jours pour choisir son mot de passe ; personne d'autre ne le connaît. Sans
Brevo (préproduction), le lien est dans `dokku logs opti-api`. Lien perdu ou expiré : un
redémarrage (`dokku ps:restart opti-api`) en envoie un nouveau tant que le mot de passe n'est
pas choisi. Une fois l'opérateur actif, les variables sont ignorées (on peut les retirer par
`dokku config:unset`). Les autres opérateurs s'invitent depuis Atlas, menu **Opérateurs**.
Secours : `dokku run opti-api node dist/db/admin-cli.js create-platform-user --email <adresse>
--first-name <prénom> --last-name <nom>`.

## 5. Passage en production (Lot 7, étape 7.3, TP-55)

À faire dans l'ordre, une fois l'étape 0.2 levée (dépôt, VM GCP, domaine, compte Brevo) :

1. `APP_STAGE=production` : l'API refuse de démarrer sans `JWT_SECRET` (32 caractères au moins),
   `STORAGE_DRIVER=gcs`, `MANAGED_GCS_BUCKET`, `BREVO_API_KEY`, `CLAMAV_HOST`,
   `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`.
2. `GET /api/v1/app-info` : toutes les émulations à `false`.
3. Brevo réel : un e-mail d'invitation reçu, un SMS envoyé à un numéro de test et son statut de
   remise revenu par le webhook ; tarifs des messages saisis dans Atlas.
4. Antivirus : envoyer le fichier EICAR, il est refusé (`FILE_REJECTED`) et absent du bucket.
5. Fichiers : `dokku run opti-api node dist/db/admin-cli.js storage-check` passe les quatre étapes.
6. Sauvegarde chiffrée quotidienne programmée (§2), puis une restauration essayée sur une base de
   test : `dokku postgres:create opti-db-restore`, import du dernier export, comptes des tables
   `public.schools` et `audit_logs` d'une école comparés, puis `dokku postgres:destroy
   opti-db-restore`. Le résultat est noté dans `.ai/memory.md`.
7. HTTPS par Let's Encrypt sur l'API et le web, renouvellement automatique actif.
8. Cloudflare Turnstile de `/register` configuré (README §4) : le widget s'affiche et une
   inscription passe ; sans jeton, l'API répond `CAPTCHA_REQUIRED`.
9. Revue de sécurité du code relue et ses corrections livrées.
