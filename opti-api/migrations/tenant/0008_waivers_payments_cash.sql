-- Money of the students (Lot 2 steps 2.2 to 2.7): waivers and prorata, payments with their
-- allocations and gapless receipts, cash movements, late penalties, and the view that says what
-- each enrollment owes for each fee type. Amounts are NUMERIC(14,2) with their currency.

CREATE TABLE prorata_types (
  prorata_type_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             VARCHAR(80) NOT NULL,
  rate             NUMERIC(5,2) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_prorata_types_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_prorata_types_rate CHECK (rate > 0 AND rate < 100)
);
CREATE UNIQUE INDEX uq_prorata_types_name ON prorata_types (lower(name));
COMMENT ON TABLE prorata_types IS 'Prorata types (US-18): the percentage of each tuition installment a student with this prorata owes. Class D1_OPERATIONAL.';

CREATE TABLE waivers (
  waiver_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id    UUID NOT NULL,
  kind             VARCHAR(25) NOT NULL,
  fee_type_id      UUID,
  amount           NUMERIC(14,2),
  currency_code    CHAR(3),
  prorata_type_id  UUID,
  rate             NUMERIC(5,2),
  reason           VARCHAR(500),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  revoked_at       TIMESTAMPTZ,
  revoked_by       UUID,
  revoke_reason    VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_waivers_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT fk_waivers_fee_type_id FOREIGN KEY (fee_type_id) REFERENCES fee_types (fee_type_id),
  CONSTRAINT fk_waivers_prorata_type_id FOREIGN KEY (prorata_type_id) REFERENCES prorata_types (prorata_type_id),
  CONSTRAINT ck_waivers_kind CHECK (
    kind IN ('SCHOLARSHIP', 'DISCOUNT', 'PROTECTED_REGISTRATION', 'PRORATA')
  ),
  -- A discount is an amount off one fee type; a prorata keeps the rate it was granted at.
  CONSTRAINT ck_waivers_discount CHECK (
    (kind = 'DISCOUNT') = (amount IS NOT NULL AND currency_code IS NOT NULL)
    AND (kind <> 'DISCOUNT' OR (fee_type_id IS NOT NULL AND amount > 0))
  ),
  CONSTRAINT ck_waivers_prorata CHECK (
    (kind = 'PRORATA') = (prorata_type_id IS NOT NULL AND rate IS NOT NULL)
    AND (kind <> 'PRORATA' OR (rate > 0 AND rate < 100))
  ),
  CONSTRAINT ck_waivers_fee_type CHECK (
    kind IN ('SCHOLARSHIP', 'DISCOUNT') OR fee_type_id IS NULL
  ),
  CONSTRAINT ck_waivers_revoked CHECK (
    is_active = (revoked_at IS NULL) AND (is_active OR (revoked_by IS NOT NULL AND revoke_reason IS NOT NULL))
  )
);
-- One waiver in force of a kind per enrollment and fee type (a scholarship without a fee type
-- covers every tuition installment).
CREATE UNIQUE INDEX uq_waivers_active ON waivers (
  enrollment_id, kind, COALESCE(fee_type_id, '00000000-0000-0000-0000-000000000000')
) WHERE is_active;
CREATE INDEX ix_waivers_enrollment_id ON waivers (enrollment_id);
CREATE INDEX ix_waivers_fee_type_id ON waivers (fee_type_id);
CREATE INDEX ix_waivers_prorata_type_id ON waivers (prorata_type_id);
COMMENT ON TABLE waivers IS 'Scholarships (installments offered), discounts (amount off one fee type), protected registrations (registration not owed) and prorata of an enrollment (US-17, US-18). Never deleted: revoked with a reason. Class D2_PERSONAL.';

CREATE TABLE receipt_sequences (
  school_year_id   UUID PRIMARY KEY,
  last_value       INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_receipt_sequences_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT ck_receipt_sequences_last_value CHECK (last_value >= 0)
);
COMMENT ON TABLE receipt_sequences IS 'Counter of the receipts of a school year, taken under a row lock inside the transaction of the payment: no gap, no reuse. Class D1_OPERATIONAL.';

