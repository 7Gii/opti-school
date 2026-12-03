-- Messaging of the platform (Lot 0 step 0.7, USR section 12): price of one message by country
-- and channel, and the guard that makes a refund of the same message impossible twice.

CREATE TABLE message_rates (
  message_rate_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code     CHAR(2) NOT NULL,
  channel          VARCHAR(10) NOT NULL,
  unit_price       NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT uq_message_rates_country_channel UNIQUE (country_code, channel),
  CONSTRAINT ck_message_rates_country_code CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT ck_message_rates_channel CHECK (channel IN ('SMS', 'WHATSAPP')),
  CONSTRAINT ck_message_rates_unit_price CHECK (unit_price > 0),
  CONSTRAINT ck_message_rates_currency_code CHECK (currency_code ~ '^[A-Z]{3}$')
);
COMMENT ON TABLE message_rates IS 'Price charged to a school for one SMS segment or one WhatsApp message, by country. Set from Atlas; no rate, no send. Class D1_OPERATIONAL.';

-- A SEND and its REFUND carry the id of the message of the school in reference: one debit and
-- at most one refund per message, whatever the retries of the worker or of the webhook.
CREATE UNIQUE INDEX uq_message_credit_ledger_send ON message_credit_ledger (school_id, reference)
  WHERE entry_type = 'SEND';
CREATE UNIQUE INDEX uq_message_credit_ledger_refund ON message_credit_ledger (school_id, reference)
  WHERE entry_type = 'REFUND';
-- A payment reference credits a school once: a second click in Atlas cannot double the purchase.
CREATE UNIQUE INDEX uq_message_credit_ledger_purchase ON message_credit_ledger (school_id, reference)
  WHERE entry_type = 'PURCHASE';
