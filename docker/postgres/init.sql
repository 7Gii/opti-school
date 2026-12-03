-- Runs once, when the data volume is created. The API migrations do the rest.
-- gen_random_uuid() is native (PostgreSQL 13+). pg_trgm and unaccent serve the
-- accent-insensitive searches of the web app (students, staff, tutors).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
