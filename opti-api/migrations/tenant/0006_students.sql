-- Students (Lot 1 step 1.1, US-08, US-13): students, guardians, their links, the enrollment of
-- a student in a class for a school year, and the registration number of the school.

ALTER TABLE school_profile ADD COLUMN registration_number_mode VARCHAR(10) NOT NULL DEFAULT 'GENERATED';
ALTER TABLE school_profile ADD CONSTRAINT ck_school_profile_registration_number_mode
  CHECK (registration_number_mode IN ('GENERATED', 'FREE'));
COMMENT ON COLUMN school_profile.registration_number_mode IS 'GENERATED: the school numbers its students itself; FREE: the registration number is typed at enrollment (US-08).';

-- Last number given for each two-digit year: the generated registration numbers never repeat.
CREATE TABLE registration_number_sequences (
  year_code        CHAR(2) PRIMARY KEY,
  last_value       INTEGER NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_registration_number_sequences_year_code CHECK (year_code ~ '^[0-9]{2}$'),
  CONSTRAINT ck_registration_number_sequences_last_value CHECK (last_value > 0)
);
COMMENT ON TABLE registration_number_sequences IS 'Counter of the generated registration numbers, one row per two-digit year (natural key). Class D1_OPERATIONAL.';

CREATE TABLE students (
  student_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_number  VARCHAR(18) NOT NULL,
  first_name           VARCHAR(100) NOT NULL,
  last_name            VARCHAR(100) NOT NULL,
  gender               VARCHAR(6) NOT NULL,
  born_on              DATE NOT NULL,
  birth_place          VARCHAR(120) NOT NULL,
  father_first_name    VARCHAR(100) NOT NULL,
  mother_full_name     VARCHAR(200) NOT NULL,
  neighborhood         VARCHAR(120),
  health_notes         VARCHAR(1000),
  photo_attachment_id  UUID,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by           UUID NOT NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by           UUID NOT NULL,
  CONSTRAINT uq_students_registration_number UNIQUE (registration_number),
  CONSTRAINT ck_students_registration_number CHECK (registration_number ~ '^[A-Z0-9-]{3,18}$'),
  CONSTRAINT ck_students_gender CHECK (gender IN ('MALE', 'FEMALE')),
  CONSTRAINT ck_students_names CHECK (
    char_length(btrim(first_name)) >= 1 AND char_length(btrim(last_name)) >= 1
  ),
  CONSTRAINT ck_students_born_on CHECK (born_on >= DATE '1950-01-01'),
  CONSTRAINT fk_students_photo_attachment_id FOREIGN KEY (photo_attachment_id)
    REFERENCES attachments (attachment_id)
);
CREATE INDEX ix_students_name ON students (lower(last_name), lower(first_name));
CREATE INDEX ix_students_photo_attachment_id ON students (photo_attachment_id);
COMMENT ON TABLE students IS 'Students of the school (minors): identity, parents, registration number stored in upper case. Never deleted, switched off. Class D2_PERSONAL.';

CREATE TABLE guardians (
  guardian_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name        VARCHAR(200) NOT NULL,
  phone_e164       VARCHAR(16) NOT NULL,
  occupation       VARCHAR(120),
  neighborhood     VARCHAR(120),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT uq_guardians_phone_e164 UNIQUE (phone_e164),
  CONSTRAINT ck_guardians_phone_e164 CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  CONSTRAINT ck_guardians_full_name CHECK (char_length(btrim(full_name)) >= 1)
);
COMMENT ON TABLE guardians IS 'Guardians who receive the reminders of the school; one row per phone number, shared by the brothers and sisters. Class D2_PERSONAL.';

CREATE TABLE student_guardians (
  student_guardian_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id       UUID NOT NULL,
  guardian_id      UUID NOT NULL,
  relationship     VARCHAR(10) NOT NULL,
  is_primary       BOOLEAN NOT NULL DEFAULT FALSE,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_student_guardians_student_id FOREIGN KEY (student_id) REFERENCES students (student_id),
  CONSTRAINT fk_student_guardians_guardian_id FOREIGN KEY (guardian_id) REFERENCES guardians (guardian_id),
  CONSTRAINT uq_student_guardians_pair UNIQUE (student_id, guardian_id),
  CONSTRAINT ck_student_guardians_relationship CHECK (
    relationship IN ('FATHER', 'MOTHER', 'GUARDIAN', 'OTHER')
  )
);
-- One guardian of a student is the one the school calls and writes to.
CREATE UNIQUE INDEX uq_student_guardians_primary ON student_guardians (student_id)
  WHERE is_primary AND is_active;
CREATE INDEX ix_student_guardians_guardian_id ON student_guardians (guardian_id);
COMMENT ON TABLE student_guardians IS 'Link between a student and a guardian, with the relationship; one active primary guardian per student. Class D2_PERSONAL.';

-- An enrollment names a class and its year together, so that both always agree.
ALTER TABLE classes ADD CONSTRAINT uq_classes_class_year UNIQUE (class_id, school_year_id);

CREATE TABLE enrollments (
  enrollment_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id           UUID NOT NULL,
  school_year_id       UUID NOT NULL,
  class_id             UUID NOT NULL,
  kind                 VARCHAR(10) NOT NULL,
  status               VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
  enrolled_on          DATE NOT NULL DEFAULT CURRENT_DATE,
  is_conditional_pass  BOOLEAN NOT NULL DEFAULT FALSE,
  is_boarding          BOOLEAN NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by           UUID NOT NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by           UUID NOT NULL,
  CONSTRAINT fk_enrollments_student_id FOREIGN KEY (student_id) REFERENCES students (student_id),
  CONSTRAINT fk_enrollments_school_year_id FOREIGN KEY (school_year_id)
    REFERENCES school_years (school_year_id),
  CONSTRAINT fk_enrollments_class_year FOREIGN KEY (class_id, school_year_id)
    REFERENCES classes (class_id, school_year_id),
  CONSTRAINT uq_enrollments_student_year UNIQUE (student_id, school_year_id),
  CONSTRAINT ck_enrollments_kind CHECK (kind IN ('NEW', 'RETURNING')),
  CONSTRAINT ck_enrollments_status CHECK (status IN ('ACTIVE', 'INACTIVE'))
);
CREATE INDEX ix_enrollments_class_id ON enrollments (class_id, school_year_id);
CREATE INDEX ix_enrollments_school_year_id ON enrollments (school_year_id);
COMMENT ON TABLE enrollments IS 'Enrollment of a student in a class for one school year: one per student and year, NEW or RETURNING. Class D2_PERSONAL.';
