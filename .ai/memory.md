# Mémoire du projet - opti-school

## 1. Décisions datées

| Date | Décision | Source |
|---|---|---|
| 29/11/2026 | Réécriture de WM-SCHOOL en React + Express + PostgreSQL, USR rédigé depuis 54 captures (profil Comptable) | Gii |
| 29/11/2026 | Multi-tenant comme SST : un schéma `tenant_<code>` par école ; même hiérarchie de déploiement (Docker Compose local, Dockerfile par paquet, Dokku) ; GCP uniquement | Gii |
| 29/11/2026 | 10 thèmes clair/sombre + couleur de marque de l'école | Gii |
| 29/11/2026 | Pas de reprise des données WM-SCHOOL ; plusieurs écoles dès la v1 ; notes, bulletins et présences dans le périmètre ; parents par SMS et WhatsApp, sans portail ; pointage par saisie du comptable et QR code ; mobile money enregistré seulement | Gii |
| 29/11/2026 | Hors périmètre : Forum, Poste, Validation, Pénalités de retard (écran), Dérogations, Transfert, Radiation | Gii |
| 29/11/2026 | Inscription libre `/register` (modèle get-started de shoplite) distincte de la console Atlas qui supervise les écoles | Gii |
| 29/11/2026 | Messagerie : un compte Brevo global ; chaque école paie son crédit sur ce compte | Gii |
| 29/11/2026 | Fichiers : alignés sur SST (même bucket, même format de clé, préfixe `opti-school/`) | Gii |
| 29/11/2026 | Barèmes, périodes et règles de passage : proposition de US-49 acceptée, modifiable par école et par année | Gii |
| 29/11/2026 | Règles de SST reprises et adaptées (`rules.md`, skills) ; elles priment sur le USR pour les conventions techniques : clés UUID `<entité>_id` (au lieu de `bigserial`), montants `NUMERIC(14,2)` + devise (au lieu de `bigint` GNF), quatre champs d'audit sur toute table | Claude, sur demande de Gii (« récupère les règles de SST et adapte ») |
| 29/11/2026 | Squelette initialisé (étape 0.1) : `opti-api`, `opti-web`, migrations `public/0001` et `tenant/0001`, 10 thèmes, CI, Dokku | Claude |
| 29/11/2026 | Identité visuelle « Cahier d'écolier » : nostalgie de l'école (stylos, gommes, pastels), simple, minimaliste, jeune. Les 10 thèmes deviennent des fournitures : `encre` (défaut), `violette`, `gomme`, `recre`, `crayon`, `surligneur`, `tableau`, `craie`, `cartable`, `ardoise`. Remplace les thèmes `classique`, `bordeaux`, etc. ; `public/0001` corrigée avant toute mise en service | Gii |
| 29/11/2026 | Thème et mode d'affichage placés comme dans SST : dans la configuration (`/settings`, section Préférences) et dans le menu du badge du compte ; plus de bascule dans la barre haute ni d'entrée « Apparence » | Gii |
| 29/11/2026 | Étape 0.2 (dépôt GitHub, préproduction) reportée : « laisse le dépôt, il se fera après » ; les étapes suivantes du Lot 0 avancent sans elle | Gii |
| 29/11/2026 | Étape 0.3 faite : connexion Atlas (mot de passe argon2id, code par e-mail, refresh en cookie, limiteur), invitation par lien, comptes de test hors production | Claude |
| 29/11/2026 | Étape 0.4 faite : comptes d'école (invitation, connexion téléphone ou e-mail, choix de l'école, mot de passe oublié), registre des permissions, mandats, `GET/PATCH /me`, menu selon les permissions, thème et mode enregistrés sur le compte | Claude |
| 29/11/2026 | Étape 0.5 faite : fichiers (pilotes `local` et `gcs`, table `attachments`, type réel, 10 Mo, ClamAV, liens signés de 15 min, `storage-check`, consommation par école) | Claude |

