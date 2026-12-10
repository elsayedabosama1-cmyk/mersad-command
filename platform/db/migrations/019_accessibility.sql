-- إتاحة المحتوى: تقرير لكل خبر، وترجمات وأوصاف تُراجَع قبل النشر.
-- المسودة الآلية تبقى قابلة للتعديل، لكن تعديل المعتمَد يعيدها إلى المسودة حتى لا يتغيّر المنشور بصمت.

CREATE TABLE IF NOT EXISTS accessibility_reports (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id              INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  version              INTEGER NOT NULL,
  heading_issues       INTEGER NOT NULL DEFAULT 0,
  contrast_issues      INTEGER NOT NULL DEFAULT 0,
  long_sentences       INTEGER NOT NULL DEFAULT 0,
  avg_words_per_sentence REAL,
  missing_captions     INTEGER NOT NULL DEFAULT 0,
  missing_descriptions INTEGER NOT NULL DEFAULT 0,
  keyboard_status      TEXT NOT NULL DEFAULT 'no_source',
  score                INTEGER,
  detail               TEXT,
  generated_by         TEXT,
  generated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS accessibility_reports_item ON accessibility_reports(item_id, generated_at);

CREATE TABLE IF NOT EXISTS accessibility_assets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id    INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  media_id   INTEGER REFERENCES media(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('subtitle','alt_text')),
  lang       TEXT NOT NULL DEFAULT 'ar',
  format     TEXT CHECK (format IN ('srt','vtt')),
  content    TEXT NOT NULL,
  state      TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','reviewed','approved')),
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS accessibility_assets_item ON accessibility_assets(item_id, kind);
