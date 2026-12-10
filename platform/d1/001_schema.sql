-- 001_init.sql — أساس قاعدة بيانات MIRSAD PLATFORM
-- SQLite (node:sqlite محليًا، وD1 على Cloudflare لاحقًا بنفس الصيغة).
-- القواعد الحاكمة مفروضة هنا على مستوى قاعدة البيانات، لا على مستوى الواجهة فقط:
--   1) وجهة تتطلب موافقة لا يُسجَّل لها نشر قبل موافقة على نفس إصدار المحتوى.
--   2) إصدارات المحتوى لا تُعدَّل ولا تُحذف (تعديل جوهري = إصدار جديد = موافقة جديدة).
--   3) سجل التدقيق يُضاف إليه فقط.
--   4) المحتوى المجمّد لا يُنشر.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('owner','editor','reviewer','viewer')),
  password_hash TEXT,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

-- روابط دخول مباشرة للمالك: الرمز يُخزَّن مُجزَّأً فقط، ولا ينتهي بوقت.
-- الإبطال صريح من المالك (revoked_at)، والرمز الخام لا يُحفظ في أي مكان.
CREATE TABLE IF NOT EXISTS login_links (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash   TEXT NOT NULL UNIQUE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at   TEXT,
  use_count    INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT
);

