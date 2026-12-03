-- Files of the school (Lot 0 step 0.5, USR section 9). The object lives in the bucket; this
-- table is the only place where its key can be resolved, so a school never reaches another's.

CREATE TABLE attachments (
  attachment_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  data_class       VARCHAR(20) NOT NULL,
  entity           VARCHAR(60) NOT NULL,
  entity_id        UUID NOT NULL,
  object_key       TEXT NOT NULL,
  original_name    VARCHAR(255) NOT NULL,
  content_type     VARCHAR(100) NOT NULL,
  extension        VARCHAR(10) NOT NULL,
  size_bytes       BIGINT NOT NULL,
  sha256           CHAR(64) NOT NULL,
  scan_status      VARCHAR(10) NOT NULL DEFAULT 'SCANNING',
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT uq_attachments_object_key UNIQUE (object_key),
  CONSTRAINT ck_attachments_data_class CHECK (
    data_class IN ('students', 'staff', 'finance', 'content', 'branding', 'exports')),
  CONSTRAINT ck_attachments_entity CHECK (entity ~ '^[a-z][a-z_]{1,59}$'),
  CONSTRAINT ck_attachments_scan_status CHECK (
    scan_status IN ('SCANNING', 'CLEAN', 'REJECTED', 'SKIPPED')),
  CONSTRAINT ck_attachments_size CHECK (size_bytes > 0)
);
CREATE INDEX ix_attachments_entity ON attachments (entity, entity_id) WHERE is_active;
COMMENT ON TABLE attachments IS 'Metadata of the files of the school; the bytes live in the bucket. Class D2_PERSONAL.';

ALTER TABLE school_profile
  ADD CONSTRAINT fk_school_profile_logo_attachment_id
  FOREIGN KEY (logo_attachment_id) REFERENCES attachments (attachment_id);
CREATE INDEX ix_school_profile_logo_attachment_id ON school_profile (logo_attachment_id);
