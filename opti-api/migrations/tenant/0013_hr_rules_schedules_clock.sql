-- HR rules, staff schedules and clocking (Lot 5, US-34 to US-36). The rules are a parameter of
-- the school and of the school year, kept as complete versions: a change adds a version, so the
-- history (date, author, before, after) is the list of versions. Clock events are append-only:
-- a correction is a new event that supersedes the previous one, with its author and reason.

CREATE TABLE hr_rule_versions (
  hr_rule_version_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  version_number   INTEGER NOT NULL,
  is_reset         BOOLEAN NOT NULL DEFAULT FALSE,
  mode             VARCHAR(12) NOT NULL,
  work_starts_at   TIME NOT NULL,
  work_ends_at     TIME NOT NULL,
  working_weekdays SMALLINT[] NOT NULL,
  fine_kind        VARCHAR(14) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  missed_exit_credit VARCHAR(12) NOT NULL,
  missed_exit_credit_percent SMALLINT,
  missed_exit_fine NUMERIC(14,2) NOT NULL,
  missed_exit_free_per_month SMALLINT NOT NULL,
  missed_exit_surcharge_from SMALLINT NOT NULL,
  missed_exit_surcharged_fine NUMERIC(14,2) NOT NULL,
  absence_justification_hours SMALLINT NOT NULL,
  is_sick_leave_paid BOOLEAN NOT NULL,
  second_absence_fine NUMERIC(14,2) NOT NULL,
  further_absence_fine NUMERIC(14,2) NOT NULL,
  late_tolerance_minutes SMALLINT NOT NULL,
  late_major_minutes SMALLINT NOT NULL,
  late_fine        NUMERIC(14,2) NOT NULL,
  late_count_before_surcharge SMALLINT NOT NULL,
  late_surcharged_fine NUMERIC(14,2) NOT NULL,
  is_early_departure_late BOOLEAN NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_hr_rule_versions_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT uq_hr_rule_versions_year_number UNIQUE (school_year_id, version_number),
  CONSTRAINT ck_hr_rule_versions_number CHECK (version_number >= 1),
  CONSTRAINT ck_hr_rule_versions_mode CHECK (mode IN ('OBSERVATION', 'ENFORCEMENT')),
  CONSTRAINT ck_hr_rule_versions_hours CHECK (work_ends_at > work_starts_at),
  CONSTRAINT ck_hr_rule_versions_weekdays CHECK (
    cardinality(working_weekdays) BETWEEN 1 AND 7
    AND working_weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::SMALLINT[]
  ),
  CONSTRAINT ck_hr_rule_versions_fine_kind CHECK (fine_kind IN ('FIXED', 'DAILY_PERCENT')),
  CONSTRAINT ck_hr_rule_versions_currency_code CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_hr_rule_versions_missed_exit_credit CHECK (
    missed_exit_credit IN ('SCHEDULE_END', 'PARTIAL', 'NONE')
    AND (missed_exit_credit = 'PARTIAL') = (missed_exit_credit_percent IS NOT NULL)
    AND (missed_exit_credit_percent IS NULL OR missed_exit_credit_percent BETWEEN 1 AND 99)
  ),
  CONSTRAINT ck_hr_rule_versions_fines CHECK (
    missed_exit_fine >= 0 AND missed_exit_surcharged_fine >= 0 AND second_absence_fine >= 0
    AND further_absence_fine >= 0 AND late_fine >= 0 AND late_surcharged_fine >= 0
  ),
  -- A fine in percent of the daily salary never takes more than the day.
  CONSTRAINT ck_hr_rule_versions_percent_fines CHECK (
    fine_kind = 'FIXED' OR (
      missed_exit_fine <= 100 AND missed_exit_surcharged_fine <= 100 AND second_absence_fine <= 100
      AND further_absence_fine <= 100 AND late_fine <= 100 AND late_surcharged_fine <= 100
    )
  ),
  CONSTRAINT ck_hr_rule_versions_counts CHECK (
    missed_exit_free_per_month BETWEEN 0 AND 31 AND missed_exit_surcharge_from BETWEEN 1 AND 31
    AND late_count_before_surcharge BETWEEN 0 AND 31
  ),
  CONSTRAINT ck_hr_rule_versions_delays CHECK (
    absence_justification_hours BETWEEN 0 AND 720
    AND late_tolerance_minutes BETWEEN 0 AND 240
    AND late_major_minutes BETWEEN 1 AND 480
    AND late_major_minutes > late_tolerance_minutes
  )
);
CREATE INDEX ix_hr_rule_versions_school_year_id ON hr_rule_versions (school_year_id);
CREATE TRIGGER tr_hr_rule_versions_append_only BEFORE UPDATE OR DELETE ON hr_rule_versions
  FOR EACH ROW EXECUTE FUNCTION public.forbid_update_delete();
