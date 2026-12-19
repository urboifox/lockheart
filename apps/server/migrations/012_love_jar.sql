-- The love jar: hearts (messages, drawings, heart taps) already poured out by opening it.
ALTER TABLE couples ADD COLUMN jar_used integer NOT NULL DEFAULT 0;
-- Couples with a long past start in the middle of a jar, not with a pile of full ones.
UPDATE couples c SET jar_used = (
  (SELECT count(*) FROM messages WHERE couple_id = c.id)
  + (SELECT count(*) FROM drawings WHERE couple_id = c.id)
  + (SELECT count(*) FROM taps WHERE couple_id = c.id)
)::int / 100 * 100;
