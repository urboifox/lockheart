-- Voice messages: the sound is the message's file (storage_key). `voice_wave`: how loud it is along the way, 0 to 100.
ALTER TABLE messages ADD COLUMN voice_ms integer;
ALTER TABLE messages ADD COLUMN voice_wave smallint[];
-- When your partner listened to it.
ALTER TABLE messages ADD COLUMN played_at timestamptz;
