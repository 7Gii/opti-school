-- Academics (Lot 3 steps 3.1 to 3.4, US-49 to US-51, US-31): grading rules of a section for a
-- school year, periods, subjects and their coefficient by class, teachers of a class and
-- subject, assessments, grades and the outcome of the year.

CREATE TABLE grading_settings (
  grading_setting_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id        UUID NOT NULL,
  section_id            UUID NOT NULL,
  scale_kind            VARCHAR(15) NOT NULL,
  scale_max             NUMERIC(5,2),
  homework_weight       NUMERIC(5,2),
  exam_weight           NUMERIC(5,2),
  pass_threshold        NUMERIC(5,2),
  conditional_threshold NUMERIC(5,2),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by            UUID NOT NULL,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by            UUID NOT NULL,
  CONSTRAINT fk_grading_settings_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_grading_settings_section_id FOREIGN KEY (section_id) REFERENCES sections (section_id),
  CONSTRAINT uq_grading_settings_year_section UNIQUE (school_year_id, section_id),
  CONSTRAINT ck_grading_settings_scale_kind CHECK (scale_kind IN ('NUMERIC', 'APPRECIATION')),
  -- A numeric scale carries every figure; an appreciation scale carries none.
  CONSTRAINT ck_grading_settings_numeric CHECK (
    CASE WHEN scale_kind = 'NUMERIC'
      THEN scale_max IS NOT NULL AND homework_weight IS NOT NULL AND exam_weight IS NOT NULL
           AND pass_threshold IS NOT NULL AND conditional_threshold IS NOT NULL
      ELSE scale_max IS NULL AND homework_weight IS NULL AND exam_weight IS NULL
           AND pass_threshold IS NULL AND conditional_threshold IS NULL
    END
  ),
  CONSTRAINT ck_grading_settings_scale_max CHECK (scale_max IS NULL OR (scale_max >= 5 AND scale_max <= 100)),
  CONSTRAINT ck_grading_settings_weights CHECK (
    homework_weight IS NULL
    OR (homework_weight >= 0 AND exam_weight >= 0 AND homework_weight + exam_weight = 100)
  ),
  CONSTRAINT ck_grading_settings_thresholds CHECK (
    pass_threshold IS NULL
    OR (pass_threshold > 0 AND pass_threshold <= scale_max
        AND conditional_threshold > 0 AND conditional_threshold <= pass_threshold)
  )
);
COMMENT ON TABLE grading_settings IS 'Grading rules of a section for a school year (US-49): scale, share of homework and exams in a period average, pass and conditional pass thresholds. Editable until the first period of the section is closed. Class D1_OPERATIONAL.';
COMMENT ON COLUMN grading_settings.conditional_threshold IS 'Lowest annual average of a conditional pass (repeche); equal to pass_threshold when the school grants none.';

CREATE TABLE grading_periods (
  grading_period_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id    UUID NOT NULL,
  section_id        UUID NOT NULL,
  rank              SMALLINT NOT NULL,
  name              VARCHAR(40) NOT NULL,
  weight            NUMERIC(4,2) NOT NULL DEFAULT 1,
  starts_on         DATE NOT NULL,
  ends_on           DATE NOT NULL,
  status            VARCHAR(10) NOT NULL DEFAULT 'OPEN',
  closed_at         TIMESTAMPTZ,
  closed_by         UUID,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by        UUID NOT NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by        UUID NOT NULL,
  CONSTRAINT fk_grading_periods_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_grading_periods_section_id FOREIGN KEY (section_id) REFERENCES sections (section_id),
  CONSTRAINT ck_grading_periods_rank CHECK (rank BETWEEN 1 AND 6),
  CONSTRAINT ck_grading_periods_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_grading_periods_weight CHECK (weight > 0 AND weight <= 10),
  CONSTRAINT ck_grading_periods_dates CHECK (ends_on >= starts_on),
  CONSTRAINT ck_grading_periods_status CHECK (status IN ('OPEN', 'CLOSED')),
  CONSTRAINT ck_grading_periods_closed CHECK (
    (status = 'CLOSED') = (closed_at IS NOT NULL AND closed_by IS NOT NULL)
  )
);
CREATE UNIQUE INDEX uq_grading_periods_year_section_rank
  ON grading_periods (school_year_id, section_id, rank) WHERE is_active;
COMMENT ON TABLE grading_periods IS 'Periods (trimesters, semesters) of a section for a school year. The weight is the share of the period in the annual average. A closed period freezes its grades until the director reopens it. Class D1_OPERATIONAL.';

CREATE TABLE subjects (
  subject_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             VARCHAR(80) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_subjects_name CHECK (char_length(btrim(name)) >= 1)
);
CREATE UNIQUE INDEX uq_subjects_name ON subjects (lower(name));
COMMENT ON TABLE subjects IS 'Subjects taught by the school, and the learning domains of the kindergarten. Class D1_OPERATIONAL.';

CREATE TABLE class_subjects (
  class_subject_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  class_id         UUID NOT NULL,
  subject_id       UUID NOT NULL,
  coefficient      NUMERIC(4,2) NOT NULL DEFAULT 1,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_class_subjects_class_id FOREIGN KEY (class_id) REFERENCES classes (class_id),
  CONSTRAINT fk_class_subjects_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_class_subjects_subject_id FOREIGN KEY (subject_id) REFERENCES subjects (subject_id),
  CONSTRAINT uq_class_subjects_class_subject UNIQUE (class_id, subject_id),
  CONSTRAINT ck_class_subjects_coefficient CHECK (coefficient > 0 AND coefficient <= 20)
);
CREATE INDEX ix_class_subjects_school_year_id ON class_subjects (school_year_id);
COMMENT ON TABLE class_subjects IS 'Subjects of a class for its school year, with their coefficient in the general average. Class D1_OPERATIONAL.';

