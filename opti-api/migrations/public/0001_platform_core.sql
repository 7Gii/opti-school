-- Platform core (USR sections 7 and 8, rules.md sections 4, 5 and 16). Schema public holds
-- the platform only: schools, Atlas accounts, login directory, catalogues, message credit.
-- Actor columns hold a user id, or the SYSTEM id 00000000-0000-0000-0000-000000000000.

-- Append-only guard shared by every audit and ledger table (public and tenant schemas).
CREATE OR REPLACE FUNCTION public.forbid_update_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only', TG_TABLE_NAME USING ERRCODE = 'P0001';
END;
$$;

CREATE TABLE schools (
  school_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code             VARCHAR(20) NOT NULL,
  name             VARCHAR(200) NOT NULL,
  status           VARCHAR(20) NOT NULL DEFAULT 'PROVISIONING',
  country_code     CHAR(2) NOT NULL DEFAULT 'GN',
  timezone         VARCHAR(64) NOT NULL DEFAULT 'Africa/Conakry',
  locale           VARCHAR(10) NOT NULL DEFAULT 'fr',
  currency_code    CHAR(3) NOT NULL DEFAULT 'GNF',
  default_theme    VARCHAR(30) NOT NULL DEFAULT 'encre',
  enabled_modules  VARCHAR(40)[] NOT NULL DEFAULT '{}',
  registered_via   VARCHAR(20) NOT NULL DEFAULT 'ATLAS',
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT uq_schools_code UNIQUE (code),
  CONSTRAINT ck_schools_code CHECK (code ~ '^[A-Z][A-Z0-9_]{2,19}$'),
  CONSTRAINT ck_schools_status CHECK (status IN ('PROVISIONING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED')),
  CONSTRAINT ck_schools_registered_via CHECK (registered_via IN ('ATLAS', 'SELF_REGISTRATION', 'SEED'))
);
COMMENT ON TABLE schools IS 'One row per school (tenant); schema tenant_<lower(code)>. Class D1_OPERATIONAL.';

CREATE TABLE platform_users (
  platform_user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email            VARCHAR(254) NOT NULL,
  first_name       VARCHAR(100) NOT NULL,
  last_name        VARCHAR(100) NOT NULL,
  password_hash    TEXT,
  status           VARCHAR(20) NOT NULL DEFAULT 'INVITED',
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_platform_users_status CHECK (status IN ('INVITED', 'ACTIVE', 'DISABLED'))
);
CREATE UNIQUE INDEX uq_platform_users_email ON platform_users (lower(email));
COMMENT ON TABLE platform_users IS 'Atlas operators (role PLATFORM_OPERATOR). Class D2_PERSONAL.';

CREATE TABLE platform_audit_logs (
  audit_log_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  action           VARCHAR(30) NOT NULL,
  outcome          VARCHAR(10) NOT NULL,
  entity           VARCHAR(60) NOT NULL,
  entity_id        VARCHAR(64),
  school_id        UUID,
  actor_id         UUID NOT NULL,
  actor_kind       VARCHAR(20) NOT NULL,
  data_class       VARCHAR(20) NOT NULL,
  description      TEXT NOT NULL,
  reason           TEXT,
  before_state     JSONB,
  after_state      JSONB,
  correlation_id   VARCHAR(64),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_platform_audit_logs_outcome CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILED')),
  CONSTRAINT ck_platform_audit_logs_actor_kind CHECK (actor_kind IN ('PLATFORM_USER', 'SCHOOL_USER', 'SYSTEM'))
);
CREATE INDEX ix_platform_audit_logs_school_id ON platform_audit_logs (school_id, occurred_at);
CREATE INDEX ix_platform_audit_logs_correlation_id ON platform_audit_logs (correlation_id);
CREATE TRIGGER tr_platform_audit_logs_append_only BEFORE UPDATE OR DELETE ON platform_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.forbid_update_delete();
CREATE TRIGGER tr_platform_audit_logs_no_truncate BEFORE TRUNCATE ON platform_audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_update_delete();

CREATE TABLE themes (
  theme_code       VARCHAR(30) PRIMARY KEY,
  name_fr          VARCHAR(60) NOT NULL,
  name_en          VARCHAR(60) NOT NULL,
  hue              NUMERIC(5,1) NOT NULL,
  sort_order       SMALLINT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_themes_code CHECK (theme_code ~ '^[a-z]{3,30}$')
);
COMMENT ON TABLE themes IS 'Catalogue of the 10 themes, identity Cahier d''ecolier (USR section 10); one CSS file each in opti-web. Class D0_PUBLIC.';

