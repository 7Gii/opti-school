# Glossaire FR -> EN

Tout identifiant (table, colonne, code, route, clé i18n) se tire de ce glossaire. Un terme
absent est ajouté ici avant d'être codé.

| Français (USR) | Anglais (code) | Note |
|---|---|---|
| École, établissement | `school` | Un tenant |
| Code école | `school.code` | `UPPER_SNAKE` court, 3 à 20 caractères, schéma `tenant_<code minuscule>` |
| Console Atlas | `atlas` | Console d'exploitation des écoles |
| Inscription libre d'une école | `self_registration`, route `/auth/register` | US-55 |
| Année scolaire | `school_year` | |
| Section (maternelle, primaire, collège, lycée) | `section` | codes `KINDERGARTEN`, `PRIMARY`, `MIDDLE_SCHOOL`, `HIGH_SCHOOL` |
| Classe | `class` (table `classes`) | |
| Niveau | `grade_level` | |
| Élève | `student` | |
| Matricule | `registration_number` | |
| Tuteur, parent | `guardian` | lien `relationship` : `FATHER`, `MOTHER`, `GUARDIAN`, `OTHER` |
| Matricule libre / attribué | `registration_number_mode` | `FREE` / `GENERATED` |
| Interne (internat) | `is_boarding` | |
| Inscription (élève dans une classe pour une année) | `enrollment` | |
| Nouvelle inscription / réinscription | `NEW` / `RETURNING` (`enrollment.kind`) | |
| Repêché | `conditional_pass` | |
| Redoublant | `repeater` | |
| Type de frais | `fee_type` | |
| Frais d'une classe | `class_fee` | |
| Recopie des classes d'une année à l'autre | `class_copy`, route `/years/:yearId/class-copy` | sur confirmation, classe par classe |
| Duplication d'une classe | `duplicateClass`, route `/classes/:classId/duplicate` | dans la même année, sans les élèves |
| Échéance | `installment` | |
| Remise, exemption | `waiver` | |
| Prorata | `prorata_type`, remise `waiver` de type `PRORATA` | taux = part due |
| Pénalité de retard | `late_penalty` | Écran hors périmètre, calcul gardé (USR) |
| Paiement, encaissement | `payment` | |
| Paiement rapide | `quick_payment` | |
| Reçu | `receipt` | |
| Validation des reçus | `payment_validation` | |
| Antidatage | `backdate` | |
| Contre-passation | `reversal` | |
| Caisse | `cash_register`, mouvements `cash_movements` | |
| Recouvrement | `recovery` | |
| Impayés | `outstanding` | |
| Relance | `reminder` | |
| Dépense | `expense` | |
| Type de dépense | `expense_type` | |
| Personnel | `staff_member` | |
| Enseignant | `teacher` | rôle `TEACHER` |
| Personnel non enseignant | `non_teaching_staff` | rôle `NON_TEACHING_STAFF` |
| Chauffeur | `driver` | rôle `DRIVER` |
| Directeur | `director` | rôle `DIRECTOR` |
| Comptable | `accountant` | rôle `ACCOUNTANT` |
| Mandat | `mandate` | Délégation datée de permissions |
| Pointage | `clock_event` (table `clock_events`) | `ARRIVAL`, `DEPARTURE` ; source `QR_SCAN` ou `MANUAL` |
| Règles RH | `hr_rules`, versions `hr_rule_versions` | |
| Mode observation, mode application | `OBSERVATION`, `ENFORCEMENT` | |
| Horaire d'un employé | `staff_schedule_day` | jour ISO, début, fin |
| Jours ouvrés | `working_weekdays` | |
| Sortie non pointée | `missed_exit` | |
| Ce qui est compté (fin du programme, une partie, rien) | `missed_exit_credit` (`SCHEDULE_END`, `PARTIAL`, `NONE`) | |
| Amende, forme de l'amende | `fine`, `fine_kind` (`FIXED`, `DAILY_PERCENT`) | |
| Franchise mensuelle | `free_per_month` | |
| Majoration, amende majorée | `surcharge`, `surcharged_fine` | |
| Retard, retard important, tolérance | `late`, `major_late`, `late_tolerance_minutes` | |
| Départ anticipé | `early_departure` | |
| Justification d'une absence | `staff_absence_justification` (`SICK`, `OTHER`) | |
| QR code du jour | `daily_clock_token` | |
| Paie | `payroll` | |
| Avance sur salaire | `salary_advance` | |
| Cantine | `canteen` | |
| Garderie | `daycare` | |
| Abonnement à un service | `service_subscription` | services `CANTEEN`, `DAYCARE`, `TRANSPORT` |
| Formule (au jour, à la semaine, au mois, au trimestre, à l'année) | `formula` (`DAY`, `WEEK`, `MONTH`, `QUARTER`, `YEAR`) | |
| Catégorie de cantine | `canteen_category` | |
| Tranche horaire de garderie | `daycare_bracket` (`picked_up_before`) | |
| Pointage cantine, garderie | `canteen_checkin`, `daycare_checkin` | |
| Signalement d'un parent | `parent_report` (`CANTEEN_ABSENCE`, `ALLERGY`, `OTHER`) | |
| Trajet, arrêt, zone tarifaire | `bus_route`, `bus_stop`, `bus_zone` | |
| Plein | `fuel_log` | |
| Immatriculation, kilométrage | `registration_plate`, `mileage_km` | |
| Bus, ligne, zone | `bus`, `bus_route`, `bus_zone` | |
| Carburant, entretien | `fuel_log`, `maintenance_log` | |
| Matière | `subject` | |
| Coefficient | `coefficient` | |
| Période (trimestre, semestre) | `grading_period` | codes `TERM`, `SEMESTER` |
| Évaluation (devoir, composition) | `assessment` | types `HOMEWORK`, `EXAM` |
| Note | `grade` | |
| Barème | `grading_scale` | |
| Moyenne | `average` | |
| Rang | `rank` | |
| Mention | `honor` | |
| Bulletin | `report_card` | |
| Appel, présence | `attendance_session`, `attendance_mark` | `PRESENT`, `ABSENT`, `LATE` |
| Absence justifiée | `is_excused` | |
| Galerie, photo de la galerie | `gallery`, `gallery_photo` | pour toute l'école ou une classe |
| Assistant | `assistant` | |
| Crédit de messages | `message_credit` (`message_credit_ledger`) | |
| Modèle de message | `message_template` | |
| Thème, mode clair / sombre | `theme`, `mode` (`LIGHT`, `DARK`, `SYSTEM`) | |
| Couleur de marque | `brand_color`, `brand_tokens` | |
| Pièce jointe, fichier | `attachment` | |
| Remise (bourse, réduction, inscription protégée) | `waiver` (`SCHOLARSHIP`, `DISCOUNT`, `PROTECTED_REGISTRATION`) | |
| Contre-passation | `reversal` (`REVERSED`, `PAYMENT_REVERSAL`) | |
| Antidatage | `backdate` (`is_backdated`, `backdate_reason`) | |
| Pénalité de retard | `late_penalty` | |
| Relance, rappel | `reminder` (`fee_reminders`) | |
| Barème, règles de notation | `grading_settings` (`scale_max`, `pass_threshold`, `conditional_threshold`) | par section et par année |
| Période (trimestre, semestre) | `grading_period` | |
| Matière, coefficient | `subject`, `coefficient` (`class_subjects`) | |
| Affectation d'un enseignant | `teaching_assignment` | |
| Évaluation (devoir, composition, examen) | `assessment` (`HOMEWORK`, `COMPOSITION`, `EXAM`) | |
| Note, appréciation | `grade`, `appreciation` (`ACQUIRED`, `IN_PROGRESS`, `NOT_ACQUIRED`) | |
| Dispensé, absent excusé | `EXEMPT`, `ABSENT_EXCUSED` | |
| Moyenne, rang, mention | `average`, `rank`, `mention` | calculés, jamais stockés |
| Admis, repêché (admis sous réserve), redouble | `PASS`, `CONDITIONAL_PASS`, `REPEAT` | `is_conditional_pass` sur l'inscription |
| Conseil de classe | `council_decision` | |
| Bulletin | `report_card` | |
| Appel, demi-journée | `attendance_session`, `half_day` (`MORNING`, `AFTERNOON`) | |
| Présent, absent, en retard, excusé | `PRESENT`, `ABSENT`, `LATE`, `is_excused` | |
| Réinscription | `reenrollment` (inscription `RETURNING`) | |
| Type de dépense, compte du plan comptable | `expense_type`, `account_code` | |
| Justificatif | `receipt` (pièce jointe `expense`) | |
| Contre-passation d'une dépense | `REVERSED`, `EXPENSE_REVERSAL` | |
| Fiche du personnel, numéro PRS | `staff_member`, `staff_number` | |
| Groupe de paie (primaire, secondaire, direction) | `payroll_group` (`PRIMARY`, `SECONDARY`, `MANAGEMENT`) | |
| Salaire mensuel, jours ouvrés, retenue d'absence | `base_salary`, `working_days`, `absence_deduction` | |
| Bon d'avance | `salary_advance` (`GRANTED`, `DEDUCTED`, `CANCELLED`) | |
