-- إدخال يدوي لرابط: فيديو أو منشور يُطلب فحصه، مع أصله ولحظة جلبه.
-- الرابط الأصلي يبقى محفوظاً دائماً، وما تعذّر جلبه يُسجَّل بسببه لا يُهمَل.

CREATE TABLE IF NOT EXISTS manual_intake (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id        INTEGER REFERENCES content_items(id) ON DELETE SET NULL,
  url            TEXT NOT NULL,
  platform       TEXT NOT NULL DEFAULT 'other',
  origin         TEXT NOT NULL DEFAULT 'manual_link' CHECK (origin IN ('manual_link')),
  state          TEXT NOT NULL CHECK (state IN ('fetched','metadata_only','blocked','failed')),
  blocker        TEXT,
  title          TEXT,
  caption        TEXT,
  publisher      TEXT,
  published_at   TEXT,
  thumbnail_url  TEXT,
  media_path     TEXT,
  media_bytes    INTEGER,
  duration_seconds REAL,
  width          INTEGER,
  height         INTEGER,
  codec          TEXT,
  fetched_at     TEXT NOT NULL DEFAULT (datetime('now')),
  fetched_by     TEXT,
  detail         TEXT
);

CREATE INDEX IF NOT EXISTS manual_intake_state ON manual_intake(state, fetched_at);
CREATE INDEX IF NOT EXISTS manual_intake_url ON manual_intake(url);