CREATE TABLE IF NOT EXISTS destinations (
  id               INTEGER PRIMARY KEY,
  key              TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  kind             TEXT NOT NULL CHECK (kind IN ('facebook_page','facebook_group','youtube','website','android')),
  url              TEXT,
  publish_mode     TEXT NOT NULL DEFAULT 'manual'
                   CHECK (publish_mode IN ('auto','manual','conditional','draft_only','contextual')),
  approval_required INTEGER NOT NULL DEFAULT 1 CHECK (approval_required IN (0,1)),
  content_review   INTEGER NOT NULL DEFAULT 1 CHECK (content_review IN (0,1)),
  notifications    INTEGER NOT NULL DEFAULT 1 CHECK (notifications IN (0,1)),
  scheduling       INTEGER NOT NULL DEFAULT 1 CHECK (scheduling IN (0,1)),
  daily_cap        INTEGER,
  active           INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sources (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  url         TEXT NOT NULL UNIQUE,
  kind        TEXT NOT NULL CHECK (kind IN ('rss','facebook','youtube','manual')),
  trust_score INTEGER CHECK (trust_score BETWEEN 0 AND 100),
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stories (
  id         INTEGER PRIMARY KEY,
  title      TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS content_items (
  id             INTEGER PRIMARY KEY,
  story_id       INTEGER REFERENCES stories(id),
  destination_id INTEGER REFERENCES destinations(id),
  kind           TEXT NOT NULL CHECK (kind IN
                 ('news','post','report','manchette','caption','reel','scenario','video','infographic','prompt')),
  title          TEXT NOT NULL,
  body           TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'draft'
                 CHECK (status IN ('draft','pending_approval','approved','rejected','scheduled','published','frozen')),
  current_version INTEGER NOT NULL DEFAULT 1,
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

-- النص المعتمد هو ما في الإصدار، لا ما في content_items.
CREATE TABLE IF NOT EXISTS content_versions (
  id         INTEGER PRIMARY KEY,
  item_id    INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  hash       TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (item_id, version)
);

CREATE TABLE IF NOT EXISTS approvals (
  id         INTEGER PRIMARY KEY,
  item_id    INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  decision   TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
  reason     TEXT,
  decided_by INTEGER NOT NULL REFERENCES users(id),
  decided_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (decision <> 'rejected' OR (reason IS NOT NULL AND length(trim(reason)) > 0))
);

CREATE TABLE IF NOT EXISTS posts (
  id             INTEGER PRIMARY KEY,
  item_id        INTEGER NOT NULL REFERENCES content_items(id),
  destination_id INTEGER NOT NULL REFERENCES destinations(id),
  version        INTEGER NOT NULL,
  external_id    TEXT,
  url            TEXT,
  published_at   TEXT NOT NULL DEFAULT (datetime('now')),
  published_by   INTEGER REFERENCES users(id),
  status         TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','failed'))
);

CREATE TABLE IF NOT EXISTS publish_queue (
  id             INTEGER PRIMARY KEY,
  item_id        INTEGER NOT NULL REFERENCES content_items(id),
  destination_id INTEGER NOT NULL REFERENCES destinations(id),
  run_at         TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','blocked','sent','failed')),
  reason         TEXT
);

CREATE TABLE IF NOT EXISTS alerts (
  id         INTEGER PRIMARY KEY,
  severity   TEXT NOT NULL CHECK (severity IN ('urgent','important','normal','low')),
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  source_ref TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at    TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id        INTEGER PRIMARY KEY,
  at        TEXT NOT NULL DEFAULT (datetime('now')),
  actor     TEXT NOT NULL,
  action    TEXT NOT NULL,
  entity    TEXT NOT NULL,
  entity_id TEXT,
  detail    TEXT
);

CREATE TABLE IF NOT EXISTS media (
  id         INTEGER PRIMARY KEY,
  kind       TEXT NOT NULL,
  path       TEXT NOT NULL,
  sha256     TEXT NOT NULL UNIQUE,
  meta       TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============ القواعد المفروضة ============

CREATE TRIGGER IF NOT EXISTS content_versions_no_update
BEFORE UPDATE ON content_versions
BEGIN SELECT RAISE(ABORT, 'content_versions are immutable'); END;

CREATE TRIGGER IF NOT EXISTS content_versions_no_delete
BEFORE DELETE ON content_versions
BEGIN SELECT RAISE(ABORT, 'content_versions are immutable'); END;

CREATE TRIGGER IF NOT EXISTS audit_no_update
BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE TRIGGER IF NOT EXISTS audit_no_delete
BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

-- النشر على وجهة تتطلب موافقة: لازم موافقة على نفس الإصدار.
CREATE TRIGGER IF NOT EXISTS posts_require_approval
BEFORE INSERT ON posts
WHEN (SELECT approval_required FROM destinations WHERE id = NEW.destination_id) = 1
 AND NOT EXISTS (
   SELECT 1 FROM approvals a
   WHERE a.item_id = NEW.item_id AND a.version = NEW.version AND a.decision = 'approved'
 )
BEGIN SELECT RAISE(ABORT, 'destination requires approval for this version'); END;

-- المحتوى المجمّد لا يُنشر.
CREATE TRIGGER IF NOT EXISTS posts_not_frozen
BEFORE INSERT ON posts
WHEN (SELECT status FROM content_items WHERE id = NEW.item_id) = 'frozen'
BEGIN SELECT RAISE(ABORT, 'content item is frozen'); END;

-- لا يُعلَّم عنصر في الطابور كمرسل قبل موافقة على الإصدار الحالي.
CREATE TRIGGER IF NOT EXISTS queue_sent_requires_approval
BEFORE UPDATE ON publish_queue
WHEN NEW.status = 'sent'
 AND (SELECT approval_required FROM destinations WHERE id = NEW.destination_id) = 1
 AND NOT EXISTS (
   SELECT 1 FROM approvals a
   JOIN content_items i ON i.id = a.item_id
   WHERE a.item_id = NEW.item_id
     AND a.version = i.current_version
     AND a.decision = 'approved'
 )
BEGIN SELECT RAISE(ABORT, 'cannot mark sent without approval on the current version'); END;
-- 002_content_sources.sql — مصدر كل خبر ورابطه ووقت رصده ودرجة التحقق.
-- مطلوب في التوجيه: كل خبر لازم يحمل مصدره ورابطه ووقت الرصد ودرجة التحقق.

ALTER TABLE content_items ADD COLUMN source_url TEXT;
ALTER TABLE content_items ADD COLUMN source_name TEXT;
ALTER TABLE content_items ADD COLUMN observed_at TEXT;
ALTER TABLE content_items ADD COLUMN verification TEXT NOT NULL DEFAULT 'checking'
  CHECK (verification IN ('confirmed','checking','unconfirmed'));
ALTER TABLE content_items ADD COLUMN story_ref TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS items_source_url ON content_items(source_url) WHERE source_url IS NOT NULL;
CREATE INDEX IF NOT EXISTS items_status ON content_items(status);
CREATE INDEX IF NOT EXISTS items_observed ON content_items(observed_at);

-- ============ وحدات المنصة (الرصد، الادعاءات، الحقوق، المهام) ============
CREATE TABLE IF NOT EXISTS intake (
  id               INTEGER PRIMARY KEY,
  item_id          INTEGER,
  url              TEXT NOT NULL,
  platform         TEXT NOT NULL,
  state            TEXT NOT NULL,
  title            TEXT,
  caption          TEXT,
  publisher        TEXT,
  published_at     TEXT,
  thumbnail_url    TEXT,
  media_path       TEXT,
  media_bytes      INTEGER,
  duration_seconds REAL,
  fetched_at       TEXT,
  detail           TEXT
);

CREATE TABLE IF NOT EXISTS claims (
  id           INTEGER PRIMARY KEY,
  item_id      INTEGER,
  text         TEXT NOT NULL,
  subject      TEXT,
  predicate    TEXT,
  object       TEXT,
  status       TEXT NOT NULL DEFAULT 'unverified',
  origin       TEXT NOT NULL DEFAULT 'manual',
  confidence   REAL,
  extracted_at TEXT,
  reviewed_by  INTEGER,
  reviewed_at  TEXT
);

CREATE TABLE IF NOT EXISTS claim_evidence (
  id         INTEGER PRIMARY KEY,
  claim_id   INTEGER NOT NULL,
  source_url TEXT NOT NULL,
  excerpt    TEXT,
  stance     TEXT NOT NULL,
  origin     TEXT NOT NULL DEFAULT 'manual',
  added_at   TEXT
);

CREATE TABLE IF NOT EXISTS claim_reviews (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  claim_id INTEGER NOT NULL,
  reviewer INTEGER,
  decision TEXT NOT NULL,
  note     TEXT,
  at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rights (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ref          TEXT NOT NULL,
  media_sha256 TEXT UNIQUE,
  item_id      INTEGER,
  holder       TEXT,
  basis        TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',
  evidence_url TEXT,
  note         TEXT,
  updated_at   TEXT,
  updated_by   INTEGER
);

CREATE TABLE IF NOT EXISTS tasks (
  id         INTEGER PRIMARY KEY,
  item_id    INTEGER,
  kind       TEXT,
  body       TEXT NOT NULL,
  reason     TEXT,
  assignee   INTEGER,
  due_on     TEXT,
  status     TEXT NOT NULL DEFAULT 'open',
  response   TEXT,
  created_at TEXT,
  closed_at  TEXT
);

CREATE TABLE IF NOT EXISTS assets (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  key            TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  kind           TEXT NOT NULL,
  url            TEXT,
  followers      INTEGER,
  eng28          INTEGER,
  views28        INTEGER,
  posts14        INTEGER,
  last_post_at   TEXT,
  last_post_text TEXT,
  last_post_url  TEXT,
  checked_at     TEXT,
  health         TEXT,
  note           TEXT
);

CREATE TABLE IF NOT EXISTS modules (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  key         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  last_run_at TEXT,
  detail      TEXT,
  count       INTEGER,
  status      TEXT,
  note        TEXT
);
