-- Lot 4 step 4.1 (US-27): the central administration decides, school by school, whether a
-- pending expense may be corrected after its entry.

ALTER TABLE schools ADD COLUMN expense_edit_enabled BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN schools.expense_edit_enabled IS 'When true, a pending expense of the school may be edited by who records expenses (US-27). Switched from Atlas only.';
