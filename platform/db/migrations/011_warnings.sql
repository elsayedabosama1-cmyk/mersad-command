-- 011: التحذير المبكر. كل تحذير يحمل الأدلة التي أنتجته، ولا يُحتسب في دقة التنبؤ
-- إلا بعد مراجعة بشرية تُسجَّل باسم من راجعها ووقته.
CREATE TABLE IF NOT EXISTS early_warnings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id    INTEGER NOT NULL REFERENCES topics(id),
  level       TEXT NOT NULL CHECK (level IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  score       REAL NOT NULL,
  confidence  REAL NOT NULL,
  headline    TEXT NOT NULL,
  dedupe_key  TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review','confirmed','dismissed')),
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  review_note TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS early_warnings_status ON early_warnings(status, created_at);

CREATE TABLE IF NOT EXISTS warning_evidence (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  warning_id INTEGER NOT NULL REFERENCES early_warnings(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  ref        TEXT,
  detail     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS warning_evidence_warning ON warning_evidence(warning_id);
