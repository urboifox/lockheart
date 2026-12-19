-- Open-when drawings: hidden from the partner until open_at. announced_at: when they were told it opened.
ALTER TABLE drawings ADD COLUMN open_at timestamptz;
ALTER TABLE drawings ADD COLUMN announced_at timestamptz;
CREATE INDEX drawings_waiting_idx ON drawings (open_at) WHERE open_at IS NOT NULL AND announced_at IS NULL AND deleted_at IS NULL;

-- Chat: answer a message, react to a message (one reaction each).
ALTER TABLE messages ADD COLUMN reply_to uuid REFERENCES messages(id) ON DELETE SET NULL;
CREATE INDEX messages_reply_idx ON messages (reply_to) WHERE reply_to IS NOT NULL;
CREATE TABLE message_reactions (
  message_id  uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction    text NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

-- Question of the day. The question is kept with the answer, so editing the list never rewrites the past.
CREATE TABLE answers (
  couple_id   uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day         date NOT NULL,
  question    text NOT NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (couple_id, day, user_id)
);
