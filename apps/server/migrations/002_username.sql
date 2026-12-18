-- Sign in with a username instead of an email. Email and password reset are removed for now.
ALTER TABLE users RENAME COLUMN email TO username;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_check;
ALTER TABLE users RENAME CONSTRAINT users_email_key TO users_username_key;
-- NOT VALID: only checked for new and changed rows, so old test accounts don't block the migration.
ALTER TABLE users ADD CONSTRAINT users_username_format
  CHECK (username ~ '^[a-z0-9_.]{3,30}$') NOT VALID;
DROP TABLE password_resets;
