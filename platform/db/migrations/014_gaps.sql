-- 014: فجوات التغطية. المقارنة بين ما تغطيه المصادر المرصودة وبين ما نشرناه نحن فعلاً.
-- «نشرنا» تعني معتمداً أو منشوراً، لا مسودة مستوردة. الفجوة فرصة تحريرية لا اتهام لأحد.
CREATE TABLE IF NOT EXISTS coverage_gaps (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id        INTEGER NOT NULL REFERENCES topics(id),
  window_hours    INTEGER NOT NULL,
  external_items  INTEGER NOT NULL,
  external_sources INTEGER NOT NULL,
  our_items       INTEGER NOT NULL DEFAULT 0,
  score           REAL NOT NULL,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','converted','dismissed')),
  dedupe_key      TEXT NOT NULL UNIQUE,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  converted_at    TEXT
);
CREATE INDEX IF NOT EXISTS coverage_gaps_status ON coverage_gaps(status, score DESC);
