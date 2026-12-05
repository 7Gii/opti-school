# Plan de livraison par lot - opti-school

> Découpage des lots du USR (`specifications.md` §13), détaillé en étapes livrables. Une étape
> = une branche, une PR, une recette verte (`test-plan.md`), la doc `.ai/` mise à jour. Les
> stories gardent leur numéro du USR. Estimations en jours de développement assisté
> **(hypothèse, à recaler après le Lot 0)**.

## Vue d'ensemble

| Lot | Contenu | Stories | Estimation | Dépend de |
|---|---|---|---|---|
| 0 | Socle plateforme | US-01 à 04, US-37 (socle), US-43 à 48, US-55, US-56 | 15 j | - |
| 1 | Élèves | US-08, 09, 12, 13 | 6 j | 0 |
| 2 | Finances cœur | US-07, 15 à 18, 20 à 26 | 14 j | 1 |
| 3 | Scolarité | US-49 à 54, puis US-10, 11 | 12 j | 1 (2 pour la réinscription) |
| 4 | Dépenses et paie | US-27 à 33 | 8 j | 2 |
| 5 | RH | US-34 à 36, US-37 (écran) | 6 j | 4 |
| 6 | Services | US-38 à 42 | 7 j | 2 |
| 7 | Extras et production | US-05, 06, durcissement, passage en production | 6 j | tous |

Jalons : préproduction publique avec l'école DEMO à la fin du Lot 0 ; première école pilote
(encaissement réel) à la fin du Lot 2 ; bulletins du premier trimestre à la fin du Lot 3.

---

## Lot 0 - Socle plateforme

**Entrée** : USR validé (fait le 29/11/2026). **Sortie** : une école ouverte par `/register` ou
par Atlas, un directeur connecté, thèmes et couleur de marque, fichiers dans le bucket de SST,
SMS simulés avec crédit débité, années et classes paramétrées, préproduction Dokku à jour par la
CI.

