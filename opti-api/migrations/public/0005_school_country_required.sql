-- No default country (decision of 04/12/2026): each school names its own, and its time zone,
-- its currency and the calling code of its phone numbers follow from it (common/countries.ts).
-- Only the defaults go: the rows in place keep their values, and the previous version of the
-- API already wrote the three columns on each insert.

ALTER TABLE schools ALTER COLUMN country_code DROP DEFAULT;
ALTER TABLE schools ALTER COLUMN timezone DROP DEFAULT;
ALTER TABLE schools ALTER COLUMN currency_code DROP DEFAULT;

COMMENT ON COLUMN schools.country_code IS 'ISO 3166-1 alpha-2 country of the school, given at its creation; no default.';
