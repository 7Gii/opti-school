# Base de données - opti-school

## 1. Conventions obligatoires

Reprises de SST (`database-conventions`), sans zone clinique :

1. Quatre champs d'audit sur **toute** table : `created_at`, `created_by`, `updated_at`,
   `updated_by` (`TIMESTAMPTZ` et `UUID`, acteur ou `SYSTEM_ACTOR_ID`).
2. `is_active BOOLEAN NOT NULL DEFAULT TRUE` sur tout référentiel ou table de paramétrage ;
   jamais de `DELETE` métier.
3. Clé primaire `UUID` `<entité>_id DEFAULT gen_random_uuid()` (exception : catalogues à clé
   naturelle, `themes.theme_code`, `module_catalog.module_code`).
4. Anglais uniquement, `snake_case` (`rules.md` §2.1) ; contenu affiché en `name_fr`, `name_en`.
5. Statuts et types en `VARCHAR` + `CHECK (col IN (...))`, valeurs `UPPER_SNAKE_CASE` ; pas
   d'`ENUM`.
6. `DATE` suffixée `_on`, `TIMESTAMPTZ` suffixé `_at`, montants `NUMERIC(14,2)` + `currency_code
   CHAR(3)` (`rules.md` §16).
7. Clés étrangères indexées, jamais `ON DELETE CASCADE` ni `SET NULL`. Noms : `fk_<table>_<col>`,
   `uq_<table>_<cols>`, `ix_<table>_<cols>`, `ck_<table>_<règle>`, `tr_<table>_<effet>`.
8. Classe de données de chaque table en `COMMENT ON TABLE` et dans ce dictionnaire
   (`rules.md` §14).
9. Journaux et grands livres append-only : déclencheur `public.forbid_update_delete()`.
10. Migrations `NNNN_description.sql`, jamais modifiées une fois appliquées ; une migration
    `tenant` n'écrit aucun nom de schéma et préfixe `public.` les objets de la plateforme.

## 2. Dictionnaire

