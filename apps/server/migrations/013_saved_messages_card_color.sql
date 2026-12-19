-- Messages someone kept. Only they see them in their list.
CREATE TABLE saved_messages (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id  uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  saved_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id)
);
CREATE INDEX saved_messages_message_idx ON saved_messages (message_id);
-- Background of a board card without a photo. Null: picked by the app.
ALTER TABLE moments ADD COLUMN color text;
