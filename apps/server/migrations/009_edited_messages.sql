-- Set when the sender changed the text after sending it.
ALTER TABLE messages ADD COLUMN edited_at timestamptz;
