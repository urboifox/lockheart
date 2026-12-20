-- From then on only locked content is accepted from this couple (ENCRYPTION.md). Never goes back.
ALTER TABLE couples ADD COLUMN sealed_at timestamptz;
-- Both phones' places, locked: the phones work out the distance.
ALTER TABLE users ADD COLUMN place text;
