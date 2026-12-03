-- Reminders and recovery (Lot 2 steps 2.6 to 2.8): the fee lines say which waiver took what
-- (the cascade of the dashboard, US-07), and the daily reminders of the guardians are logged so
-- that a guardian gets one reminder per day and per fee at most (US-16).

CREATE OR REPLACE VIEW enrollment_fee_lines AS
SELECT
  e.enrollment_id,
  e.student_id,
  e.school_year_id,
  e.class_id,
  ft.fee_type_id,
  ft.category,
  ft.due_on,
  cf.currency_code,
  cf.amount AS gross_amount,
  w.waived_amount,
  w.is_exempt,
  COALESCE(lp.amount, 0)::NUMERIC(14,2) AS penalty_amount,
  COALESCE(p.paid_amount, 0)::NUMERIC(14,2) AS paid_amount,
  COALESCE(p.pending_amount, 0)::NUMERIC(14,2) AS pending_amount,
  w.scholarship_amount,
  w.protection_amount,
  w.prorata_amount,
  (w.waived_amount - w.scholarship_amount - w.protection_amount - w.prorata_amount)::NUMERIC(14,2)
    AS discount_amount
FROM enrollments e
JOIN class_fees cf ON cf.class_id = e.class_id AND cf.is_active
JOIN fee_types ft ON ft.fee_type_id = cf.fee_type_id AND ft.is_active
CROSS JOIN LATERAL (
  SELECT
    COALESCE(bool_or(
      (x.kind = 'SCHOLARSHIP' AND (x.fee_type_id = ft.fee_type_id
                                   OR (x.fee_type_id IS NULL AND ft.category = 'TUITION')))
      OR (x.kind = 'PROTECTED_REGISTRATION' AND ft.category IN ('REGISTRATION', 'RE_REGISTRATION'))
    ), FALSE) AS is_full,
    COALESCE(max(x.rate) FILTER (WHERE x.kind = 'PRORATA' AND ft.category = 'TUITION'), 100) AS owed_rate,
    COALESCE(sum(x.amount) FILTER (WHERE x.kind = 'DISCOUNT' AND x.fee_type_id = ft.fee_type_id), 0) AS discount
  FROM waivers x
  WHERE x.enrollment_id = e.enrollment_id AND x.is_active
) s
CROSS JOIN LATERAL (
  SELECT
    (CASE WHEN s.is_full THEN cf.amount
          ELSE LEAST(cf.amount, cf.amount - round(cf.amount * s.owed_rate / 100, 2) + s.discount)
     END)::NUMERIC(14,2) AS waived_amount,
    s.is_full AS is_exempt,
    (CASE WHEN s.is_full AND ft.category = 'TUITION' THEN cf.amount ELSE 0 END)::NUMERIC(14,2)
      AS scholarship_amount,
    (CASE WHEN s.is_full AND ft.category <> 'TUITION' THEN cf.amount ELSE 0 END)::NUMERIC(14,2)
      AS protection_amount,
    (CASE WHEN s.is_full THEN 0 ELSE cf.amount - round(cf.amount * s.owed_rate / 100, 2) END)::NUMERIC(14,2)
      AS prorata_amount
) w
LEFT JOIN late_penalties lp
  ON lp.enrollment_id = e.enrollment_id AND lp.fee_type_id = ft.fee_type_id
LEFT JOIN LATERAL (
  SELECT
    sum(a.amount) FILTER (WHERE pay.status = 'VALIDATED') AS paid_amount,
    sum(a.amount) FILTER (WHERE pay.status = 'PENDING_VALIDATION') AS pending_amount
  FROM payment_allocations a
  JOIN payments pay ON pay.payment_id = a.payment_id
  WHERE pay.enrollment_id = e.enrollment_id AND a.fee_type_id = ft.fee_type_id
) p ON TRUE
WHERE (ft.category <> 'REGISTRATION' OR e.kind = 'NEW')
  AND (ft.category <> 'RE_REGISTRATION' OR e.kind = 'RETURNING');

CREATE TABLE fee_reminders (
  fee_reminder_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id    UUID NOT NULL,
  fee_type_id      UUID NOT NULL,
  reminded_on      DATE NOT NULL,
  channel          VARCHAR(10) NOT NULL,
  origin           VARCHAR(10) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_fee_reminders_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT fk_fee_reminders_fee_type_id FOREIGN KEY (fee_type_id) REFERENCES fee_types (fee_type_id),
  CONSTRAINT ck_fee_reminders_channel CHECK (channel IN ('SMS', 'WHATSAPP')),
  CONSTRAINT ck_fee_reminders_origin CHECK (origin IN ('SCHEDULED', 'MANUAL'))
);
-- The daily task reminds a guardian once per day and per fee line.
CREATE UNIQUE INDEX uq_fee_reminders_scheduled ON fee_reminders (enrollment_id, fee_type_id, reminded_on)
  WHERE origin = 'SCHEDULED';
CREATE INDEX ix_fee_reminders_fee_type_id ON fee_reminders (fee_type_id);
CREATE TRIGGER tr_fee_reminders_append_only BEFORE UPDATE OR DELETE ON fee_reminders
  FOR EACH ROW EXECUTE FUNCTION public.forbid_update_delete();
COMMENT ON TABLE fee_reminders IS 'Reminders sent to the guardian of an enrollment for a fee type: by the daily task from D-X to the due date (US-16) or by hand (US-26). Append-only. Class D2_PERSONAL.';

ALTER TABLE school_profile ADD COLUMN reminder_channel VARCHAR(10) NOT NULL DEFAULT 'SMS';
ALTER TABLE school_profile ADD CONSTRAINT ck_school_profile_reminder_channel
  CHECK (reminder_channel IN ('SMS', 'WHATSAPP'));
COMMENT ON COLUMN school_profile.reminder_channel IS 'Channel of the scheduled reminders of the fees (US-16).';
