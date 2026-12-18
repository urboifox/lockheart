-- "Send again": an old drawing can be sent to the partner's lock screen again without a new history entry.
-- sent_at / last_sent_by say when and by whom it was last sent; /drawings/latest orders by them.
ALTER TABLE drawings ADD COLUMN sent_at timestamptz;
ALTER TABLE drawings ADD COLUMN last_sent_by uuid REFERENCES users(id) ON DELETE SET NULL;
UPDATE drawings SET sent_at = created_at, last_sent_by = sender_user_id;
ALTER TABLE drawings ALTER COLUMN sent_at SET NOT NULL, ALTER COLUMN sent_at SET DEFAULT now();
CREATE INDEX drawings_couple_sent_idx ON drawings (couple_id, sent_at DESC) WHERE deleted_at IS NULL;
