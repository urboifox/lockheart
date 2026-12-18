-- Lockheart initial schema.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE couples (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_code        text UNIQUE,              -- set while waiting for the partner, cleared once paired
  countdown_date   date,
  countdown_label  text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash        text NOT NULL,
  display_name         text,
  couple_id            uuid REFERENCES couples(id) ON DELETE SET NULL,
  last_lat             double precision,
  last_lng             double precision,
  location_updated_at  timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_couple_id_idx ON users(couple_id);

CREATE TABLE sessions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash       text NOT NULL UNIQUE,
  expo_push_token  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_used_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON sessions(user_id);

CREATE TABLE password_resets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,  -- wrong guesses; max 5
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_resets_user_id_idx ON password_resets(user_id);

CREATE TABLE drawings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id       uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  sender_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  storage_key     text NOT NULL,
  thumb_key       text NOT NULL,
  width           integer NOT NULL,
  height          integer NOT NULL,
  has_photo       boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
CREATE INDEX drawings_couple_created_idx ON drawings(couple_id, created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE taps (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id       uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  sender_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  pattern         text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX taps_couple_created_idx ON taps(couple_id, created_at DESC);
