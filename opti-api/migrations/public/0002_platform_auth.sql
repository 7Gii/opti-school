-- Atlas sign-in (Lot 0 step 0.3): last successful sign-in of an operator, shown in Atlas.
ALTER TABLE platform_users ADD COLUMN last_login_at TIMESTAMPTZ;
COMMENT ON COLUMN platform_users.last_login_at IS 'Last successful sign-in (UTC).';
