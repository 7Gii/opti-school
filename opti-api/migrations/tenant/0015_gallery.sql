-- Gallery of the school (Lot 7, US-06): photos the management publishes, for the whole school
-- or for one class of a year. The picture is an attachment of class content; the row says where
-- it shows. A photo is withdrawn with a reason, never deleted.

CREATE TABLE gallery_photos (
  gallery_photo_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL,
  attachment_id    UUID NOT NULL,
  class_id         UUID,
  caption          VARCHAR(200),
  taken_on         DATE,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  withdraw_reason  VARCHAR(500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID NOT NULL,
  CONSTRAINT fk_gallery_photos_school_year_id FOREIGN KEY (school_year_id) REFERENCES school_years (school_year_id),
  CONSTRAINT fk_gallery_photos_attachment_id FOREIGN KEY (attachment_id) REFERENCES attachments (attachment_id),
  -- A class of the same year, or none for the whole school.
  CONSTRAINT fk_gallery_photos_class FOREIGN KEY (class_id, school_year_id) REFERENCES classes (class_id, school_year_id),
  CONSTRAINT uq_gallery_photos_attachment_id UNIQUE (attachment_id),
  CONSTRAINT ck_gallery_photos_withdrawn CHECK (is_active OR withdraw_reason IS NOT NULL)
);
CREATE INDEX ix_gallery_photos_year_class ON gallery_photos (school_year_id, class_id);
CREATE INDEX ix_gallery_photos_class_id ON gallery_photos (class_id, school_year_id);
COMMENT ON TABLE gallery_photos IS 'Photos of the gallery (US-06), for the whole school or one class of a year. The picture may show children: class D2_PERSONAL.';