| Étape | Contenu | Stories | Recette | État |
|---|---|---|---|---|
| 0.1 | Squelette : règles adaptées de SST, `opti-api` (config, émulations, `withPublic` / `withTenant`, migrations `public/0001` et `tenant/0001`, provisionnement, audit append-only, `/health`, `/health/tenant`, `/app-info`, `/themes`), `opti-web` (coquille, 10 thèmes clair/sombre, page Apparence, i18n FR/EN), Docker Compose, CI, Dokku | US-45 (partie web) | TP-01 à TP-05 | Fait 29/11/2026 |
| 0.2 | Dépôt GitHub, CI verte, hôte Dokku de préproduction (VM GCP), `setup.sh`, déploiement lancé par Gii (la CI ne déploie pas), seed DEMO | - | TP-06 | Reportée : le dépôt se fera après (Gii, 29/11/2026) |
| 0.3 | Comptes Atlas : `admin-cli create-platform-user` (puis, le 05/12/2026, premier opérateur par `ATLAS_BOOTSTRAP_*`, écran Opérateurs et mot de passe oublié, TP-62), connexion Atlas (`/atlas/login`), second facteur e-mail, sessions JWT + refresh Redis, limiteur | US-56 (connexion) | TP-07, TP-08 | Fait 29/11/2026 |
| 0.4 | Comptes d'école : invitation, connexion par e-mail (téléphone retiré le 04/12/2026), choix de l'école, mot de passe oublié, `GET/PATCH /me` (thème et mode sur le compte), rôles de base, registre des permissions, `authorize`, mandats (socle), `resolveTenant`, `requireModule`, menu construit depuis les permissions | US-01, US-37 (socle), US-45 | TP-09 à TP-12 | Fait 29/11/2026 |
| 0.5 | Fichiers : pilotes `local` et `gcs` (bucket de SST, préfixe `opti-school/`), table `attachments`, contrôle du type réel, ClamAV, liens signés, `storage-check`, consommation par école | US-47, US-48 | TP-13, TP-14 | Fait 29/11/2026 (pilote `gcs` écrit, à essayer sur le bucket réel avec `storage-check`) |
| 0.6 | Atlas : tableau de bord des écoles, fiche école, modules, suspension, thèmes (la création depuis Atlas est retirée le 04/12/2026) ; inscription libre `/register`, toujours ouverte et seule façon d'ouvrir une école (limiteur, code disponible) | US-43, US-44, US-55, US-56 | TP-15 à TP-17 | Fait 29/11/2026 (sans captcha : fournisseur à choisir ; recharge du crédit à l'étape 0.7) |
| 0.7 | Messagerie : Brevo (e-mail, SMS, WhatsApp), `outbox_events` et tâche d'envoi, modèles par école, journal `message_logs`, crédit par école (recharge depuis Atlas, débit, remboursement, refus `CREDIT_INSUFFICIENT`, alerte de seuil), webhook de statut | socle de US-16, 26, 52, 53 | TP-18, TP-19 | Fait 29/11/2026 (jamais essayé sur le vrai compte Brevo ; WhatsApp exige des modèles approuvés chez Brevo ; tarifs à saisir dans Atlas) |
| 0.8 | Identité de l'école : logo, thème par défaut, thèmes permis, couleur de marque (jetons dérivés, refus si le contraste n'est pas tenable) | US-46 | TP-20 | Fait 29/11/2026 (reste de US-46 : nom court et photo d'accueil) |
| 0.9 | Socle école : années scolaires (ouverture, clôture), sections, niveaux, classes ; composants communs (`DataTable` avec exports Copier / CSV / Excel / PDF / Imprimer, `SearchableSelect`, `Modal`, `FormField`, `MoneyAmount`) ; menu personnalisable | US-02, US-03, US-04 | TP-21, TP-22 | Fait 29/11/2026 |

## Lot 1 - Élèves

**Entrée** : Lot 0 clos. **Sortie** : une école inscrit, importe, liste et modifie ses élèves.

| Étape | Contenu | Stories | Recette |
|---|---|---|---|
| 1.1 | Tables `students`, `guardians`, `student_guardians`, `enrollments` ; matricule (libre ou généré selon l'école) | US-08, US-13 | TP-23 (fait 29/11/2026) |
| 1.2 | Inscription d'un élève (formulaire, photo réduite à 512 px, tuteurs, classe) | US-08 | TP-24 (fait 29/11/2026) |
| 1.3 | Import Excel (modèle téléchargeable, `--dry-run` à l'écran, rapport ligne par ligne, transaction unique) | US-09 | TP-25 (fait 29/11/2026) |
| 1.4 | Liste des élèves (filtres classe, section, nouveaux, statut), dossier, modification auditée | US-12, US-13 | TP-26 (fait 29/11/2026) |

## Lot 2 - Finances cœur

**Entrée** : Lot 1 clos. **Sortie** : l'école pilote encaisse en réel, valide ses reçus, suit
sa caisse, son recouvrement et relance les tuteurs.

| Étape | Contenu | Stories | Recette |
|---|---|---|---|
| 2.1 | Types de frais, grille par classe, copie de grille, échéances | US-15, US-16 (échéances) | TP-27 (fait 29/11/2026) |
| 2.2 | Bourses, réductions, inscriptions protégées ; prorata | US-17, US-18 | TP-28 (fait 29/11/2026) |
| 2.3 | Paiement rapide : dû calculé, reçu numéroté sans trou, antidatage motivé, mobile money enregistré, reçu PDF | US-20 | TP-29, TP-30 (fait 29/11/2026) |
| 2.4 | Validation des reçus par lot, annulation avant validation, contre-passation après | US-21 | TP-31 (fait 29/11/2026) |
| 2.5 | Caisse et journal des mouvements, solde recalculé | US-22, US-23 | TP-32 (fait 29/11/2026) |
| 2.6 | Recouvrement par classe et section, scolarités et impayés | US-24, US-25 | TP-33 (fait 29/11/2026) |
| 2.7 | Rappels J-X et pénalités (tâches quotidiennes), relance d'un tuteur par SMS ou WhatsApp | US-16, US-26 | TP-34 (fait 29/11/2026) |
| 2.8 | Tableau de bord « Effectif comptable » (vues agrégées) | US-07 | TP-35 (fait 29/11/2026) |

## Lot 3 - Scolarité

**Entrée** : Lot 1 clos (Lot 2 pour 3.6). **Sortie** : notes, moyennes, bulletins du trimestre
envoyés, appel quotidien, réinscription avec proposition.

| Étape | Contenu | Stories | Recette |
|---|---|---|---|
| 3.1 | Paramétrage par école et par année : périodes, barèmes, matières, coefficients, moyenne annuelle, seuils de passage et de repêché (valeurs par défaut de US-49, modifiables) | US-49 | TP-36 (fait 29/11/2026) |
| 3.2 | Affectation enseignant, classe, matière (préalable de la saisie) | US-31 | TP-37 (fait 29/11/2026) |
| 3.3 | Évaluations et saisie des notes (absent, dispensé), clôture et réouverture de période | US-50 | TP-38 (fait 29/11/2026) |
| 3.4 | Moyennes, rangs, mentions | US-51 | TP-39 (fait 29/11/2026) |
| 3.5 | Bulletins PDF archivés dans le bucket, envoi WhatsApp, impression par lot | US-52 | TP-40 (fait 29/11/2026) |
| 3.6 | Appel quotidien, suivi des présences, alerte d'absence au tuteur | US-53, US-54 | TP-41 (fait 29/11/2026) |
| 3.7 | Réinscription avec proposition (passage, redoublement, repêché), liste des repêchés | US-10, US-11 | TP-42 (fait 29/11/2026) |

## Lot 4 - Dépenses et paie

| Étape | Contenu | Stories | Recette |
|---|---|---|---|
| 4.1 | Dépenses : saisie avec justificatif, validation, analyse et rapport mensuel | US-27 à 29 | TP-43 (fait 29/11/2026) |
| 4.2 | Personnel : fiche, documents, compte lié | US-30 | TP-44 (fait 29/11/2026) |
| 4.3 | Paie mensuelle (calcul, paiement, sortie de caisse), bons d'avance | US-32, US-33 | TP-45 (fait 29/11/2026) |

## Lot 5 - RH

| Étape | Contenu | Stories | Recette |
|---|---|---|---|
| 5.1 | Règles RH (retards, heures supplémentaires, réinitialisation), historique des changements | US-34 | TP-46 (fait 30/11/2026 ; heures supplémentaires non chiffrées, voir `memory.md`) |
| 5.2 | Horaires du personnel | US-35 | TP-47 (fait 30/11/2026) |
| 5.3 | Pointage par QR du jour et saisie du comptable motivée | US-36 | TP-48 (fait 30/11/2026, QR code dessiné le même jour) |
| 5.4 | Écran des mandats (délégation, révocation) | US-37 | TP-49 (fait 30/11/2026) |

## Lot 6 - Services

| Étape | Contenu | Stories | Recette |
|---|---|---|---|
| 6.1 | Tarifs cantine et garderie, abonnements, pointage cantine | US-38, US-39 | TP-50 (fait 30/11/2026) |
| 6.2 | Signalements parents | US-40 | TP-51 (fait 30/11/2026) |
| 6.3 | Flotte, lignes, zones, abonnements bus, carburant, entretien | US-41, US-42 | TP-52 (fait 30/11/2026) |

## Lot 7 - Extras et production

| Étape | Contenu | Stories | Recette |
|---|---|---|---|
| 7.1 | Galerie | US-06 | TP-53 (fait 30/11/2026) |
| 7.2 | Assistant (agrégats seulement) | US-05 | TP-54 (en attente : SDK `@anthropic-ai/sdk`, clé API et accord de Gii, voir `memory.md`) |
| 7.3 | Passage en production : `APP_STAGE=production`, ClamAV, Brevo réel, sauvegardes chiffrées et restauration essayée, domaine, HTTPS, revue de sécurité | - | TP-55 (revue de sécurité du code faite le 30/11/2026 ; le reste attend l'étape 0.2 : dépôt, VM, domaine, Brevo) |

### Étape 7.4 - Clôture de l'année scolaire (demande de Gii du 30/11/2026)

Objectif : qu'une année ne se clôture plus avec des opérations en suspens, puisque la clôture est
définitive et met l'année en lecture seule. L'année suivante s'ouvre toujours à la main.

| Étape de l'opération | Contrôle | Effet sur la clôture |
|---|---|---|
| 1. Valider les reçus | reçus de l'année en attente de validation | bloque |
| 2. Valider ou annuler les dépenses | dépenses de l'année en attente | bloque |
| 3. Clôturer les périodes de notes | périodes de l'année encore ouvertes | bloque |
| 4. Payer le dernier mois | personnes actives sans paie du dernier mois de l'année | avertit |
| 5. Reprendre les avances | avances de l'année non reprises par une paie | avertit |
| 6. Réinscrire les élèves | élèves actifs sans inscription dans une année suivante | avertit |
| 7. Attendre la fin de l'année | clôture avant la date de fin prévue | avertit |
| 8. Clôturer, avec un motif | aucun point bloquant, sinon refus `SCHOOL_YEAR_CLOSE_BLOCKED` | - |
| 9. Ouvrir l'année suivante | à la main, par la direction | - |

Réalisation : `GET /years/:id/closing-check` (relevé des points), contrôle repris dans la même
transaction que la clôture (`POST /years/:id/close`), écran « Préparer la clôture » dans
Classes > Années scolaires. Recette : TP-56 (fait 30/11/2026).

### Étape 7.5 - Recopie des classes d'une année à l'autre (demande de Gii du 01/12/2026)

Objectif : préparer l'année suivante sans ressaisir ses classes. Sur l'écran Classes, pour une
année non clôturée qui a une année avant elle, « Recopier les classes de <année précédente> »
ouvre une fenêtre : chaque classe active de l'année précédente est listée et cochée, sauf celles
déjà présentes (même nom) ou dont le niveau est désactivé ; on décoche celles qu'on rejette, puis
on confirme ou on annule. Sont recopiés le nom, le niveau, la capacité, les matières et leurs
coefficients, et la grille de frais. Les enseignants, la cantine et les élèves ne le sont pas.

Réalisation : `GET /years/:yearId/class-copy` (aperçu) et `POST /years/:yearId/class-copy`
(`{ sourceYearId, classIds }`), `class-copy.service.ts`. Recette : TP-59 (fait 01/12/2026).

Complément du 05/12/2026 (demande de Gii) : « Dupliquer <classe> » sur chaque ligne de la liste
crée dans la même année une classe du même niveau, avec sa capacité, ses matières et leurs
coefficients et sa grille de frais, sans élèves ni enseignants ; nom proposé (7e A donne 7e B).
`POST /classes/:classId/duplicate`. Recette : TP-61 (fait 05/12/2026).

## Préalables à lever

| Sujet | Bloque | Responsable |
|---|---|---|
| Dépôt GitHub d'opti-school | 0.2 | Gii |
| VM GCP et nom de domaine, région | 0.2 | Gii |
| Bucket de SST partagé ou bucket distinct à l'identique, compte de service | 0.5 | Gii |
| Compte Brevo : expéditeur SMS, numéro WhatsApp validé, tarifs par pays (coût unitaire du crédit) | 0.7 | Gii |
| Second facteur des comptes d'école (hypothèse : directeur et comptable) | 0.4 | Gii |
| Tarifs des SMS et des WhatsApp par pays, expéditeurs Brevo (SMS, WhatsApp) et modèles WhatsApp à faire approuver | 0.7 | Gii |
| Captcha de `/register` : tranché le 05/12/2026, Cloudflare Turnstile (fait ; clés à poser en production) | 0.6 | Gii |
| Pays ouverts à l'inscription libre : tranché le 04/12/2026, tous les pays du catalogue, `OPEN_COUNTRIES` retirée | 0.6 | Gii |
