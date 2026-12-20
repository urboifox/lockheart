-- End-to-end encryption (ENCRYPTION.md). Only public halves and boxes the server can't open.
ALTER TABLE users ADD COLUMN key_open text;                -- public half of this person's phone
ALTER TABLE couples ADD COLUMN key_version integer NOT NULL DEFAULT 0;
ALTER TABLE couples ADD COLUMN key_roster text;            -- whose phones belong, locked with the newest key
ALTER TABLE couples ADD COLUMN key_intro text;             -- who made the newest key, locked with the one before

CREATE TABLE key_boxes (
  couple_id  uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  key_to     text NOT NULL,                                -- a phone's public half, or the hash of the recovery code's
  key_from   text NOT NULL,
  box        text NOT NULL,
  PRIMARY KEY (couple_id, key_to)
);

-- Comparing the six digits: one at a time per couple.
CREATE TABLE key_handovers (
  couple_id   uuid PRIMARY KEY REFERENCES couples(id) ON DELETE CASCADE,
  asker       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  promise     text NOT NULL,
  answer      jsonb,
  shown       jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
