-- School codes in lower case (decision of 05/12/2026): the code now reads as the schema
-- (tenant_<code>) and the storage folder of the school already did. The codes in place are
-- lowered once, each with its audit entry; the constraint then admits lower case only. The
-- schema of a school keeps its name, since it was already in lower case.

ALTER TABLE schools DROP CONSTRAINT ck_schools_code;

WITH lowered AS (
  UPDATE schools
     SET code = lower(code), updated_at = now(), updated_by = '00000000-0000-0000-0000-000000000000'
   WHERE code <> lower(code)
  RETURNING school_id, code
)
INSERT INTO platform_audit_logs (action, outcome, entity, entity_id, school_id, actor_id,
                                 actor_kind, data_class, description, after_state,
                                 created_by, updated_by)
SELECT 'UPDATE', 'SUCCESS', 'schools', school_id::text, school_id,
       '00000000-0000-0000-0000-000000000000', 'SYSTEM', 'D1_OPERATIONAL',
       'School code lowered (decision of 05/12/2026)', jsonb_build_object('code', code),
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
  FROM lowered;

ALTER TABLE schools ADD CONSTRAINT ck_schools_code CHECK (code ~ '^[a-z][a-z0-9_]{2,19}$');
COMMENT ON COLUMN schools.code IS 'Code of the school, lower case, never changed after opening; schema tenant_<code>.';
