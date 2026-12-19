-- Status ("happy", "sleeping", ...), shown to the partner.
ALTER TABLE users ADD COLUMN status text;
ALTER TABLE users ADD COLUMN status_at timestamptz;
-- When this person last had the chat open (unread count for them, "Seen" for the partner).
ALTER TABLE users ADD COLUMN chat_read_at timestamptz;

-- Things to do together.
CREATE TABLE todos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id   uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  title       text NOT NULL,
  done_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX todos_couple_idx ON todos (couple_id, created_at DESC);

-- The board: special dates with an optional photo. x/y is the card's center in board units.
CREATE TABLE moments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id    uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  title        text NOT NULL,
  date         date NOT NULL,
  storage_key  text,
  thumb_key    text,
  width        integer,
  height       integer,
  x            double precision NOT NULL,
  y            double precision NOT NULL,
  tilt         double precision NOT NULL,
  placed_at    timestamptz NOT NULL DEFAULT now(),  -- last put down; the newest lies on top
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moments_couple_idx ON moments (couple_id, date DESC);

-- Chat. The id comes from the sender's phone, so a retry never posts twice.
CREATE TABLE messages (
  id              uuid PRIMARY KEY,
  couple_id       uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  sender_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  body            text,
  storage_key     text,
  thumb_key       text,
  width           integer,
  height          integer,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (body IS NOT NULL OR storage_key IS NOT NULL)
);
CREATE INDEX messages_couple_idx ON messages (couple_id, created_at DESC, id DESC);
