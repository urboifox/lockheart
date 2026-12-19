-- Which "thinking of you" notification channel this phone has (its sound/vibration are fixed per channel,
-- so a new sound means a new channel id). NULL = an older build that only knows the original channel.
ALTER TABLE sessions ADD COLUMN tap_channel text;
