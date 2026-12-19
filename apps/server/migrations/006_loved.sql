-- "Love" a drawing your partner sent. loved = the heart is on now; loved_at = the first time it was
-- turned on (the partner is only notified that once, however often the heart is tapped).
ALTER TABLE drawings ADD COLUMN loved boolean NOT NULL DEFAULT false;
ALTER TABLE drawings ADD COLUMN loved_at timestamptz;
