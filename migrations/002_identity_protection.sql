-- Lets the shop ask Firebase whether a signed-in account is still valid.
-- The token is encrypted with a key made from the session cookie, which is never
-- stored, so a copy of this table cannot be used to sign in.
ALTER TABLE sessions
  ADD COLUMN refresh_token bytea,
  ADD COLUMN checked_at timestamptz,
  ADD COLUMN check_claimed_until timestamptz;
ALTER TABLE identities ADD COLUMN email_verified boolean NOT NULL DEFAULT false;
