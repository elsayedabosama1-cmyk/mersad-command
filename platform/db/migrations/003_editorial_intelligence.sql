-- 003: الذكاء التحريري — رادار القصص، ذكاء المصادر، مدقق الادعاءات، عقل التحرير.
-- كل الحقول الرقمية قابلة للاحتساب من بيانات حقيقية فقط؛ NULL يعني «لا توجد بيانات كافية» ولا يُستبدل بتقدير.

CREATE TABLE IF NOT EXISTS topics (
  id            INTEGER PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  title         TEXT NOT NULL,
  keywords      TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','dormant','archived')),
  trend         TEXT NOT NULL DEFAULT 'insufficient_data'
                CHECK (trend IN ('rising','falling','flat','insufficient_data')),
  score         REAL,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at  TEXT,
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS topic_items (
  topic_id  INTEGER NOT NULL REFERENCES topics(id),
  item_id   INTEGER NOT NULL REFERENCES content_items(id),
  added_by  INTEGER REFERENCES users(id),
  added_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (topic_id, item_id)
);

CREATE TABLE IF NOT EXISTS topic_snapshots (
  id           INTEGER PRIMARY KEY,
  topic_id     INTEGER NOT NULL REFERENCES topics(id),
  taken_at     TEXT NOT NULL DEFAULT (datetime('now')),
  window_hours INTEGER NOT NULL DEFAULT 24,
  item_count   INTEGER NOT NULL,
  source_count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS source_profiles (
  source_id         INTEGER PRIMARY KEY REFERENCES sources(id),
  reliability       REAL,
  corrections       INTEGER NOT NULL DEFAULT 0,
  published_count   INTEGER NOT NULL DEFAULT 0,
  last_published_at TEXT,
  notes             TEXT,
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS source_events (
  id          INTEGER PRIMARY KEY,
  source_id   INTEGER NOT NULL REFERENCES sources(id),
  kind        TEXT NOT NULL CHECK (kind IN ('publish','correction','error','retraction')),
  at          TEXT NOT NULL DEFAULT (datetime('now')),
  detail      TEXT,
  url         TEXT,
  recorded_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS source_relations (
  id           INTEGER PRIMARY KEY,
  source_a     INTEGER NOT NULL REFERENCES sources(id),
  source_b     INTEGER NOT NULL REFERENCES sources(id),
  kind         TEXT NOT NULL CHECK (kind IN ('syndicates','cites','sister','competes')),
  weight       REAL NOT NULL DEFAULT 1,
  evidence_url TEXT,
  UNIQUE (source_a, source_b, kind)
);

CREATE TABLE IF NOT EXISTS claims (
  id           INTEGER PRIMARY KEY,
  item_id      INTEGER REFERENCES content_items(id),
  text         TEXT NOT NULL,
  subject      TEXT,
  predicate    TEXT,
  object       TEXT,
  status       TEXT NOT NULL DEFAULT 'unverified'
               CHECK (status IN ('unverified','supported','disputed','refuted','verified')),
  origin       TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','rule','ai')),
  confidence   REAL,
  extracted_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by  INTEGER REFERENCES users(id),
  reviewed_at  TEXT
);

CREATE TABLE IF NOT EXISTS claim_evidence (
  id         INTEGER PRIMARY KEY,
  claim_id   INTEGER NOT NULL REFERENCES claims(id),
  source_url TEXT NOT NULL,
  excerpt    TEXT,
  stance     TEXT NOT NULL CHECK (stance IN ('supports','refutes','neutral')),
  origin     TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','rule','ai')),
  added_by   INTEGER REFERENCES users(id),
  added_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS claim_reviews (
  id       INTEGER PRIMARY KEY,
  claim_id INTEGER NOT NULL REFERENCES claims(id),
  reviewer INTEGER REFERENCES users(id),
  decision TEXT NOT NULL CHECK (decision IN ('verify','dispute','refute','reopen')),
  note     TEXT,
  at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS brand_styles (
  id              INTEGER PRIMARY KEY,
  brand           TEXT NOT NULL UNIQUE,
  tone            TEXT,
  audience        TEXT,
  approved_terms  TEXT NOT NULL DEFAULT '[]',
  banned_terms    TEXT NOT NULL DEFAULT '[]',
  style_rules     TEXT NOT NULL DEFAULT '[]',
  visual_identity TEXT,
  updated_by      INTEGER REFERENCES users(id),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS editorial_prefs (
  id         INTEGER PRIMARY KEY,
  brand      TEXT NOT NULL,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (brand, key)
);

CREATE TABLE IF NOT EXISTS coverage_log (
  id         INTEGER PRIMARY KEY,
  brand      TEXT,
  topic_id   INTEGER REFERENCES topics(id),
  item_id    INTEGER REFERENCES content_items(id),
  covered_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS topics_trend ON topics(trend);
CREATE INDEX IF NOT EXISTS topic_items_item ON topic_items(item_id);
CREATE INDEX IF NOT EXISTS snapshots_topic ON topic_snapshots(topic_id, taken_at);
CREATE INDEX IF NOT EXISTS claims_item ON claims(item_id);
CREATE INDEX IF NOT EXISTS claims_status ON claims(status);
CREATE INDEX IF NOT EXISTS evidence_claim ON claim_evidence(claim_id);
CREATE INDEX IF NOT EXISTS source_events_source ON source_events(source_id, at);
