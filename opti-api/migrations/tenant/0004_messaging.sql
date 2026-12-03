-- Messaging of the school (Lot 0 step 0.7, USR section 12): message bodies edited by the school,
-- log of every message, outbox read by the sending task, and the low-credit alert threshold.

CREATE TABLE message_templates (
  message_template_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_code    VARCHAR(40) NOT NULL,
  body             TEXT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT uq_message_templates_template_code UNIQUE (template_code),
  CONSTRAINT ck_message_templates_template_code CHECK (template_code ~ '^[A-Z][A-Z_]{1,39}$'),
  CONSTRAINT ck_message_templates_body CHECK (char_length(body) BETWEEN 1 AND 1000)
);
COMMENT ON TABLE message_templates IS 'Body of a message kind as the school rewrote it; without a row the default body of the kind applies. Class D1_OPERATIONAL.';

CREATE TABLE message_logs (
  message_log_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel          VARCHAR(10) NOT NULL,
  recipient_phone  VARCHAR(16) NOT NULL,
  template_code    VARCHAR(40) NOT NULL,
  body             TEXT NOT NULL,
  unit_count       SMALLINT NOT NULL,
  cost             NUMERIC(14,2) NOT NULL,
  currency_code    CHAR(3) NOT NULL,
  status           VARCHAR(10) NOT NULL DEFAULT 'QUEUED',
  provider_message_id VARCHAR(100),
  failure_code     VARCHAR(40),
  sent_at          TIMESTAMPTZ,
  delivered_at     TIMESTAMPTZ,
  failed_at        TIMESTAMPTZ,
  is_refunded      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_message_logs_channel CHECK (channel IN ('SMS', 'WHATSAPP')),
  CONSTRAINT ck_message_logs_recipient_phone CHECK (recipient_phone ~ '^\+[1-9][0-9]{6,14}$'),
  CONSTRAINT ck_message_logs_status CHECK (status IN ('QUEUED', 'SENT', 'DELIVERED', 'FAILED')),
  CONSTRAINT ck_message_logs_unit_count CHECK (unit_count > 0),
  CONSTRAINT ck_message_logs_cost CHECK (cost > 0),
  CONSTRAINT ck_message_logs_currency_code CHECK (currency_code ~ '^[A-Z]{3}$')
);
CREATE INDEX ix_message_logs_created_at ON message_logs (created_at DESC);
CREATE INDEX ix_message_logs_status ON message_logs (status);
COMMENT ON TABLE message_logs IS 'Every SMS and WhatsApp message of the school: recipient, channel, delivery status, cost. Class D2_PERSONAL.';

CREATE TABLE outbox_events (
  outbox_event_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type       VARCHAR(60) NOT NULL,
  payload          JSONB NOT NULL,
  status           VARCHAR(10) NOT NULL DEFAULT 'PENDING',
  attempt_count    SMALLINT NOT NULL DEFAULT 0,
  next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error_code  VARCHAR(40),
  processed_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT ck_outbox_events_event_type CHECK (event_type ~ '^[A-Z][A-Za-z]+\.[A-Z][A-Za-z]+$'),
  CONSTRAINT ck_outbox_events_status CHECK (status IN ('PENDING', 'DONE', 'FAILED')),
  CONSTRAINT ck_outbox_events_attempt_count CHECK (attempt_count >= 0)
);
CREATE INDEX ix_outbox_events_pending ON outbox_events (next_attempt_at) WHERE status = 'PENDING';
COMMENT ON TABLE outbox_events IS 'Deferred work written in the transaction of its mutation and done by a task (rules.md section 6). The payload holds ids only. Class D1_OPERATIONAL.';

ALTER TABLE school_profile
  ADD COLUMN message_credit_alert_threshold NUMERIC(14,2),
  ADD COLUMN message_credit_alerted_at TIMESTAMPTZ,
  ADD CONSTRAINT ck_school_profile_message_credit_alert_threshold
    CHECK (message_credit_alert_threshold IS NULL OR message_credit_alert_threshold > 0);
COMMENT ON COLUMN school_profile.message_credit_alert_threshold IS 'Balance under which the directors are warned by e-mail; NULL for no alert.';
COMMENT ON COLUMN school_profile.message_credit_alerted_at IS 'Set when the alert left, cleared when a purchase brings the balance back above the threshold.';
