-- Services (Lot 6, US-38 to US-42): canteen and daycare tariffs, the fleet, routes, stops and
-- zones of the transport, the subscriptions of the students, the daily check-ins, the reports of
-- the parents, fuel and maintenance. What a student owes for a service is computed from its
-- subscriptions and check-ins, never stored, and is paid through one fee type per service and
-- per year, outside the class grid: the quick payment, the receipts and the cash take it as is.

ALTER TABLE fee_types DROP CONSTRAINT ck_fee_types_category;
ALTER TABLE fee_types ADD CONSTRAINT ck_fee_types_category CHECK (
  category IN ('REGISTRATION', 'RE_REGISTRATION', 'TUITION', 'INSURANCE', 'CANTEEN', 'DAYCARE', 'TRANSPORT')
);
-- A service has neither due date, reminder nor penalty: its periods say when it is owed.
ALTER TABLE fee_types ADD CONSTRAINT ck_fee_types_service_schedule CHECK (
  category NOT IN ('CANTEEN', 'DAYCARE', 'TRANSPORT')
  OR (due_on IS NULL AND reminder_days IS NULL AND penalty_rate IS NULL)
);
CREATE UNIQUE INDEX uq_fee_types_year_service ON fee_types (school_year_id, category)
  WHERE category IN ('CANTEEN', 'DAYCARE', 'TRANSPORT');

ALTER TABLE enrollments ADD CONSTRAINT uq_enrollments_id_year UNIQUE (enrollment_id, school_year_id);

