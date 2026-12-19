-- The newest message from the partner that has reached this user's phone.
ALTER TABLE users ADD COLUMN chat_delivered_at timestamptz;
