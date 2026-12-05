# UI/UX - opti-school

## 1. Règles non négociables

1. Aucune couleur codée en dur : uniquement les jetons de thème (`bg-surface`, `text-fg`,
   `bg-primary`, `text-danger`...). Un nouveau jeton s'ajoute à `scripts/generate-themes.mjs`,
   à `tokens.css` et à `PAIRS` de `themes.config.mjs`.
2. Aucun statut porté par la seule couleur : un libellé (et une icône si utile) l'accompagne.
3. Tous les combos (classe, élève, type de frais, membre du personnel...) sont recherchables. La liste s'ouvre au clic, à la frappe ou à la flèche, jamais au seul focus : une fenêtre qui s'ouvre sur un combo ne le déroule pas.
4. Icônes : registre unique `src/icons.ts` (règle ESLint : jamais `lucide-react` en direct).
5. Aucun libellé en dur : clés i18n FR et EN (`i18n.md`).
6. Navigation construite depuis les permissions renvoyées par `GET /me` (à partir de l'étape
   0.4) ; un menu caché ne remplace jamais le contrôle serveur.
7. Aucune erreur technique visible : le code d'erreur de l'API est traduit.
8. Données des élèves : photo et téléphone du tuteur affichés selon la permission ; jamais dans
   le stockage du navigateur.
9. Responsive dès 360 px ; le panneau gauche devient un tiroir sous 1024 px. Toute couche posée sur la page (fenêtre `Modal`, visionneuse de photos, tiroir du menu) fige la page derrière elle par `useScrollLock` (`lib/use-scroll-lock.ts`) : une nouvelle couche l'appelle aussi.
10. Accessibilité : contraste vérifié en CI (4,5:1 texte, 3:1 bordures de champ et focus), focus
    visible, lien d'évitement, rôles ARIA sur les groupes de choix.

## 2. Identité « Cahier d'écolier » et thèmes

Décision de Gii du 29/11/2026 : un design unique qui rappelle l'école (stylos, gommes, couleurs
pastels), simple et minimaliste, jeune et innovant.

- **Clair = la feuille** : papier crème identique dans tous les thèmes (`bg`), lignes de cahier
  (`rule`) et marge rose (`margin`, à partir de 1024 px), cartes blanches posées dessus.
- **Sombre = le tableau noir** : fond sombre teinté par le thème, texte craie.
- **Un thème = une fourniture** : une encre (`primary`, textes et liens) et son pastel
  (`pastel`, `pastel-strong`, texte `pastel-fg`). La couverture du cahier (panneau gauche,
  `sidebar`) prend le pastel très clair du thème.
- **Quatre gestes, pas plus** (classes de `src/index.css`) : `.paper` (feuille lignée),
  `.highlight` (trait de surligneur sous les mots d'un titre de page), `.btn` (bouton
  autocollant : aplat pastel, contour à l'encre, ombre franche qui s'enfonce au clic), `.hand`
  (note manuscrite, une par écran au plus). `.card` pour toute feuille posée. Pas d'autre
  décor : ni illustration, ni dégradé, ni ombre floue.
- **Typographie** : titres `font-display` (Bricolage Grotesque), texte `font-sans` (Figtree),
  notes `font-hand` (Caveat). Polices embarquées (`@fontsource-variable/*`), aucun appel externe.
- **Formes** : pastilles (`rounded-full`) pour la navigation, les badges et les bascules ;
  `rounded-2xl` pour les cartes ; `rounded-xl` pour les boutons.
- **Crayon** (`components/Pencil.tsx`) : dessin en jetons, utilisé pour les aperçus de thèmes.

