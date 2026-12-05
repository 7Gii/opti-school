# USR - opti-school (React · Express · PostgreSQL)

> Copie du USR rédigé avec Gii dans Claude Docs (https://claude.ai/artifact/X8oqwJXuUTn1JbtbgX6hp8),
> exportée le 29/11/2026 (révision 68, §10 mis à jour avec l'identité « Cahier d'écolier »). Le document Claude Docs reste la version éditée ;
> toute décision nouvelle y est reportée puis recopiée ici. Où ce USR et `rules.md` divergent sur
> une convention technique (clés UUID au lieu de `bigserial`, montants `NUMERIC(14,2)` avec
> devise au lieu de `bigint`), `rules.md` et `database.md` font foi (décision du 29/11/2026,
> `memory.md`).


Nov 29, 2026 · @Gilbert

## 1. Objet et périmètre

Ce document (v2) est le **USR** d'opti-school : la spécification des besoins utilisateurs (rôles, écrans, user stories et critères d'acceptation), complétée d'un modèle de données et d'une esquisse d'API pour une réécriture en **React (front) · Express (API REST) · PostgreSQL (base)**.

- **Lecture de « USR »** : *User Stories / User Requirements Specification*. Si vous entendiez autre chose, dites-le et j'adapte.
- **Source** : 54 captures d'écran de l'application existante « WM-SCHOOL » (école G.S IBRASY, Guinée, monnaie GNF, année 2026-2027), vues sous le profil *Comptable*.
- **Convention** : ce qui est visible à l'écran est décrit tel quel ; ce qui est déduit est marqué **(hypothèse)**.
- **Données personnelles** : les captures contiennent de vrais noms, photos et numéros de téléphone ; aucun n'est repris ici.

## 2. Acteurs et rôles

Six rôles internes ressortent des écrans ; les droits fins passent par des **mandats** (ex. « mandat RH : consultation et paramétrage »), délégués depuis un « Cockpit ».

| Rôle | Source dans les captures | Accès principal |
| --- | --- | --- |
| Super-admin / administration centrale | « accordée par l'administration centrale », « via le Cockpit » | Multi-écoles, activation des options (ex. modification des dépenses), mandats **(plateforme multi-tenant, une école = un tenant, voir §7)** |
| Directeur | Programme du personnel (fonction « Directeur ») | Tout l'établissement, délégation de mandats |
| Comptable | Profil connecté « Comptable » | Élèves, finances, caisse, dépenses, paie, cantine, bus ; RH si mandaté |
| Enseignant | Gestion des enseignants, emploi du temps | Ses classes et matières, pointage **; saisit notes et présences de ses classes** |
| Personnel non enseignant / Chauffeur | « Personnel non enseignant », « compte de type Chauffeur » | Pointage ; chauffeur affecté à un bus |
| Parent / tuteur | Tuteur + numéro, WhatsApp, « Signalements parents », rappels d'échéance | Pas de portail : reçoit rappels et relances par SMS et WhatsApp |

Le personnel se connecte avec son **e-mail** comme identifiant unique (décision du 04/12/2026 : le téléphone reste une coordonnée) et reçoit un lien par email pour créer son mot de passe. Un **assistant IA** en lecture seule répond aux questions sur les totaux et la navigation sans afficher de nom d'élève.

## 3. Inventaire des écrans

Le périmètre couvre 10 modules : les 9 vus dans les captures et le module Scolarité (notes, bulletins, présences, US-49 à 54). Les écrans Forum, Poste, Validation, Pénalités de retard, Dérogations, Transfert et Radiation sont hors périmètre. Toutes les listes partagent le même socle : recherche, tri par colonne, pagination, export Copier / CSV / Excel / PDF / Imprimer, filtre par année scolaire.

| Module | Écran | Ce qu'il fait (observé) |
| --- | --- | --- |
| Socle | Accueil | Carrousel de photos de l'école, menu latéral personnalisable (« Organiser mon menu »), notifications, profil |
| Socle | Assistant WM-SCHOOL | Chat d'aide : navigation pas à pas, totaux de scolarité, listes PDF/Excel ; lecture seule, sans nom d'élève |
| Socle | Galerie image | Galerie de photos d'élèves filtrée par classe |
| Pilotage | Effectif comptable | KPI effectif (classes, garçons/filles, payants, boursiers, protégés, réductions, échéancier spécial, nouveaux/réinscrits, sortis) et argent (attendu, encaissé, reste, taux, exonérations, pénalités) ; cascade tarif plein → reste ; répartition soldés/partiels/impayés ; tableaux par section et par classe |
| Élèves | Nouveaux inscrits | Liste des nouveaux de l'année : matricule, genre, date d'inscription, classe, tuteur + téléphone, statut |
| Élèves | Inscription | Formulaire : matricule (saisie libre ou auto, 3-18 car.), prénom, nom, genre, date et lieu de naissance, père, mère, tuteur, profession, numéro, quartier, classe, champs supplémentaires ; import en masse |
| Élèves | Réinscription | Recherche d'un ancien élève, dossier avec **proposition argumentée** (moyenne, présence, indiscipline, impayés cumulés, ancienneté), onglets Comportement / Critères / Parcours / Finances / Dossier, choix de classe, « Réinscrire et encaisser » ou « sans encaisser » |
| Élèves | Élèves repêchés | Élèves réinscrits avec une moyenne sous le seuil (5/10) : KPI, écart au seuil |
| Élèves | Liste des élèves | Cartes ou liste ; filtres classe, statut, scolarité, genre, données, tri ; compteurs actifs/inactifs/internat ; appel et WhatsApp du tuteur ; sélection multiple |
| Élèves | Info élève | Tableau par classe (parents, tuteur, naissance, quartier) avec « Modifier » ; navigation classe précédente/suivante |
| Personnel | Liste du personnel | Enseignants (matricule PRS-xxxx, section, matières, classes, téléphone), affectations par section, non-enseignants |
| Personnel | Ajout personnel / enseignant | Nom, désignation, quartier, genre, téléphone, email (identifiant de connexion, obligatoire) ; section pour un enseignant |
| Personnel | Paie | Recherche, onglets Paie / Enseignants primaire / secondaire / Direction, mois de paie, bons d'avance, « Payer » |
| Personnel | Règles et horaires RH | Mode observation ou application ; règles sortie non pointée, absences, retards, amendes, franchises, majorations ; horaire par personne ; historique des changements et mandats |
| Personnel | Historique du pointage | Filtre période / personne / groupe / situation ; KPI jours pointés, retards, absences, sorties non pointées ; synthèse ou détail jour par jour |
| Finances | Caisse | Solde, entrées/sorties du jour et du mois, origine par catégorie, destination, par mode de paiement, évolution mensuelle, derniers mouvements ; boutons Mouvements, Valider les reçus, Dépenses, Encaisser |
| Finances | Paiement rapide | Recherche élève, option antidater, option mode de paiement (espèces, virement, mobile money) ; encaisse aussi les services |
| Finances | Prorata de scolarité | Pourcentage appliqué aux tranches ; attribuer (sélection multiple), types de prorata, historique |
| Finances | Mouvement capital | Journal des mouvements (date, antidaté, montant, description, type, entrée/sortie, agent) ; filtre période ; impression |
| Finances | Gestion frais scolarité | Liste des 46 classes ; grille par classe (inscription, réinscription, tranches 1-3) ; copier vers d'autres classes ; frais globaux |
| Finances | Gestion scolarité | Types de frais de l'année : échéance, rappels J-X, pénalité de retard appliquée une fois |
| Finances | Recouvrement | Par classe et sous-total par section : effectif, boursiers, inscrits, réinscrits, protégés, annuel, payé, reste, taux |
| Finances | Scolarités et impayés | KPI dû/payé/reste par type de frais ; filtres classe, frais, statut (impayé, partiel, soldé, exempté) ; classes à relancer ; fiche élève ; Excel et impression |
| Finances | Gestion dépense | Filtres période, type, statut ; KPI total, validées, en attente, moyenne, plus grosse ; graphiques ; top 5 ; validation en masse ; rapport mensuel PDF |
| Cantine & garderie | Gestion | Abonnements (formule, cantine, garderie, bus), pointage du jour, signalements parents |
| Cantine & garderie | Tarifs | Catégories cantine (jour/semaine/mois) ; tranches horaires garderie ; affectation classe → catégorie |
| Transport | Bus | Flotte (nom, immatriculation, marque, modèle, capacité, kilométrage, chauffeur, mise en service, notes) |
| Transport | Abonnements, trajets, zones, carburant, entretien | Abonnement élève lié à un trajet et suivi mensuel ; arrêts et horaires ; zones (mois/trimestre/année) ; pleins ; maintenance |

## 4. User stories et critères d'acceptation

54 stories (US-14 et US-19 retirées avec les écrans hors périmètre), classées par module. Priorité : **M** = indispensable au lancement (MVP), **S** = souhaitable, **C** = plus tard. Les critères reprennent les règles visibles dans les écrans.

### 4.1 Socle : compte, année, navigation

**US-01 (M) Connexion.** En tant que membre du personnel, je me connecte avec mon e-mail et mon mot de passe pour accéder à mon espace.

