-- Roles and mandates of the school accounts (Lot 0 step 0.4, USR section 2 and US-37).

ALTER TABLE users ADD COLUMN last_login_at TIMESTAMPTZ;
COMMENT ON COLUMN users.last_login_at IS 'Last successful sign-in (UTC).';

CREATE TABLE role_assignments (
  role_assignment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL,
  role_code        VARCHAR(30) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_role_assignments_user_id FOREIGN KEY (user_id) REFERENCES users (user_id),
  CONSTRAINT uq_role_assignments_user_role UNIQUE (user_id, role_code),
  CONSTRAINT ck_role_assignments_role_code CHECK (
    role_code IN ('DIRECTOR', 'ACCOUNTANT', 'TEACHER', 'NON_TEACHING_STAFF', 'DRIVER'))
);
COMMENT ON TABLE role_assignments IS 'Base roles of an account; their permissions are fixed in the code. Class D1_OPERATIONAL.';

-- A mandate lends the permissions of one module to an account for a period (rules.md 12).
-- Never edited: a change is a revocation followed by a new mandate, so the history stays.
CREATE TABLE mandates (
  mandate_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL,
  module_code      VARCHAR(40) NOT NULL,
  mandate_level    VARCHAR(10) NOT NULL,
  starts_on        DATE NOT NULL,
  ends_on          DATE,
  status           VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
  granted_by       UUID NOT NULL,
  reason           TEXT,
  revoked_at       TIMESTAMPTZ,
  revoked_by       UUID,
  revocation_reason TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_mandates_user_id FOREIGN KEY (user_id) REFERENCES users (user_id),
  CONSTRAINT fk_mandates_granted_by FOREIGN KEY (granted_by) REFERENCES users (user_id),
  CONSTRAINT fk_mandates_module_code FOREIGN KEY (module_code) REFERENCES public.module_catalog (module_code),
  CONSTRAINT ck_mandates_level CHECK (mandate_level IN ('READ', 'MANAGE')),
  CONSTRAINT ck_mandates_status CHECK (status IN ('ACTIVE', 'REVOKED')),
  CONSTRAINT ck_mandates_period CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT ck_mandates_not_self CHECK (user_id <> granted_by),
  CONSTRAINT ck_mandates_revocation CHECK ((status = 'REVOKED') = (revoked_at IS NOT NULL))
);
CREATE INDEX ix_mandates_user_id ON mandates (user_id);
CREATE INDEX ix_mandates_granted_by ON mandates (granted_by);
CREATE INDEX ix_mandates_module_code ON mandates (module_code);
COMMENT ON TABLE mandates IS 'Dated delegation of the permissions of a module, granted by the director. Class D1_OPERATIONAL.';
