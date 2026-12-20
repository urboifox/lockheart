-- What was there before it was encrypted, exactly as it was. Nothing in here or its files goes away by itself:
-- only together with the item, or at the very end with a separate OK (ENCRYPTION.md).
CREATE TABLE originals (
  couple_id   uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  kind        text NOT NULL,                  -- message, drawing, moment, todo, answer, countdown
  item        text NOT NULL,                  -- its id; for an answer the day and who wrote it
  was         jsonb NOT NULL,
  moved_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  moved_at    timestamptz NOT NULL DEFAULT now(),
  checked_by  uuid REFERENCES users(id) ON DELETE SET NULL,  -- the other phone compared the two
  PRIMARY KEY (couple_id, kind, item)
);
