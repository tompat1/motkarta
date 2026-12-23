-- Website price suggestions waiting for an admin decision ("Pris saknas").
-- Neutral display facts: never quality evidence, hidden-gem input or a review label.
CREATE TABLE IF NOT EXISTS price_suggestions (
  place_id INTEGER PRIMARY KEY NOT NULL REFERENCES establishments(id) ON DELETE CASCADE,
  value TEXT NOT NULL,
  reason TEXT NOT NULL,
  source_url TEXT,
  amount_count INTEGER,
  batch TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','set_level','rejected')),
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS price_suggestions_status_idx ON price_suggestions(status);
