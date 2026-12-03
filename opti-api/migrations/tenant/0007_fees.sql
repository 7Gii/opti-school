-- Fees (Lot 2 step 2.1, US-15, US-16): the fee types of a school year, with their optional due
-- date, reminder delay and late penalty, and the amount each class owes for each of them.

CREATE TABLE fee_types (
  fee_type_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  name             VARCHAR(80) NOT NULL,
  category         VARCHAR(20) NOT NULL,
  sort_order       SMALLINT NOT NULL,
  due_on           DATE,
  reminder_days    SMALLINT,
  penalty_rate     NUMERIC(5,2),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_fee_types_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT uq_fee_types_id_year UNIQUE (fee_type_id, school_year_id),
  CONSTRAINT ck_fee_types_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_fee_types_category CHECK (
    category IN ('REGISTRATION', 'RE_REGISTRATION', 'TUITION', 'INSURANCE')
  ),
  CONSTRAINT ck_fee_types_sort_order CHECK (sort_order >= 0),
  CONSTRAINT ck_fee_types_reminder_days CHECK (
    reminder_days IS NULL OR (due_on IS NOT NULL AND reminder_days BETWEEN 1 AND 60)
  ),
  CONSTRAINT ck_fee_types_penalty_rate CHECK (
    penalty_rate IS NULL OR (due_on IS NOT NULL AND penalty_rate > 0 AND penalty_rate <= 100)
  )
);
CREATE UNIQUE INDEX uq_fee_types_year_name ON fee_types (school_year_id, lower(name));
COMMENT ON TABLE fee_types IS 'Fee types of a school year. REGISTRATION is owed by a new student, RE_REGISTRATION by a returning one, the others by both. Without a due date: no reminder, no penalty. Class D1_OPERATIONAL.';
COMMENT ON COLUMN fee_types.reminder_days IS 'Days before the due date from which the guardian is reminded every day (US-16).';
COMMENT ON COLUMN fee_types.penalty_rate IS 'Percentage of the remaining amount added once, the day after the due date (US-16).';

CREATE TABLE class_fees (
  class_fee_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  class_id         UUID NOT NULL,
  fee_type_id      UUID NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  -- Composite keys: the class and the fee type belong to the same school year.
  CONSTRAINT fk_class_fees_class_id FOREIGN KEY (class_id, school_year_id) REFERENCES classes (class_id, school_year_id),
  CONSTRAINT fk_class_fees_fee_type_id FOREIGN KEY (fee_type_id, school_year_id) REFERENCES fee_types (fee_type_id, school_year_id),
  CONSTRAINT uq_class_fees_class_fee_type UNIQUE (class_id, fee_type_id),
  CONSTRAINT ck_class_fees_amount CHECK (amount >= 0),
  CONSTRAINT ck_class_fees_currency_code CHECK (currency_code ~ '^[A-Z]{3}$')
);
CREATE INDEX ix_class_fees_fee_type_id ON class_fees (fee_type_id);
CREATE INDEX ix_class_fees_school_year_id ON class_fees (school_year_id);
COMMENT ON TABLE class_fees IS 'Amount a class owes for a fee type (the fee grid, US-15). A line switched off is owed by nobody. Class D1_OPERATIONAL.';