10 thèmes : `encre` (défaut), `violette`, `gomme`, `recre`, `crayon`, `surligneur`, `tableau`,
`craie`, `cartable`, `ardoise`, chacun clair et sombre, appliqués à chaud par `data-theme` et
`data-mode` sur `<html>`. Jetons : `bg`, `surface`, `surface-2`, `fg`, `fg-muted`, `border`,
`input-border`, `primary`, `primary-strong`, `primary-soft`, `on-primary`, `pastel`,
`pastel-strong`, `pastel-fg`, `sidebar`, `sidebar-active`, `sidebar-fg`, `focus`, `rule`,
`margin`, et pour chaque statut (`success`, `warning`, `danger`, `info`) la couleur et sa version
`-soft`. Les statuts gardent la même teinte dans tous les thèmes.

Emplacement (décisions de Gii du 29/11/2026 et du 30/11/2026) : le thème et le mode se règlent
dans la configuration (`/settings`, section Préférences) ; jamais dans la barre haute, ni comme
entrée « Apparence » du panneau gauche, ni dans le menu du badge du compte d'une école. La
configuration elle-même n'est plus une entrée du panneau gauche (Gii, 30/11/2026) : elle s'ouvre
depuis le menu du badge du compte. Atlas
n'a pas d'écran de configuration : son badge les garde (`<AccountMenu showAppearance />`).

Ordre de priorité (USR §10) : choix de l'utilisateur parmi les thèmes que l'école propose, sinon
couleur de marque de l'école (thème `marque`), sinon thème par défaut de l'école, sinon `encre`.

## 3. Écrans livrés