CREATE TABLE canteen_categories (
  canteen_category_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  name             VARCHAR(80) NOT NULL,
  day_amount       NUMERIC(14,2) NOT NULL,
  week_amount      NUMERIC(14,2) NOT NULL,
  month_amount     NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_canteen_categories_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT uq_canteen_categories_id_year UNIQUE (canteen_category_id, school_year_id),
  CONSTRAINT ck_canteen_categories_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_canteen_categories_amounts CHECK (day_amount >= 0 AND week_amount >= 0 AND month_amount >= 0),
  CONSTRAINT ck_canteen_categories_currency_code CHECK (currency_code ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX uq_canteen_categories_year_name ON canteen_categories (school_year_id, lower(name));
COMMENT ON TABLE canteen_categories IS 'Canteen categories of a school year (US-38), each with its price by the day, the week and the month. Class D1_OPERATIONAL.';

CREATE TABLE canteen_class_categories (
  canteen_class_category_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  class_id         UUID NOT NULL,
  canteen_category_id UUID NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_canteen_class_categories_class FOREIGN KEY (class_id, school_year_id) REFERENCES classes (class_id, school_year_id),
  CONSTRAINT fk_canteen_class_categories_category FOREIGN KEY (canteen_category_id, school_year_id) REFERENCES canteen_categories (canteen_category_id, school_year_id),
  CONSTRAINT uq_canteen_class_categories_class UNIQUE (class_id)
);
CREATE INDEX ix_canteen_class_categories_category ON canteen_class_categories (canteen_category_id);
COMMENT ON TABLE canteen_class_categories IS 'Canteen category of each class (US-38): the price a student of the class pays. Class D1_OPERATIONAL.';

CREATE TABLE daycare_brackets (
  daycare_bracket_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  picked_up_before TIME NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_daycare_brackets_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT uq_daycare_brackets_year_time UNIQUE (school_year_id, picked_up_before),
  CONSTRAINT ck_daycare_brackets_amount CHECK (amount >= 0),
  CONSTRAINT ck_daycare_brackets_currency_code CHECK (currency_code ~ '^[A-Z]{3}$')
);
COMMENT ON TABLE daycare_brackets IS 'The single daycare schedule of a school year (US-38): picked up before this time, this amount for the day. Class D1_OPERATIONAL.';

CREATE TABLE buses (
  bus_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             VARCHAR(80) NOT NULL,
  registration_plate VARCHAR(20) NOT NULL,
  make             VARCHAR(60),
  model            VARCHAR(60),
  capacity         SMALLINT NOT NULL,
  mileage_km       INTEGER,
  driver_user_id   UUID,
  in_service_on    DATE,
  notes            VARCHAR(1000),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_buses_driver_user_id FOREIGN KEY (driver_user_id) REFERENCES users (user_id),
  CONSTRAINT ck_buses_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_buses_registration_plate CHECK (char_length(btrim(registration_plate)) >= 2),
  CONSTRAINT ck_buses_capacity CHECK (capacity BETWEEN 1 AND 200),
  CONSTRAINT ck_buses_mileage_km CHECK (mileage_km IS NULL OR mileage_km >= 0)
);
CREATE UNIQUE INDEX uq_buses_registration_plate ON buses (upper(registration_plate));
CREATE INDEX ix_buses_driver_user_id ON buses (driver_user_id);
COMMENT ON TABLE buses IS 'Fleet of the school (US-41): each bus with its driver, an account of role DRIVER. Class D1_OPERATIONAL.';

CREATE TABLE bus_zones (
  bus_zone_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  name             VARCHAR(80) NOT NULL,
  month_amount     NUMERIC(14,2) NOT NULL,
  quarter_amount   NUMERIC(14,2) NOT NULL,
  year_amount      NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_bus_zones_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT uq_bus_zones_id_year UNIQUE (bus_zone_id, school_year_id),
  CONSTRAINT ck_bus_zones_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_bus_zones_amounts CHECK (month_amount >= 0 AND quarter_amount >= 0 AND year_amount >= 0),
  CONSTRAINT ck_bus_zones_currency_code CHECK (currency_code ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX uq_bus_zones_year_name ON bus_zones (school_year_id, lower(name));
COMMENT ON TABLE bus_zones IS 'Fare zones of a school year (US-41): price by the month, the quarter and the year. Class D1_OPERATIONAL.';

CREATE TABLE bus_routes (
  bus_route_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  bus_id           UUID NOT NULL,
  name             VARCHAR(80) NOT NULL,
  monthly_amount   NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  morning_departs_at TIME,
  evening_departs_at TIME,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_bus_routes_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_bus_routes_bus_id FOREIGN KEY (bus_id) REFERENCES buses (bus_id),
  CONSTRAINT uq_bus_routes_id_year UNIQUE (bus_route_id, school_year_id),
  CONSTRAINT ck_bus_routes_name CHECK (char_length(btrim(name)) >= 1),
  CONSTRAINT ck_bus_routes_amount CHECK (monthly_amount >= 0),
  CONSTRAINT ck_bus_routes_currency_code CHECK (currency_code ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX uq_bus_routes_year_name ON bus_routes (school_year_id, lower(name));
CREATE INDEX ix_bus_routes_bus_id ON bus_routes (bus_id);
COMMENT ON TABLE bus_routes IS 'Routes of a school year (US-41): a bus, its times and its monthly fee. Class D1_OPERATIONAL.';

CREATE TABLE bus_stops (
  bus_stop_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_route_id     UUID NOT NULL,
  school_year_id   UUID NOT NULL,
  rank             SMALLINT NOT NULL,
  name             VARCHAR(80) NOT NULL,
  morning_at       TIME,
  evening_at       TIME,
  bus_zone_id      UUID,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_bus_stops_route FOREIGN KEY (bus_route_id, school_year_id) REFERENCES bus_routes (bus_route_id, school_year_id),
  CONSTRAINT fk_bus_stops_zone FOREIGN KEY (bus_zone_id, school_year_id) REFERENCES bus_zones (bus_zone_id, school_year_id),
  CONSTRAINT ck_bus_stops_rank CHECK (rank >= 1),
  CONSTRAINT ck_bus_stops_name CHECK (char_length(btrim(name)) >= 1)
);
CREATE UNIQUE INDEX uq_bus_stops_route_rank ON bus_stops (bus_route_id, rank) WHERE is_active;
CREATE INDEX ix_bus_stops_bus_zone_id ON bus_stops (bus_zone_id);
COMMENT ON TABLE bus_stops IS 'Stops of a route (US-41), in order, with their times and their fare zone. A stop removed is switched off. Class D1_OPERATIONAL.';

-- A subscription of an enrollment to a service (US-39, US-42). Its price is taken from the
-- tariff when it is created: a later change of the tariff never changes what was agreed.
CREATE TABLE service_subscriptions (
  service_subscription_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id    UUID NOT NULL,
  school_year_id   UUID NOT NULL,
  service          VARCHAR(10) NOT NULL,
  formula          VARCHAR(8) NOT NULL,
  unit_amount      NUMERIC(14,2),
  currency_code    CHAR(3) NOT NULL,
  starts_on        DATE NOT NULL,
  ends_on          DATE,
  end_reason       VARCHAR(500),
  canteen_category_id UUID,
  bus_route_id     UUID,
  bus_stop_id      UUID,
  bus_zone_id      UUID,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_service_subscriptions_enrollment FOREIGN KEY (enrollment_id, school_year_id) REFERENCES enrollments (enrollment_id, school_year_id),
  CONSTRAINT fk_service_subscriptions_category FOREIGN KEY (canteen_category_id, school_year_id) REFERENCES canteen_categories (canteen_category_id, school_year_id),
  CONSTRAINT fk_service_subscriptions_route FOREIGN KEY (bus_route_id, school_year_id) REFERENCES bus_routes (bus_route_id, school_year_id),
  CONSTRAINT fk_service_subscriptions_stop FOREIGN KEY (bus_stop_id) REFERENCES bus_stops (bus_stop_id),
  CONSTRAINT fk_service_subscriptions_zone FOREIGN KEY (bus_zone_id, school_year_id) REFERENCES bus_zones (bus_zone_id, school_year_id),
  CONSTRAINT ck_service_subscriptions_service CHECK (service IN ('CANTEEN', 'DAYCARE', 'TRANSPORT')),
  CONSTRAINT ck_service_subscriptions_formula CHECK (formula IN ('DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR')),
  CONSTRAINT ck_service_subscriptions_currency_code CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_service_subscriptions_period CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT ck_service_subscriptions_amount CHECK (unit_amount IS NULL OR unit_amount >= 0),
  -- Canteen: a category and a price by the day, the week or the month.
  CONSTRAINT ck_service_subscriptions_canteen CHECK (
    service <> 'CANTEEN' OR (canteen_category_id IS NOT NULL AND unit_amount IS NOT NULL
      AND formula IN ('DAY', 'WEEK', 'MONTH') AND bus_route_id IS NULL)
  ),
  -- Daycare: each day is priced by the time the child is picked up.
  CONSTRAINT ck_service_subscriptions_daycare CHECK (
    service <> 'DAYCARE' OR (formula = 'DAY' AND unit_amount IS NULL
      AND canteen_category_id IS NULL AND bus_route_id IS NULL)
  ),
  -- Transport: a route; the quarter and the year come from a fare zone.
  CONSTRAINT ck_service_subscriptions_transport CHECK (
    service <> 'TRANSPORT' OR (bus_route_id IS NOT NULL AND unit_amount IS NOT NULL
      AND formula IN ('MONTH', 'QUARTER', 'YEAR') AND canteen_category_id IS NULL
      AND (formula = 'MONTH' OR bus_zone_id IS NOT NULL))
  )
);
-- One open subscription per enrollment and service; the periods never overlap (service code).
CREATE UNIQUE INDEX uq_service_subscriptions_open ON service_subscriptions (enrollment_id, service)
  WHERE ends_on IS NULL;
CREATE INDEX ix_service_subscriptions_year_service ON service_subscriptions (school_year_id, service);
CREATE INDEX ix_service_subscriptions_category ON service_subscriptions (canteen_category_id);
CREATE INDEX ix_service_subscriptions_route ON service_subscriptions (bus_route_id);
CREATE INDEX ix_service_subscriptions_stop ON service_subscriptions (bus_stop_id);
CREATE INDEX ix_service_subscriptions_zone ON service_subscriptions (bus_zone_id);
COMMENT ON TABLE service_subscriptions IS 'Subscriptions of the students to the canteen, the daycare and the transport (US-39, US-42), with the price agreed. Each period started is owed; ended with a date and a reason, never deleted. Class D2_PERSONAL.';

CREATE TABLE canteen_checkins (
  canteen_checkin_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id    UUID NOT NULL,
  served_on        DATE NOT NULL,
  is_present       BOOLEAN NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_canteen_checkins_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT uq_canteen_checkins_day UNIQUE (enrollment_id, served_on)
);
CREATE INDEX ix_canteen_checkins_served_on ON canteen_checkins (served_on);
COMMENT ON TABLE canteen_checkins IS 'Canteen attendance of the day (US-39); a present day is owed by a subscription by the day. Class D2_PERSONAL.';

CREATE TABLE daycare_checkins (
  daycare_checkin_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id    UUID NOT NULL,
  attended_on      DATE NOT NULL,
  picked_up_at     TIME NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_daycare_checkins_enrollment_id FOREIGN KEY (enrollment_id) REFERENCES enrollments (enrollment_id),
  CONSTRAINT uq_daycare_checkins_day UNIQUE (enrollment_id, attended_on),
  CONSTRAINT ck_daycare_checkins_amount CHECK (amount >= 0),
  CONSTRAINT ck_daycare_checkins_currency_code CHECK (currency_code ~ '^[A-Z]{3}$')
);
CREATE INDEX ix_daycare_checkins_attended_on ON daycare_checkins (attended_on);
COMMENT ON TABLE daycare_checkins IS 'Daycare of the day (US-39): the time the child was picked up and the amount of its bracket, kept as charged. Class D2_PERSONAL.';

CREATE TABLE parent_reports (
  parent_report_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id       UUID NOT NULL,
  kind             VARCHAR(20) NOT NULL,
  channel          VARCHAR(10) NOT NULL,
  starts_on        DATE NOT NULL,
  ends_on          DATE,
  note             VARCHAR(500) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  close_reason     VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_parent_reports_student_id FOREIGN KEY (student_id) REFERENCES students (student_id),
  CONSTRAINT ck_parent_reports_kind CHECK (kind IN ('CANTEEN_ABSENCE', 'ALLERGY', 'OTHER')),
  CONSTRAINT ck_parent_reports_channel CHECK (channel IN ('PHONE', 'WHATSAPP', 'IN_PERSON')),
  CONSTRAINT ck_parent_reports_period CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT ck_parent_reports_note CHECK (char_length(btrim(note)) >= 3),
  CONSTRAINT ck_parent_reports_closed CHECK (is_active OR close_reason IS NOT NULL)
);
CREATE INDEX ix_parent_reports_student_id ON parent_reports (student_id);
COMMENT ON TABLE parent_reports IS 'Reports of the parents received by phone or WhatsApp (US-40): an absence from the canteen, an allergy. Shown on the check-in of the days they cover. Health information: class D2_PERSONAL, never in a log.';

CREATE TABLE fuel_logs (
  fuel_log_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id           UUID NOT NULL,
  filled_on        DATE NOT NULL,
  liters           NUMERIC(8,2) NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  mileage_km       INTEGER,
  notes            VARCHAR(500),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  cancel_reason    VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_fuel_logs_bus_id FOREIGN KEY (bus_id) REFERENCES buses (bus_id),
  CONSTRAINT ck_fuel_logs_liters CHECK (liters > 0),
  CONSTRAINT ck_fuel_logs_amount CHECK (amount >= 0),
  CONSTRAINT ck_fuel_logs_currency_code CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_fuel_logs_mileage_km CHECK (mileage_km IS NULL OR mileage_km >= 0),
  CONSTRAINT ck_fuel_logs_cancelled CHECK (is_active OR cancel_reason IS NOT NULL)
);
CREATE INDEX ix_fuel_logs_bus_day ON fuel_logs (bus_id, filled_on);
COMMENT ON TABLE fuel_logs IS 'Fuel of a bus (US-42), followed for the fleet; the money goes out through the expenses. Cancelled with a reason, never deleted. Class D1_OPERATIONAL.';

CREATE TABLE maintenance_logs (
  maintenance_log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id           UUID NOT NULL,
  performed_on     DATE NOT NULL,
  description      VARCHAR(500) NOT NULL,
  amount           NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  mileage_km       INTEGER,
  garage           VARCHAR(120),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  cancel_reason    VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_maintenance_logs_bus_id FOREIGN KEY (bus_id) REFERENCES buses (bus_id),
  CONSTRAINT ck_maintenance_logs_description CHECK (char_length(btrim(description)) >= 3),
  CONSTRAINT ck_maintenance_logs_amount CHECK (amount >= 0),
  CONSTRAINT ck_maintenance_logs_currency_code CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_maintenance_logs_mileage_km CHECK (mileage_km IS NULL OR mileage_km >= 0),
  CONSTRAINT ck_maintenance_logs_cancelled CHECK (is_active OR cancel_reason IS NOT NULL)
);
CREATE INDEX ix_maintenance_logs_bus_day ON maintenance_logs (bus_id, performed_on);
COMMENT ON TABLE maintenance_logs IS 'Maintenance of a bus (US-42), followed for the fleet; the money goes out through the expenses. Cancelled with a reason, never deleted. Class D1_OPERATIONAL.';
