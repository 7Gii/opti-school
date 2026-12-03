-- Attendance and report cards (Lot 3 steps 3.5 and 3.6, US-52 to US-54): the roll call of a
-- class by half day, the mark of each student with its excuse, the report card of a student
-- for a period and the printable batch of a class.

CREATE TABLE attendance_sessions (
  attendance_session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  class_id         UUID NOT NULL,
  held_on          DATE NOT NULL,
  half_day         VARCHAR(10) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_attendance_sessions_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_attendance_sessions_class_year FOREIGN KEY (class_id, school_year_id) REFERENCES classes (class_id, school_year_id),
  CONSTRAINT uq_attendance_sessions_class_day UNIQUE (class_id, held_on, half_day),
  CONSTRAINT ck_attendance_sessions_half_day CHECK (half_day IN ('MORNING', 'AFTERNOON'))
);
CREATE INDEX ix_attendance_sessions_year_day ON attendance_sessions (school_year_id, held_on);
COMMENT ON TABLE attendance_sessions IS 'Roll call of a class for a half day (US-53). Class D1_OPERATIONAL.';

CREATE TABLE attendance_marks (
  attendance_mark_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_session_id UUID NOT NULL,
  enrollment_id    UUID NOT NULL,
  status           VARCHAR(10) NOT NULL,
  is_excused       BOOLEAN NOT NULL DEFAULT FALSE,
  excuse_reason    VARCHAR(500),
  excused_at       TIMESTAMPTZ,
  excused_by       UUID,
  alert_sent_at    TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_attendance_marks_session_id FOREIGN KEY (attendance_session_id) REFERENCES attendance_sessions (attendance_session_id),
  CONSTRAINT fk_attendance_marks_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT uq_attendance_marks_session_enrollment UNIQUE (attendance_session_id, enrollment_id),
  CONSTRAINT ck_attendance_marks_status CHECK (status IN ('PRESENT', 'ABSENT', 'LATE')),
  -- Only an absence or a lateness is excused, and always with its reason and its author.
  CONSTRAINT ck_attendance_marks_excuse CHECK (
    (NOT is_excused AND excuse_reason IS NULL AND excused_at IS NULL AND excused_by IS NULL)
    OR (is_excused AND status <> 'PRESENT' AND excuse_reason IS NOT NULL
        AND excused_at IS NOT NULL AND excused_by IS NOT NULL)
  )
);
CREATE INDEX ix_attendance_marks_enrollment_id ON attendance_marks (enrollment_id);
COMMENT ON TABLE attendance_marks IS 'Presence of a student at a roll call (US-53): present, absent or late, and the excuse given afterwards. alert_sent_at keeps the guardian from being alerted twice. Class D2_PERSONAL.';

ALTER TABLE school_profile ADD COLUMN absence_alert_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE school_profile ADD COLUMN absence_alert_channel VARCHAR(10) NOT NULL DEFAULT 'SMS';
ALTER TABLE school_profile ADD CONSTRAINT ck_school_profile_absence_alert_channel
  CHECK (absence_alert_channel IN ('SMS', 'WHATSAPP'));
COMMENT ON COLUMN school_profile.absence_alert_enabled IS 'When true, an unexcused absence of the day sends the ABSENCE_ALERT message to the main guardian (US-53).';

CREATE TABLE report_cards (
  report_card_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id     UUID NOT NULL,
  grading_period_id UUID NOT NULL,
  attachment_id     UUID NOT NULL,
  general_average   NUMERIC(5,2),
  class_rank        SMALLINT,
  class_size        SMALLINT NOT NULL,
  status            VARCHAR(10) NOT NULL DEFAULT 'GENERATED',
  generated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at           TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by        UUID NOT NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by        UUID NOT NULL,
  CONSTRAINT fk_report_cards_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT fk_report_cards_grading_period_id FOREIGN KEY (grading_period_id) REFERENCES grading_periods (grading_period_id),
  CONSTRAINT fk_report_cards_attachment_id FOREIGN KEY (attachment_id) REFERENCES attachments (attachment_id),
  CONSTRAINT uq_report_cards_enrollment_period UNIQUE (enrollment_id, grading_period_id),
  CONSTRAINT ck_report_cards_status CHECK (status IN ('GENERATED', 'SENT')),
  CONSTRAINT ck_report_cards_sent CHECK ((status = 'SENT') = (sent_at IS NOT NULL))
);
COMMENT ON TABLE report_cards IS 'Report card of a student for a period (US-52): the PDF archived in the bucket, with the average and the rank it shows. Generated again, it points to the new file and goes back to GENERATED. Class D2_PERSONAL.';

CREATE TABLE report_card_batches (
  report_card_batch_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id          UUID NOT NULL,
  grading_period_id UUID NOT NULL,
  attachment_id     UUID NOT NULL,
  card_count        SMALLINT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by        UUID NOT NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by        UUID NOT NULL,
  CONSTRAINT fk_report_card_batches_class_id FOREIGN KEY (class_id) REFERENCES classes (class_id),
  CONSTRAINT fk_report_card_batches_grading_period_id FOREIGN KEY (grading_period_id) REFERENCES grading_periods (grading_period_id),
  CONSTRAINT fk_report_card_batches_attachment_id FOREIGN KEY (attachment_id) REFERENCES attachments (attachment_id),
  CONSTRAINT uq_report_card_batches_class_period UNIQUE (class_id, grading_period_id)
);
COMMENT ON TABLE report_card_batches IS 'Every report card of a class for a period in one PDF, for printing (US-52). Class D2_PERSONAL.';
