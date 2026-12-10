-- 006: قياسات الجمهور اليومية كما وردت من المنصة، بلا حساب ولا تفسير.
CREATE TABLE IF NOT EXISTS audience_metrics (
  id          INTEGER PRIMARY KEY,
  page_key    TEXT NOT NULL,
  metric      TEXT NOT NULL,
  day         TEXT NOT NULL,
  value       REAL NOT NULL,
  captured_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (page_key, metric, day)
);
CREATE INDEX IF NOT EXISTS metrics_page_metric ON audience_metrics(page_key, metric, day);