- Connexion par e-mail uniquement (décision du 04/12/2026) : tout compte de l'école a un e-mail, unique par école ; une invitation, une fiche du personnel qui crée un compte ou un changement de rôles sans e-mail est refusé. Le téléphone reste une coordonnée, unique par école, jamais un identifiant.
- Aucun pays par défaut (décision du 04/12/2026) : un numéro saisi sans indicatif dans l'école prend celui du pays de l'école.
- À la création du compte, un email contient un lien à usage unique pour définir le mot de passe (expiration **(hypothèse : 48 h)**).
- Le menu n'affiche que les modules permis par mon rôle et mes mandats.
- Chaque école a sa page de connexion `/ecole/<code>` (décision du 05/12/2026) : elle montre le nom de l'école et connecte à cette école seule, sans choix d'école ; c'est le lien de tous les e-mails de l'école. Les e-mails ont une mise en page commune, et un code de connexion s'y lit en grand, groupé par trois chiffres.

**US-02 (M) Année scolaire.** En tant qu'utilisateur, je choisis l'année scolaire active pour que tous les écrans filtrent sur elle.

- L'année en cours est sélectionnée par défaut ; le choix est conservé pendant la session.
- Les données d'une année clôturée sont en lecture seule **(hypothèse)**.

**US-03 (S) Organiser mon menu.** En tant qu'utilisateur, je réordonne et masque les entrées du menu ; l'ordre est enregistré sur mon compte.

**US-04 (M) Listes et exports.** En tant qu'utilisateur, je recherche, trie, pagine (10/25/50/100) et exporte toute liste en CSV, Excel, PDF ou impression.

- L'export contient les lignes filtrées, pas seulement la page affichée.
- Les montants sont en GNF avec séparateur de milliers.

**US-05 (C) Assistant.** En tant qu'utilisateur, je pose une question en langage naturel sur la navigation ou les totaux de scolarité.

- L'assistant ne modifie aucune donnée et ne renvoie aucun nom d'élève.
- Il peut proposer un lien vers une liste PDF/Excel.

**US-06 (C) Galerie.** En tant que direction, je publie des photos de l'école ; en tant qu'utilisateur, je filtre la galerie par classe.

### 4.2 Pilotage

**US-07 (M) Tableau de bord « Effectif comptable ».** En tant que comptable ou directeur, je vois pour une année et une section l'effectif et l'argent attendu, encaissé et restant.

- Attendu = tarif plein − bourses − réductions − inscriptions protégées ; la cascade est affichée ligne par ligne.
- Encaissé ne compte que les reçus validés.
- Taux de recouvrement = encaissé ÷ attendu, arrondi à l'entier.
- Répartition des élèves en soldés / partiels / impayés / sans frais dus.
- Tableaux par section et par classe ; option « masquer les classes sans élève » ; bouton « Élèves » vers la liste filtrée.
- Sans année scolaire, l'accueil montre déjà les indicateurs de l'école (décision du 05/12/2026) : comptes actifs, invitations en attente, membres du personnel, sections ouvertes, années scolaires ; le tableau de l'année propose de créer l'année scolaire.

### 4.3 Élèves

**US-08 (M) Inscrire un élève.** En tant que comptable, j'inscris un nouvel élève dans une classe de l'année.

- Obligatoires : prénom, nom, genre, date et lieu de naissance, prénom du père, nom de la mère, tuteur, numéro du tuteur.
- Matricule : si « saisie libre » est activé pour l'école, saisi (lettres, chiffres, tiret, 3 à 18 caractères, unique) ; sinon attribué automatiquement (format observé : AA + numéro + lettre, ex. 260123A).
- L'élève apparaît avec le badge « Nouveau » et les frais d'inscription de sa classe deviennent dus.

**US-09 (S) Importer des élèves.** En tant que comptable, j'importe un fichier Excel/CSV d'élèves ; les lignes invalides sont listées avec la raison, les autres sont créées.

**US-10 (M) Réinscrire avec proposition.** En tant que comptable, je cherche un ancien élève par nom, prénom ou matricule et je décide de sa réinscription à partir d'une proposition argumentée.

- La recherche renvoie au plus 20 résultats et signale « Déjà inscrit cette année ».
- Le dossier affiche : moyenne annuelle, présence, indiscipline (retards), impayés cumulés des années précédentes, années à l'école, évolution moyenne/présence par année.
- La proposition (recommandée / à examiner / déconseillée **(hypothèse sur les niveaux)**) liste ses raisons ; elle est indicative, l'utilisateur décide.
- « Réinscrire et encaisser » ouvre l'encaissement ; « sans encaisser » crée seulement la dette de réinscription.

**US-11 (S) Repêchés.** En tant que directeur, je vois les élèves réinscrits dont la moyenne de l'année précédente est sous le seuil (moitié de la notation, ex. 5/10), avec l'écart au seuil et des KPI (nombre, garçons/filles, classes, plus basse moyenne).

**US-12 (M) Liste des élèves.** En tant qu'utilisateur, je filtre les élèves par classe, statut, situation de scolarité, genre et complétude des données, en vue cartes ou liste.

- Compteurs : affichés, actifs, inactifs, internat, sélectionnés.
- Actions par élève : fiche, photo, appel, WhatsApp du tuteur (désactivé si numéro invalide).

**US-13 (M) Modifier le dossier élève.** En tant que comptable, je modifie parents, tuteur, santé, garderie et coordonnées d'un élève depuis la vue par classe, avec navigation classe précédente/suivante.

### 4.4 Frais et scolarité

**US-15 (M) Grille de frais par classe.** En tant que comptable, je définis pour chaque classe et année les montants d'inscription, de réinscription et des tranches.

- Je peux copier une grille vers d'autres classes, ou définir des frais globaux.
- Un changement de grille recalcule l'attendu des élèves sans toucher aux paiements.

**US-16 (M) Échéances, rappels et pénalités.** En tant que comptable, je fixe par type de frais une date d'échéance (facultative), un délai de rappel J-X et une pénalité de retard.

- Sans échéance : aucun rappel, aucune pénalité.
- Un rappel SMS ou WhatsApp au tuteur part chaque jour de J-X jusqu'à l'échéance tant que la ligne n'est pas soldée.
- La pénalité (ex. 10 % du reste) est ajoutée une seule fois, le lendemain de l'échéance.
- La pénalité appliquée reste visible sur la ligne de l'élève et dans le journal d'audit.

**US-17 (M) Bourses, réductions, inscriptions protégées.** En tant que directeur, j'accorde à un élève une bourse (tranches offertes), une réduction (sur une tranche) ou une inscription protégée (inscription non due) ; l'attendu et la valeur des exonérations sont mis à jour.

**US-18 (S) Prorata.** En tant que comptable, je crée des types de prorata (pourcentage) et je les attribue à un ou plusieurs élèves.

- Le pourcentage s'applique à chaque tranche ; inscription, réinscription et assurance ne changent pas.
- Filtres : classe, avec / sans prorata ; historique des attributions.

### 4.5 Encaissement et caisse

**US-20 (M) Paiement rapide.** En tant que comptable, je cherche un élève et j'encaisse un ou plusieurs frais (scolarité, inscription, services cantine/garderie/bus).

- Les montants dus sont pré-calculés (prorata, bourse, réduction inclus).
- Option antidater : date passée saisie, marquée « Antidaté » dans le journal.
- Option mode de paiement : espèces, virement, mobile money ; sinon « non défini ». Le mobile money est seulement enregistré (opérateur et référence de transaction facultatifs), sans intégration Orange Money ou MTN MoMo.
- Un reçu numéroté est généré (PDF imprimable) et un mouvement d'entrée est créé avec l'agent.
- Un paiement ne peut dépasser le reste dû **(hypothèse)**.

**US-21 (M) Valider les reçus.** En tant que comptable ou directeur, je valide les reçus en attente ; seuls les reçus validés comptent dans la caisse et le recouvrement.

**US-22 (M) Caisse.** En tant que comptable, je vois le solde (entrées validées − sorties validées), l'activité du jour et du mois, la répartition par catégorie et par mode de paiement, l'évolution mensuelle et les 8 derniers mouvements.

**US-23 (M) Journal des mouvements.** En tant que comptable, je consulte et imprime tous les mouvements d'une période (montant, description, type, sens, agent), avec totaux par type.

### 4.6 Recouvrement

**US-24 (M) Recouvrement par classe.** En tant que comptable, je vois par classe et par section : effectif, boursiers, inscrits, réinscrits, protégés, annuel, payé, reste et taux ; chaque chiffre ouvre la liste des élèves concernés.

**US-25 (M) Scolarités et impayés.** En tant que comptable, je suis le dû, le payé et le reste par type de frais et je liste les élèves d'une classe par situation (impayé, partiel, soldé, exempté).

- « Classes à relancer » liste les classes avec un reste à payer.
- Export Excel et impression de la liste des impayés.
- Lien vers la fiche financière de l'élève.

