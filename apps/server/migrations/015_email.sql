-- An optional email, for signing in and for getting back in. Only a confirmed one is ever stored here.
ALTER TABLE users ADD COLUMN email text UNIQUE CHECK (email = lower(email));

-- The 6-digit codes we emailed: one per person and purpose, a new one replaces the old one.
CREATE TABLE email_codes (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     text NOT NULL CHECK (purpose IN ('verify', 'reset')),
  email       text NOT NULL,
  code_hash   text NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, purpose)
);