CREATE TABLE teaching_assignments (
  teaching_assignment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  class_id         UUID NOT NULL,
  subject_id       UUID NOT NULL,
  user_id          UUID NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_teaching_assignments_class_subject FOREIGN KEY (class_id, subject_id) REFERENCES class_subjects (class_id, subject_id),
  CONSTRAINT fk_teaching_assignments_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_teaching_assignments_user_id FOREIGN KEY (user_id) REFERENCES users (user_id),
  CONSTRAINT uq_teaching_assignments_class_subject_user UNIQUE (class_id, subject_id, user_id)
);
CREATE INDEX ix_teaching_assignments_user_id ON teaching_assignments (user_id, school_year_id) WHERE is_active;
COMMENT ON TABLE teaching_assignments IS 'Teacher of a subject in a class (US-31): it opens the grades of that subject and the roll call of that class to the account. Class D1_OPERATIONAL.';

CREATE TABLE assessments (
  assessment_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id    UUID NOT NULL,
  class_id          UUID NOT NULL,
  subject_id        UUID NOT NULL,
  grading_period_id UUID NOT NULL,
  kind              VARCHAR(15) NOT NULL,
  title             VARCHAR(80) NOT NULL,
  held_on           DATE NOT NULL,
  scale_max         NUMERIC(5,2),
  weight            NUMERIC(4,2) NOT NULL DEFAULT 1,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by        UUID NOT NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by        UUID NOT NULL,
  CONSTRAINT fk_assessments_class_subject FOREIGN KEY (class_id, subject_id) REFERENCES class_subjects (class_id, subject_id),
  CONSTRAINT fk_assessments_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_assessments_grading_period_id FOREIGN KEY (grading_period_id) REFERENCES grading_periods (grading_period_id),
  CONSTRAINT ck_assessments_kind CHECK (kind IN ('HOMEWORK', 'COMPOSITION', 'EXAM')),
  CONSTRAINT ck_assessments_title CHECK (char_length(btrim(title)) >= 1),
  CONSTRAINT ck_assessments_scale_max CHECK (scale_max IS NULL OR (scale_max > 0 AND scale_max <= 100)),
  CONSTRAINT ck_assessments_weight CHECK (weight > 0 AND weight <= 10)
);
CREATE INDEX ix_assessments_class_period ON assessments (class_id, grading_period_id) WHERE is_active;
COMMENT ON TABLE assessments IS 'Assessment of a subject in a class for a period (US-50): homework, composition or exam, with its own scale and weight. scale_max is null in a section graded by appreciations. Class D1_OPERATIONAL.';

CREATE TABLE grades (
  grade_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id    UUID NOT NULL,
  enrollment_id    UUID NOT NULL,
  status           VARCHAR(15) NOT NULL,
  value            NUMERIC(5,2),
  appreciation     VARCHAR(15),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_grades_assessment_id FOREIGN KEY (assessment_id) REFERENCES assessments (assessment_id),
  CONSTRAINT fk_grades_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT uq_grades_assessment_enrollment UNIQUE (assessment_id, enrollment_id),
  CONSTRAINT ck_grades_status CHECK (status IN ('GRADED', 'ABSENT', 'ABSENT_EXCUSED', 'EXEMPT')),
  CONSTRAINT ck_grades_appreciation CHECK (
    appreciation IS NULL OR appreciation IN ('ACQUIRED', 'IN_PROGRESS', 'NOT_ACQUIRED')
  ),
  -- A graded line carries a value or an appreciation, never both; any other status carries none.
  CONSTRAINT ck_grades_content CHECK (
    (status = 'GRADED' AND ((value IS NOT NULL) <> (appreciation IS NOT NULL)))
    OR (status <> 'GRADED' AND value IS NULL AND appreciation IS NULL)
  ),
  CONSTRAINT ck_grades_value CHECK (value IS NULL OR value >= 0)
);
CREATE INDEX ix_grades_enrollment_id ON grades (enrollment_id);
COMMENT ON TABLE grades IS 'Grade of a student at an assessment (US-50). ABSENT counts as zero, ABSENT_EXCUSED and EXEMPT are left out of the average. Class D2_PERSONAL.';

CREATE TABLE annual_results (
  annual_result_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id    UUID NOT NULL,
  exam_outcome     VARCHAR(10),
  council_decision VARCHAR(20),
  reason           VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_annual_results_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT uq_annual_results_enrollment_id UNIQUE (enrollment_id),
  CONSTRAINT ck_annual_results_exam_outcome CHECK (exam_outcome IS NULL OR exam_outcome IN ('PASSED', 'FAILED')),
  CONSTRAINT ck_annual_results_council_decision CHECK (
    council_decision IS NULL OR council_decision IN ('PASS', 'CONDITIONAL_PASS', 'REPEAT')
  ),
  CONSTRAINT ck_annual_results_reason CHECK (council_decision IS NULL OR reason IS NOT NULL)
);
COMMENT ON TABLE annual_results IS 'What overrides the computed outcome of a year (US-49, US-51): the result of the national exam, which prevails over the average, and the decision of the class council, which prevails over both. The averages themselves are computed, never stored. Class D2_PERSONAL.';