**US-26 (M) Relancer un tuteur.** En tant que comptable, j'envoie une relance par SMS ou WhatsApp aux tuteurs d'une classe ou d'un élève en retard, à partir d'un modèle de message (nom de l'élève, montant restant, échéance).

- Le canal se choisit par envoi ; l'envoi passe par Brevo et débite le crédit SMS/WhatsApp de l'école (§12) ; l'écran affiche le coût estimé et le solde avant validation.
- Chaque envoi est journalisé (destinataire, canal, statut de remise, coût) ; le directeur voit solde, consommation du mois et historique des achats.
- Un numéro invalide est signalé et exclu de l'envoi.

### 4.7 Dépenses

**US-27 (M) Saisir une dépense.** En tant que comptable, je saisis une dépense (type issu du plan comptable, ex. « 62100000 Charge du personnel », montant, date, description) ; elle est « en attente ».

**US-28 (M) Valider des dépenses.** En tant que directeur, je valide une dépense ou toutes les dépenses en attente affichées ; une dépense validée crée une sortie de caisse.

- La modification d'une dépense n'est possible que si l'administration centrale l'a activée pour l'école.

**US-29 (M) Analyser les dépenses.** En tant que directeur, je filtre par période (raccourcis jour, 7 jours, mois, mois dernier, trimestre, année, personnalisé), type, statut et texte, et je vois total, validées, en attente, moyenne, plus grosse, évolution, répartition par type et top 5 ; je télécharge un rapport mensuel PDF.

### 4.8 Personnel et RH

**US-30 (M) Ajouter un membre du personnel.** En tant que directeur ou comptable mandaté, j'ajoute un employé (nom, désignation, quartier, genre, téléphone unique, email obligatoire, avec lequel son compte se connecte) ou un enseignant (avec section) ; un matricule PRS-xxxx est attribué.

**US-31 (M) Affecter les enseignants.** En tant que directeur, j'affecte un enseignant à des classes et matières ; la liste montre section, matières, classes, téléphone.

**US-32 (M) Payer le personnel.** En tant que comptable, je choisis un mois, je vérifie service, absences et bons d'avance de chaque personne (groupes : primaire, secondaire, direction) puis je clique « Payer » ; une sortie de caisse est créée.

- Retenue d'absence = salaire du mois ÷ jours ouvrés × jours d'absence.
- Les amendes ne sont déduites que si le mode « application » est actif.

**US-33 (S) Bons d'avance.** En tant que comptable, j'enregistre une avance sur salaire ; elle est déduite à la paie du mois choisi.

**US-34 (S) Règles RH.** En tant que personne mandatée « paramétrage », je règle :

- Mode : observation (anomalies repérées, rien retenu) ou application.
- Sortie non pointée : ce qui est compté (fin du programme, une partie en %, rien), forme et valeur de l'amende, franchise mensuelle, seuil de majoration.
- Absences : délai de justification (h), jours ouvrés, maladie justifiée payée ou non, amende 2e absence et 3e+.
- Retards : tolérance (min), seuil « important » (min), amende, nombre avant majoration, amende majorée, départ anticipé traité comme retard.
- Bouton « Remettre les valeurs recommandées » ; chaque changement est historisé (date, auteur, avant, après).

**US-35 (S) Horaires du personnel.** En tant que personne mandatée, je définis l'horaire de chaque non-enseignant (jours cochés, début, fin, copie sur tous les jours) ; sans horaire, l'horaire de l'école (08:00-16:00) s'applique ; les enseignants suivent l'emploi du temps des classes.

**US-36 (M) Pointage par QR code ou saisie.** En tant qu'employé, je pointe mon arrivée et ma sortie en scannant avec mon téléphone le QR code affiché à l'entrée de l'école ; en tant que comptable, je saisis ou corrige un pointage à la main.

- Le QR code de l'école change chaque jour et n'est valable que pour cette école ; un scan exige une session ouverte.
- Une saisie ou correction du comptable porte son nom et un motif, visibles dans l'historique.
- En tant que comptable, je consulte l'historique filtré (période, personne, groupe, situation) en synthèse ou jour par jour, et je l'exporte.

**US-37 (S) Mandats.** En tant que directeur, j'accorde à une personne un mandat RH (consultation, ou consultation et paramétrage) ; le changement est historisé.

### 4.9 Cantine et garderie

**US-38 (S) Tarifs cantine et garderie.** En tant que comptable, je crée des catégories cantine avec tarif jour/semaine/mois, j'affecte chaque classe à une catégorie, et je définis les tranches horaires de garderie (récupéré avant telle heure → tel montant, un seul barème).

**US-39 (S) Abonnements et pointage cantine.** En tant que comptable, j'abonne un élève (formule au jour/semaine/mois, cantine, garderie) et je pointe les présences du jour ; les montants dus alimentent le paiement rapide.

**US-40 (C) Signalements parents.** En tant que comptable, j'enregistre un signalement reçu d'un parent par téléphone ou WhatsApp (absence à la cantine, allergie) ; il apparaît au pointage du jour.

### 4.10 Transport

**US-41 (S) Flotte et trajets.** En tant que comptable, j'enregistre les bus (nom, immatriculation, marque, modèle, capacité, kilométrage, chauffeur, mise en service, notes), les trajets avec arrêts, horaires et frais, et les zones tarifaires (mois, trimestre, année) ; je peux copier les frais de l'an dernier.

- Un trajet, un abonnement, un plein ou un entretien exige un bus existant.
- Le chauffeur est choisi parmi les comptes de type « Chauffeur ».

**US-42 (S) Abonnements, carburant, entretien.** En tant que comptable, j'abonne un élève à un trajet (frais par mois issus du trajet, suivi mois par mois, encaissement via paiement rapide) et je suis les pleins et entretiens de chaque bus.

### 4.11 Plateforme et personnalisation

**US-43 (M) Ouvrir une école.** Une école s'ouvre par l'inscription libre (US-55), seule voie depuis la décision du 04/12/2026 : Atlas ne crée pas d'école. Son espace (code unique de 3 à 20 caractères, nom, pays dont découlent le fuseau et la devise) est prêt sans intervention technique.

- Le code n'est jamais réutilisé ; le schéma `tenant_<code>` est créé et migré, les référentiels par défaut sont insérés (sections, types de frais, types de dépenses).
- Le premier directeur est le responsable qui a rempli le formulaire, actif avec le mot de passe qu'il a choisi.
- L'école passe de `PROVISIONING` à `ACTIVE` ; une école `SUSPENDED` refuse toute connexion.

**US-44 (M) Activer des modules.** En tant qu'administrateur de plateforme, j'active ou je coupe un module pour une école (cantine, transport, RH avancée, assistant) ; un module coupé disparaît du menu et son API répond `MODULE_DISABLED`, son historique reste lisible.

**US-45 (M) Choisir un thème.** En tant qu'utilisateur, je choisis l'un des 10 thèmes et le mode clair, sombre ou automatique ; le changement s'applique immédiatement, sans rechargement, et me suit sur tous mes appareils.

- En tant que directeur, je fixe le thème par défaut de l'école et je peux limiter la liste proposée.
- Tous les thèmes respectent un contraste de 4,5:1 sur le texte, vérifié en CI.

**US-46 (S) Identité de l'école.** En tant que directeur, je choisis la couleur de marque (§10), je dépose le logo (PNG, JPEG, WEBP, GIF ou AVIF, réduit à 256 px et stocké en PNG : décision du 05/12/2026), le nom court et la photo d'accueil ; ils remplacent ceux de la plateforme dans le menu, les reçus PDF et les exports.

**US-47 (M) Fichiers.** En tant qu'utilisateur, je dépose photos d'élèves, pièces de dossier, justificatifs de dépense et images d'annonce ; je ne vois jamais un fichier d'une autre école et je télécharge par un lien signé valable 15 min.

**US-48 (S) Consommation de stockage.** En tant que directeur, je vois le volume et le nombre de fichiers de mon école ; en tant qu'administrateur de plateforme, je vérifie l'état du bucket (configuration, accès, écriture, lecture).

**US-55 (M) Inscription libre d'une école.** En tant que responsable d'école, j'ouvre moi-même l'espace de mon école depuis la page publique `/register`, sur le modèle de la page get-started de shoplite.

- Un seul formulaire : nom de l'école, code (3 à 20 lettres minuscules, chiffres ou `_`, commençant par une lettre, disponibilité vérifiée en direct ; minuscules : décision du 05/12/2026), pays (liste avec recherche, tous les pays du catalogue : décision du 04/12/2026), email du responsable, mot de passe et confirmation, captcha Cloudflare Turnstile (décision du 05/12/2026).
- Le bouton de création reste actif : un envoi incomplet signale chaque champ à corriger (décision du 05/12/2026).
- L'envoi est idempotent (un double clic ne crée pas deux écoles) et limité (5 essais par 15 min par IP et par email).
- La validation lance le même provisionnement que US-43 avec l'origine `SELF_REGISTRATION` ; l'écran de succès indique si l'email de bienvenue est parti et mène à la connexion de l'école (`/ecole/<code>`, décision du 05/12/2026).
- Toujours ouverte, sans drapeau (décision du 04/12/2026) : c'est la seule façon d'ouvrir une école ; toute école inscrite apparaît aussitôt dans Atlas (US-56).
- Après la première connexion, un assistant de démarrage guide : apparence (thème, couleur, logo), classes, grille de frais, import des élèves.

**US-56 (M) Atlas, console de supervision des écoles.** En tant qu'opérateur de la plateforme, je surveille et gère toutes les écoles depuis Atlas (`/atlas`), une console distincte de l'application des écoles, sur le modèle d'Atlas de shoplite.

- Authentification propre : comptes `public.atlas_users`, jeton Atlas exigé sur toute route `/api/v1/atlas/*` ; un jeton d'école y est refusé.
- Opérateurs (décision du 05/12/2026) : le premier opérateur d'une installation vient des variables `ATLAS_BOOTSTRAP_EMAIL`, `ATLAS_BOOTSTRAP_FIRST_NAME`, `ATLAS_BOOTSTRAP_LAST_NAME` (invité au démarrage tant qu'aucun opérateur réel n'existe, jamais de mot de passe dans la configuration) ; ensuite, depuis Atlas (Opérateurs), tout opérateur invite les autres (lien de 3 jours), renvoie une invitation, désactive (sessions fermées aussitôt) ou réactive un compte ; personne ne change son propre accès et la plateforme garde au moins un opérateur actif. Mot de passe oublié sur la connexion Atlas : lien de 1 heure.
- Tableau de bord global : une ligne par école (nom, code, pays, statut, origine plateforme ou inscription libre, date d'inscription, dernière activité), filtres et recherche.
- Fiche détaillée : volumétrie (élèves, classes, personnel, paiements de l'année), stockage utilisé dans le bucket, solde et consommation du crédit SMS/WhatsApp, modules actifs, niveau de migration du schéma.
- Actions : activer ou couper un module (US-44), suspendre ou réactiver, créditer le compte SMS/WhatsApp d'une école après paiement (§12), gérer le catalogue des thèmes ; chaque action est tracée dans `platform_audit_logs`. Atlas ne crée pas d'école (décision du 04/12/2026).

### 4.12 Scolarité : notes, bulletins, présences

Module ajouté au périmètre (absent des captures) ; il alimente la réinscription (US-10) et les repêchés (US-11). Les règles ci-dessous sont la proposition par défaut, inspirée du système guinéen (6e année, 10e année et Terminale à examen national) ; chaque école peut les modifier **(US-49)**.

**US-49 (M) Paramétrer l'évaluation.** En tant que directeur, je pars des règles proposées ci-dessous pour chaque section et je les ajuste pour l'année : périodes, barème, matières et coefficients par classe, calcul de la moyenne annuelle, seuils de passage et de repêché. Un changement est historisé et interdit une fois la première période clôturée.

| Section | Périodes | Barème | Notes de la période | Moyenne annuelle | Passage | Repêché (décision du conseil) | Classes d'examen |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Maternelle (crèche à grande section) | 3 trimestres | Appréciations : Acquis, En cours, Non acquis, par domaine (langage, motricité, éveil, vie sociale) | Une appréciation par domaine et par trimestre | Aucune | Automatique, sauf avis contraire du directeur | Sans objet | Aucune |
| Primaire (1re à 6e année) | 3 trimestres | Sur 10 | Moyenne des devoirs (40 %) et de la composition de fin de trimestre (60 %) | Moyenne des 3 trimestres, coefficients par matière | Moyenne annuelle ≥ 5/10 | De 4,50 à 4,99/10 | 6e année : résultat du CEE saisi, il prime |
| Collège (7e à 10e année) | 3 trimestres | Sur 20 | Moyenne des devoirs (40 %) et de la composition (60 %) | (T1 + T2 + 2 × T3) ÷ 4 | Moyenne annuelle ≥ 10/20 | De 9,00 à 9,99/20 | 10e année : résultat du BEPC saisi, il prime |
| Lycée (11e, 12e, Terminale) | 2 semestres | Sur 20 | Moyenne des devoirs (40 %) et de la composition (60 %) | (S1 + 2 × S2) ÷ 3 | Moyenne annuelle ≥ 10/20 | De 9,00 à 9,99/20 | Terminale : résultat du Bac saisi, il prime |

Règles communes proposées :

- Moyenne d'une matière arrondie au centième ; moyenne générale = Σ (moyenne × coefficient) ÷ Σ coefficients ; rang avec ex aequo.
- Une absence justifiée à une évaluation est exclue du calcul ; une absence non justifiée compte 0.
- Mentions sur le bulletin : Passable ≥ moitié, Assez bien ≥ 60 %, Bien ≥ 70 %, Très bien ≥ 80 % du barème ; tableau d'honneur au-dessus de 70 %.
- Un élève repêché passe dans la classe supérieure avec le marqueur `is_repeche` (US-11) ; au-delà de 2 redoublements dans la même section, la réinscription est proposée « à examiner » (US-10).
- Absences : au-delà de 20 % de demi-journées non justifiées sur l'année, le passage requiert la décision du conseil.

**US-50 (M) Saisir les notes.** En tant qu'enseignant, je crée une évaluation (devoir, composition, examen ; date ; barème ; poids) pour une de mes classes et matières, puis je saisis les notes dans une grille élève par élève.

- Seuls les enseignants affectés à la classe et à la matière peuvent saisir ; le directeur peut corriger, avec trace.
- Une note est comprise entre 0 et le barème ; « absent » et « dispensé » sont distincts de zéro.
- Les notes d'une période clôturée ne sont plus modifiables sans réouverture par le directeur.

**US-51 (M) Moyennes et rangs.** En tant que directeur, je vois pour chaque classe et période la moyenne par matière, la moyenne générale pondérée par les coefficients, le rang et la moyenne de la classe ; la moyenne annuelle et la décision (admis, redouble, repêché) sont calculées en fin d'année.

**US-52 (M) Bulletins.** En tant que directeur, je génère les bulletins PDF d'une classe pour une période (logo et thème de l'école, notes, moyennes, rang, appréciations, absences, signature) et je les envoie aux tuteurs par WhatsApp ou j'en imprime le lot.

- Un bulletin n'est généré que si toutes les notes de la période sont saisies ou marquées absentes.
- Le PDF est archivé dans le bucket sous `opti-school/org/<code>/content/report_card/`.

**US-53 (M) Appel quotidien.** En tant qu'enseignant, je fais l'appel de ma classe (présent, absent, en retard) ; en tant que comptable ou surveillant, je justifie une absence.

- Une absence non justifiée déclenche un SMS ou WhatsApp au tuteur le jour même **(hypothèse : activable par l'école)**.
- Le taux de présence et le nombre de retards alimentent le bulletin, la réinscription et l'indiscipline.

**US-54 (S) Suivi des présences.** En tant que directeur, je consulte les absences et retards par classe, élève et période, et j'exporte la liste des élèves les plus absents.

## 5. Exigences non fonctionnelles

| Thème | Exigence |
| --- | --- |
| Multi-tenant | Une école = un tenant = un schéma PostgreSQL `tenant_<code>` ; aucune requête métier hors `withTenant` (§7) |
| Volumétrie | 2 500 élèves, 50 classes, 10 000 paiements par an et par école ; 100 écoles par hôte au lancement **(hypothèse)** |
| Performance | Liste ou tableau de bord en moins de 2 s ; pagination et agrégats côté serveur (vues SQL) ; cache Redis 60 s des paramètres d'école |
| Sécurité | Mots de passe argon2, JWT d'accès 15 min + refresh 30 j révocable (Redis), limiteur de débit, autorisation par rôle et mandat sur chaque route, CORS limité à l'app web |
| Traçabilité | `audit_logs` par schéma (paiements, antidatage, validations, pénalités révoquées, règles RH, mandats) ; `platform_audit_logs` dans `public` ; aucun mouvement de caisse supprimé, seulement contre-passé |
| Argent | Entiers GNF (`bigint`) ; reçus numérotés sans trou par école et par année |
| Fichiers | Un seul bucket privé, préfixe par école, liens signés 15 min, type réel et taille contrôlés, antivirus en production (§9) |
| Thèmes | 10 thèmes × clair/sombre, contraste 4,5:1 vérifié en CI, aucune couleur codée en dur dans un composant (§10) |
| Données personnelles | Photos et coordonnées de mineurs visibles selon le rôle ; l'assistant IA ne reçoit que des agrégats ; aucune donnée personnelle dans les journaux |
| Langue et formats | Français d'abord (i18n prête pour l'anglais), dates jj/mm/aaaa, fuseau par école (Africa/Conakry par défaut) |
| Mobile et réseau | Responsive dès 360 px ; service worker pour les fichiers de l'app seulement, jamais les réponses de l'API |
| Exploitation | `/health` et `/health/tenant`, journaux JSON pino avec `correlation_id`, sauvegardes quotidiennes chiffrées, déploiement Dokku uniquement (§12) |
| Qualité | CI : lint, types, tests, audit des dépendances, recherche de secrets (gitleaks), contraste des thèmes |

## 6. Architecture technique

opti-school reprend la structure et les choix du projet SST : un dépôt, deux paquets (API et web), une infrastructure locale en Docker Compose et un déploiement Dokku. Les ports locaux sont décalés pour ne pas entrer en conflit avec SST, Collecton et e-Lafia.

| Couche | Choix | Repris de SST |
| --- | --- | --- |
| API | Node.js 24, Express 5, TypeScript, `pg` (SQL écrit à la main, migrations SQL numérotées), zod, pino | Oui |
| Web | React 19, Vite, TypeScript, Tailwind 4, React Router, TanStack Query et Table, React Hook Form + zod, i18n | Oui (Recharts et TanStack ajoutés pour les tableaux de bord) |
| Base | PostgreSQL 16, un schéma par école | Oui |
| Cache et file | Redis 7 : sessions, limiteur, cache tenant, verrous des tâches planifiées | Oui |
| Fichiers | Bucket unique Google Cloud Storage (pilote `gcs`), pilote `local` en développement | Oui |
| Emails | Brevo (simulés dans les journaux hors production) | Oui |
| Antivirus | ClamAV en production (app Dokku sans port public) | Oui |
| PDF et Excel | pdfkit (reçus, rapports), exceljs (exports) | Ajout |

Arborescence du dépôt :

```text
opti-school/
  CLAUDE.md  README.md  docker-compose.yml  .nvmrc  .gitleaks.toml
  .ai/                       spécification, architecture, base, UI/UX, règles, mémoire
  docker/postgres/init.sql
  deploy/dokku/              README.md, OPERATIONS.md, setup.sh
  .github/workflows/ci.yml
  opti-api/
    Dockerfile  .env.example
    migrations/{public,tenant}/NNNN_description.sql
    src/
      server.ts  app.ts  routes.ts
      config/                env.ts (zod), emulation.ts
      db/                    pool.ts, connection.ts, tenant.ts (withTenant), migrate.ts, admin-cli.ts, seed
      common/                auth, audit, errors, http, logger, mail, rate-limit, redis
      modules/               platform, auth, schools, students, enrollment, fees, payments,
                             cash, recovery, expenses, staff, payroll, hr, canteen, transport,
                             files, themes, assistant
      jobs/                  rappels, pénalités, absences non justifiées, sauvegarde
  opti-web/
    Dockerfile  docker/nginx.conf  .env.example
    src/
      app/  components/  features/<module>/  i18n/  lib/  stores/
      theme/                 tokens.css + themes/*.css (§10)
```

Local : `docker compose up -d --wait` lance PostgreSQL (port hôte 5570) et Redis (6510) **(hypothèse : ports libres à confirmer)** ; l'API tourne sur l'hôte en 3320 et le web en 5320, en rechargement à chaud.

## 7. Multi-tenant

Chaque école est un tenant isolé dans son propre schéma PostgreSQL, comme une organisation dans SST. Le schéma séparé donne une frontière nette dans le code, des droits distincts et une sauvegarde ou une restauration par école, sans colonne `school_id` à filtrer partout.

| Schéma | Contenu | Accès |
| --- | --- | --- |
| `public` | `schools` (code, statut, pays, fuseau, langue, thème par défaut, modules actifs), `platform_users`, `platform_role_assignments`, `login_directory`, `module_catalog`, `themes`, `countries`, `schema_migrations`, `platform_audit_logs` | Module `platform`, résolution du tenant à la connexion |
| `tenant_<code>` | Tout le reste de l'école : profil, utilisateurs, rôles, mandats, années, classes, élèves, frais, paiements, caisse, dépenses, personnel, paie, cantine, transport, fichiers, `audit_logs`, `schema_migrations` | Tous les modules, via `withTenant` |

`<code>` = `lower(schools.code)` ; le code est en majuscules, 3 à 20 caractères, jamais réutilisé (ex. `IBRASY` → `tenant_ibrasy`).

Résolution par requête :

1. Connexion : email + mot de passe (décision du 04/12/2026). `public.login_directory` associe le hash de l'email normalisé à l'école ; si la personne a un compte dans plusieurs écoles (enseignant vacataire), l'écran propose le choix. Le jeton porte `kind`, `schoolId`, `tenantSchema`, `userId`.
2. Middleware `resolveTenant` : lit l'école du jeton, charge `schools` (cache Redis 60 s : statut, modules, fuseau, thème), refuse une école suspendue (`SCHOOL_SUSPENDED`), pose `req.tenant`.
3. `withTenant(req.tenant, fn)` emprunte une connexion du pool, exécute `SET search_path TO tenant_<code>, public`, puis le réinitialise à la libération ; c'est le seul endroit qui pose un `search_path`.
4. Les comptes de plateforme n'ont pas d'école par défaut ; une route de plateforme qui agit sur une école lit l'en-tête `X-School-Code` et exige la permission `PLATFORM_TENANT_MANAGE`.

Provisionnement (lancé par `POST /api/v1/auth/register`, US-43 et US-55) : insertion dans `schools` en `PROVISIONING`, création du schéma, migrations du jeu `tenant`, profil, référentiels par défaut, modules de l'offre, première année scolaire, compte du directeur, passage en `ACTIVE`, audit dans `platform_audit_logs`.

Migrations : deux jeux, `migrations/public/` et `migrations/tenant/`, suivis dans `public.schema_migrations` et `<tenant>.schema_migrations`. Au démarrage, l'API applique `public` puis `tenant` à chaque école provisionnée. Une migration `tenant` n'écrit jamais de nom de schéma et référence `public.` explicitement.

## 8. Modèle de données

Le cœur reste la chaîne **inscription annuelle → lignes dues → paiements → mouvements de caisse**. L'isolation par schéma retire la colonne `school_id` de toutes les tables de l'école. Chaque table porte `id`, `created_at`, `updated_at` ; les montants sont en `bigint` GNF ; les statuts sont des `text` avec `CHECK`.

| Domaine (schéma) | Tables |
| --- | --- |
| Plateforme (`public`) | `schools`, `platform_users`, `platform_role_assignments`, `login_directory`, `module_catalog`, `school_modules`, `themes`, atlas\_users, message\_credit\_ledger (crédit SMS/WhatsApp par école), `countries`, `platform_audit_logs` |
| École et comptes (`tenant`) | `school_profile` (nom, logo, thème par défaut, thèmes permis, couleur de marque et jetons dérivés, matricule libre ou auto), `users` (email unique et obligatoire, téléphone unique, thème et mode choisis, menu), `role_assignments`, `mandates` |
| Organisation scolaire | `academic_years`, `sections`, `classes`, `subjects`, `teacher_assignments`, `timetable_slots` |
| Élèves | `students`, `guardians`, `student_guardians`, `enrollments`, `yearly_results` (moyenne annuelle, décision), plus les tables du module Scolarité (ligne suivante) |
| Scolarité (notes, bulletins, présences) | grading\_periods, grading\_scales, class\_subjects (coefficient), assessments, grades (valeur, absent, dispensé), report\_cards (PDF, statut), attendance\_sessions, attendance\_marks (présent, absent, retard, justifié) |
| Frais et remises | `fee_types` (échéance, rappel J-X, pénalité %), `class_fees`, `student_fee_items`, `waivers` (type : bourse, réduction, protection, prorata), `prorata_types`, `late_penalties` |
| Encaissement et caisse | `payments`, `payment_allocations`, `receipt_counters`, `cash_movements`, `expense_types`, `expenses` |
| Personnel et RH | `staff`, `staff_schedules`, `hr_rules` (versionnées), `clock_events`, `absences`, `salary_advances`, `payrolls`, `payroll_lines` |
| Services | `canteen_categories`, `daycare_brackets`, `service_subscriptions` (cantine, garderie, bus), `canteen_checkins`, `parent_reports`, `buses`, `bus_routes`, `bus_stops`, `bus_zones`, `fuel_logs`, `maintenance_logs` |
| Transverse | `attachments` (métadonnées des fichiers du bucket), `notifications, message_logs (SMS et WhatsApp : canal, destinataire, statut, coût)`, `audit_logs`, `schema_migrations` |

Optimisations par rapport à la v1 : bourses, réductions, protections et prorata sont réunis dans une seule table `waivers` ; les abonnements cantine, garderie et bus partagent `service_subscriptions` ; la numérotation des reçus passe par `receipt_counters` (verrou de ligne, sans trou).

Tables centrales (schéma `tenant_<code>`) :

```sql
CREATE TABLE students (
  id               bigserial PRIMARY KEY,
  matricule        varchar(18) NOT NULL UNIQUE CHECK (matricule ~ '^[A-Za-z0-9-]{3,18}$'),
  first_name       text NOT NULL,
  last_name        text NOT NULL,
  gender           char(1) NOT NULL CHECK (gender IN ('M','F')),
  birth_date       date NOT NULL,
  birth_place      text NOT NULL,
  father_first_name text NOT NULL,
  mother_full_name text NOT NULL,
  neighborhood     text,
  photo_file_id    bigint REFERENCES attachments(id),
  extra            jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE enrollments (
  id               bigserial PRIMARY KEY,
  student_id       bigint NOT NULL REFERENCES students(id),
  academic_year_id bigint NOT NULL REFERENCES academic_years(id),
  class_id         bigint NOT NULL REFERENCES classes(id),
  kind             text NOT NULL CHECK (kind IN ('new','reenrolled')),
  status           text NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active','inactive')),
  is_repeche       boolean NOT NULL DEFAULT false,
  is_boarding      boolean NOT NULL DEFAULT false,
  UNIQUE (student_id, academic_year_id)
);

CREATE TABLE fee_types (
  id               bigserial PRIMARY KEY,
  academic_year_id bigint NOT NULL REFERENCES academic_years(id),
  code             text NOT NULL,          -- INSCRIPTION, REINSCRIPTION, TRANCHE_1...
  label            text NOT NULL,
  category         text NOT NULL CHECK (category IN
                   ('inscription','reinscription','scolarite','cantine','garderie','bus','assurance')),
  due_date         date,
  reminder_days    int,
  penalty_rate     numeric(5,2),
  prorata_applies  boolean NOT NULL DEFAULT true,
  UNIQUE (academic_year_id, code)
);

CREATE TABLE student_fee_items (
  id               bigserial PRIMARY KEY,
  enrollment_id    bigint NOT NULL REFERENCES enrollments(id),
  fee_type_id      bigint NOT NULL REFERENCES fee_types(id),
  gross_amount     bigint NOT NULL,
  waived_amount    bigint NOT NULL DEFAULT 0,
  penalty_amount   bigint NOT NULL DEFAULT 0,
  paid_amount      bigint NOT NULL DEFAULT 0,
  due_date         date,
  UNIQUE (enrollment_id, fee_type_id)
);

CREATE TABLE payments (
  id               bigserial PRIMARY KEY,
  enrollment_id    bigint NOT NULL REFERENCES enrollments(id),
  amount           bigint NOT NULL CHECK (amount > 0),
  method           text CHECK (method IN ('cash','transfer','mobile_money')),
  paid_on          date NOT NULL,
  is_backdated     boolean NOT NULL DEFAULT false,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','validated','cancelled')),
  receipt_no       text UNIQUE,
  created_by       bigint NOT NULL REFERENCES users(id),
  validated_by     bigint REFERENCES users(id),
  validated_at     timestamptz
);

CREATE TABLE cash_movements (
  id               bigserial PRIMARY KEY,
  academic_year_id bigint NOT NULL REFERENCES academic_years(id),
  direction        text NOT NULL CHECK (direction IN ('in','out')),
  category         text NOT NULL,
  amount           bigint NOT NULL CHECK (amount > 0),
  method           text,
  occurred_on      date NOT NULL,
  source_type      text NOT NULL CHECK (source_type IN ('payment','expense','payroll','reversal')),
  source_id        bigint NOT NULL,
  validated        boolean NOT NULL DEFAULT false,
  created_by       bigint NOT NULL REFERENCES users(id)
);

CREATE TABLE attachments (
  id               bigserial PRIMARY KEY,
  storage_key      text NOT NULL UNIQUE,   -- opti-school/org/<code>/<classe>/<entité>/<id>/<file_id>.<ext>
  entity_type      text NOT NULL,          -- student, expense, post, school...
  entity_id        bigint NOT NULL,
  original_name    text NOT NULL,
  mime_type        text NOT NULL,
  size_bytes       bigint NOT NULL,
  scan_status      text NOT NULL DEFAULT 'PENDING'
                   CHECK (scan_status IN ('PENDING','CLEAN','REJECTED','SKIPPED')),
  uploaded_by      bigint NOT NULL REFERENCES users(id)
);
```

Calculs en vues SQL : reste d'une ligne = gross − waived + penalty − paid ; situation = soldé / partiel / impayé / exempté ; taux = Σ payé ÷ Σ (gross − waived) par classe, section, type de frais ; solde de caisse = entrées validées − sorties validées.

## 9. Fichiers : le bucket de SST

opti-school reprend tel quel le stockage de fichiers de SST (`.ai/architecture.md` §6 de SST) : même bucket GCS privé, mêmes variables, même format de clé, mêmes pilotes et mêmes contrôles. Les objets d'opti-school vivent sous le préfixe `opti-school/` pour ne jamais croiser ceux de SST. L'isolation entre écoles vient du code école dans la clé et du fait que seule l'API détient l'accès au bucket ; le navigateur ne télécharge qu'avec un lien signé.

| Élément | Valeur, alignée sur SST |
| --- | --- |
| Bucket | Celui de SST (`MANAGED_GCS_BUCKET`), privé, chiffré au repos, versionné, accès uniforme, accès public bloqué |
| Clé d'objet | `opti-school/org/<code>/<classe>/<entité>/<id_entité>/<id_fichier>.<ext>`, c'est-à-dire la clé SST `org/<code>/…` précédée de `STORAGE_KEY_PREFIX=opti-school/` |
| Classes de données | `students` (photos, pièces de dossier), `staff` (photos, documents RH), `finance` (justificatifs de dépenses, reçus, rapports), `content` (galerie, bulletins PDF), `branding` (logo 256 px, photo d'accueil), `exports` (exports lourds, supprimés après 7 jours, **hypothèse**) |
| Variables | `STORAGE_DRIVER` (`gcs`, `local`), `STORAGE_LOCAL_DIR`, `MANAGED_GCS_BUCKET`, `MANAGED_GCS_KEY_JSON` (JSON ou base64, facultatif avec un compte de service attaché), `STORAGE_URL_TTL_SECONDS` (900), `FILE_MAX_SIZE_MB` (10) |
| Pilotes | Contrat `put` sans écrasement, `get`, `exists`, `remove`, `signedDownloadUrl`, `ensureConfigured` ; `gcs` en staging et production, `local` en développement seulement (refusé avec `APP_STAGE=production`) |
| Compte de service | Propre à opti-school, `roles/storage.objectAdmin` sur le bucket limité par une condition IAM au préfixe `opti-school/`, et `roles/iam.serviceAccountTokenCreator` sur lui-même pour signer ; il ne peut donc ni lire ni écrire les fichiers de SST |

Règles, identiques à SST :

- Dépôt `POST /files` (multipart, 10 Mo) : type réel contrôlé par la signature du fichier (PDF, JPEG, PNG, DOCX, XLSX), puis ClamAV ; la pièce passe de `SCANNING` à `CLEAN` ou `REJECTED`, et seule une pièce `CLEAN` est servie en production.
- Dépôt en une passe avec `ifGenerationMatch: 0` : une clé n'est jamais réutilisée. Les métadonnées vivent dans `tenant_<code>.attachments` (classe, entité parente), donc une école ne peut jamais résoudre la clé d'une autre.
- Téléchargement : `GET /files/:id/download-url` autorise sur l'objet parent puis renvoie un lien signé V4 de 15 min ; en `local`, l'API signe un jeton HMAC et sert le fichier elle-même.
- Images réduites dans le navigateur avant l'envoi : photo 512 px, logo 256 px.
- Appels au bucket derrière le coupe-circuit (délai, seuil d'échecs, réessai) ; une panne répond `SERVICE_UNAVAILABLE`.
- Diagnostic en quatre étapes (`CONFIGURATION`, `BUCKET_ACCESS`, `WRITE`, `READ`) sur une sonde `opti-school/org/<code>/storage-check/` : `admin-cli storage-check`, `GET /atlas/storage` et vue de l'école avec sa consommation (`usedBytes`, `fileCount` tirés d'`attachments`, US-48), sans jamais afficher le nom du bucket.

## 10. Thèmes dynamiques

L'utilisateur choisit parmi 10 thèmes, chacun en clair et en sombre, et le changement s'applique à chaud par variables CSS, sans rechargement. Les composants n'utilisent que des jetons sémantiques (`--bg`, `--surface`, `--fg`, `--primary`, `--sidebar`, statuts…), comme dans SST ; un thème ne fait que redéfinir ces jetons.

| Code | Nom | Teinte de l'encre (oklch) | Évocation |
| --- | --- | --- | --- |
| `encre` | Encre | bleu 262 | Le bleu du stylo plume, thème par défaut |
| `violette` | Violette | violet 305 | L'encre violette des vieux pupitres |
| `gomme` | Gomme | rose 5 | Le rose de la gomme |
| `recre` | Récré | corail 38 | La cour de récréation |
| `crayon` | Crayon | jaune 80 | Le crayon à papier |
| `surligneur` | Surligneur | jaune-vert 112 | Le fluo des révisions |
| `tableau` | Tableau | vert 160 | Le tableau de la classe |
| `craie` | Craie | bleu ciel 205 | La craie de couleur |
| `cartable` | Cartable | brun 55 | Le cuir du cartable |
| `ardoise` | Ardoise | gris bleu 250 | L'ardoise, neutre pour les longues saisies |

**Identité « Cahier d'écolier »** (décision du 29/11/2026) : l'interface évoque les fournitures d'école, en pastels, simple et minimaliste. Le mode clair est une feuille de papier crème lignée avec sa marge rose, écrite à l'encre ; le mode sombre est un tableau noir écrit à la craie. Chaque thème est une fourniture : une encre (textes, liens) et son pastel (boutons, élément actif, trait de surligneur sous les titres). Quatre gestes seulement, toujours les mêmes : la feuille lignée, le trait de surligneur, le bouton « autocollant » (aplat pastel, contour à l'encre, ombre franche) et la note manuscrite de la maîtresse. Titres en Bricolage Grotesque, texte en Figtree, notes en Caveat. Les aperçus de thèmes sont des crayons dessinés avec les couleurs du thème.

Mécanisme :

1. `opti-web/src/theme/tokens.css` déclare les jetons et leur usage dans Tailwind 4 (`@theme`) ; `themes/<code>.css` définit chaque thème sous `[data-theme="<code>"]` et `[data-theme="<code>"][data-mode="dark"]`.
2. Un petit script dans `index.html` lit le choix mémorisé (localStorage) et pose `data-theme` et `data-mode` sur `<html>` avant le premier rendu, pour éviter un flash de couleurs.
3. Un store (Zustand) expose `setTheme(code)` et `setMode('light'|'dark'|'system')` ; `system` suit `prefers-color-scheme`.
4. Le choix est enregistré sur le compte (`PATCH /me { theme, mode }`) et renvoyé par `GET /me` : il suit l'utilisateur sur tous ses appareils.
5. Ordre de priorité : choix de l'utilisateur, sinon thème par défaut de l'école (`school_profile.default_theme`), sinon `encre`. L'école peut restreindre la liste (`allowed_themes`).
6. Le catalogue vit dans `public.themes` (code, nom, aperçu, actif) : la plateforme peut retirer ou réactiver un thème sans déploiement ; ajouter un nouveau thème demande un fichier CSS, donc une version.
7. Le logo de l'école remplace la marque de la plateforme dans le menu et les reçus ; il est affiché sur une tuile neutre identique dans tous les thèmes.
8. Contrôle qualité : `npm run theme:check` (repris de SST) mesure chaque paire texte/fond de chaque thème et chaque mode (4,5:1 pour le texte, 3:1 pour bordures et focus) et bloque la CI en cas d'échec. Aucun statut n'est porté par la seule couleur.

**Couleur de marque de l'école** (décision du 29/11/2026) : en plus des 10 thèmes, le directeur saisit sa couleur (sélecteur ou code hexadécimal). L'API la convertit en oklch et en dérive les jetons `--primary`, `--primary-strong`, `--primary-soft`, `--sidebar` pour le clair et le sombre, en ajustant la luminosité jusqu'à tenir 4,5:1 ; si aucun réglage ne suffit, la couleur est refusée avec la raison. Les jetons calculés sont stockés dans `school_profile.brand_tokens`, renvoyés par `GET /me` et injectés à l'exécution comme thème `marque` ; ils prennent la place du thème par défaut de l'école, et chaque utilisateur peut toujours choisir un des 10 thèmes.

Page « Apparence » (profil) : grille des 10 aperçus, bascule clair / sombre / automatique, aperçu en direct. Page « Identité » (paramètres de l'école, directeur) : thème par défaut, thèmes permis, logo.

## 11. API Express

API REST JSON sous `/api/v1`. L'école vient du jeton (jamais d'un paramètre), l'année de `?year=` (défaut : année ouverte). Listes : `page`, `pageSize`, `sort`, `q` et filtres ; exports par `?format=csv|xlsx|pdf`. Erreurs au format `{ code, message, details? }` avec des codes stables (`MODULE_DISABLED`, `SCHOOL_SUSPENDED`, `VALIDATION_FAILED`…).

| Ressource | Endpoints | Stories |
| --- | --- | --- |
| Plateforme | `GET /platform/schools` · `PATCH /platform/schools/:id` (statut, modules) · `GET/PATCH /platform/themes` · `GET /platform/storage` | US-43, 44, 48 |
| Auth et profil | `POST /auth/login` · `/auth/choose-school` · `/auth/refresh` · `/auth/logout` · `/auth/set-password` · `GET /me` · `PATCH /me` (thème, mode, menu, photo) | US-01, 03, 45 |
| École | `GET/PATCH /school` (profil, logo, thème par défaut, thèmes permis, matricule libre) · `GET /school/storage` | US-45, 46, 48 |
| Fichiers | `POST /files` (multipart, entité parente) · `GET /files/:id/download-url` · `DELETE /files/:id` | US-47 |
| Années, classes | `GET/POST /years` · `GET /sections` · `GET/POST/PATCH /classes` | US-02 |
| Tableau de bord | `GET /dashboard/finance?section=` · `/dashboard/by-section` · `/dashboard/by-class` | US-07 |
| Élèves | `GET/POST /students` · `GET/PATCH /students/:id` · `POST /students/import` · \`GET /students?filter=new | repeche\` |
| Inscriptions | `GET /reenrollment/search?q=` · `GET /reenrollment/:studentId/proposal` · `POST /enrollments` `{studentId, classId, kind, collect}` | US-10, 14 |
| Frais et remises | `GET/POST/PATCH /fee-types` · `GET/PUT /classes/:id/fees` · `POST /classes/:id/fees/copy` · `GET/POST/DELETE /waivers` · `GET/POST /prorata-types` · `GET /penalties` | US-15 à 19 |
| Paiements et caisse | `GET /enrollments/:id/dues` · `POST /payments` · `POST /payments/validate` `{ids}` · `POST /payments/:id/cancel` · `GET /payments/:id/receipt.pdf` · `GET /cash/summary` · `GET /cash/movements` | US-20 à 23 |
| Recouvrement | \`GET /recovery?groupBy=class | section |
| Dépenses | `GET/POST /expenses` · `PATCH /expenses/:id` · `POST /expenses/validate` · `GET /expenses/stats` · `GET /expenses/report.pdf?month=` · `GET /expense-types` | US-27, 28, 29 |
| Personnel et RH | `GET/POST/PATCH /staff` · `PUT /staff/:id/assignments` · `GET/PUT /staff/:id/schedule` · `GET/PUT /hr/rules` · `POST /hr/rules/reset` · `GET /hr/changes` · `GET/PUT /mandates` · `POST /clock` · `GET /clock/history` | US-30, 31, 34 à 37 |
| Paie | `GET /payroll?month=&group=` · `POST /payroll/:month/pay` · `GET/POST /salary-advances` | US-32, 33 |
| Services | `GET/PUT /canteen/categories` · `GET/PUT /daycare/brackets` · `GET/POST/PATCH /subscriptions?service=` · `POST /canteen/checkins` · `GET /parent-reports` · `GET/POST/PATCH /buses` · `/bus-routes` · `/bus-zones` · `/buses/:id/fuel` · `/buses/:id/maintenance` | US-38 à 42 |
| Contenus et assistant | `GET /gallery` · `POST /assistant/ask` | US-05, 06 |
| Santé | `GET /health` · `GET /health/tenant` · `GET /app-info` | Exploitation |
| Scolarité | GET/PUT /grading/settings · GET/POST /assessments · PUT /assessments/:id/grades · GET /classes/:id/averages?period= · POST /report-cards/generate {classId, periodId} · POST /report-cards/send · POST /attendance/sessions · PUT /attendance/sessions/:id/marks · PATCH /attendance/marks/:id (justifier) · GET /attendance/stats | US-49 à 54 |
| Messagerie | GET/PUT /messaging/templates · POST /messages {channel: sms\|whatsapp, recipients, templateId} · GET /messages (journal) · POST /messaging/webhooks/:provider (statuts de remise) | US-16, 26, 52, 53 |
| Pointage QR | GET /clock/qr (QR du jour, écran d'entrée) · POST /clock/scan {token} · POST /clock (saisie comptable, motif) | US-36 |
| Inscription et réglages | POST /auth/register (public, limité) · GET /auth/register/code-available?code= · PUT /school/brand {color} (renvoie les jetons ou le refus de contraste) · GET /school/messaging/credit (solde, consommation, achats) · POST /messaging/webhooks/brevo | US-55, 46, 26 |
| Atlas | POST /atlas/login · GET /atlas (tableau de bord) · GET /atlas/schools/:id/details · PATCH /atlas/schools/:id (statut, modules) · POST /atlas/schools/:id/credits {amount, reference} · GET/PATCH /atlas/themes · GET /atlas/storage | US-43, 44, 48, 56 |

Chaîne de middlewares : `correlationId` → `rateLimit` → `authenticate` → `resolveTenant` → `requireModule` → `authorize(permission)` → validation zod → handler dans `withTenant`. Paiement, validation, paie et provisionnement s'exécutent chacun dans une transaction. Tâches quotidiennes (verrou Redis, une exécution par école) : rappels J-X, pénalités le lendemain de l'échéance, absences non justifiées, purge des exports.

## 12. Déploiement Docker + Dokku

Le déploiement suit exactement la hiérarchie de SST : Docker Compose en local pour l'infrastructure seulement, une image Docker par paquet, et Dokku comme seule cible de déploiement. Toutes les apps portent le préfixe `opti-` pour cohabiter sans risque avec SST, Collecton et e-Lafia sur un hôte partagé.

| App ou service Dokku | Contenu | Construction |
| --- | --- | --- |
| `opti-api` | API Express, migrations au démarrage, tâches planifiées | `build-dir opti-api`, `Dockerfile` multi-étapes `node:24-bookworm-slim`, utilisateur `node`, port 3000 |
| `opti-web` | Build statique React servi par nginx | `build-dir opti-web`, build Node puis `nginx:1.27-alpine`, argument `VITE_API_URL`, port 80 |
| `opti-db` | PostgreSQL 16 | `dokku postgres:create`, lié à `opti-api` (`DATABASE_URL`) |
| `opti-redis` | Redis 7 | `dokku redis:create`, lié à `opti-api` (`REDIS_URL`) |
| `opti-clamav` | Antivirus (production) | `git:from-image clamav/clamav:1.4`, sans domaine, réseau interne `opti-internal` |

nginx de `opti-web` : `/assets/` en cache un an (fichiers hachés), `index.html` et `sw.js` jamais en cache, toute autre route renvoie `index.html` (SPA).

Variables de `opti-api` :

| Variable | Rôle |
| --- | --- |
| `NODE_ENV`, `APP_STAGE` (`development`, `staging`, `production`) | `staging` garde les émulations (comptes de test, emails simulés, pilote `local`, antivirus facultatif) ; `production` les refuse et exige bucket, Brevo, antivirus et secrets |
| `JWT_SECRET` | Créé une seule fois par `setup.sh`, copié au coffre |
| `CORS_ORIGIN`, `WEB_APP_URL` | Origine de l'app web, liens d'invitation et de mot de passe |
| `STORAGE_DRIVER=gcs`, `MANAGED_GCS_BUCKET=<bucket de SST>, STORAGE_KEY_PREFIX=opti-school/`, `MANAGED_GCS_KEY_JSON`, `STORAGE_URL_TTL_SECONDS=900` | Bucket unique (§9) |
| `BREVO_API_KEY`, `BREVO_FROM` | Emails transactionnels |
| `CLAMAV_HOST=opti-clamav.web`, `CLAMAV_PORT=3310` | Antivirus |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile de `/register` |
| `DEFAULT_THEME=encre` | Thème de repli de la plateforme |

Messagerie (rappels, relances, bulletins, alertes d'absence) : **Brevo pour tout**, avec un seul compte de la plateforme (`BREVO_API_KEY`, déjà utilisé pour les emails comme dans SST) qui envoie emails, SMS (`BREVO_SMS_SENDER`) et WhatsApp (`BREVO_WHATSAPP_SENDER`, numéro validé chez Brevo). Chaque école achète du crédit sur ce crédit global : son solde vit dans `public.message_credit_ledger` (achats crédités depuis Atlas, envois débités au coût unitaire du canal et du pays, remboursement si Brevo signale l'échec). Un envoi qui dépasserait le solde est refusé (`CREDIT_INSUFFICIENT`) ; une alerte part au directeur sous un seuil choisi. Les statuts de remise reviennent par le webhook Brevo. En staging, les messages sont simulés dans les journaux.

Procédure (reprise de `deploy/dokku/README.md` de SST) :

1. Installer Dokku (v0.38.x) et les plugins postgres, redis, letsencrypt sur une VM Ubuntu 24.04 (2 vCPU, 4 Go ; +3 Go pour ClamAV en production), DNS `api.<domaine>` et `app.<domaine>`.
2. Lancer `API_DOMAIN=… WEB_DOMAIN=… LETSENCRYPT_EMAIL=… APP_STAGE=staging bash deploy/dokku/setup.sh` : script idempotent qui crée apps, services, liens, dossiers de build, domaines, ports, taille d'envoi (55 Mo), secrets et variables.
3. Créer le bucket et le compte de service, poser les variables de stockage, vérifier par `dokku run opti-api node dist/db/admin-cli.js storage-check`.
4. Déployer l'API puis le web : `dokku git:sync --build-if-changes opti-api <dépôt> main`, idem `opti-web`.
5. HTTPS : `dokku letsencrypt:enable opti-api` et `opti-web`.
6. Créer le premier administrateur de plateforme (`admin-cli create`) ; la première école s'ouvre par `/register` (US-55).
7. Vérifier : `/health`, `/health/tenant` avec `X-School-Code`, `/app-info` (émulations à `false` en production), un email réel, un fichier EICAR rejeté.

Environnements, comme SST : développement (Mac + Docker Compose), préproduction locale (VM Dokku d'OrbStack partagée), préproduction publique (VM + HTTPS, données fictives), production. `deploy/dokku/OPERATIONS.md` décrit mises à jour (sauvegarde `postgres:export` avant toute migration, API puis web), retour arrière, sauvegardes chiffrées quotidiennes, rotation des secrets et ouverture d'une école.

**Hébergement : Google Cloud uniquement**, comme SST. Une VM Compute Engine (Ubuntu 24.04, disque chiffré) porte Dokku et ses apps ; le bucket GCS est dans la même région ; les sauvegardes chiffrées de PostgreSQL vont dans un bucket de sauvegarde séparé. Région proposée : `europe-west1` (Belgique), la mieux reliée à Conakry **(hypothèse ; `africa-south1` possible)**. Le domaine reste à choisir ; le DNS pointe `api.<domaine>` et `app.<domaine>` vers l'IP fixe de la VM.

## 13. Décisions, lots et questions ouvertes

Décisions de Gii du 29/11/2026 :

| Question | Décision | Effet dans ce document |
| --- | --- | --- |
| Reprise des données WM-SCHOOL | Non, départ de zéro | Pas d'outil de migration ; seul l'import Excel d'élèves (US-09) sert à démarrer |
| Plusieurs écoles dès la v1 | Oui | Multi-tenant dès le lot 0 (§7) |
| Notes, bulletins, présences élèves | Dans le périmètre | Module Scolarité (US-49 à 54), tables et API ajoutées |
| Parents | Pas de portail ; SMS et WhatsApp | Rappels, relances, bulletins et alertes d'absence par SMS et WhatsApp (US-16, 26, 52, 53), journal `message_logs` |
| Pointage du personnel | Saisie du comptable et QR code | US-36 réécrite, endpoints `/clock/qr` et `/clock/scan` |
| Forum, Poste, Validation, Pénalités de retard, Dérogations, Transfert, Radiation | Hors périmètre | US-14 et US-19 retirées, écrans, tables et endpoints associés supprimés |
| Mobile money | Enregistrement uniquement | Mode de paiement + référence facultative, sans intégration d'opérateur (US-20) |
| 10 thèmes et couleur de marque | Oui aux deux | Couleur de marque avec jetons dérivés et contrôle du contraste (§10, US-46) |
| Inscription d'une école | Page /register sur le modèle get-started de shoplite ; Atlas est une console distincte qui supervise les écoles | US-55 (/register, POST /auth/register, drapeau SELF\_REGISTRATION\_ENABLED) et US-56 (console Atlas) |
| Coût des SMS et WhatsApp | Brevo, un compte global pour la plateforme ; chaque école paie son crédit sur ce compte | Solde par école dans message\_credit\_ledger, envoi refusé avec CREDIT\_INSUFFICIENT, recharge depuis Atlas (§12, US-26, US-56) |
| Barèmes, périodes, passage | Proposition acceptée, à condition qu'elle reste modifiable | Règles par défaut dans US-49, modifiables par chaque école et pour chaque année scolaire |
| Hébergement | GCP uniquement, comme SST | VM Compute Engine + Dokku, bucket GCS dans la même région (§12) |
| Bucket de fichiers | Aligné sur SST | Même bucket GCS, même format de clé, mêmes variables et pilotes, sous le préfixe opti-school/ (§9) |

Lots :

1. **Lot 0, socle plateforme** : dépôt, CI, Docker Compose, Dokku staging, multi-tenant et provisionnement, auth, fichiers dans le bucket de SST, 10 thèmes, messagerie Brevo et crédit par école, inscription libre et console Atlas, listes et exports (US-01 à 04, US-43 à 48, US-55, US-56).
2. **Lot 1, élèves** : inscription, import, liste, dossier (US-08, 09, 12, 13).
3. **Lot 2, finances cœur** : frais, remises, paiement rapide, validation des reçus, caisse, journal, recouvrement, impayés, relances, tableau de bord (US-07, US-15 à 18, US-20 à 26).
4. **Lot 3, scolarité** : paramétrage, notes, moyennes, bulletins, appel (US-49 à 54), puis réinscription et repêchés qui en dépendent (US-10, 11).
5. **Lot 4, dépenses et paie** (US-27 à 33).
6. **Lot 5, RH** : règles, horaires, pointage QR et saisie, mandats (US-34 à 37).
7. **Lot 6, services** : cantine, garderie, transport (US-38 à 42).
8. **Lot 7, extras et production** : galerie, assistant, passage en production (antivirus, sauvegardes, durcissement).

Hypothèses restantes : le « Cockpit » est l'espace de la direction ; région GCP `europe-west1` ; « aligner le bucket sur SST » est lu comme le même bucket physique, opti-school n'y voyant que son préfixe `opti-school/`. Si tu préfères un bucket distinct configuré à l'identique, seule `MANAGED_GCS_BUCKET` change.

Questions ouvertes :

- [ ] Choisir le nom de domaine, confirmer la région GCP et confirmer le partage physique du bucket de SST (ou un bucket distinct à l'identique).