| Écran | Chemin | État |
|---|---|---|
| Coquille : panneau gauche, barre haute, badge du compte à droite ; la colonne des écrans (`max-w-6xl`) est centrée dans la feuille (Gii, 30/11/2026) | toutes | Fait (0.1), revu le 30/11/2026 |
| Badge du compte : initiales ; son menu porte le nom et les rôles, l'accès à la configuration, « À propos » (fenêtre `AboutDialog` : logo de l'école dans un cercle et son nom surligné, centrés, pour un compte d'école ; puis opti-school, sa phrase de description et la version du paquet sur une ligne ; puis ce que couvre l'application, en liste à icônes sur deux colonnes, plus en pastilles qui ressemblaient à des boutons) et la déconnexion. Plus de mode ni de thèmes dans ce menu pour une école (Gii, 30/11/2026). Atlas : la barre haute ne garde que le badge ; son menu porte le nom, « Opérateur de la plateforme », le mode d'affichage (trois tuiles, icône au-dessus du libellé), « À propos » sans bloc école et la déconnexion ; plus de choix de thème dans Atlas (Gii, 30/11/2026) | toutes | Fait (0.1), revu le 30/11/2026 |
| Accueil : indicateurs de l'école même sans année scolaire (comptes actifs, invitations en attente, personnel, sections ouvertes, années), puis « Effectif comptable » de l'année, ou une ligne et le bouton « Créer l'année scolaire » ; carte « État de l'API » retirée (05/12/2026) | `/` | Fait (0.1, 2.8), revu le 05/12/2026 |
| Connexion d'une école : nom de l'école au-dessus du titre, connexion à cette école seule, sans invitation à créer une école ni comptes de test ; code inconnu signalé (05/12/2026) | `/ecole/:code` | Fait |
| Configuration en onglets (`SettingsHeader`, Gii, 30/11/2026) : Préférences (`/settings`), École (`/settings/school` : identité, matricule, stockage), Messagerie (`/settings/messaging` : crédit, modèles). Un compte ne voit que les onglets qu'il peut ouvrir ; un onglet interdit renvoie aux préférences. Les lignes « section École » ci-dessous vivent sous ces onglets | `/settings/*` | Fait (30/11/2026) |
| Configuration, onglet Préférences : 10 crayons dans le mode courant, mode d'affichage, aperçu des statuts et du bouton | `/settings` (`/appearance` y redirige) | Fait (0.1), enregistré sur le compte (0.4) |
| Connexion de l'école : e-mail seulement (04/12/2026), choix de l'école, code par e-mail, comptes de test `DEMO` hors production | `/login` | Fait (0.4) |
| Pages hors session (connexion, inscription, mot de passe) : pas de badge de compte ; sous la connexion, carte « Créer mon école » si l'inscription libre est ouverte ; la connexion Atlas renvoie une école vers sa propre connexion (Gii, 29/11/2026) | `/login`, `/atlas/login` | Fait |
| Mot de passe oublié et création du mot de passe par lien | `/forgot-password`, `/set-password?token=` | Fait (0.4) |
| Atlas : connexion en deux temps (mot de passe, code reçu par e-mail), comptes de test hors production | `/atlas/login` | Fait (0.3) |
| Atlas : création du mot de passe depuis l'invitation | `/atlas/invitation?token=` | Fait (0.3) |
| Atlas, coquille propre : sections Écoles, Thèmes, Stockage en pastilles, déconnexion | `/atlas/*` | Fait (0.6) |
| Atlas : tableau de bord des écoles (recherche, filtre par statut avec compte, statut libellé, origine, dernière activité) | `/atlas` | Fait (0.6) |
| Atlas : fiche d'une école (chiffres, modules, suspension ou réactivation motivée) | `/atlas/schools/:id` | Fait (0.6) |
| Atlas : catalogue des thèmes ; état du stockage et consommation par école | `/atlas/themes`, `/atlas/storage` | Fait (0.6) |
| Inscription libre d'une école : code vérifié en direct, pays dans un combo recherchable sans pays choisi d'avance, devise ni aide de l'e-mail non affichées (05/12/2026), écran de succès qui dit si l'e-mail est parti ; lien depuis la connexion de l'école et celle d'Atlas, toujours affiché (seule façon d'ouvrir une école, 04/12/2026) ; code en minuscules, bouton toujours actif qui signale les champs à corriger, Cloudflare Turnstile (05/12/2026) | `/register` | Fait (0.6) |
| Configuration, section École : stockage (nombre de fichiers, volume), pour qui gère les réglages | `/settings` | Fait (0.5) |
| Configuration, section École : crédit de messages (solde, mois, prix, seuil d'alerte, achats) et modèles de message (variables permises, alerte avant enregistrement) | `/settings` | Fait (0.7), si le module Messagerie est actif |
| Configuration, section École : identité (nom, thèmes proposés, thème par défaut, couleur de marque avec aperçu clair et sombre et raison du refus, logo) ; le choix « Couleurs de l'école » rejoint les thèmes ; logo dans un cercle qu'il remplit, sans marge ni ombre (composant `SchoolLogo`, le même dans le menu, la configuration et « À propos »), en haut du panneau gauche | `/settings`, toutes | Fait (0.8) |
| Configuration, section École : matricule des élèves (attribué par opti-school ou saisie libre), deux cartes au choix enregistré au clic | `/settings` | Fait (1.1) |
| Liste des élèves : quatre compteurs, recherche, filtres (classe avec précédente et suivante, statut, inscription, genre, internes, dossier à compléter), badges Nouveau et Interne, appel et WhatsApp du tuteur, exports ; vue en grille au choix (bascule Tableau / Grille) : cartes avec la photo en grand, initiales sans photo, nom, matricule, classe et badges | `/students` | Fait (1.4) |
| Dossier d'un élève : photo, matricule, classe et statut, identité et parents, tuteur, inscriptions par année, modification dans une feuille à trois onglets (Élève, Tuteur, Classe) | `/students/:id` | Fait (1.4) |
| Import d'élèves : modèle à télécharger, fichier choisi puis vérifié sans rien enregistrer, trois compteurs, tableau des lignes à corriger avec leur raison, import des lignes prêtes sur confirmation | `/students/import` | Fait (1.3) |
| Inscription d'un élève : quatre cartes (élève et photo, parents, tuteur, classe), pastilles pour le genre et le lien, tuteur connu signalé et rattaché, écran de confirmation avec le matricule en grand | `/students/new` | Fait (1.2) |
| Atlas : tarifs des messages par pays et canal ; recharge du crédit sur la fiche d'une école | `/atlas/rates`, `/atlas/schools/:id` | Fait (0.7) |
| Atlas : opérateurs (05/12/2026) : liste (nom, e-mail, statut libellé, dernière connexion), « Inviter un opérateur » (prénom, nom, e-mail ; lien de 3 jours), actions de ligne renvoyer l'invitation (`SendIcon`, invité seulement), désactiver avec confirmation (`DeactivateIcon`) ou réactiver (`RestoreIcon`) ; aucune action sur sa propre ligne, marquée « (vous) » ; « Mot de passe oublié ? » sur la connexion Atlas puis nouveau mot de passe depuis le lien | `/atlas/operators`, `/atlas/forgot-password`, `/atlas/reset-password?token=` | Fait |
| Classes : liste de l'année choisie (droit `CLASS_READ` : direction, comptable, enseignant ; ni chauffeur ni personnel non enseignant), années scolaires, sections et niveaux (qui gère les réglages) ; chaque section enseignée a sur sa ligne le bouton « Ajouter un niveau : <section> » (section déjà choisie) ; « Nouvelle classe » demande la section, puis un niveau de cette section seulement (« Choisissez d'abord la section », section sans niveau signalée) (05/12/2026) | `/classes` | Fait (0.9), revu le 05/12/2026 |
| Préparer la clôture d'une année (fenêtre ouverte par « Clôturer ») : étapes numérotées dans l'ordre de l'opération, état libellé (Fait, À faire qui bloque, À vérifier qui avertit), nombre et lien vers l'écran qui règle chaque point, étapes des modules inactifs masquées sauf s'il reste des données ; motif exigé, bouton désactivé tant qu'un point bloque ; rappel que l'année suivante s'ouvre à la main | `/classes` | Fait (7.4) |
| Recopier les classes de l'année précédente (bouton de la liste des classes, année non clôturée qui en a une avant elle) : classes listées et cochées, libellé de chacune (À recopier, Rejetée, Déjà présente, Niveau désactivé), Tout cocher et Tout décocher, niveau, section, capacité, matières et frais repris ; types de frais créés, déjà présents ou non recopiés, échéance avancée ou « Échéance à saisir » ; décompte des classes créées et rejetées ; « Recopier N classes » ou « Annuler » ; bilan après la recopie | `/classes` | Fait (7.5) |
| Dupliquer une classe (bouton « Dupliquer <classe> » de chaque ligne, année non clôturée, 05/12/2026) : nom proposé (lettre ou nombre suivant libre dans l'année, modifiable), capacité de la classe source (modifiable) ; phrase qui dit ce qui est repris selon les droits du compte (niveau, matières et coefficients, grille de frais) et que les élèves ne le sont pas ; après création, nombre de matières et de frais repris | `/classes` | Fait (05/12/2026) |
| Frais d'une classe (fenêtre « Modifier les frais de <classe> » de la grille, refaite le 01/12/2026 à la demande de Gii) : une ligne par type de frais, avec qui le doit (nouveaux élèves, élèves réinscrits, tous) et son échéance ; montant aligné à droite, devise dans le champ, « Non dû » quand il est vide ; totaux d'un nouvel élève et d'un élève réinscrit (un seul total sans frais d'inscription ni de réinscription), calculés au centime pendant la saisie | `/fees` | Fait (01/12/2026) |
| Règles d'une section (fenêtre large « Règles : <section> » des paramètres de la scolarité, refaite puis resserrée le 01/12/2026 à la demande de Gii : « trop grand et trop de bavardage ») : notation et barème sur une ligne, puis devoirs (part des compositions déduite), « Admis à » et « Sous réserve à » suivis de « / N » ; une ligne par période (rang, nom, poids, début, fin, retrait) sous des en-têtes de colonnes, dates bornées à l'année ; aucune phrase d'aide, l'erreur s'affiche sous le champ ou sous la ligne fautive | `/academics/settings` | Fait (01/12/2026) |
| Classes d'un enseignant (fenêtre large « Classes de <nom> », resserrée le 01/12/2026 à la demande de Gii) : affectations listées seulement s'il y en a ; un rang par section (nom et « Tout cocher » à gauche, pastilles à droite) ; matières et bouton d'ajout seulement une fois une classe cochée, « 2 sur 3 » sur la pastille d'une matière partielle ; sans introduction | `/academics/settings` | Fait (01/12/2026) |
| Classes d'un enseignant (fenêtre « Classes de <nom> » des paramètres de la scolarité, refaite le 01/12/2026 à la demande de Gii) : affectations regroupées par classe (nom, section, matières en pastilles retirables une à une, classe entière retirée par l'icône), décompte des classes et des matières ; bloc « Ajouter des classes et des matières » : 1. classes à cocher en pastilles par section, « Tout cocher » par section, recherche au-delà de 12 classes ; 2. matières des classes cochées, « 2 sur 3 » quand une matière n'est pas enseignée partout, « Tout cocher » ; « Ajouter N affectations » ; « Enregistrer » prend aussi ce qui est coché sans avoir été ajouté, « Annuler », changements non enregistrés signalés | `/academics/settings` | Fait (01/12/2026) |
| Barre haute : année scolaire active (liste recherchable) ; panneau gauche en deux blocs titrés (Gii, 30/11/2026) : « Au quotidien » (accueil, élèves, encaissement, recouvrement, scolarité, dépenses, personnel, paie, pointage, cantine, galerie, transport) puis « Paramètres » (classes, frais, règles RH, mandats, comptes), un bloc vide n'étant pas dessiné ; le bouton « Organiser mon menu » est retiré (Gii, 30/11/2026) : l'ordre est celui de l'application | toutes | Fait (0.9), revu le 30/11/2026 |
| Comptes, entrée du bloc « Paramètres » du menu de gauche et non un onglet de la Configuration (Gii, 30/11/2026), pour qui gère les comptes : liste (nom, e-mail, rôles, statut libellé Actif, Invité ou Désactivé, dernière connexion), « Inviter un compte » (prénom, nom, e-mail, rôles à cocher), actions en icônes : changer les rôles, renvoyer l'invitation (compte invité), désactiver après confirmation, réactiver ; sur sa propre ligne, seulement « Changer mes rôles » pour qui a `USER_SELF_ROLES` (le directeur), la case Directeur cochée et verrouillée (05/12/2026) | `/accounts` | Fait (30/11/2026), revu le 05/12/2026 |
| Règles RH : version et origine (année, année précédente, valeurs recommandées), sections mode et amendes, horaire de l'école et jours ouvrés, sortie non pointée, absences, retards ; contrôle avant envoi, retour aux valeurs recommandées confirmé ; lecture seule sans paramétrage | `/hr` | Fait (5.1) |
| Horaires du personnel : employés et leurs jours, horaire de l'école par défaut, feuille des sept jours avec copie sur les jours cochés | `/hr/schedules` | Fait (5.2) |
| Historique des règles : une carte par version (date, auteur, avant, après) | `/hr/changes` | Fait (5.1) |
| Mon pointage : arrivée et sortie du jour, chiffres du mois, comment scanner ; pour le bureau, QR du jour et saisie motivée | `/clock` | Fait (5.3) |
| Historique du pointage : période, personne, groupe, situation, synthèse ou jour par jour, indicateurs, export ; justifier une absence, corriger un pointage | `/clock/history` | Fait (5.3) |
| Écran d'entrée : QR code du jour plein écran, hors de la coquille, noir sur blanc dans tous les thèmes (composant `QrCode`, dessiné par l'app avec `uqr`, zone de silence de quatre modules) ; lien du jour en petit pour un téléphone qui ne lit pas le code | `/clock/qr` | Fait (5.3) |
| Retour d'un scan : arrivée ou sortie enregistrée et son heure | `/clock/scan?t=` | Fait (5.3) |
| Mandats : titulaire, module et niveau, période, historique (accord, révocation), état libellé ; accorder (sans soi-même), révoquer avec motif | `/mandates` | Fait (5.4) |
| Paie : colonne « Pointage » ; absences proposées et amendes retenues en mode application | `/payroll` | Fait (5.3) |
| Cantine et garderie : pointage du jour (cantine présent ou absent, « Tous présents » ; garderie par l'heure de départ et son montant), signalements des parents sur chaque ligne (allergie en rouge, libellée) | `/canteen` | Fait (6.1, 6.2) |
| Abonnements cantine et garderie, puis bus : liste, abonner un élève (formule, trajet et arrêt), suivi période par période, fin motivée | `/canteen/subscriptions`, `/transport` | Fait (6.1, 6.3) |
| Tarifs : catégories (prix jour, semaine, mois ; retirer, remettre), catégorie de chaque classe, barème de la garderie | `/canteen/tariffs` | Fait (6.1) |
| Signalements des parents : en cours ou tous, nouveau signalement, retrait motivé | `/canteen/reports` | Fait (6.2) |
| Transport : zones tarifaires, trajets et arrêts ordonnés (zone par arrêt), copie des frais d'une autre année ; flotte (bus, chauffeur, carburant et entretien) ; vue « Mes trajets » du chauffeur | `/transport/routes`, `/transport/fleet`, `/transport` | Fait (6.3) |
| Galerie (refaite le 30/11/2026, Gii : « elle doit porter son nom et être attractive ») : mur de tirages en colonnes, chaque photo entière dans son cadre blanc, posée légèrement de travers comme collée dans le cahier et redressée au survol ; un groupe par mois ; nombre de photos en note manuscrite ; filtre (toutes, toute l'école, une classe) ; un clic ouvre la visionneuse plein écran (`PhotoViewer` : flèches du clavier et de l'écran, position, légende, classe, date, auteur, Échap) ; publication de une à 20 photos à la fois (`PublishPhotosForm` : zone à cliquer ou où déposer, aperçus, retrait d'un fichier, légende, classe et date communes, une requête par photo avec sa progression, les photos refusées restent dans la liste) avec rappel du consentement des familles, retrait motivé | `/gallery` | Fait (7.1), refaite le 30/11/2026 |
| Comptes et fiches du personnel liés (30/11/2026) : la fiche n'a plus de champ « Compte de connexion » mais une note qui dit qu'un compte est créé avec elle et avec quel rôle ; l'invitation d'un compte, et le changement de rôles d'un compte sans fiche, portent un bloc « Fiche du personnel » (téléphone, poste, genre, section pour un enseignant) | `/staff`, `/accounts` | Fait (30/11/2026) |
| Écrans des modules | `/students`, `/fees`... | Emplacement « Module à venir » avec son lot |

## 4. Composants communs (Lot 0, étape 0.9)

À utiliser dans tout écran, sans en refaire un autre :

| Composant | Rôle |
|---|---|
| `DataTable` | Toute liste : recherche, tri et pagination par le serveur (10, 25, 50, 100), export Copier / CSV / Excel / PDF / Imprimer de toutes les lignes filtrées, emplacements `filters` et `actions`. `renderCards` ajoute une vue en cartes de la même page, avec sa bascule. Une colonne `exportOnly` ne part que dans les exports (le téléphone du tuteur, appelé à l'écran par une action). Le filtre par année vient de l'année de la barre haute (`useActiveYear`) |
| `SearchableSelect` | Tout choix dans une liste (règle 3) : recherche sans accents, clavier, option d'effacement pour un filtre |
| `Modal` | Feuille posée sur la page : titre, Échap, croix, focus retenu puis rendu |
| `Tabs`, `TabPanel` | Onglets à l'intérieur d'un écran ou d'une feuille, quand un formulaire est trop long : pastilles, flèches du clavier, panneaux cachés mais gardés dans la page (les champs restent saisis et contrôlés). Les onglets d'un module qui changent d'adresse restent ceux de `PageHeader` |
| `FormField` | Champ d'un formulaire React Hook Form et zod ; le message d'erreur est une clé `validation.*` |
| `RowActions`, `RowAction` | Actions d'une ligne de liste (Gii, 30/11/2026) : toujours dans une dernière colonne nommée « Actions » (`table.actions`), en boutons icônes seuls, le libellé en nom accessible et en infobulle, ton `danger` pour retirer, annuler, contre-passer ou révoquer. Une même action porte la même icône partout : modifier `EditIcon`, voir `ViewIcon`, retirer ou désactiver `DeactivateIcon`, remettre `RestoreIcon`, annuler `CancelIcon`, contre-passer ou révoquer `ReverseIcon`, valider `ValidateIcon`, relancer `RemindIcon`, imprimer `PrintIcon`, télécharger `ExportIcon`, clôturer `LockIcon`, rouvrir `UnlockIcon`, justifier `JustifyIcon`, historique `HistoryIcon`, appeler `CallIcon`, WhatsApp `WhatsAppIcon`. Jamais de bouton texte dans une ligne, ni de colonne d'actions sans titre |
| `RequiredMark` | Étoile d'un champ obligatoire (Gii, 30/11/2026) : tout champ sans lequel un formulaire ne s'enregistre pas la porte après son libellé. `TextField` et `FormField` l'affichent avec `required` ; `SearchableSelect` et `ChoicePills` avec leur propriété `required` ; un champ écrit à la main place `<RequiredMark />` dans son libellé. Jamais sur une case à cocher, un filtre, une recherche ni un champ « (facultatif) ». L'étoile est dessinée par la feuille de style et cachée aux lecteurs d'écran : le texte du libellé ne change pas |
| `MoneyAmount` | Montant et code de devise, milliers groupés selon la langue (`formatMoney`) |
| `EmptyState`, `ErrorState` | Liste vide (quoi faire ensuite) et liste en erreur (code traduit, réessayer) |
| `FileButton` | Choix d'un fichier par un bouton de l'app (05/12/2026) : le champ natif, dont « Choose file » suit la langue du navigateur, reste caché. Logo et photo de l'inscription ; les images acceptées sont celles de `lib/pictures.ts` |
| `StatusBadge`, `TextField`, `ErrorNote` | Statut toujours libellé, champ simple (erreur du champ sous lui avec `error`), erreur d'API traduite. Le pays se choisit dans un `SearchableSelect` (`CountryPicker` retiré le 05/12/2026) |
| `FieldInput` | Champ de saisie de `TextField` et `FormField` (05/12/2026, demande de Gii) : tout champ `type="password"` porte un œil (« Afficher le mot de passe », puis « Masquer le mot de passe ») qui montre la saisie puis la cache ; connexion, connexion Atlas, inscription et création du mot de passe. Icônes `ShowPasswordIcon` et `HidePasswordIcon` du registre |
| `CountryFlag` | Inutilisé depuis le 05/12/2026 (pays en combo). Drapeau d'un pays depuis `public/flags/<code>.svg` (fichiers statiques, décoratifs, à côté du nom). Seule exception à la règle 1 avec le logo d'une école : un drapeau garde ses couleurs dans tous les thèmes. Un pays ajouté à `opti-api/src/common/countries.ts` reçoit son fichier ; sans fichier, le nom s'affiche seul |
| `PageHeader` | Titre surligné, introduction, actions et onglets d'un module (Lot 5) ; les en-têtes des lots précédents peuvent y passer |