CREATE TABLE payments (
  payment_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id         UUID NOT NULL,
  school_year_id        UUID NOT NULL,
  receipt_number        VARCHAR(20) NOT NULL,
  receipt_rank          INTEGER NOT NULL,
  amount                NUMERIC(14,2) NOT NULL,
  currency_code         CHAR(3) NOT NULL,
  method                VARCHAR(15),
  mobile_operator       VARCHAR(40),
  transaction_reference VARCHAR(80),
  paid_on               DATE NOT NULL,
  is_backdated          BOOLEAN NOT NULL DEFAULT FALSE,
  backdate_reason       VARCHAR(500),
  status                VARCHAR(20) NOT NULL DEFAULT 'PENDING_VALIDATION',
  validated_at          TIMESTAMPTZ,
  validated_by          UUID,
  closed_at             TIMESTAMPTZ,
  closed_by             UUID,
  close_reason          VARCHAR(500),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by            UUID NOT NULL,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by            UUID NOT NULL,
  CONSTRAINT fk_payments_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT fk_payments_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT uq_payments_receipt_number UNIQUE (receipt_number),
  CONSTRAINT uq_payments_receipt_rank UNIQUE (school_year_id, receipt_rank),
  CONSTRAINT ck_payments_amount CHECK (amount > 0),
  CONSTRAINT ck_payments_currency_code CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_payments_method CHECK (
    method IS NULL OR method IN ('CASH', 'BANK_TRANSFER', 'MOBILE_MONEY')
  ),
  CONSTRAINT ck_payments_mobile_operator CHECK (mobile_operator IS NULL OR method = 'MOBILE_MONEY'),
  CONSTRAINT ck_payments_backdate CHECK (is_backdated = (backdate_reason IS NOT NULL)),
  CONSTRAINT ck_payments_status CHECK (
    status IN ('PENDING_VALIDATION', 'VALIDATED', 'CANCELLED', 'REVERSED')
  ),
  CONSTRAINT ck_payments_validated CHECK (
    (status IN ('VALIDATED', 'REVERSED')) = (validated_at IS NOT NULL AND validated_by IS NOT NULL)
  ),
  CONSTRAINT ck_payments_closed CHECK (
    (status IN ('CANCELLED', 'REVERSED'))
      = (closed_at IS NOT NULL AND closed_by IS NOT NULL AND close_reason IS NOT NULL)
  )
);
CREATE INDEX ix_payments_enrollment_id ON payments (enrollment_id);
CREATE INDEX ix_payments_year_status ON payments (school_year_id, status);
CREATE INDEX ix_payments_paid_on ON payments (paid_on);
COMMENT ON TABLE payments IS 'Payments of the students (US-20, US-21): PENDING_VALIDATION, then VALIDATED or CANCELLED; a validated payment is only ever REVERSED, with a reason. One receipt number each, never reused. Class D2_PERSONAL.';

CREATE TABLE payment_allocations (
  payment_allocation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id       UUID NOT NULL,
  fee_type_id      UUID NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_payment_allocations_payment_id FOREIGN KEY (payment_id) REFERENCES payments (payment_id),
  CONSTRAINT fk_payment_allocations_fee_type_id FOREIGN KEY (fee_type_id) REFERENCES fee_types (fee_type_id),
  CONSTRAINT uq_payment_allocations_payment_fee_type UNIQUE (payment_id, fee_type_id),
  CONSTRAINT ck_payment_allocations_amount CHECK (amount > 0)
);
CREATE INDEX ix_payment_allocations_fee_type_id ON payment_allocations (fee_type_id);
CREATE TRIGGER tr_payment_allocations_append_only BEFORE UPDATE OR DELETE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.forbid_update_delete();
COMMENT ON TABLE payment_allocations IS 'Share of a payment that settles one fee type. Append-only: the status of the payment decides whether it counts. Class D2_PERSONAL.';