INSERT INTO themes (theme_code, name_fr, name_en, hue, sort_order, created_by, updated_by)
SELECT t.theme_code, t.name_fr, t.name_en, t.hue, t.sort_order,
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
FROM (VALUES
  ('encre',      'Encre',      'Ink',          262, 1),
  ('violette',   'Violette',   'Violet ink',   305, 2),
  ('gomme',      'Gomme',      'Eraser',         5, 3),
  ('recre',      'Récré',      'Recess',        38, 4),
  ('crayon',     'Crayon',     'Pencil',        80, 5),
  ('surligneur', 'Surligneur', 'Highlighter',  112, 6),
  ('tableau',    'Tableau',    'Blackboard',   160, 7),
  ('craie',      'Craie',      'Chalk',        205, 8),
  ('cartable',   'Cartable',   'Satchel',       55, 9),
  ('ardoise',    'Ardoise',    'Slate',        250, 10)
) AS t(theme_code, name_fr, name_en, hue, sort_order);

CREATE TABLE module_catalog (
  module_code      VARCHAR(40) PRIMARY KEY,
  name_fr          VARCHAR(80) NOT NULL,
  name_en          VARCHAR(80) NOT NULL,
  is_core          BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order       SMALLINT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_module_catalog_code CHECK (module_code ~ '^[A-Z][A-Z_]{1,39}$')
);
COMMENT ON TABLE module_catalog IS 'Modules a school can enable (USR section 3). Class D0_PUBLIC.';

INSERT INTO module_catalog (module_code, name_fr, name_en, is_core, sort_order, created_by, updated_by)
SELECT m.module_code, m.name_fr, m.name_en, m.is_core, m.sort_order,
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
FROM (VALUES
  ('DASHBOARD',  'Pilotage',               'Dashboard',            TRUE,  1),
  ('STUDENTS',   'Élèves',                 'Students',             TRUE,  2),
  ('FEES',       'Frais et scolarité',     'Fees',                 TRUE,  3),
  ('PAYMENTS',   'Encaissement et caisse', 'Payments and cash',    TRUE,  4),
  ('RECOVERY',   'Recouvrement',           'Recovery',             TRUE,  5),
  ('EXPENSES',   'Dépenses',               'Expenses',             FALSE, 6),
  ('STAFF',      'Personnel et RH',        'Staff and HR',         FALSE, 7),
  ('PAYROLL',    'Paie',                   'Payroll',              FALSE, 8),
  ('ACADEMICS',  'Scolarité',              'Academics',            FALSE, 9),
  ('CANTEEN',    'Cantine et garderie',    'Canteen and daycare',  FALSE, 10),
  ('TRANSPORT',  'Transport',              'Transport',            FALSE, 11),
  ('MESSAGING',  'Messagerie',             'Messaging',            FALSE, 12),
  ('ASSISTANT',  'Assistant',              'Assistant',            FALSE, 13)
) AS m(module_code, name_fr, name_en, is_core, sort_order);

-- Login directory (USR section 7): which schools an identifier (phone or e-mail) belongs to,
-- stored as the SHA-256 of the normalised identifier, never in clear.
CREATE TABLE login_directory (
  login_directory_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier_hash  CHAR(64) NOT NULL,
  school_id        UUID NOT NULL,
  user_id          UUID NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_login_directory_school_id FOREIGN KEY (school_id) REFERENCES schools (school_id),
  CONSTRAINT uq_login_directory_identifier_school UNIQUE (identifier_hash, school_id)
);
CREATE INDEX ix_login_directory_school_id ON login_directory (school_id);

-- Message credit of each school on the global Brevo account (USR section 12, rules.md 16).
-- Append-only: the balance is the sum of the entries, recomputed, never stored.
CREATE TABLE message_credit_ledger (
  ledger_entry_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id        UUID NOT NULL,
  entry_type       VARCHAR(20) NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  channel          VARCHAR(10),
  reference        VARCHAR(100),
  reason           TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_message_credit_ledger_school_id FOREIGN KEY (school_id) REFERENCES schools (school_id),
  CONSTRAINT ck_message_credit_ledger_entry_type CHECK (entry_type IN ('PURCHASE', 'SEND', 'REFUND', 'ADJUSTMENT')),
  CONSTRAINT ck_message_credit_ledger_channel CHECK (channel IS NULL OR channel IN ('SMS', 'WHATSAPP', 'EMAIL')),
  -- Purchases and refunds credit, sends debit; an adjustment carries its own sign and a reason.
  CONSTRAINT ck_message_credit_ledger_sign CHECK (
    (entry_type IN ('PURCHASE', 'REFUND') AND amount > 0)
    OR (entry_type = 'SEND' AND amount < 0)
    OR (entry_type = 'ADJUSTMENT' AND amount <> 0 AND reason IS NOT NULL)
  )
);
CREATE INDEX ix_message_credit_ledger_school_id ON message_credit_ledger (school_id, created_at);
CREATE TRIGGER tr_message_credit_ledger_append_only BEFORE UPDATE OR DELETE ON message_credit_ledger
  FOR EACH ROW EXECUTE FUNCTION public.forbid_update_delete();