### 2.1 Schéma `public` (`migrations/public/0001_platform_core.sql`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `schema_migrations` | technique | `version` | créée par le migrateur |
| `schools` | D1 | `school_id`, `code` (unique, minuscules `^[a-z][a-z0-9_]{2,19}$` depuis `public/0006`), `name`, `status` (`PROVISIONING`, `ACTIVE`, `SUSPENDED`, `ARCHIVED`), `country_code`, `timezone`, `locale`, `currency_code`, `default_theme`, `enabled_modules[]`, `registered_via` (`ATLAS`, `SELF_REGISTRATION`, `SEED`) | un tenant par ligne ; `country_code`, `timezone` et `currency_code` sans valeur par défaut (`public/0005`) : le fuseau et la devise suivent le pays |
| `platform_users` | D2 | `platform_user_id`, `email` (unique sans casse), `first_name`, `last_name`, `password_hash`, `status`, `last_login_at` (`public/0002`) | comptes Atlas |
| `platform_audit_logs` | technique | `action`, `outcome`, `entity`, `entity_id`, `school_id`, `actor_id`, `actor_kind`, `data_class`, `description`, `reason`, `before_state`, `after_state`, `correlation_id` | append-only |
| `themes` | D0 | `theme_code`, `name_fr`, `name_en`, `hue`, `sort_order` | 10 lignes |
| `module_catalog` | D0 | `module_code`, `name_fr`, `name_en`, `is_core`, `sort_order` | 13 modules, 5 de base |
| `login_directory` | D2 | `identifier_hash` (SHA-256 de l'e-mail), `school_id`, `user_id` | unique (hash, école) ; les entrées des téléphones sont désactivées par `tenant/0016` |
| `message_credit_ledger` | D1 | `school_id`, `entry_type` (`PURCHASE`, `SEND`, `REFUND`, `ADJUSTMENT`), `amount` (signe contrôlé), `currency_code`, `channel` (`SMS`, `WHATSAPP`, `EMAIL`), `reference`, `reason` | append-only, solde = somme |
| `message_rates` | D1 | `country_code`, `channel` (`SMS`, `WHATSAPP`), `unit_price`, `currency_code` | unique (pays, canal) ; saisi dans Atlas ; sans tarif, pas d'envoi |

### 2.2 Schéma `tenant_<code>` (`migrations/tenant/0001_school_core.sql`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `schema_migrations` | technique | `version` | |
| `school_profile` | D0 | `display_name`, `logo_attachment_id`, `default_theme` (FK `public.themes`), `allowed_themes[]`, `brand_color` (`#rrggbb`), `brand_tokens` | une seule ligne (`is_singleton`) |
| `users` | D2 | `user_id`, `first_name`, `last_name`, `phone_e164` (unique), `email` (unique sans casse, `NOT NULL`, seul identifiant de connexion), `password_hash`, `status` (`INVITED`, `ACTIVE`, `DISABLED`), `theme_code`, `display_mode` (`LIGHT`, `DARK`, `SYSTEM`) | e-mail obligatoire (`tenant/0016`) ; le téléphone est une coordonnée |
| `role_assignments` | D1 | `user_id`, `role_code` (5 rôles de base), unique par compte et rôle | rôles d'un compte (`tenant/0002`) |
| `mandates` | D1 | `user_id`, `module_code`, `mandate_level` (`READ`, `MANAGE`), `starts_on`, `ends_on`, `status`, `granted_by`, révocation motivée ; jamais sur soi-même (`CHECK`) | mandats (`tenant/0002`) |
| `attachments` | D2 | `data_class`, `entity`, `entity_id`, `object_key` (unique), `original_name`, `content_type`, `size_bytes`, `sha256`, `scan_status` (`SCANNING`, `CLEAN`, `REJECTED`, `SKIPPED`) | métadonnées des fichiers ; les octets sont dans le bucket (`tenant/0003`) |
| `audit_logs` | technique | comme `platform_audit_logs`, sans `school_id` | append-only |

### 2.3 Tables à venir

Le modèle du USR (`specifications.md` §8) est la cible ; chaque lot écrit ses migrations en
appliquant les conventions du §1 (UUID et `NUMERIC(14,2)` à la place des `bigserial` et
`bigint` du USR). Ordre : rôles, attributions et mandats (0.4), `attachments` (0.5),
années, sections, classes (0.9), puis les tables des lots 1 à 7 (`delivery-plan.md`).

### Structure de l'école (tenant, étape 0.9)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `school_years` | D1 | `label` (unique), `starts_on`, `ends_on`, `status` (`PLANNED`, `OPEN`, `CLOSED`), `opened_at`, `closed_at`, `close_reason` | une seule `OPEN` (index unique partiel) ; `CLOSED` exige date et motif, lecture seule ensuite |
| `sections` | D1 | `section_code` (`KINDERGARTEN`, `PRIMARY`, `MIDDLE_SCHOOL`, `HIGH_SCHOOL`), `sort_order`, `is_active` | les quatre lignes sont insérées par la migration ; l'école désactive celles qu'elle n'enseigne pas |
| `levels` | D1 | `section_id`, `name` (unique sans casse), `sort_order`, `is_active` | nommés par l'école, gardés d'une année à l'autre |
| `classes` | D1 | `school_year_id`, `level_id`, `name`, `capacity`, `is_active` | nom unique par année (sans casse) ; la section vient du niveau |
| `users` (ajout) | D1 | `menu_order[]`, `menu_hidden[]` | menu rangé par le compte (US-03) ; ne donne ni ne retire aucun droit |

### Élèves (tenant, étape 1.1, `tenant/0006`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `students` | D2 | `registration_number` (unique, majuscules, `^[A-Z0-9-]{3,18}$`), `first_name`, `last_name`, `gender` (`MALE`, `FEMALE`), `born_on`, `birth_place`, `father_first_name`, `mother_full_name`, `neighborhood`, `health_notes`, `photo_attachment_id`, `is_active` | jamais supprimé |
| `guardians` | D2 | `full_name`, `phone_e164` (unique), `occupation`, `neighborhood`, `is_active` | une ligne par numéro, partagée par la fratrie |
| `student_guardians` | D2 | `student_id`, `guardian_id`, `relationship` (`FATHER`, `MOTHER`, `GUARDIAN`, `OTHER`), `is_primary` | un seul tuteur principal actif par élève |
| `enrollments` | D2 | `student_id`, `school_year_id`, `class_id`, `kind` (`NEW`, `RETURNING`), `status` (`ACTIVE`, `INACTIVE`), `enrolled_on`, `is_conditional_pass`, `is_boarding` | une par élève et par année ; clé étrangère composée (classe, année) |
| `registration_number_sequences` | D1 | `year_code` (clé naturelle), `last_value` | compteur des matricules générés |
| `school_profile` (ajout) | D0 | `registration_number_mode` (`GENERATED`, `FREE`) | |

### Finances (tenant, Lot 2, `tenant/0007` à `0009`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `fee_types` | D1 | `school_year_id`, `name`, `category` (`REGISTRATION`, `RE_REGISTRATION`, `TUITION`, `INSURANCE`), `sort_order`, `due_on`, `reminder_days`, `penalty_rate`, `is_active` | rappel et pénalité exigent une échéance |
| `class_fees` | D1 | `school_year_id`, `class_id`, `fee_type_id`, `amount`, `currency_code`, `is_active` | une ligne par classe et par frais ; clés composées avec l'année |
| `prorata_types` | D1 | `name`, `rate` (part due, entre 0 et 100 exclus), `is_active` | |
| `waivers` | D2 | `enrollment_id`, `kind` (`SCHOLARSHIP`, `DISCOUNT`, `PROTECTED_REGISTRATION`, `PRORATA`), `fee_type_id`, `amount`, `prorata_type_id`, `rate`, `reason`, `is_active`, `revoked_at`, `revoked_by`, `revoke_reason` | retirée avec un motif, jamais supprimée |
| `receipt_sequences` | D1 | `school_year_id` (clé), `last_value` | compteur des reçus, tiré sous verrou |
| `payments` | D2 | `enrollment_id`, `school_year_id`, `receipt_number` (unique), `receipt_rank`, `amount`, `currency_code`, `method` (`CASH`, `BANK_TRANSFER`, `MOBILE_MONEY`), `mobile_operator`, `transaction_reference`, `paid_on`, `is_backdated`, `backdate_reason`, `status` (`PENDING_VALIDATION`, `VALIDATED`, `CANCELLED`, `REVERSED`), `validated_at`, `validated_by`, `closed_at`, `closed_by`, `close_reason` | un reçu par paiement |
| `payment_allocations` | D2 | `payment_id`, `fee_type_id`, `amount`, `currency_code` | append-only ; compte selon le statut du paiement |
| `cash_movements` | D1 | `school_year_id`, `direction` (`IN`, `OUT`), `category`, `amount`, `currency_code`, `method`, `occurred_on`, `is_backdated`, `source_type` (`PAYMENT`, `PAYMENT_REVERSAL`), `source_id`, `description`, `status` (`PENDING`, `VALIDATED`, `CANCELLED`) | déclencheur `guard_cash_movement` : un mouvement validé ne change plus |
| `late_penalties` | D2 | `enrollment_id`, `fee_type_id`, `rate`, `base_amount`, `amount`, `currency_code`, `applied_on` | une par inscription et par frais |
| `fee_reminders` | D2 | `enrollment_id`, `fee_type_id`, `reminded_on`, `channel`, `origin` (`SCHEDULED`, `MANUAL`) | trace des rappels |
| `enrollment_fee_lines` (vue) | D2 | `gross_amount`, `waived_amount`, `scholarship_amount`, `discount_amount`, `protection_amount`, `prorata_amount`, `penalty_amount`, `paid_amount` (validé), `pending_amount`, `is_exempt`, `due_on` | le dû calculé, jamais stocké |
| `school_profile` (ajout) | D0 | `backdate_limit_days` (7), `reminder_channel` | |

### Scolarité (tenant, Lot 3, `tenant/0010` et `0011`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `grading_settings` | D1 | `school_year_id`, `section_id`, `scale_kind` (`NUMERIC`, `APPRECIATION`), `scale_max`, `homework_weight`, `exam_weight`, `pass_threshold`, `conditional_threshold` | une ligne par année et par section ; paramètre de l'école, jamais une constante |
| `grading_periods` | D1 | `school_year_id`, `section_id`, `rank`, `name`, `weight`, `starts_on`, `ends_on`, `status` (`OPEN`, `CLOSED`), `closed_at`, `reopen_reason` | une période clôturée verrouille les règles et les coefficients de la section |
| `subjects` | D1 | `name`, `is_active` | matières de l'école, d'une année à l'autre |
| `class_subjects` | D1 | `class_id`, `subject_id`, `coefficient`, `is_active` | matières enseignées dans une classe |
| `teaching_assignments` | D1 | `school_year_id`, `user_id`, `class_id`, `subject_id`, `is_active` | périmètre de lecture et de saisie d'un enseignant |
| `assessments` | D2 | `class_id`, `subject_id`, `grading_period_id`, `kind` (`HOMEWORK`, `COMPOSITION`, `EXAM`), `title`, `held_on`, `scale_max`, `weight`, `is_active` | |
| `grades` | D2 | `assessment_id`, `enrollment_id`, `status` (`GRADED`, `ABSENT`, `ABSENT_EXCUSED`, `EXEMPT`), `value`, `appreciation` (`ACQUIRED`, `IN_PROGRESS`, `NOT_ACQUIRED`) | une par élève et par évaluation |
| `annual_results` | D2 | `enrollment_id`, `exam_outcome` (`PASSED`, `FAILED`), `council_decision` (`PASS`, `CONDITIONAL_PASS`, `REPEAT`), `reason` | seulement ce qui prime sur le calcul ; les moyennes ne sont jamais stockées |
| `attendance_sessions` | D1 | `school_year_id`, `class_id`, `held_on`, `half_day` (`MORNING`, `AFTERNOON`) | une par classe et par demi-journée |
| `attendance_marks` | D2 | `attendance_session_id`, `enrollment_id`, `status` (`PRESENT`, `ABSENT`, `LATE`), `is_excused`, `excuse_reason`, `excused_at`, `excused_by`, `alert_sent_at` | une par élève et par séance |
| `report_cards` | D2 | `enrollment_id`, `grading_period_id`, `attachment_id`, `status` (`GENERATED`, `SENT`), `generated_at`, `sent_at` | le PDF est dans le bucket (`content/report_card`) |
| `report_card_batches` | D2 | `class_id`, `grading_period_id`, `attachment_id` | PDF de toute la classe, pour l'impression |
| `school_profile` (ajout) | D0 | `absence_alert_enabled`, `absence_alert_channel` | |

### Dépenses, personnel et paie (tenant, Lot 4, `tenant/0012`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `expense_types` | D1 | `account_code` (unique, chiffres), `name`, `is_active` | 9 comptes semés, modifiables |
| `expenses` | D1 | `school_year_id`, `expense_type_id`, `amount`, `currency_code`, `spent_on`, `description`, `method`, `status` (`PENDING_VALIDATION`, `VALIDATED`, `CANCELLED`, `REVERSED`), `validated_at/by`, `closed_at/by`, `close_reason` | justificatif = pièce jointe `finance/expense` ; déclencheur `guard_expense` |
| `staff_members` | D3 | `staff_number` (`PRS-0001`), `kind` (`EMPLOYEE`, `TEACHER`), noms, `job_title`, `gender`, `phone_e164` (unique), `email`, `neighborhood`, `section_id`, `payroll_group` (`PRIMARY`, `SECONDARY`, `MANAGEMENT`), `base_salary`, `currency_code`, `hired_on`, `user_id` (unique), `is_active` | documents = pièces jointes `staff/staff_member` |
| `payroll_payments` | D3 | `staff_member_id`, `payroll_month` (1er du mois), `base_salary`, `working_days`, `absence_days`, `absence_deduction`, `advance_deduction`, `fine_deduction`, `net_amount`, `method`, `paid_on`, `status` (`PAID`, `CANCELLED`) | une paie `PAID` par personne et par mois ; déclencheur `guard_payroll_payment` |
| `salary_advances` | D3 | `staff_member_id`, `amount`, `granted_on`, `payroll_month`, `reason`, `status` (`GRANTED`, `DEDUCTED`, `CANCELLED`), `payroll_payment_id` | |
| `cash_movements` (ajout) | D1 | `source_type` accepte aussi `EXPENSE`, `EXPENSE_REVERSAL`, `PAYROLL`, `PAYROLL_REVERSAL`, `ADVANCE`, `ADVANCE_REVERSAL` | |
| `public.schools` (ajout, `public/0004`) | D0 | `expense_edit_enabled` | réglé depuis Atlas |

### Règles RH, horaires et pointage (tenant, Lot 5, `tenant/0013`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `hr_rule_versions` | D1 | `school_year_id`, `version_number` (unique par année), `is_reset`, `mode` (`OBSERVATION`, `ENFORCEMENT`), `work_starts_at`, `work_ends_at`, `working_weekdays[]` (ISO, 1 = lundi), `fine_kind` (`FIXED`, `DAILY_PERCENT`), `currency_code`, `missed_exit_credit` (`SCHEDULE_END`, `PARTIAL`, `NONE`), `missed_exit_credit_percent`, `missed_exit_fine`, `missed_exit_free_per_month`, `missed_exit_surcharge_from`, `missed_exit_surcharged_fine`, `absence_justification_hours`, `is_sick_leave_paid`, `second_absence_fine`, `further_absence_fine`, `late_tolerance_minutes`, `late_major_minutes`, `late_fine`, `late_count_before_surcharge`, `late_surcharged_fine`, `is_early_departure_late` | une version complète par changement, la dernière fait foi ; append-only ; une amende en % ne dépasse pas 100 |
| `staff_schedule_days` | D1 | `staff_member_id`, `weekday` (1 à 7, unique par personne), `starts_at`, `ends_at`, `is_active` | sans jour actif, l'employé suit l'horaire de l'école |
| `clock_events` | D3 | `staff_member_id`, `worked_on`, `kind` (`ARRIVAL`, `DEPARTURE`), `occurred_at`, `source` (`QR_SCAN`, `MANUAL`), `reason` (exigé en `MANUAL`), `supersedes_clock_event_id` (unique) | append-only ; au plus un événement en vigueur par personne, jour et sens : une correction remplace sans effacer |
| `staff_absence_justifications` | D3 | `staff_member_id`, `absent_on`, `kind` (`SICK`, `OTHER`), `note`, `is_active` | une active par personne et par jour ; enregistrée dans le délai des règles |
| `payroll_payments` (ajout) | D3 | `hr_rule_version_id` | version des règles qui a donné les amendes |

### Services (tenant, Lot 6, `tenant/0014`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `fee_types` (ajout) | D1 | catégories `CANTEEN`, `DAYCARE`, `TRANSPORT` | un type de frais par service et par année (index unique partiel), sans échéance ni pénalité, hors de la grille |
| `enrollments` (ajout) | D2 | unique (`enrollment_id`, `school_year_id`) | pour les clés composées des abonnements |
| `canteen_categories` | D1 | `school_year_id`, `name` (unique sans casse), `day_amount`, `week_amount`, `month_amount`, `currency_code`, `is_active` | |
| `canteen_class_categories` | D1 | `class_id` (unique), `canteen_category_id`, `is_active` | catégorie de chaque classe |
| `daycare_brackets` | D1 | `school_year_id`, `picked_up_before` (unique par année), `amount`, `is_active` | un seul barème par année |
| `buses` | D1 | `name`, `registration_plate` (unique sans casse), `make`, `model`, `capacity`, `mileage_km`, `driver_user_id` (compte DRIVER), `in_service_on`, `notes`, `is_active` | |
| `bus_zones` | D1 | `school_year_id`, `name`, `month_amount`, `quarter_amount`, `year_amount` | |
| `bus_routes` | D1 | `school_year_id`, `bus_id`, `name`, `monthly_amount`, `morning_departs_at`, `evening_departs_at` | |
| `bus_stops` | D1 | `bus_route_id`, `rank` (unique parmi les actifs), `name`, `morning_at`, `evening_at`, `bus_zone_id` | un arrêt retiré est désactivé |
| `service_subscriptions` | D2 | `enrollment_id`, `school_year_id`, `service`, `formula` (`DAY`, `WEEK`, `MONTH`, `QUARTER`, `YEAR`), `unit_amount` (prix convenu, nul pour la garderie), `starts_on`, `ends_on`, `end_reason`, `canteen_category_id`, `bus_route_id`, `bus_stop_id`, `bus_zone_id` | une ouverte par élève et service ; contraintes par service ; le dû est calculé, jamais stocké |
| `canteen_checkins` | D2 | `enrollment_id`, `served_on` (unique ensemble), `is_present` | |
| `daycare_checkins` | D2 | `enrollment_id`, `attended_on` (unique ensemble), `picked_up_at`, `amount` (montant de la tranche, gardé), `is_active` | |
| `parent_reports` | D2 | `student_id`, `kind` (`CANTEEN_ABSENCE`, `ALLERGY`, `OTHER`), `channel` (`PHONE`, `WHATSAPP`, `IN_PERSON`), `starts_on`, `ends_on`, `note`, `is_active`, `close_reason` | information de santé : jamais dans un journal |
| `fuel_logs`, `maintenance_logs` | D1 | `bus_id`, jour, litres ou travaux, `amount`, `mileage_km`, `is_active`, `cancel_reason` | suivi seulement ; la dépense passe par Dépenses |

### Galerie (tenant, Lot 7, `tenant/0015`)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `gallery_photos` | D2 | `school_year_id`, `attachment_id` (unique), `class_id` (nul pour toute l'école, clé composée avec l'année), `caption`, `taken_on`, `is_active`, `withdraw_reason` | la photo est une pièce jointe `content/gallery_photo` ; retirée avec motif, jamais supprimée |

### Messagerie de l'école (tenant, étape 0.7)

| Table | Classe | Colonnes clés | Notes |
|---|---|---|---|
| `message_templates` | D1 | `template_code` (unique), `body` | texte réécrit par l'école ; sans ligne active, texte par défaut du type |
| `message_logs` | D2 | `channel`, `recipient_phone`, `template_code`, `body`, `unit_count`, `cost`, `currency_code`, `status` (`QUEUED`, `SENT`, `DELIVERED`, `FAILED`), `provider_message_id`, `failure_code`, `is_refunded` | un message par ligne |
| `outbox_events` | D1 | `event_type` (`Message.Queued`), `payload` (identifiants seulement), `status` (`PENDING`, `DONE`, `FAILED`), `attempt_count`, `next_attempt_at`, `last_error_code` | lue par la tâche d'envoi |
| `school_profile` | D0 | `message_credit_alert_threshold`, `message_credit_alerted_at` | seuil d'alerte du crédit |
