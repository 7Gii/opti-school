-- Expenses, staff and payroll (Lot 4, US-27 to US-33): expense types of the chart of accounts,
-- expenses with their validation, staff members, monthly pay and salary advances. Every amount
-- that leaves the school writes a cash movement; nothing validated is rewritten.

CREATE TABLE expense_types (
  expense_type_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_code     VARCHAR(12) NOT NULL,
  name             VARCHAR(120) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT uq_expense_types_account_code UNIQUE (account_code),
  CONSTRAINT ck_expense_types_account_code CHECK (account_code ~ '^[0-9]{2,12}$'),
  CONSTRAINT ck_expense_types_name CHECK (char_length(btrim(name)) >= 1)
);
COMMENT ON TABLE expense_types IS 'Expense types of the school, each under its account of the chart of accounts (US-27). A starting list is seeded; the school edits it. Class D1_OPERATIONAL.';

INSERT INTO expense_types (account_code, name, created_by, updated_by) VALUES
  ('60400000', 'Fournitures scolaires et de bureau', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('60500000', 'Eau et électricité', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('61300000', 'Loyer', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('61500000', 'Entretien et réparations', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('61800000', 'Transport et déplacements', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('62100000', 'Charge du personnel', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('62600000', 'Téléphone et internet', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('63500000', 'Impôts et taxes', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
  ('65800000', 'Charges diverses', '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000');

CREATE TABLE expenses (
  expense_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  expense_type_id  UUID NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  spent_on         DATE NOT NULL,
  description      VARCHAR(500) NOT NULL,
  method           VARCHAR(15),
  status           VARCHAR(20) NOT NULL DEFAULT 'PENDING_VALIDATION',
  validated_at     TIMESTAMPTZ,
  validated_by     UUID,
  closed_at        TIMESTAMPTZ,
  closed_by        UUID,
  close_reason     VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_expenses_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_expenses_expense_type_id FOREIGN KEY (expense_type_id) REFERENCES expense_types (expense_type_id),
  CONSTRAINT ck_expenses_amount CHECK (amount > 0),
  CONSTRAINT ck_expenses_currency_code CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_expenses_description CHECK (char_length(btrim(description)) >= 1),
  CONSTRAINT ck_expenses_method CHECK (method IS NULL OR method IN ('CASH', 'BANK_TRANSFER', 'MOBILE_MONEY')),
  CONSTRAINT ck_expenses_status CHECK (
    status IN ('PENDING_VALIDATION', 'VALIDATED', 'CANCELLED', 'REVERSED')
  ),
  CONSTRAINT ck_expenses_validated CHECK (
    (status IN ('VALIDATED', 'REVERSED')) = (validated_at IS NOT NULL AND validated_by IS NOT NULL)
  ),
  CONSTRAINT ck_expenses_closed CHECK (
    (status IN ('CANCELLED', 'REVERSED'))
    = (closed_at IS NOT NULL AND closed_by IS NOT NULL AND close_reason IS NOT NULL)
  )
);
CREATE INDEX ix_expenses_year_day ON expenses (school_year_id, spent_on);
CREATE INDEX ix_expenses_expense_type_id ON expenses (expense_type_id);

-- Once validated, an expense keeps its amount, its type and its date (rules.md section 16):
-- it only moves on to REVERSED, with a reason.
CREATE FUNCTION guard_expense() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An expense is never deleted' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status IN ('CANCELLED', 'REVERSED') THEN
    RAISE EXCEPTION 'A closed expense is never changed' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'VALIDATED' AND
     (NEW.amount, NEW.currency_code, NEW.expense_type_id, NEW.spent_on, NEW.description, NEW.school_year_id)
     IS DISTINCT FROM
     (OLD.amount, OLD.currency_code, OLD.expense_type_id, OLD.spent_on, OLD.description, OLD.school_year_id) THEN
    RAISE EXCEPTION 'A validated expense is never rewritten' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tr_expenses_guard BEFORE UPDATE OR DELETE ON expenses
  FOR EACH ROW EXECUTE FUNCTION guard_expense();
COMMENT ON TABLE expenses IS 'Expenses of the school (US-27, US-28): PENDING_VALIDATION at entry, VALIDATED by the director, CANCELLED before validation or REVERSED after it, always with a reason. The receipt is an attachment of entity expense. Class D1_OPERATIONAL.';

-- The cash journal now also carries expenses, pay and salary advances.
ALTER TABLE cash_movements DROP CONSTRAINT ck_cash_movements_source_type;
ALTER TABLE cash_movements ADD CONSTRAINT ck_cash_movements_source_type CHECK (
  source_type IN ('PAYMENT', 'PAYMENT_REVERSAL', 'EXPENSE', 'EXPENSE_REVERSAL',
                  'PAYROLL', 'PAYROLL_REVERSAL', 'ADVANCE', 'ADVANCE_REVERSAL')
);
COMMENT ON TABLE cash_movements IS 'Cash movements (US-22, US-23, US-28, US-32, US-33): one per payment (IN), expense, pay and salary advance (OUT), and one opposite movement per reversal. PENDING until the source is validated; only VALIDATED movements make the balance. Class D1_OPERATIONAL.';

CREATE SEQUENCE staff_number_seq;

CREATE TABLE staff_members (
  staff_member_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_number     VARCHAR(12) NOT NULL,
  kind             VARCHAR(10) NOT NULL,
  first_name       VARCHAR(100) NOT NULL,
  last_name        VARCHAR(100) NOT NULL,
  job_title        VARCHAR(120) NOT NULL,
  gender           VARCHAR(6) NOT NULL,
  phone_e164       VARCHAR(16) NOT NULL,
  email            VARCHAR(254),
  neighborhood     VARCHAR(120),
  section_id       UUID,
  payroll_group    VARCHAR(12) NOT NULL,
  base_salary      NUMERIC(14,2),
  currency_code    CHAR(3),
  hired_on         DATE,
  user_id          UUID,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_staff_members_section_id FOREIGN KEY (section_id) REFERENCES sections (section_id),
  CONSTRAINT fk_staff_members_user_id FOREIGN KEY (user_id) REFERENCES users (user_id),
  CONSTRAINT uq_staff_members_staff_number UNIQUE (staff_number),
  CONSTRAINT uq_staff_members_phone_e164 UNIQUE (phone_e164),
  CONSTRAINT uq_staff_members_user_id UNIQUE (user_id),
  CONSTRAINT ck_staff_members_kind CHECK (kind IN ('EMPLOYEE', 'TEACHER')),
  CONSTRAINT ck_staff_members_gender CHECK (gender IN ('FEMALE', 'MALE')),
  CONSTRAINT ck_staff_members_payroll_group CHECK (payroll_group IN ('PRIMARY', 'SECONDARY', 'MANAGEMENT')),
  CONSTRAINT ck_staff_members_names CHECK (char_length(btrim(first_name)) >= 1 AND char_length(btrim(last_name)) >= 1),
  -- A teacher belongs to a section; an employee does not.
  CONSTRAINT ck_staff_members_section CHECK (kind = 'TEACHER' OR section_id IS NULL),
  CONSTRAINT ck_staff_members_salary CHECK (
    (base_salary IS NULL) = (currency_code IS NULL) AND (base_salary IS NULL OR base_salary >= 0)
  )
);
CREATE INDEX ix_staff_members_section_id ON staff_members (section_id);
COMMENT ON TABLE staff_members IS 'Staff of the school (US-30): employees and teachers, numbered PRS-0001 onwards, with the pay group and the monthly salary the payroll reads, and the account the person signs in with when it has one. Never deleted: switched off. Class D3_HR_PAYROLL.';

CREATE TABLE payroll_payments (
  payroll_payment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  staff_member_id  UUID NOT NULL,
  payroll_month    DATE NOT NULL,
  base_salary      NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  working_days     SMALLINT NOT NULL,
  absence_days     NUMERIC(4,1) NOT NULL DEFAULT 0,
  absence_deduction NUMERIC(14,2) NOT NULL DEFAULT 0,
  advance_deduction NUMERIC(14,2) NOT NULL DEFAULT 0,
  fine_deduction   NUMERIC(14,2) NOT NULL DEFAULT 0,
  net_amount       NUMERIC(14,2) NOT NULL,
  method           VARCHAR(15),
  paid_on          DATE NOT NULL,
  status           VARCHAR(10) NOT NULL DEFAULT 'PAID',
  closed_at        TIMESTAMPTZ,
  closed_by        UUID,
  close_reason     VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_payroll_payments_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_payroll_payments_staff_member_id FOREIGN KEY (staff_member_id) REFERENCES staff_members (staff_member_id),
  CONSTRAINT ck_payroll_payments_month CHECK (payroll_month = date_trunc('month', payroll_month)::date),
  CONSTRAINT ck_payroll_payments_days CHECK (
    working_days BETWEEN 1 AND 31 AND absence_days >= 0 AND absence_days <= working_days
  ),
  CONSTRAINT ck_payroll_payments_amounts CHECK (
    base_salary > 0 AND absence_deduction >= 0 AND advance_deduction >= 0 AND fine_deduction >= 0
    AND net_amount > 0
    AND net_amount = base_salary - absence_deduction - advance_deduction - fine_deduction
  ),
  CONSTRAINT ck_payroll_payments_method CHECK (method IS NULL OR method IN ('CASH', 'BANK_TRANSFER', 'MOBILE_MONEY')),
  CONSTRAINT ck_payroll_payments_status CHECK (status IN ('PAID', 'CANCELLED')),
  CONSTRAINT ck_payroll_payments_closed CHECK (
    (status = 'CANCELLED') = (closed_at IS NOT NULL AND closed_by IS NOT NULL AND close_reason IS NOT NULL)
  )
);
-- One pay in force per person and month; a cancelled pay leaves the month free again.
CREATE UNIQUE INDEX uq_payroll_payments_paid ON payroll_payments (staff_member_id, payroll_month)
  WHERE status = 'PAID';
CREATE INDEX ix_payroll_payments_month ON payroll_payments (payroll_month);

-- A pay keeps its figures: it only moves from PAID to CANCELLED, with a reason.
CREATE FUNCTION guard_payroll_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'PAID' THEN
    RAISE EXCEPTION 'A pay is never deleted, and never changed once cancelled' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.staff_member_id, NEW.payroll_month, NEW.base_salary, NEW.working_days, NEW.absence_days,
      NEW.absence_deduction, NEW.advance_deduction, NEW.fine_deduction, NEW.net_amount, NEW.paid_on)
     IS DISTINCT FROM
     (OLD.staff_member_id, OLD.payroll_month, OLD.base_salary, OLD.working_days, OLD.absence_days,
      OLD.absence_deduction, OLD.advance_deduction, OLD.fine_deduction, OLD.net_amount, OLD.paid_on) THEN
    RAISE EXCEPTION 'The figures of a pay never change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tr_payroll_payments_guard BEFORE UPDATE OR DELETE ON payroll_payments
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_payment();
COMMENT ON TABLE payroll_payments IS 'Monthly pay of a staff member (US-32): salary of the month, absence deduction (salary / working days x absence days), advances taken back, fines (Lot 5), and the net that left the cash. Class D3_HR_PAYROLL.';

CREATE TABLE salary_advances (
  salary_advance_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  staff_member_id  UUID NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  granted_on       DATE NOT NULL,
  payroll_month    DATE NOT NULL,
  reason           VARCHAR(500),
  method           VARCHAR(15),
  status           VARCHAR(10) NOT NULL DEFAULT 'GRANTED',
  payroll_payment_id UUID,
  closed_at        TIMESTAMPTZ,
  closed_by        UUID,
  close_reason     VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_salary_advances_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_salary_advances_staff_member_id FOREIGN KEY (staff_member_id) REFERENCES staff_members (staff_member_id),
  CONSTRAINT fk_salary_advances_payroll_payment_id FOREIGN KEY (payroll_payment_id) REFERENCES payroll_payments (payroll_payment_id),
  CONSTRAINT ck_salary_advances_amount CHECK (amount > 0),
  CONSTRAINT ck_salary_advances_month CHECK (payroll_month = date_trunc('month', payroll_month)::date),
  CONSTRAINT ck_salary_advances_method CHECK (method IS NULL OR method IN ('CASH', 'BANK_TRANSFER', 'MOBILE_MONEY')),
  CONSTRAINT ck_salary_advances_status CHECK (status IN ('GRANTED', 'DEDUCTED', 'CANCELLED')),
  CONSTRAINT ck_salary_advances_deducted CHECK ((status = 'DEDUCTED') = (payroll_payment_id IS NOT NULL)),
  CONSTRAINT ck_salary_advances_closed CHECK (
    (status = 'CANCELLED') = (closed_at IS NOT NULL AND closed_by IS NOT NULL AND close_reason IS NOT NULL)
  )
);
CREATE INDEX ix_salary_advances_staff_month ON salary_advances (staff_member_id, payroll_month);
CREATE INDEX ix_salary_advances_payroll_payment_id ON salary_advances (payroll_payment_id);
COMMENT ON TABLE salary_advances IS 'Salary advances (US-33): money handed to a staff member before the pay of the month it is taken back from. GRANTED, then DEDUCTED by that pay, or CANCELLED with a reason. Class D3_HR_PAYROLL.';
