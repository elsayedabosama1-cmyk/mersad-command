-- محرك التوزيع: يجهّز النسخة الخاصة بكل وجهة ويفحصها، ولا ينشر.
-- «الوجهة المُهيَّأة ليست وجهة موصولة»: الاتصال حقل مستقل لا يُشتق من الإعداد.

CREATE TABLE IF NOT EXISTS distribution_destinations (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  destination_id    INTEGER NOT NULL UNIQUE REFERENCES destinations(id) ON DELETE CASCADE,
  connection_state  TEXT NOT NULL DEFAULT 'not_connected'
                    CHECK (connection_state IN ('not_connected','connected','expired')),
  connection_note   TEXT,
  max_chars         INTEGER,
  link_mode         TEXT NOT NULL DEFAULT 'full' CHECK (link_mode IN ('full','none','source_only')),
  hashtags          TEXT,
  media_kind        TEXT,
  rate_limit_per_hour INTEGER,
  updated_by        TEXT,
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS distribution_jobs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id         INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  destination_id  INTEGER NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
  version         INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  scheduled_for   TEXT,
  status          TEXT NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued','ready','blocked','sent','failed','canceled','skipped_duplicate')),
  block_reason    TEXT,
  attempts        INTEGER NOT NULL DEFAULT 0,
  payload         TEXT,
  external_id     TEXT,
  external_url    TEXT,
  created_by      TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS distribution_jobs_status ON distribution_jobs(status, scheduled_for);
CREATE INDEX IF NOT EXISTS distribution_jobs_item ON distribution_jobs(item_id, destination_id);

CREATE TABLE IF NOT EXISTS distribution_attempts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id       INTEGER NOT NULL REFERENCES distribution_jobs(id) ON DELETE CASCADE,
  attempted_at TEXT NOT NULL DEFAULT (datetime('now')),
  result       TEXT NOT NULL CHECK (result IN ('sent','blocked','failed','skipped')),
  reason       TEXT,
  detail       TEXT
);

CREATE INDEX IF NOT EXISTS distribution_attempts_job ON distribution_attempts(job_id);