CREATE TABLE cash_movements (
  cash_movement_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  direction        VARCHAR(3) NOT NULL,
  category         VARCHAR(30) NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  method           VARCHAR(15),
  occurred_on      DATE NOT NULL,
  is_backdated     BOOLEAN NOT NULL DEFAULT FALSE,
  source_type      VARCHAR(20) NOT NULL,
  source_id        UUID NOT NULL,
  description      VARCHAR(200) NOT NULL,
  status           VARCHAR(10) NOT NULL DEFAULT 'PENDING',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_cash_movements_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT ck_cash_movements_direction CHECK (direction IN ('IN', 'OUT')),
  CONSTRAINT ck_cash_movements_amount CHECK (amount > 0),
  CONSTRAINT ck_cash_movements_source_type CHECK (
    source_type IN ('PAYMENT', 'PAYMENT_REVERSAL')
  ),
  CONSTRAINT ck_cash_movements_status CHECK (status IN ('PENDING', 'VALIDATED', 'CANCELLED')),
  CONSTRAINT uq_cash_movements_source UNIQUE (source_type, source_id)
);
CREATE INDEX ix_cash_movements_year_day ON cash_movements (school_year_id, occurred_on);

-- A movement changes once, from PENDING to VALIDATED or CANCELLED, and never afterwards
-- (rules.md section 16): a validated movement is undone by an opposite movement.
CREATE FUNCTION guard_cash_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' OR OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'A settled cash movement is never changed nor deleted' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.amount, NEW.direction, NEW.currency_code, NEW.source_type, NEW.source_id, NEW.school_year_id)
     IS DISTINCT FROM
     (OLD.amount, OLD.direction, OLD.currency_code, OLD.source_type, OLD.source_id, OLD.school_year_id) THEN
    RAISE EXCEPTION 'The amount and the source of a cash movement never change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tr_cash_movements_guard BEFORE UPDATE OR DELETE ON cash_movements
  FOR EACH ROW EXECUTE FUNCTION guard_cash_movement();
CREATE TRIGGER tr_cash_movements_no_truncate BEFORE TRUNCATE ON cash_movements
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_update_delete();
COMMENT ON TABLE cash_movements IS 'Cash movements (US-22, US-23): one per payment (IN) and per reversal (OUT). PENDING until the receipt is validated; only VALIDATED movements make the balance. Class D1_OPERATIONAL.';

CREATE TABLE late_penalties (
  late_penalty_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id    UUID NOT NULL,
  fee_type_id      UUID NOT NULL,
  rate             NUMERIC(5,2) NOT NULL,
  base_amount      NUMERIC(14,2) NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  applied_on       DATE NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_late_penalties_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT fk_late_penalties_fee_type_id FOREIGN KEY (fee_type_id) REFERENCES fee_types (fee_type_id),
  CONSTRAINT uq_late_penalties_enrollment_fee_type UNIQUE (enrollment_id, fee_type_id),
  CONSTRAINT ck_late_penalties_amount CHECK (amount > 0 AND base_amount > 0)
);
CREATE INDEX ix_late_penalties_fee_type_id ON late_penalties (fee_type_id);
CREATE TRIGGER tr_late_penalties_append_only BEFORE UPDATE OR DELETE ON late_penalties
  FOR EACH ROW EXECUTE FUNCTION public.forbid_update_delete();
COMMENT ON TABLE late_penalties IS 'Late penalty of a fee line (US-16): added once, the day after the due date, on what remained. Append-only. Class D2_PERSONAL.';

-- What each enrollment owes for each fee type of its class (US-15 to US-18, US-20). Nothing is
-- stored: a change of the grid or of a waiver reaches every line at once, and no payment moves.
--   gross    amount of the grid for the class
--   waived   prorata, discounts, scholarship and protected registration, never above gross
--   penalty  late penalty applied
--   paid     allocations of the validated payments
--   pending  allocations of the payments still waiting for their validation
CREATE VIEW enrollment_fee_lines AS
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
  COALESCE(p.pending_amount, 0)::NUMERIC(14,2) AS pending_amount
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
    s.is_full AS is_exempt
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
COMMENT ON VIEW enrollment_fee_lines IS 'Fee lines of the enrollments, computed: remaining = gross - waived + penalty - paid. Class D2_PERSONAL.';

ALTER TABLE school_profile ADD COLUMN backdate_limit_days SMALLINT NOT NULL DEFAULT 7;
ALTER TABLE school_profile ADD CONSTRAINT ck_school_profile_backdate_limit_days
  CHECK (backdate_limit_days BETWEEN 0 AND 365);
COMMENT ON COLUMN school_profile.backdate_limit_days IS 'Days a payment may be backdated by whoever records payments; beyond, the dedicated permission is needed (rules.md section 16).';
