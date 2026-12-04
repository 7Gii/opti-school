-- Sign-in by e-mail only (decision of 04/12/2026): every account of the school has an e-mail,
-- its only identifier; the phone number stays a contact detail. An account without an e-mail
-- stops this migration: give it its e-mail first (rules.md section 15), never weaken the
-- constraint.

ALTER TABLE users ALTER COLUMN email SET NOT NULL;

COMMENT ON COLUMN users.email IS 'E-mail of the account, its only identifier at sign-in; required.';
COMMENT ON COLUMN users.phone_e164 IS 'Phone of the account, a contact detail only; never an identifier at sign-in.';

-- The directory entries of the phone numbers open nothing any more: switched off, never deleted.
UPDATE public.login_directory d
   SET is_active = FALSE, updated_at = now(), updated_by = '00000000-0000-0000-0000-000000000000'
  FROM users u
 WHERE d.user_id = u.user_id
   AND d.is_active
   AND u.phone_e164 IS NOT NULL
   AND d.identifier_hash = encode(sha256(convert_to('opti-login:' || u.phone_e164, 'UTF8')), 'hex');