| 29/11/2026 | Étape 0.6 faite : console Atlas (tableau de bord, fiche école, création, modules, suspension motivée, thèmes, stockage) et inscription libre `/register` (drapeau, pays ouverts, limiteur, code disponible, envoi idempotent) | Claude |
| 29/11/2026 | Étape 0.7 faite : messagerie (SMS et WhatsApp par Brevo, modèles par école, journal, boîte d'envoi), crédit par école (tarifs et recharge dans Atlas, débit, remboursement, refus, alerte de seuil), webhook de statut | Claude |
| 29/11/2026 | Étape 0.8 faite : identité de l'école (nom, thème par défaut, thèmes permis, couleur de marque dérivée en thème `marque` ou refusée avec sa raison, logo réduit à 256 px). Un compte sans thème choisi suit la couleur de l'école | Claude |
| 29/11/2026 | Étape 0.9 faite : années scolaires (une seule ouverte, clôture motivée, lecture seule ensuite), sections, niveaux, classes par année ; composants communs (`DataTable` et ses exports, `SearchableSelect`, `Modal`, `FormField`, `MoneyAmount`) ; année active dans la barre haute ; menu personnalisable. Le Lot 0 est terminé, sauf l'étape 0.2 reportée | Claude |
| 29/11/2026 | Les niveaux d'une section sont nommés par chaque école (aucun niveau imposé) ; seule l'école de démonstration reçoit ceux du USR | Claude, à confirmer par Gii |
| 29/11/2026 | Pages de connexion : plus de badge de compte avant la connexion ; l'accès « Créer mon école » est une carte visible sous le formulaire, et la connexion Atlas renvoie vers la connexion de l'école | Gii |
| 29/11/2026 | Lot 1 démarré sur le « next » de Gii. Étape 1.1 faite : élèves, tuteurs, inscriptions, matricule généré ou libre selon l'école | Claude |
| 29/11/2026 | Matricule généré : année sur deux chiffres, rang sur quatre chiffres, lettre de contrôle calculée (le sens de la lettre de WM-SCHOOL est inconnu) ; un tuteur est identifié par son numéro et partagé par la fratrie ; la capacité d'une classe n'empêche pas une inscription | Claude, à confirmer par Gii |
| 29/11/2026 | Étape 1.2 faite : formulaire d'inscription (`/students/new`), photo de l'élève réduite à 512 px, tuteur connu rattaché par son numéro, réglage du matricule dans la configuration | Claude |
| 29/11/2026 | Étape 1.3 faite : import Excel ou CSV des élèves (`/students/import`), modèle téléchargeable, essai à blanc, rapport ligne par ligne ; les lignes valides sont créées, les autres restent à corriger (US-09) | Claude |
| 29/11/2026 | Étape 1.4 faite : liste des élèves (filtres, compteurs, exports), dossier, modification auditée. Le Lot 1 est terminé | Claude |
| 29/11/2026 | Toute liste de personnes se demande en `POST .../query` : la recherche ne passe pas dans l'URL | Claude |
| 29/11/2026 | Lot 2 démarré sur le « oui » de Gii, et terminé (étapes 2.1 à 2.8) | Claude |
| 29/11/2026 | Le dû d'un élève n'est jamais stocké : il est calculé (vue `enrollment_fee_lines`) depuis la grille, les remises, les pénalités et les reçus. L'inscription est due par un nouveau, la réinscription par un ancien | Claude |
| 29/11/2026 | Prorata : le taux est la part de chaque tranche de scolarité que l'élève doit (50 = il paie la moitié). Bourse : tranches nommées ou toutes. Réduction : montant retiré d'un frais, jamais au-dessus. Inscription protégée : inscription non due | Claude, à confirmer par Gii |
| 29/11/2026 | Droits : `WAIVER_GRANT` (bourse, réduction, protection) et `PAYMENT_BACKDATE` (antidatage au-delà de la limite) à la direction seule ; `PAYMENT_VALIDATE` au comptable et à la direction ; `PAYMENT_REVERSE` pour la contre-passation | Claude, à confirmer par Gii |
| 29/11/2026 | Reçu `R<aa>-<6 chiffres>`, sans trou par année ; statuts `PENDING_VALIDATION`, `VALIDATED`, `CANCELLED` (avant validation), `REVERSED` (après, avec sortie de caisse). Un paiement ne dépasse jamais le reste dû, reçus en attente compris | Claude |
| 29/11/2026 | Recouvrement et tableau de bord : seuls les reçus validés et les inscriptions actives comptent | Claude, à confirmer par Gii |
| 29/11/2026 | Pénalité de retard : une seule fois par frais, le lendemain de l'échéance, sur ce qui reste dû. Rappel programmé : chaque jour de J-X à l'échéance, une fois par jour, sur le canal de l'école (`reminder_channel`, SMS par défaut) | Claude, à confirmer par Gii |
| 29/11/2026 | Le PDF du reçu est produit dans le navigateur (jsPDF) à partir de `GET /payments/:id`, et non par une route `receipt.pdf` comme l'écrit le USR | Claude, à confirmer par Gii |
| 29/11/2026 | Lot 3 démarré sur le « next » de Gii, et terminé (étapes 3.1 à 3.7) | Claude |
| 29/11/2026 | Droits de la scolarité : `ACADEMICS_OVERSEE` (lire toutes les classes : direction, comptable, mandat scolarité) et `ATTENDANCE_EXCUSE` (excuser une absence : direction, comptable). Un enseignant ne lit et ne note que les classes et matières où il est affecté ; la direction corrige une note, avec trace | Claude, à confirmer par Gii |
| 29/11/2026 | Barèmes, part des devoirs, seuils et périodes : la proposition du USR est appliquée par un bouton aux sections sans règles, puis reste modifiable par école et par année jusqu'à la première clôture de période (accepté par Gii : modifiable par école) | Claude |
| 29/11/2026 | Les moyennes, rangs et décisions sont calculés à la demande et jamais stockés. L'examen compte avec les compositions. Absent = 0, absent excusé et dispensé exclus. Décision finale : conseil de classe (motivé), sinon examen national, sinon calcul | Claude, à confirmer par Gii |
| 29/11/2026 | Mentions (50, 60, 70, 80 % du barème) et tableau d'honneur (70 %) sont fixes dans `averages.ts` : limite connue, à rendre paramétrable si une école le demande | Claude |
| 29/11/2026 | Bulletin : PDF produit par le serveur (pdfkit), un par élève et un par classe, sous `content/report_card`. Libellés en français, sans appréciation libre de l'enseignant ni logo de l'école pour l'instant. L'envoi est le message `REPORT_CARD_READY` (le bulletin n'est pas joint) | Claude, à confirmer par Gii |
| 29/11/2026 | Alerte d'absence : réglage de l'école (éteint par défaut, canal SMS ou WhatsApp), envoyée à l'enregistrement de l'appel du jour, une fois par absence non excusée. Un refus de la messagerie ne défait pas l'appel | Claude, à confirmer par Gii |
| 29/11/2026 | Réinscription : niveaux de la proposition par nombre de raisons négatives (0 recommandée, 1 à examiner, 2 ou plus déconseillée). Raisons : redoublement, impayés des années précédentes, plus de 20 % d'absences non excusées, plus de 2 redoublements dans la section. La proposition ne bloque rien | Claude, hypothèse du USR à confirmer par Gii |
| 29/11/2026 | Admis sous réserve (US-11) : la liste suit la case cochée à la réinscription (`enrollments.is_conditional_pass`), pas un recalcul de la moyenne passée | Claude, à confirmer par Gii |

## 2. Problèmes connus

- Deux séries de tests d'intégration lancées en même temps (deux sessions) se cassent l'une
  l'autre : chacune recrée `opti_test` au démarrage (`DROP DATABASE ... WITH (FORCE)`) et
  plusieurs fichiers écoutent le port 3399. Pour une série à part, passer
  `TEST_DATABASE_URL=postgres://postgres:supersecret@localhost:5570/opti_<nom>_test` et
  `TEST_REDIS_URL=redis://localhost:6510/<n>`, et ne pas lancer en parallèle un fichier qui
  utilise le port 3399 (constaté le 01/12/2026).
- Premier `git:sync` sur l'hôte Dokku : les deux apps sont parties sur herokuish (« Unable to
  select a buildpack » pour l'API, « unknown flag: --build-arg » pour le web). Dokku applique
  `build-dir` avant de choisir le builder ; il n'a donc pas trouvé de `Dockerfile` à la racine, ce
  qui veut dire que `build-dir` n'était pas posé sur ces apps. `setup.sh` impose désormais aussi
  `builder:set <app> selected dockerfile`, et le README §3 demande `dokku builder:report` avant
  de déployer (constaté le 04/12/2026). Le reste de `setup.sh` manquait aussi : sans
  `ports:set`, Dokku a gardé le port deviné au premier essai herokuish (`http:43763:5000`), le
  domaine tombait sur la page par défaut de nginx et Let's Encrypt échouait (404 sur le défi) ;
  l'API n'avait ni domaine ni enregistrement DNS. Sur un hôte neuf, lancer `setup.sh` en entier
  avant le premier `git:sync`, avec `APP_STAGE` explicite.
- L'ordre des fichiers d'intégration n'est pas fixe (vitest le choisit, il diffère entre la CI et
  un poste). `messaging.test.ts` suspend dans son `beforeAll` toutes les écoles déjà créées : un
  test ne suppose donc jamais l'état des écoles des autres fichiers, il compare à la liste lue.
  `atlas-console.test.ts` supposait « aucune école suspendue » et cassait en CI ; corrigé le
  03/12/2026. Le même jour, gitleaks signalait deux jetons QR fictifs (`<n>.signature`) de
  `Lot5.test.tsx` : exception ajoutée dans `.gitleaks.toml` pour cette seule forme (une exception
  dans le code ne couvrirait pas le commit `init`, déjà scanné).

- Lot 6 : le paiement rapide montre les lignes des services, mais le reçu PDF ne détaille pas les
  périodes payées (le suivi est dans l'abonnement). Pas de rappel automatique ni de pénalité pour
  les services. Un bus ne se met hors service que par l'API (`PATCH /buses/:id`, `isActive`), pas
  encore depuis l'écran. La réinscription et le recouvrement ne comptent pas les impayés des
  services. Les tests web complets passent avec `--maxWorkers=2` quand la machine est chargée
  (dépassements de délai de 5 s sinon, sans lien avec le code).

- Lot 5 : le QR code de l'écran d'entrée (`/clock/qr`) n'a pas encore été scanné par un vrai
  téléphone, seul son dessin est testé. Heures supplémentaires : aucune règle de US-34 ne les chiffre, seul
  le temps compté est affiché. Pas de calendrier de l'école (jours fermés déduits du pointage), pas
  d'emploi du temps des enseignants. Une justification d'absence ne se retire pas encore. Le
  pointage n'a pas été essayé dans le navigateur d'un téléphone. Le libellé du mode et des amendes
  dans `/clock/history` suit l'année choisie dans la barre haute.
- `opti-api/package-lock.json` était modifié avant le Lot 5 (champs `libc` réécrits par npm) : pas
  touché, à committer ou à annuler par Gii.

- Lot 4 : le libellé des mouvements de caisse est écrit en anglais par le serveur (« Expense on
  account 61300000 », « Pay of 2026-11 for PRS-0001 »), comme celui des reçus depuis le Lot 2 : à
  traduire à l'écran. Pas de case dans l'écran Atlas pour `expense_edit_enabled` (API seulement).
  Pas de bulletin de paie imprimable. L'envoi d'un justificatif n'a pas été essayé dans le
  navigateur (l'envoi de fichiers est couvert par `files.test.ts`).
- Messagerie jamais essayée sur le vrai compte Brevo : les chemins d'API et le format du webhook
  de statut des SMS sont écrits d'après la documentation, à vérifier au premier envoi réel.
  Le statut de remise des WhatsApp n'est pas encore reçu (webhook de compte chez Brevo).
- WhatsApp refuse un texte libre envoyé par une entreprise : chaque type de message doit avoir un
  modèle approuvé chez Brevo, déclaré dans `BREVO_WHATSAPP_TEMPLATE_IDS`. Sans lui, seul le SMS part.
- Aucun tarif en base hors démonstration : un pays sans tarif dans Atlas refuse l'envoi.
- Cloudflare Turnstile protège `/register` depuis le 05/12/2026 ; la production refuse de démarrer
  sans `TURNSTILE_SITE_KEY` et `TURNSTILE_SECRET_KEY` : les poser sur `opti-api` avant le prochain
  déploiement (README de Dokku §4).
- La fiche Atlas d'une école ne montre pas encore élèves, classes ni paiements (lots 1 et 2) ; la
  recharge du crédit de messages arrive à l'étape 0.7.
- Inscription libre : si la création du directeur échoue après le provisionnement, l'école existe
  sans compte ; elle se voit dans Atlas (0 compte) et le code reste pris.

- `STUDENT_READ` d'un enseignant couvre toute l'école tant que les affectations n'existent pas
  (étape 3.2) : la portée par classe se branche alors dans `modules/students`.
- Les « champs supplémentaires » du formulaire d'inscription de WM-SCHOOL ne sont pas repris
  (contenu inconnu) ; les frais d'inscription deviennent dus au Lot 2.
- Comptes de l'école : aucun écran pour les lister, en inviter un, changer ses rôles ou le
  désactiver. L'API n'a que `GET /users` et `POST /users` (invitation), lus par les écrans des
  mandats et du personnel ; hors démonstration, seul le directeur créé avec l'école existe. À
  cadrer avec Gii (signalé le 30/11/2026).
- US-12 : la sélection multiple de la liste des élèves n'est pas faite (la vue en cartes l'est
  depuis le 30/11/2026) ; en cartes, le tri reste celui choisi dans le tableau ; le filtre « situation de scolarité » arrive avec les frais (Lot 2).
- L'inscription au formulaire ne signale pas un élève de mêmes nom, prénom et date de naissance
  (l'import le refuse) ; le matricule ne se modifie pas après l'inscription.
- US-46 : le nom court et la photo d'accueil de l'école restent à faire (hors de la ligne 0.8 du plan).
- Avant la connexion, l'écran garde le dernier thème du navigateur : la couleur de l'école arrive avec la session.
- L'année choisie dans la barre haute vit en mémoire : un rechargement revient à l'année ouverte.
- Le PDF d'un export utilise la police standard de jsPDF (caractères latins) ; les reçus et bulletins auront leur propre gabarit (lots 2 et 3).
- Lot 2 : la limite d'antidatage (`school_profile.backdate_limit_days`, 7 jours) et le canal des
  rappels (`school_profile.reminder_channel`) n'ont pas encore d'écran de réglage.
- Lot 2 : les chiffres du tableau de bord ne sont pas cliquables un à un ; un lien mène au
  recouvrement par élève. Le reçu PDF utilise la police standard de jsPDF.
- Lot 2 : les tâches quotidiennes (rappels, pénalités) tournent dans le processus de l'API
  (`startFeeScheduler`, toutes les heures) ; à sortir dans un worker si l'API passe à plusieurs
  instances.
- Aucun dépôt GitHub encore (reporté par Gii) : le code vit dans le dossier partagé du projet.
- Le pilote `gcs` n'a pas encore tourné sur le vrai bucket (pas d'accès GCP) : lancer
  `admin-cli storage-check` dès que la VM et le compte de service existent.
- L'autorisation d'un fichier porte sur sa classe (`students`, `staff`...) ; le contrôle sur
  l'objet parent (un enseignant et ses seules classes) s'ajoute avec le lot de cet objet.
- `crypto.argon2` exige Node 24 : avec Node 22 la connexion échoue. `.nvmrc` et les Dockerfile
  sont en 24.

- Scolarité : recette de bout en bout dans le navigateur le 01/12/2026, sur une école dédiée
  `RECETTE` de la base locale (DEMO intacte) : ouverture et clôture de deux années, recopie des
  classes, affectation, évaluations, notes, saisie concurrente, périodes clôturées et rouvertes,
  moyennes vérifiées à la main, bulletins PDF, réinscription sur deux années réelles, appel avec
  alerte d'absence et annonce des bulletins (SMS simulés, crédit débité une fois par message). Le
  bulletin ne porte ni logo ni appréciation de l'enseignant. Points relevés et corrigés le même
  jour : la fenêtre « Prévenir les parents » des bulletins a ses propres textes (« Envoyer les
  messages », « N messages mis en file d'envoi ») au lieu de ceux des relances d'impayés ; un compte
  sans `ACADEMICS_OVERSEE` qui tape `/academics/settings` revient aux notes, comme l'onglet ;
  l'affectation compte les matières distinctes (« 3 classes, 2 matières ») et non les
  affectations ; sans enseignant, l'aide renvoie à l'écran Comptes, avec un lien pour qui a
  `USER_MANAGE`. Reste à trancher par Gii : une période sans aucune note est ignorée de la moyenne
  annuelle et la décision s'affiche « Définitif » sans avertissement.
- `SettingsPage.test.tsx` (« shows the tabs an account may open... ») échoue déjà sur le commit
  `288e52b` : il ne trouve pas le groupe « Thèmes ». Constaté le 01/12/2026, non corrigé.
- Deux processus de l'API peuvent tourner sur la même base en local (une session lancée ailleurs
  garde le sien) : le second ne sert pas le port 3320 mais vide aussi la boîte d'envoi. Constaté le
  01/12/2026 sans doublon d'envoi ; les messages simulés se répartissent entre les deux journaux.
| 29/11/2026 | Lot 4 démarré sur le « lance le » de Gii, et terminé (étapes 4.1 à 4.3) | Claude |
| 29/11/2026 | Dépenses : nouveau droit `EXPENSE_VALIDATE` (direction seule) pour valider et contre-passer ; le comptable saisit et annule avant validation. Une dépense ne touche la caisse qu'à sa validation (sortie `EXPENSE`), la contre-passation ajoute une entrée `EXPENSE_REVERSAL` | Claude, à confirmer par Gii |
| 29/11/2026 | La correction d'une dépense en attente dépend de `public.schools.expense_edit_enabled`, éteint par défaut et réglé par `PATCH /atlas/schools/:id` (pas encore de case dans l'écran Atlas) | Claude |
| 29/11/2026 | Types de dépense : 9 comptes de départ semés par école, modifiables et désactivables. Le rapport mensuel est un PDF produit dans le navigateur (jsPDF), comme le reçu | Claude, à confirmer par Gii |
| 29/11/2026 | Personnel : numéro `PRS-xxxx` tiré d'une séquence (un trou est possible après un refus), téléphone unique, groupe de paie déduit de la section (maternelle et primaire `PRIMARY`, collège et lycée `SECONDARY`, employé `MANAGEMENT`) et modifiable. Le salaire se lit et se règle avec les droits de paie (`PUT /payroll/staff/:id/salary`), pas avec ceux des fiches : le comptable paie sans ouvrir les fiches, qu'il n'atteint que par mandat RH | Claude, à confirmer par Gii |
| 29/11/2026 | Paie : jours ouvrés = lundi au vendredi du mois, corrigeables à la paie, en attendant le calendrier et les règles RH du Lot 5 ; absences saisies à la paie, par demi-journée ; amendes à 0 jusqu'au Lot 5. Une paie par personne et par mois, annulable avec motif (contre-passation) | Claude, hypothèse à confirmer par Gii |
| 29/11/2026 | Bon d'avance : sort de la caisse tout de suite (mouvement validé), repris par la paie du mois choisi ; le total des avances d'un mois reste sous le salaire. L'audit de la paie et des avances ne porte aucun montant | Claude, à confirmer par Gii |
| 29/11/2026 | Menu : entrée « Paie » (`/payroll`, `PAYROLL_READ`) à côté de « Personnel et RH » (`/staff`, `STAFF_READ`), car le comptable a la paie sans les fiches | Claude |
| 30/11/2026 | Lot 5 démarré sur le « next » de Gii, et terminé (étapes 5.1 à 5.4), sauf le dessin du QR code : l'ajout de la dépendance `uqr` (MIT, sans dépendance, matrice du QR dessinée en SVG par l'app) a été refusé par le mode automatique et attend l'accord de Gii | Claude |
| 30/11/2026 | Règles RH : un paramètre de l'école et de l'année (`rules.md` §13), gardé en versions complètes (`hr_rule_versions`) ; l'historique de US-34 est l'écart entre deux versions. Une année sans règles reprend celles de l'année précédente, sinon les valeurs recommandées. Publication avec la version lue (`HR_RULES_STALE` sinon) | Claude |
| 30/11/2026 | Valeurs recommandées (bouton de US-34), à confirmer : observation ; 08:00-16:00 du lundi au vendredi ; amendes en % du salaire journalier ; sortie non pointée comptée à 50 %, amende 10 %, 2 gratuites par mois, majorée à 20 % dès la 5e ; justification sous 48 h, maladie payée, 2e absence 25 %, 3e et suivantes 50 % ; tolérance 10 min, retard important 30 min, amende 5 %, majorée à 10 % après 3 retards ; départ anticipé compté comme retard | Claude, hypothèse à confirmer par Gii |
| 30/11/2026 | Lecture de US-34, à confirmer : une seule « forme des amendes » pour toutes (montant fixe ou % du salaire journalier = salaire / jours ouvrés du mois) ; la 1re absence du mois n'a pas d'amende ; un retard important prend l'amende majorée tout de suite ; « seuil de majoration » d'une sortie non pointée = rang dans le mois à partir duquel l'amende majorée s'applique ; une absence justifiée n'a pas d'amende mais reste retenue sur la paie, sauf la maladie quand les règles la disent payée ; « jours ouvrés » = jours de la semaine travaillés, qui donnent aussi les jours ouvrés de la paie | Claude, hypothèse à confirmer par Gii |
| 30/11/2026 | Pointage : un jour sans aucune arrivée dans toute l'école est un jour fermé (vacances, fête), jamais une absence, faute de calendrier de l'école. Le 1er scan du jour est l'arrivée, les suivants la sortie (la dernière compte) ; un 2e scan dans les 2 minutes est refusé. Le délai de justification court depuis la fin du jour d'absence. Une photo du QR envoyée ailleurs ne vaut que 3 minutes (code changé chaque minute, voir la revue de sécurité) | Claude, à confirmer par Gii |
| 30/11/2026 | Enseignants : ils suivent l'emploi du temps des classes, que l'app ne tient pas ; leurs pointages sont gardés et affichés, mais aucun retard, absence ni amende n'est calculé pour eux, et `PUT /staff/:id/schedule` les refuse | Claude, à confirmer par Gii |
| 30/11/2026 | Droits : `CLOCK_READ` et `CLOCK_MANAGE` au comptable (US-36) et à la direction ; `CLOCK_SELF` à tous ; le mandat `STAFF` prête aussi `CLOCK_READ`. Les amendes de l'historique ne s'affichent qu'avec `PAYROLL_READ`. Les horaires se règlent avec `HR_RULES_MANAGE` | Claude |
| 30/11/2026 | Paie : les jours ouvrés viennent des règles RH (plus « lundi à vendredi » en dur) ; en mode application, la paie retient les amendes du mois calculées avec les jours ouvrés saisis, et propose les jours d'absence du pointage (modifiables) ; la paie garde la version des règles | Claude |
| 30/11/2026 | Lot 6 démarré sur le « next » de Gii, et terminé (étapes 6.1 à 6.3). Le Lot 5 n'était pas committé : aucun commit sans demande explicite | Claude |
| 30/11/2026 | Services et paiement : le dû d'un service est calculé, jamais stocké, depuis ses abonnements et ses pointages ; il est payé par un type de frais par service et par année (catégories `CANTEEN`, `DAYCARE`, `TRANSPORT`, créé avec le premier abonnement, nommé « Cantine », « Garderie », « Transport scolaire »), hors de la grille, du recouvrement, des rappels et des pénalités. Le paiement rapide, le reçu et la caisse les prennent sans changement | Claude |
| 30/11/2026 | Lecture de US-39 et US-42, à confirmer : une période commencée (semaine du lundi au dimanche, mois civil, trimestre de trois mois civils depuis le début, année entière) est due en entier, sans prorata, dès son premier jour, jusqu'à la fin de l'abonnement ou de l'année ; on ne paie donc pas d'avance une période pas commencée. Au jour : chaque repas pointé présent. Le prix est figé à l'abonnement (catégorie de la classe, zone de l'arrêt, sinon frais du trajet au mois) ; un nouveau tarif ne vaut que pour les abonnements suivants | Claude, hypothèse à confirmer par Gii |
| 30/11/2026 | Garderie : pas de formule, chaque journée pointée coûte le montant de sa tranche (« récupéré avant »), gardé au pointage ; après la dernière tranche, son montant. Transport : trimestre et année seulement par la zone de l'arrêt | Claude, hypothèse à confirmer par Gii |
| 30/11/2026 | Un changement (fin d'abonnement, jour remis absent, garderie retirée) qui laisserait un service devoir moins que ce qui est payé ou en attente est refusé (`SERVICE_ALREADY_PAID`) : on contre-passe d'abord le reçu | Claude |
| 30/11/2026 | Signalements des parents : sans date de fin, une absence ou un autre signalement vaut pour son jour seulement ; une allergie vaut jusqu'à son retrait. Ni la note ni l'objet ne vont dans l'audit (information de santé) | Claude, à confirmer par Gii |
| 30/11/2026 | Carburant et entretien : suivi de la flotte seulement, pas de sortie de caisse (la dépense se saisit dans Dépenses) ; un kilométrage plus grand avance celui du bus. Le chauffeur ne voit que ses trajets et les élèves à prendre (nom, classe, arrêt), jamais un téléphone ni un montant | Claude, à confirmer par Gii |
| 30/11/2026 | Lot 7 démarré sur le « next » de Gii. Étape 7.1 faite (galerie). Les Lots 5 et 6 restent non committés, faute de demande explicite | Claude |
| 30/11/2026 | Galerie : `GALLERY_READ` à la direction, au comptable et aux enseignants ; `GALLERY_MANAGE` à la direction seule ; ni le personnel non enseignant ni le chauffeur ne voient les photos (des mineurs y figurent). L'écran rappelle de ne publier que des photos dont les familles ont accepté la diffusion : aucun registre du consentement n'est tenu | Claude, à confirmer par Gii |
| 30/11/2026 | Étape 7.2 (assistant, US-05, priorité C) non commencée : en TypeScript, l'appel à Claude passe par le SDK officiel `@anthropic-ai/sdk`, dépendance à accorder comme `uqr` ; il faut aussi une clé API et l'accord de Gii pour envoyer à Anthropic des agrégats de l'école (jamais un nom). Proposition : `POST /assistant/ask`, agrégats D4 seulement, liens choisis dans une liste blanche d'écrans, modèle `claude-opus-5-5`, émulation sans clé hors production | Claude, décision de Gii attendue |
| 30/11/2026 | Étape 7.3 : la revue de sécurité automatique ne tourne pas sans remote git ; revue faite par un agent indépendant en lecture seule sur le code non committé des Lots 5 à 7. Huit points relevés, tous corrigés et testés : (1) un chauffeur lisait tous les abonnés du transport et leurs paiements : nouveau droit `TRANSPORT_OVERSEE` (bureau) pour la liste, le suivi et `GET /bus-routes`, le chauffeur garde `TRANSPORT_READ` pour ses seuls trajets ; (2) personne ne modifie pour soi-même son pointage, sa justification, son horaire, son salaire ni ses avances (`STAFF_SELF_CHANGE`) ; (3) le QR change chaque minute et un scan vaut 3 minutes (au lieu d'un code par jour) ; (4) paie, avance et justification exigent l'année ouverte (`SCHOOL_YEAR_NOT_OPEN`) ; (5) la fin d'un abonnement verrouille l'inscription comme un paiement ; (6) un pointage ou une justification d'un mois payé ou d'une année clôturée est refusé (`CLOCK_MONTH_PAID`) ; (7) les fichiers de la galerie et les bulletins ne passent plus par les routes génériques (`FILE_ENTITY_RESERVED`), et la règle d'une entité ne vaut que dans sa classe ; (8) la clé du QR est dérivée du secret, aléatoire par processus hors production. Reste noté : le motif libre d'une saisie de pointage ou d'une fin d'abonnement va dans l'audit tel qu'écrit | Claude |
| 30/11/2026 | QR du pointage : un code par minute plutôt qu'un code par jour (le USR dit « change chaque jour ») ; plus strict, à confirmer par Gii | Claude, à confirmer par Gii |
| 30/11/2026 | Routes du USR adaptées : l'historique du pointage est `POST /clock/history/query` (la recherche par nom ne passe pas dans l'URL), les mandats restent `GET/POST /mandates` et `POST /mandates/:id/revoke` (un mandat ne se modifie pas : on le révoque et on en accorde un autre) | Claude |
| 30/11/2026 | Fiche du personnel et compte vont ensemble : créer ou modifier une fiche crée ou rattache son compte, inviter ou modifier un compte crée ou rattache sa fiche. Choix de mise en oeuvre, à confirmer : le compte né d'une fiche n'a que le rôle de base (enseignant ou personnel non enseignant), les autres rôles se donnent depuis Comptes, car qui gère les fiches n'a pas toujours le droit de gérer les comptes ; l'invitation et le changement de rôles demandent le genre, le poste, le téléphone et la section d'un enseignant, que la fiche exige en base ; le champ « Compte de connexion » sort de la fiche ; une personne sortie ne reçoit pas de compte ; nom, téléphone et e-mail ne sont pas recopiés d'un côté à l'autre après la création, et sortir une personne ne désactive pas son compte | Gii ; mise en oeuvre : Claude |
| 30/11/2026 | Galerie refaite : mur de tirages non rognés, groupés par mois, et visionneuse plein écran. L'inclinaison légère des tirages (1 degré au plus, annulée au survol) reprend le geste de la tuile de marque ; elle reste propre à la galerie et n'est pas un cinquième geste décoratif général | Gii ; mise en forme : Claude |
| 30/11/2026 | Galerie : publication de plusieurs photos en une fois (20 au plus), sans changer l'API : une requête `POST /gallery/photos` par photo, donc un audit et un fichier par photo ; légende, classe et date valent pour tout l'envoi | Gii ; mise en oeuvre : Claude |
| 30/11/2026 | Actions des lignes : boutons icônes dans une colonne « Actions » en fin de grille, mêmes icônes partout (`RowActions`, table des icônes dans `ui-ux.md` §4). Recouvrement : « Voir les élèves » d'une classe filtrait la liste sans la montrer ; l'action y amène maintenant l'écran et le focus | Gii |
| 30/11/2026 | Tout champ obligatoire d'un formulaire porte une étoile après son libellé (`RequiredMark`, composants de champ partagés) ; inventaire fait sur tous les formulaires de l'app web. Sont exclus les cases à cocher, les filtres, les recherches et les champs « (facultatif) » | Gii |
| 30/11/2026 | Le menu « Classes » ne doit pas apparaître chez le chauffeur ni chez le personnel non enseignant : nouveau droit `CLASS_READ` (direction, comptable, enseignant, mandat scolarité) sur l'entrée du menu et sur `GET /sections` et `GET /classes` ; `GET /years` reste ouvert à tout compte (barre haute). Remplace « tout compte lit les classes » de l'étape 0.9. L'enseignant garde le menu : à confirmer | Gii ; enseignant et mandat : Claude |
| 30/11/2026 | L'entrée « Configuration » sort du panneau gauche : elle ne s'ouvre plus que depuis le menu du badge du compte. Survol en mode sombre : tout fond pastel au survol prend le texte `pastel-fg` (comptes de test, choix de l'école, menu du badge) | Gii |
| 30/11/2026 | Dossier d'un élève : la feuille de modification passe en trois onglets (Élève, Tuteur, Classe), un seul formulaire et un seul enregistrement ; un champ refusé rouvre son onglet. Liste des élèves : vue en grille au choix, photo en grand (US-12), par `renderCards` de `DataTable` ; le choix de la vue vit en mémoire (rien dans le stockage du navigateur) ; les photos d'une page viennent d'un seul appel `POST /students/photo-urls` | Gii ; mise en oeuvre : Claude |
| 30/11/2026 | Seed des élèves de `DEMO` (`npm run seed:students`, `src/db/seed-students-cli.ts`) : passe par l'import de l'application (essai à blanc, une transaction, audit) puis par le service de photo, sous le compte `director@opti.test`. Personnes fictives : noms guinéens, tuteurs partagés par les fratries, téléphones `+224600xxxxxx` (ancien opérateur, hors service, et marqueur du seed), matricules `DEMO-26-nnnn` quand l'école est en saisie libre, portraits dessinés et jamais de photo d'enfant réel. Relançable : une classe déjà remplie est laissée, les photos manquantes sont complétées. Lancé le 30/11/2026 sur la base locale : 1 459 élèves, 1 025 tuteurs, 46 à 54 élèves par classe (capacité des classes laissée à 40) | Gii ; contenu : Claude |
| 30/11/2026 | Badge du compte : le mode d'affichage et les thèmes sortent de son menu (ils restent dans `/settings`, section Préférences) ; une entrée « À propos » y est ajoutée (nom, description, version). Remplace en partie la décision du 29/11/2026 « comme SST ». Le badge d'Atlas garde le mode et les thèmes, faute d'écran de configuration dans Atlas : à confirmer par Gii | Gii ; Atlas : Claude |
| 30/11/2026 | Coquille : la colonne des écrans est centrée. Configuration réorganisée en onglets : Préférences, École (identité, matricule, stockage), Messagerie (crédit, modèles) ; le regroupement des cartes par onglet est un choix de Claude | Gii ; regroupement : Claude |
| 30/11/2026 | Pays à la création d'une école (Atlas et `/register`) : pastilles avec drapeau, et la devise découle du pays (déjà le cas côté serveur, désormais affichée ; `GET /app-info` annonce `{ code, currencyCode }`). Les drapeaux sont huit fichiers SVG dessinés à la main (`opti-web/public/flags`), sans dépendance. La liste reste celle de `registration/countries.ts` (GN et sept pays de l'UEMOA) ; `/register` n'ouvre que `OPEN_COUNTRIES` (`GN` en local). Élargir à d'autres pays demande leur fuseau, leur devise, leur indicatif, leur drapeau et un tarif de messages : à décider par Gii | Gii ; périmètre de la liste : Claude |
| 30/11/2026 | `/register` et création d'une école par Atlas : le code est proposé d'après le nom (`suggestSchoolCode` : nom entier s'il tient en 12 signes, sinon initiales), et reste modifiable ; une fois saisi à la main, il ne suit plus le nom. En local, `OPEN_COUNTRIES` ouvre les huit pays du catalogue (GN, BJ, BF, CI, ML, NE, SN, TG) pour que le choix du pays se voie ; la valeur par défaut du code et la production restent `GN` tant que Gii n'a pas tranché | Gii (demande), réalisé par Claude |
| 30/11/2026 | Menu de gauche séparé en deux blocs, « Au quotidien » et « Paramètres » (Classes, Frais, Règles RH, Mandats), choix de Gii parmi trois propositions. Les écrans et leurs adresses ne bougent pas ; les réglages portés par les modules (types de dépenses, tarifs de cantine, lignes de bus, réglages des notes) restent dans leurs onglets. L'ordre du compte (`menu.order`) reste une seule liste et vaut à l'intérieur de chaque bloc | Gii |
| 30/11/2026 | Galerie, fenêtre « Publier une photo » : le paragraphe d'aide est retiré à la demande de Gii, y compris le rappel de ne publier que des photos dont les familles ont accepté la diffusion (l'écran ne le rappelle donc plus ; aucun registre du consentement n'est tenu). Reste la mention « JPEG ou PNG, 10 Mo au plus » dans la zone de choix du fichier, qui montre l'aperçu, le nom et le poids ; un fichier plus lourd est refusé avant l'envoi | Gii |
| 30/11/2026 | Comptes de l'école : écran « Comptes » (`/accounts`), d'abord proposé par Gii comme onglet de la Configuration, puis placé par Gii le même jour dans le bloc « Paramètres » du menu de gauche ; réservé à `USER_MANAGE` (la direction). API : `PUT /users/:id/roles`, `POST /users/:id/disable`, `/enable`, `/invitation` ; personne ne change ses propres rôles ni son accès (`USER_SELF_CHANGE`) ; l'école garde toujours un directeur actif (`LAST_DIRECTOR`) ; un rôle retiré reste en base, inactif ; un compte réactivé redevient `ACTIVE`, ou `INVITED` s'il n'a jamais créé son mot de passe. Pas de motif demandé à la désactivation (réversible). L'écran invite par e-mail seulement ; l'API accepte toujours un téléphone | Gii (proposition), réalisé par Claude |
| 30/11/2026 | Bouton « Organiser mon menu » retiré du panneau de gauche à la demande de Gii. Le menu suit l'ordre de l'application, en deux blocs ; un ordre ou des entrées masquées déjà enregistrés sur un compte ne sont plus appliqués (sinon une entrée resterait masquée sans moyen de la faire revenir). Le composant `MenuOrganizer`, `saveMenu` et `PATCH /me` (`menu`) restent dans le code, sans entrée : US-03 n'est donc plus offerte à l'écran, à reporter dans le USR | Gii |
| 30/11/2026 | Dépendance `uqr` 0.1.3 (MIT, sans dépendance) accordée par Gii (« uqr »). Le QR code du pointage est dessiné par l'app (composant `QrCode`, SVG, correction M, zone de silence de quatre modules), noir sur blanc dans tous les thèmes ; le lien du jour reste affiché en petit | Gii, réalisé par Claude |
| 01/12/2026 | Recopie des classes d'une année vers une année suivante, à la demande et sur confirmation (Classes, année choisie dans la barre haute). La source est l'année qui précède ; une fenêtre liste ses classes actives, toutes cochées : on décoche celles qu'on rejette, puis on confirme. Sont recopiés le nom, le niveau, la capacité, les matières et leurs coefficients, et la grille de frais (mêmes montants, même devise). Une classe dont le nom existe déjà dans l'année cible est montrée « déjà présente » et ignorée. Les enseignants, la cantine et les élèves ne sont pas recopiés | Gii |
| 01/12/2026 | Recopie des classes, choix de mise en oeuvre à confirmer : un type de frais de la source est repris par son nom dans l'année cible s'il y existe (même catégorie, actif), sinon créé avec sa catégorie, son ordre, son délai de rappel et sa pénalité ; son échéance avance du nombre de mois qui sépare les deux débuts d'année, et une échéance qui sortirait de l'année cible (plus de 120 jours) est laissée vide, avec son rappel et sa pénalité, et signalée « à saisir ». Un nom pris par un type d'une autre catégorie ou désactivé n'est pas recopié (lignes de la grille ignorées, signalées). Les matières ne sont recopiées que pour qui a `ACADEMICS_MANAGE` et hors d'une section dont une période est clôturée ; les frais que pour qui a `FEE_MANAGE`. Tout se fait en une transaction, avec un audit par classe, par type de frais, par jeu de matières et par grille. Étape 7.5, TP-59. À reporter dans le USR (Claude Docs, US-02) puis dans `specifications.md` | Claude |
| 01/12/2026 | Fenêtres « Modifier les frais de <classe> » et « Règles : <section> » refaites pour être plus claires. Frais : une ligne par type (qui le doit, échéance), devise dans le champ, « Non dû » pour un champ vide, totaux d'un nouvel élève et d'un élève réinscrit additionnés au centime (`sumAmounts`, jamais en flottant). Règles : blocs titrés, seuils lus « / N », une carte par période avec sa part de la moyenne annuelle, dates sur toute la largeur (elles étaient tronquées), retrait de n'importe quelle période, erreur sous chaque champ au lieu d'un seul message. Aucun changement d'API ni de règle ; la mise en forme est un choix de Claude, à valider par Gii | Gii (demande) ; mise en forme : Claude |
| 01/12/2026 | Retour de Gii sur « Règles : <section> » et « Classes de <enseignant> » : « trop grand et trop de bavardage ». Les deux fenêtres passent en largeur `max-w-2xl` (option `isWide` de `Modal`, les autres restent à `max-w-lg`), perdent leurs phrases d'aide et d'introduction, et se resserrent : une ligne par période, un rang par section, matières seulement une fois une classe cochée. La fenêtre des enseignants venait d'être refaite par une autre session ; seule l'assertion « Cochez d'abord une ou plusieurs classes » de `Academics.test.tsx` a changé | Gii (demande) ; mise en forme : Claude |
| 01/12/2026 | Saisie des notes à plusieurs (US-50) : plusieurs enseignants peuvent tenir une matière d'une classe et la direction corrige, donc deux personnes peuvent ouvrir la même grille. La grille n'envoie plus que les lignes modifiées, chacune avec la version de la note lue (`version`, `updated_at` à la microseconde, null sans note) ; si une note a changé entre-temps, tout l'enregistrement est refusé (`GRADES_STALE`, 409) et rien n'est écrit. L'écran relit alors la grille : les saisies non touchées ailleurs sont gardées, une note enregistrée par un autre est affichée avec la saisie perdue rappelée dessous (« Modifiée entre-temps »), puis on enregistre à nouveau. Le poids d'une évaluation se saisit à sa création (1 par défaut, de plus de 0 à 10, comme `ck_assessments_weight`) et s'affiche dans la liste ; l'API refuse désormais un poids au-delà de 10 au lieu d'une erreur de la base. TP-38 | Claude |
| 01/12/2026 | Affectation des enseignants (US-31) : plusieurs classes et plusieurs matières se cochent à la fois ; chaque matière cochée va dans toutes les classes cochées qui l'enseignent, et une matière absente d'une classe y est simplement ignorée (affichée « 2 sur 3 »). « Enregistrer » enregistre aussi les affectations cochées mais pas encore ajoutées, pour qu'un choix ne se perde pas en silence. Aucun changement d'API : `PUT /teachers/:id/assignments` reçoit toujours la liste complète | Gii (demande), mise en oeuvre : Claude |
| 01/12/2026 | Clôture de l'année (étape 7.4) corrigée après la recette de bout en bout sur une école dédiée (RECETTE, locale). Deux défauts rendaient la clôture impossible : (1) « Appliquer les barèmes proposés » ouvre les périodes des quatre sections, mais seule une section qui a une classe peut clôturer ses périodes (écran des résultats d'une classe) ; une école qui n'enseigne pas toutes les sections restait bloquée, même en les désactivant ; (2) une période retirée des règles passe inactive sans être clôturée, restait comptée et ne pouvait plus être clôturée (`NOT_FOUND`), même par l'API. `countOpenPeriods` ne compte plus que les périodes actives d'une section qui a une classe active dans l'année. Le lien « Ouvrir l'écran » du point des périodes mène aux résultats (`/academics/results`) et non plus aux paramètres, où rien ne se clôture. TP-56 | Gii (demande), mise en oeuvre : Claude |
| 04/12/2026 | Aucun pays par défaut : `DEFAULT_CALLING_CODE` et `OPEN_COUNTRIES` sont retirées, ainsi que la Guinée par défaut de la création d'une école (`provisionSchool`) et de `public.schools` (`public/0005`). Chaque école a son pays, dont découlent fuseau, devise et indicatif (catalogue `common/countries.ts`, déplacé de `registration/`). Un numéro saisi sans indicatif dans l'école prend celui du pays de l'école (`SchoolContext.callingCode`) ; à la connexion et au mot de passe oublié, où l'école n'est pas connue, l'indicatif était obligatoire (`PHONE_PREFIX_REQUIRED`) : remplacé le même jour par la connexion par e-mail seulement (plus bas). `/register` ouvre tous les pays du catalogue. Remplace la ligne du 30/11/2026 sur `OPEN_COUNTRIES` ; TP-60. À reporter dans le USR (Claude Docs) | Gii |
| 04/12/2026 | Atlas ne crée plus d'école : `POST /atlas/schools`, `GET /atlas/countries` et l'écran `/atlas/schools/new` sont retirés. Une école s'ouvre seulement par `/register` (US-55), toujours ouvert : `SELF_REGISTRATION_ENABLED` et `REGISTRATION_CLOSED` sont retirés, `GET /app-info` n'annonce plus que les pays. Atlas garde le suivi, les modules, la suspension, le crédit, les tarifs et les thèmes. `registered_via` accepte encore `ATLAS` en base pour les écoles déjà ouvertes ; le provisionnement n'accepte plus que `SELF_REGISTRATION` et `SEED`. US-43, US-55 et US-56 revus ; TP-15 et TP-16 adaptés. Risque : sans captcha, seul le limiteur protège `/register` (§2). À reporter dans le USR (Claude Docs) | Gii |
| 04/12/2026 | Connexion par e-mail seulement : tout compte d'école a un e-mail, son seul identifiant ; le téléphone reste une coordonnée (unique par école), jamais un identifiant. `POST /auth/login` et `/auth/forgot-password` prennent `email` (plus `identifier`) ; une invitation (`POST /users`), une fiche du personnel (`POST /staff`) et une fiche ancienne qui reçoit son compte sans e-mail sont refusées (`VALIDATION_FAILED`, `EMAIL_REQUIRED`). L'invitation par SMS est retirée (`common/messaging/sms.ts`, `INVITATION_CHANNEL_REQUIRED`), ainsi que `PHONE_PREFIX_REQUIRED`. `tenant/0016` rend `users.email` obligatoire et désactive (sans supprimer) les entrées de `login_directory` des téléphones. US-01, US-30 et §8 revus ; TP-09, TP-58 et TP-60 adaptés ; description du skill `nodejs-guidelines` corrigée. À reporter dans le USR (Claude Docs) | Gii |
| 05/12/2026 | Code d'école en minuscules partout : base (`ck_schools_code` sur `^[a-z][a-z0-9_]{2,19}$`, codes en place abaissés avec leur audit par `public/0006`), API (`normalizeSchoolCode` : un code tapé en majuscules est abaissé à l'inscription, au provisionnement, dans `X-School-Code`), web, Atlas, e-mails. Le schéma `tenant_<code>` et le dossier de stockage ne changent pas (déjà en minuscules). L'école de test devient `demo`. US-55, TP-16 | Gii |
| 05/12/2026 | Captcha de `/register` : Cloudflare Turnstile. Clés `TURNSTILE_SITE_KEY` (publique, servie au web par `/app-info`) et `TURNSTILE_SECRET_KEY`, exigées en production ; hors production sans elles, émulation `captchaOptional`. Vérification `siteverify` côté API après le limiteur, action `register`, refus si Cloudflare ne répond pas. Le bouton « Créer mon école » n'est plus grisé : un envoi incomplet signale chaque champ. Texte d'aide du code raccourci et phrase « Un formulaire suffit... » retirée de l'invitation. Lève le problème connu du captcha et la question en attente ; US-55, TP-16. À reporter dans le USR (Claude Docs) | Gii |
| 05/12/2026 | Formulaire `/register` : le pays se choisit dans un combo recherchable (`SearchableSelect`), sans pays choisi d'avance ; la devise n'est plus affichée (elle découle toujours du pays côté serveur) ; l'aide « Elle vous servira d'identifiant. » est retirée ; la largeur du formulaire reste celle d'avant (un élargissement à deux colonnes a été refusé). `CountryPicker` et `currencyName` retirés, `CountryFlag` et `public/flags` gardés mais inutilisés. Remplace l'affichage de la devise et les pastilles de la ligne du 30/11/2026 ; TP-16 | Gii |
| 03/12/2026 | Le déploiement Dokku (préproduction et production) est lancé à la main par Gii : le job `deploy` de la CI est retiré (il échouait faute de `DOKKU_HOST`). La CI ne fait plus que les contrôles. Remplace « pas de déploiement manuel » et le déploiement continu de `rules.md` §7 ; TP-06 adapté | Gii |

