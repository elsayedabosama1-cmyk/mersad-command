-- 013: التحقيق في الوسائط. الملف الأصلي لا يُعدَّل ولا يُنقل، والنتائج تُخزَّن منفصلة عنه.
-- كل نتيجة تحمل طريقتها وحدودها، ولا تُصنَّف «مفبركة» بثقة: التصنيف القاطع ليس من عملنا.
CREATE TABLE IF NOT EXISTS media_forensic_jobs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id      INTEGER REFERENCES content_items(id) ON DELETE SET NULL,
  source_path  TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('image','video','other')),
  sha256       TEXT NOT NULL,
  byte_size    INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','done','failed')),
  failure      TEXT,
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS forensic_jobs_item ON media_forensic_jobs(item_id);
CREATE INDEX IF NOT EXISTS forensic_jobs_hash ON media_forensic_jobs(sha256);

CREATE TABLE IF NOT EXISTS media_analysis_results (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id      INTEGER NOT NULL REFERENCES media_forensic_jobs(id) ON DELETE CASCADE,
  method      TEXT NOT NULL,
  result      TEXT NOT NULL,
  confidence  REAL,
  limitations TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS forensic_results_job ON media_analysis_results(job_id);
