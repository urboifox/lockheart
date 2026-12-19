-- Question days a couple kept as a favorite.
CREATE TABLE saved_answers (
  couple_id  uuid NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
  day        date NOT NULL,
  PRIMARY KEY (couple_id, day)
);