## 3. Statut des migrations

| Jeu | Migration | Contenu | État |
|---|---|---|---|
| public | `0001_platform_core.sql` | `schema_migrations`, `schools`, `platform_users`, `platform_audit_logs`, `themes`, `module_catalog`, `login_directory`, `message_credit_ledger` | Écrite, testée en intégration |
| public | `0002_platform_auth.sql` | `platform_users.last_login_at` | Écrite, testée en intégration |
| public | `0003_messaging.sql` | `message_rates`, index uniques du grand livre (envoi, remboursement, achat) | Écrite, testée en intégration |
| public | `0004_expense_editing.sql` | `schools.expense_edit_enabled` | Écrite, testée en intégration |
| public | `0005_school_country_required.sql` | `schools` : plus de défaut pour `country_code`, `timezone`, `currency_code` | Écrite, testée en intégration |
| public | `0006_school_code_lowercase.sql` | `schools.code` en minuscules : contrainte `ck_schools_code` remplacée, codes en place abaissés avec leur audit | Écrite, essayée à blanc (DEMO, RECETTE), testée en intégration |
| tenant | `0016_account_email_required.sql` | `users.email` `NOT NULL` ; entrées de `public.login_directory` des téléphones désactivées | Écrite, testée en intégration ; un compte sans e-mail bloque la migration (lui donner son e-mail avant) |
| tenant | `0015_gallery.sql` | `gallery_photos` | Écrite, testée en intégration |
| tenant | `0014_services.sql` | catégories de frais des services, `canteen_categories`, `canteen_class_categories`, `daycare_brackets`, `buses`, `bus_zones`, `bus_routes`, `bus_stops`, `service_subscriptions`, `canteen_checkins`, `daycare_checkins`, `parent_reports`, `fuel_logs`, `maintenance_logs`, unique (`enrollment_id`, `school_year_id`) | Écrite, testée en intégration |
| tenant | `0013_hr_rules_schedules_clock.sql` | `hr_rule_versions` (append-only), `staff_schedule_days`, `clock_events` (append-only), `staff_absence_justifications`, `payroll_payments.hr_rule_version_id` | Écrite, testée en intégration |
| tenant | `0012_expenses_staff_payroll.sql` | `expense_types` (9 lignes par défaut), `expenses`, sources de `cash_movements` étendues, `staff_number_seq`, `staff_members`, `payroll_payments`, `salary_advances` | Écrite, testée en intégration |
| tenant | `0011_attendance_report_cards.sql` | `attendance_sessions`, `attendance_marks`, `report_cards`, `report_card_batches`, `school_profile.absence_alert_enabled` et `absence_alert_channel` | Écrite, testée en intégration |
| tenant | `0010_academics.sql` | `grading_settings`, `grading_periods`, `subjects`, `class_subjects`, `teaching_assignments`, `assessments`, `grades`, `annual_results` | Écrite, testée en intégration |
| tenant | `0009_reminders_recovery.sql` | vue `enrollment_fee_lines` détaillée par remise, `fee_reminders`, `school_profile.reminder_channel` | Écrite, testée en intégration |
| tenant | `0008_waivers_payments_cash.sql` | `prorata_types`, `waivers`, `receipt_sequences`, `payments`, `payment_allocations`, `cash_movements`, `late_penalties`, vue `enrollment_fee_lines`, `school_profile.backdate_limit_days` | Écrite, testée en intégration |
| tenant | `0007_fees.sql` | `fee_types`, `class_fees` | Écrite, testée en intégration |
| tenant | `0006_students.sql` | `students`, `guardians`, `student_guardians`, `enrollments`, `registration_number_sequences`, `school_profile.registration_number_mode` | Écrite, testée en intégration |
| tenant | `0005_school_structure.sql` | `school_years`, `sections` (4 lignes par défaut), `levels`, `classes`, `users.menu_order`, `users.menu_hidden` | Écrite, testée en intégration |
| tenant | `0004_messaging.sql` | `message_templates`, `message_logs`, `outbox_events`, seuil d'alerte de `school_profile` | Écrite, testée en intégration |
| tenant | `0003_attachments.sql` | `attachments`, clé étrangère du logo de `school_profile` | Écrite, testée en intégration |
| tenant | `0002_roles_mandates.sql` | `role_assignments`, `mandates`, `users.last_login_at` | Écrite, testée en intégration |
| tenant | `0001_school_core.sql` | `schema_migrations`, `school_profile`, `users`, `audit_logs` (append-only) | Écrite, testée en intégration |

