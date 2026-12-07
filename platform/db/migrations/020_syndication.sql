-- التوزيع المشترك: شريك له مفتاح وترخيص، وتغذية RSS، وسجل تسليم لا يتكرر.
-- لا شيء يخرج من هذا الإصدار: التسليم يتوقف عند حدّه ويقول السبب.

CREATE TABLE IF NOT EXISTS syndication_partners (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  name              TEXT NOT NULL UNIQUE,
  contact           TEXT,
  license_id        INTEGER REFERENCES content_licenses(id) ON DELETE SET NULL,
  api_key_hash      TEXT NOT NULL,
  api_key_prefix    TEXT NOT NULL,
  canonical_base    TEXT NOT NULL,
  attribution_text  TEXT,
  format            TEXT NOT NULL DEFAULT 'rss' CHECK (format IN ('rss','json')),
  rate_limit_per_hour INTEGER NOT NULL DEFAULT 60,
  active            INTEGER NOT NULL DEFAULT 1,
  expires_on        TEXT,
  created_by        TEXT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS syndication_deliveries (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  partner_id    INTEGER NOT NULL REFERENCES syndication_partners(id) ON DELETE CASCADE,
  item_id       INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  version       INTEGER NOT NULL,
  dedupe_key    TEXT NOT NULL UNIQUE,
  result        TEXT NOT NULL CHECK (result IN ('blocked','queued','delivered','failed')),
  reason        TEXT,
  canonical_url TEXT,
  delivered_at  TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS syndication_deliveries_partner ON syndication_deliveries(partner_id, created_at);
