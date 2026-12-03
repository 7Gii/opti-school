-- Structure of the school (Lot 0 step 0.9, US-02): school years, sections, levels and classes,
-- and the menu each account arranged (US-03).

CREATE TABLE school_years (
  school_year_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label            VARCHAR(20) NOT NULL,
  starts_on        DATE NOT NULL,
  ends_on          DATE NOT NULL,
  status           VARCHAR(10) NOT NULL DEFAULT 'PLANNED',
  opened_at        TIMESTAMPTZ,
  closed_at        TIMESTAMPTZ,
  close_reason     VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT uq_school_years_label UNIQUE (label),
  CONSTRAINT ck_school_years_label CHECK (char_length(btrim(label)) >= 4),
  CONSTRAINT ck_school_years_dates CHECK (ends_on > starts_on),
  CONSTRAINT ck_school_years_status CHECK (status IN ('PLANNED', 'OPEN', 'CLOSED')),
  CONSTRAINT ck_school_years_closed CHECK (
    (status = 'CLOSED') = (closed_at IS NOT NULL AND close_reason IS NOT NULL)
  )
);
-- One school year is open at a time: every screen filters on it by default.
CREATE UNIQUE INDEX uq_school_years_open ON school_years (status) WHERE status = 'OPEN';
COMMENT ON TABLE school_years IS 'School years: PLANNED, then OPEN (one at a time), then CLOSED with a reason and read-only. Class D1_OPERATIONAL.';

CREATE TABLE sections (
  section_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section_code     VARCHAR(30) NOT NULL,
  sort_order       SMALLINT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT uq_sections_section_code UNIQUE (section_code),
  CONSTRAINT ck_sections_section_code CHECK (
    section_code IN ('KINDERGARTEN', 'PRIMARY', 'MIDDLE_SCHOOL', 'HIGH_SCHOOL')
  )
);
COMMENT ON TABLE sections IS 'Sections of the school (glossary): the four codes exist for every school, which switches off those it does not teach. Class D1_OPERATIONAL.';

-- Default reference data of a new school (US-43), written by the system actor.
INSERT INTO sections (section_code, sort_order, created_by, updated_by) VALUES
  ('KINDERGARTEN', 1, '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('PRIMARY', 2, '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('MIDDLE_SCHOOL', 3, '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('HIGH_SCHOOL', 4, '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000');

CREATE TABLE levels (
  level_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id       UUID NOT NULL,
  name             VARCHAR(60) NOT NULL,
  sort_order       SMALLINT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_levels_section_id FOREIGN KEY (section_id) REFERENCES sections (section_id),
  CONSTRAINT ck_levels_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_levels_sort_order CHECK (sort_order >= 0)
);
CREATE UNIQUE INDEX uq_levels_name ON levels (lower(name));
CREATE INDEX ix_levels_section_id ON levels (section_id);
COMMENT ON TABLE levels IS 'Levels of a section as the school names them (for example a grade); kept from year to year. Class D1_OPERATIONAL.';

CREATE TABLE classes (
  class_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  level_id         UUID NOT NULL,
  name             VARCHAR(60) NOT NULL,
  capacity         SMALLINT,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_classes_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_classes_level_id FOREIGN KEY (level_id) REFERENCES levels (level_id),
  CONSTRAINT ck_classes_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_classes_capacity CHECK (capacity IS NULL OR capacity > 0)
);
CREATE UNIQUE INDEX uq_classes_year_name ON classes (school_year_id, lower(name));
CREATE INDEX ix_classes_level_id ON classes (level_id);
COMMENT ON TABLE classes IS 'Classes of one school year, each in a level (and through it a section). Class D1_OPERATIONAL.';

ALTER TABLE users ADD COLUMN menu_order VARCHAR(40)[] NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN menu_hidden VARCHAR(40)[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN users.menu_order IS 'Paths of the menu entries in the order the account chose (US-03); the entries left out keep the order of the application.';
COMMENT ON COLUMN users.menu_hidden IS 'Paths of the menu entries the account hides (US-03). Hiding never grants nor removes a permission.';