## 4. Questions en attente

- Nom de domaine ; région GCP (`europe-west1` supposée) ; bucket de SST partagé physiquement ou
  bucket distinct à l'identique.
- Second facteur pour les comptes d'école (hypothèse : directeur et comptable, par e-mail).
- Dépôt GitHub d'opti-school (nom, organisation).
- Tarifs des messages par pays, expéditeurs Brevo, modèles WhatsApp à faire approuver.
- Lot 2 : confirmer le sens du taux de prorata, les droits de la direction (remises, antidatage), la règle des pénalités et des rappels, et le reçu PDF produit dans le navigateur.
- Lot 5 : confirmer les valeurs recommandées et la lecture de US-34 (décisions du 30/11/2026) ; dire si
  les heures supplémentaires doivent être payées et comment ; dire si l'école tiendra un calendrier
  (vacances, fêtes) plutôt que de déduire les jours fermés du pointage.
- Lot 7 : accorder `@anthropic-ai/sdk` et fournir une clé API pour l'assistant, ou le laisser de
  côté (priorité C) ; confirmer les droits de la galerie et la règle du consentement.
- Lot 6 : confirmer qu'une période commencée est due en entier et sans prorata, et si l'on doit
  pouvoir payer d'avance des périodes à venir ; dire si les services ont des rappels et des
  pénalités ; dire si un plein ou un entretien doit sortir de la caisse.