CREATE TRIGGER tr_hr_rule_versions_no_truncate BEFORE TRUNCATE ON hr_rule_versions
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_update_delete();
COMMENT ON TABLE hr_rule_versions IS 'HR rules of a school year (US-34): mode, school hours and working days, missed clock-outs, absences, lates and their fines. Each change adds a complete version; the latest is in force. Append-only. Class D1_OPERATIONAL.';

-- Schedule of an employee (US-35), one row per weekday. Without an active day the person
-- follows the hours of the school (hr_rule_versions).
CREATE TABLE staff_schedule_days (
  staff_schedule_day_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_member_id  UUID NOT NULL,
  weekday          SMALLINT NOT NULL,
  starts_at        TIME NOT NULL,
  ends_at          TIME NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_staff_schedule_days_staff_member_id FOREIGN KEY (staff_member_id) REFERENCES staff_members (staff_member_id),
  CONSTRAINT uq_staff_schedule_days_member_weekday UNIQUE (staff_member_id, weekday),
  CONSTRAINT ck_staff_schedule_days_weekday CHECK (weekday BETWEEN 1 AND 7),
  CONSTRAINT ck_staff_schedule_days_hours CHECK (ends_at > starts_at)
);
COMMENT ON TABLE staff_schedule_days IS 'Working hours of an employee by ISO weekday (US-35). A day switched off is kept with is_active false. Class D1_OPERATIONAL.';

-- Arrival and departure of a staff member (US-36): scanned with the QR code of the day, or
-- entered by the accountant with a reason. At most one event of each kind is in force per
-- person and day: a new one supersedes the previous one, which stays as the history.
CREATE TABLE clock_events (
  clock_event_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_member_id  UUID NOT NULL,
  worked_on        DATE NOT NULL,
  kind             VARCHAR(10) NOT NULL,
  occurred_at      TIMESTAMPTZ NOT NULL,
  source           VARCHAR(10) NOT NULL,
  reason           VARCHAR(500),
  supersedes_clock_event_id UUID,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_clock_events_staff_member_id FOREIGN KEY (staff_member_id) REFERENCES staff_members (staff_member_id),
  CONSTRAINT fk_clock_events_supersedes FOREIGN KEY (supersedes_clock_event_id) REFERENCES clock_events (clock_event_id),
  CONSTRAINT ck_clock_events_kind CHECK (kind IN ('ARRIVAL', 'DEPARTURE')),
  CONSTRAINT ck_clock_events_source CHECK (source IN ('QR_SCAN', 'MANUAL')),
  -- An entry or a correction by the accountant always carries its reason.
  CONSTRAINT ck_clock_events_reason CHECK (
    (source = 'MANUAL') = (reason IS NOT NULL AND char_length(btrim(reason)) >= 3)
  )
);
CREATE INDEX ix_clock_events_member_day ON clock_events (staff_member_id, worked_on);
CREATE INDEX ix_clock_events_worked_on ON clock_events (worked_on);
CREATE UNIQUE INDEX uq_clock_events_supersedes ON clock_events (supersedes_clock_event_id)
  WHERE supersedes_clock_event_id IS NOT NULL;
CREATE TRIGGER tr_clock_events_append_only BEFORE UPDATE OR DELETE ON clock_events
  FOR EACH ROW EXECUTE FUNCTION public.forbid_update_delete();
CREATE TRIGGER tr_clock_events_no_truncate BEFORE TRUNCATE ON clock_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_update_delete();
COMMENT ON TABLE clock_events IS 'Clock-in and clock-out of the staff (US-36), by QR scan or entered by the accountant with a reason. A correction supersedes an event, never rewrites it. Append-only. Class D3_HR_PAYROLL.';

-- Justification of a day of absence of a staff member, given within the delay of the rules.
CREATE TABLE staff_absence_justifications (
  staff_absence_justification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_member_id  UUID NOT NULL,
  absent_on        DATE NOT NULL,
  kind             VARCHAR(10) NOT NULL,
  note             VARCHAR(500) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_staff_absence_justifications_staff_member_id FOREIGN KEY (staff_member_id) REFERENCES staff_members (staff_member_id),
  CONSTRAINT ck_staff_absence_justifications_kind CHECK (kind IN ('SICK', 'OTHER')),
  CONSTRAINT ck_staff_absence_justifications_note CHECK (char_length(btrim(note)) >= 3)
);
CREATE UNIQUE INDEX uq_staff_absence_justifications_day ON staff_absence_justifications (staff_member_id, absent_on)
  WHERE is_active;
COMMENT ON TABLE staff_absence_justifications IS 'Justified absences of the staff (US-34): sickness or another reason, recorded within the justification delay of the HR rules. Class D3_HR_PAYROLL.';

-- The pay keeps the rules version its fines were computed with.
ALTER TABLE payroll_payments ADD COLUMN hr_rule_version_id UUID;
ALTER TABLE payroll_payments ADD CONSTRAINT fk_payroll_payments_hr_rule_version_id
  FOREIGN KEY (hr_rule_version_id) REFERENCES hr_rule_versions (hr_rule_version_id);
CREATE INDEX ix_payroll_payments_hr_rule_version_id ON payroll_payments (hr_rule_version_id);
