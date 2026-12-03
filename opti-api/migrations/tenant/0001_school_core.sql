-- School core, applied in each tenant_<code> schema (search_path tenant_<code>, public).
-- Never a schema name here: public objects are referenced as public.<name>.

CREATE TABLE school_profile (
  school_profile_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name     VARCHAR(200) NOT NULL,
  logo_attachment_id UUID,
  default_theme    VARCHAR(30) NOT NULL DEFAULT 'encre',
  allowed_themes   VARCHAR(30)[] NOT NULL DEFAULT '{}',
  brand_color      CHAR(7),
  brand_tokens     JSONB,
  -- A single profile row per school.
  is_singleton     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_school_profile_default_theme FOREIGN KEY (default_theme) REFERENCES public.themes (theme_code),
  CONSTRAINT uq_school_profile_singleton UNIQUE (is_singleton),
  CONSTRAINT ck_school_profile_singleton CHECK (is_singleton),
  CONSTRAINT ck_school_profile_brand_color CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9a-f]{6}$')
);
COMMENT ON TABLE school_profile IS 'Identity of the school: name, logo, themes, brand colour (USR section 10). Class D0_PUBLIC.';

CREATE TABLE users (
  user_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name       VARCHAR(100) NOT NULL,
  last_name        VARCHAR(100) NOT NULL,
  phone_e164       VARCHAR(16),
  email            VARCHAR(254),
  password_hash    TEXT,
  status           VARCHAR(20) NOT NULL DEFAULT 'INVITED',
  theme_code       VARCHAR(30),
  display_mode     VARCHAR(10) NOT NULL DEFAULT 'SYSTEM',
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_users_theme_code FOREIGN KEY (theme_code) REFERENCES public.themes (theme_code),
  CONSTRAINT ck_users_identifier CHECK (phone_e164 IS NOT NULL OR email IS NOT NULL),
  CONSTRAINT ck_users_phone CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  CONSTRAINT ck_users_status CHECK (status IN ('INVITED', 'ACTIVE', 'DISABLED')),
  CONSTRAINT ck_users_display_mode CHECK (display_mode IN ('LIGHT', 'DARK', 'SYSTEM'))
);
CREATE UNIQUE INDEX uq_users_phone_e164 ON users (phone_e164) WHERE phone_e164 IS NOT NULL;
CREATE UNIQUE INDEX uq_users_email ON users (lower(email)) WHERE email IS NOT NULL;
CREATE INDEX ix_users_theme_code ON users (theme_code);
COMMENT ON TABLE users IS 'Accounts of the school (director, accountant, teacher, staff, driver). Class D2_PERSONAL.';

CREATE TABLE audit_logs (
  audit_log_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  action           VARCHAR(30) NOT NULL,
  outcome          VARCHAR(10) NOT NULL,
  entity           VARCHAR(60) NOT NULL,
  entity_id        VARCHAR(64),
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
  CONSTRAINT ck_audit_logs_outcome CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILED')),
  CONSTRAINT ck_audit_logs_actor_kind CHECK (actor_kind IN ('SCHOOL_USER', 'PLATFORM_USER', 'SYSTEM'))
);
CREATE INDEX ix_audit_logs_entity ON audit_logs (entity, entity_id);
CREATE INDEX ix_audit_logs_correlation_id ON audit_logs (correlation_id);
CREATE TRIGGER tr_audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.forbid_update_delete();
CREATE TRIGGER tr_audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_update_delete();
