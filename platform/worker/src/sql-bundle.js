// المخطط والبذرة جوه حزمة العامل نفسها.
//
// قبل كده كان العامل بينزّل الملفين من raw.githubusercontent.com على برانش
// platform-dev وقت التشغيل. يعني أي حد عنده push على البرانش ده كان يقدر يغيّر
// SQL بيتنفذ على قاعدة الإنتاج. دلوقتي الملفين جزء من الكود اللي بيتنشر.
//
// الملف ده مولّد من platform/d1/001_schema.sql و platform/d1/002_seed.sql.
// لو الملفين الأصليين اتغيروا، لازم يتولد من جديد (شوف tests/sql-bundle.test.mjs).
export const SQL_FILES = {
  '001_schema.sql': `-- 001_init.sql — أساس قاعدة بيانات MIRSAD PLATFORM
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
`,
  '002_seed.sql': `-- بيانات حقيقية: الوجهات، المصادر، المالك، وأحدث 100 خبر مستورد
INSERT INTO users (email,name,role) VALUES ('elsayedabosama4@gmail.com','المالك','owner');
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('fb-elsayed','صفحة السيد محمد الشخصية','facebook_page',NULL,'contextual',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('fb-mirsad','مرصد الاقتصادية','facebook_page','https://www.facebook.com/mirsad.news','auto',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('fb-btw','By The Way','facebook_page','https://www.facebook.com/share/1BGjHafNnU/','contextual',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('fb-mahalla','بتوقيت المحلة','facebook_page','https://www.facebook.com/share/153aTpcAJ52/','manual',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('fb-tagamoa','حزب التجمع','facebook_page','https://www.facebook.com/share/1Cgz88AtHi/','manual',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('fb-belal','النائب أحمد بلال البرلسي','facebook_page','https://www.facebook.com/share/1CTkG1AY5n/','manual',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('grp-mahalla','المحلة الكبرى وناسها','facebook_group','https://www.facebook.com/share/g/1Jbb2UdtMg/','contextual',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('grp-tagamoa','جروب حزب التجمع بالغربية','facebook_group','https://www.facebook.com/share/g/1A5F8GkeSy/','manual',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('grp-belal','جروب مكتب النائب أحمد بلال البرلسي','facebook_group','https://www.facebook.com/share/g/1JhwjiQUHM/','manual',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('yt-mirsad','قناة مرصد الاقتصادية','youtube','https://www.youtube.com/@mirsad.economy','auto',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('web-mirsad','منصة مرصد الإخبارية','website','https://elsayedabosama1-cmyk.github.io/mirsad/','auto',1,1,1,1);
INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling) VALUES ('app-mirsad','تطبيق مرصد Android','android',NULL,'auto',1,1,1,1);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('BBC عربي','https://feeds.bbci.co.uk/arabic/rss.xml','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('DW عربية','https://rss.dw.com/xml/rss-ar-all','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('فرانس 24','https://www.france24.com/ar/rss','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('أخبار الأمم المتحدة','https://news.un.org/feed/subscribe/ar/news/all/rss.xml','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('يورونيوز عربي','https://arabic.euronews.com/rss?format=mrss','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: عالمي','https://news.google.com/rss/headlines/section/topic/WORLD?hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('الشرق الأوسط','https://aawsat.com/feed','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('العربية (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Aalarabiya.net%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('سكاي نيوز عربية','https://www.skynewsarabia.com/web/rss','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('الجزيرة نت','https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: عربي','https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%B4%D8%B1%D9%82%20%D8%A7%D9%84%D8%A3%D9%88%D8%B3%D8%B7%20%D8%A7%D9%84%D8%AF%D9%88%D9%84%20%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9%20%D8%A3%D8%AE%D8%A8%D8%A7%D8%B1%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('المصري اليوم (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Aalmasryalyoum.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('الشروق (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Ashorouknews.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('بوابة الأهرام (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Agate.ahram.org.eg%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('مصراوي (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Amasrawy.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('الوطن (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Aelwatannews.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('الدستور (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Adostor.org%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('اليوم السابع (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Ayoum7.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: مصر','https://news.google.com/rss/search?q=%D9%85%D8%B5%D8%B1%20when%3A6h&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('يلاكورة (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Ayallakora.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('في الجول (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Afilgoal.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: رياضة','https://news.google.com/rss/headlines/section/topic/SPORTS?hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: الدوري المصري','https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%AF%D9%88%D8%B1%D9%8A%20%D8%A7%D9%84%D9%85%D8%B5%D8%B1%D9%8A%20%D8%A7%D9%84%D8%A3%D9%87%D9%84%D9%8A%20%D8%A7%D9%84%D8%B2%D9%85%D8%A7%D9%84%D9%83%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('الشرق للأعمال (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Aasharqbusiness.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('المال (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Aalmalnews.com%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('البورصة نيوز','https://alborsaanews.com/rss','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: اقتصاد','https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: البورصة المصرية','https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%A8%D9%88%D8%B1%D8%B5%D8%A9%20%D8%A7%D9%84%D9%85%D8%B5%D8%B1%D9%8A%D8%A9%20%D8%A5%D9%8A%D8%AC%D9%8A%20%D8%A5%D9%83%D8%B3%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: أسعار الذهب','https://news.google.com/rss/search?q=%D8%B3%D8%B9%D8%B1%20%D8%A7%D9%84%D8%B0%D9%87%D8%A8%20%D8%A7%D9%84%D9%8A%D9%88%D9%85%20%D9%85%D8%B5%D8%B1%20%D8%B9%D9%8A%D8%A7%D8%B1%2021%20when%3A2d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: الدولار والعملات','https://news.google.com/rss/search?q=%D8%B3%D8%B9%D8%B1%20%D8%A7%D9%84%D8%AF%D9%88%D9%84%D8%A7%D8%B1%20%D8%A7%D9%84%D9%8A%D9%88%D9%85%20%D9%81%D9%8A%20%D9%85%D8%B5%D8%B1%20%D8%A7%D9%84%D8%A8%D9%86%D9%83%20%D8%A7%D9%84%D9%85%D8%B1%D9%83%D8%B2%D9%8A%20when%3A2d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('تايمز أوف إسرائيل بالعربية (جوجل نيوز)','https://news.google.com/rss/search?q=%22%D8%AA%D8%A7%D9%8A%D9%85%D8%B2%20%D8%A3%D9%88%D9%81%20%D8%A5%D8%B3%D8%B1%D8%A7%D8%A6%D9%8A%D9%84%22%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('i24NEWS العربية (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Ai24news.tv/ar%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: الشأن الإسرائيلي','https://news.google.com/rss/search?q=%D8%A5%D8%B3%D8%B1%D8%A7%D8%A6%D9%8A%D9%84%20%D8%A7%D9%84%D8%B5%D8%AD%D8%A7%D9%81%D8%A9%20%D8%A7%D9%84%D8%A5%D8%B3%D8%B1%D8%A7%D8%A6%D9%8A%D9%84%D9%8A%D8%A9%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: صحة','https://news.google.com/rss/search?q=%D8%B5%D8%AD%D8%A9%20%D9%88%D8%B2%D8%A7%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B5%D8%AD%D8%A9%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: وزارة الصحة المصرية','https://news.google.com/rss/search?q=%D9%88%D8%B2%D8%A7%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B5%D8%AD%D8%A9%20%D8%A7%D9%84%D9%85%D8%B5%D8%B1%D9%8A%D8%A9%20%D8%A7%D9%84%D9%85%D8%B3%D8%AA%D8%B4%D9%81%D9%8A%D8%A7%D8%AA%20when%3A2d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: تكنولوجيا','https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: تكنولوجيا مصر','https://news.google.com/rss/search?q=%D8%AA%D9%83%D9%86%D9%88%D9%84%D9%88%D8%AC%D9%8A%D8%A7%20%D8%A7%D9%84%D8%A7%D8%AA%D8%B5%D8%A7%D9%84%D8%A7%D8%AA%20%D9%85%D8%B5%D8%B1%20%D8%A7%D9%84%D8%B0%D9%83%D8%A7%D8%A1%20%D8%A7%D9%84%D8%A7%D8%B5%D8%B7%D9%86%D8%A7%D8%B9%D9%8A%20when%3A2d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: ثقافة وفن','https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: الفن المصري','https://news.google.com/rss/search?q=%D9%81%D9%86%20%D9%85%D8%B3%D9%84%D8%B3%D9%84%D8%A7%D8%AA%20%D8%A3%D9%81%D9%84%D8%A7%D9%85%20%D9%85%D8%B5%D8%B1%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: علوم ومنوعات','https://news.google.com/rss/headlines/section/topic/SCIENCE?hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: تعليم','https://news.google.com/rss/search?q=%D9%88%D8%B2%D8%A7%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AA%D8%B1%D8%A8%D9%8A%D8%A9%20%D9%88%D8%A7%D9%84%D8%AA%D8%B9%D9%84%D9%8A%D9%85%20%D8%A7%D9%84%D8%AB%D8%A7%D9%86%D9%88%D9%8A%D8%A9%20%D8%A7%D9%84%D8%B9%D8%A7%D9%85%D8%A9%20%D8%A7%D9%84%D8%AC%D8%A7%D9%85%D8%B9%D8%A7%D8%AA%20when%3A2d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: حوادث','https://news.google.com/rss/search?q=%D8%AD%D8%A7%D8%AF%D8%AB%20%D9%85%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AD%D9%85%D8%A7%D9%8A%D8%A9%20%D8%A7%D9%84%D9%85%D8%AF%D9%86%D9%8A%D8%A9%20%D8%A7%D9%84%D9%86%D9%8A%D8%A7%D8%A8%D8%A9%20%D8%A7%D9%84%D8%B9%D8%A7%D9%85%D8%A9%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: البرلمان المصري','https://news.google.com/rss/search?q=%D9%85%D8%AC%D9%84%D8%B3%20%D8%A7%D9%84%D9%86%D9%88%D8%A7%D8%A8%20%D8%A7%D9%84%D8%A8%D8%B1%D9%84%D9%85%D8%A7%D9%86%20%D8%A7%D9%84%D9%85%D8%B5%D8%B1%D9%8A%20when%3A2d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: محافظة الغربية','https://news.google.com/rss/search?q=%D9%85%D8%AD%D8%A7%D9%81%D8%B8%D8%A9%20%D8%A7%D9%84%D8%BA%D8%B1%D8%A8%D9%8A%D8%A9%20%D8%B7%D9%86%D8%B7%D8%A7%20%D9%83%D9%81%D8%B1%20%D8%A7%D9%84%D8%B2%D9%8A%D8%A7%D8%AA%20when%3A3d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: المحلة الكبرى','https://news.google.com/rss/search?q=%D8%A7%D9%84%D9%85%D8%AD%D9%84%D8%A9%20%D8%A7%D9%84%D9%83%D8%A8%D8%B1%D9%89%20when%3A7d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: شؤون دولية','https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%A3%D9%85%D9%85%20%D8%A7%D9%84%D9%85%D8%AA%D8%AD%D8%AF%D8%A9%20%D9%85%D8%AC%D9%84%D8%B3%20%D8%A7%D9%84%D8%A3%D9%85%D9%86%20%D8%A7%D9%84%D8%AF%D9%88%D9%84%D9%8A%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: مقالات رأي','https://news.google.com/rss/search?q=%D9%85%D9%82%D8%A7%D9%84%20%D8%B1%D8%A3%D9%8A%20%D9%83%D8%A7%D8%AA%D8%A8%20%D9%85%D8%B5%D8%B1%20when%3A3d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: تحقيقات وتقارير','https://news.google.com/rss/search?q=%D8%AA%D8%AD%D9%82%D9%8A%D9%82%20%D8%B5%D8%AD%D9%81%D9%8A%20%D8%AA%D9%82%D8%B1%D9%8A%D8%B1%20%D8%A7%D8%B3%D8%AA%D9%82%D8%B5%D8%A7%D8%A6%D9%8A%20%D9%85%D8%B5%D8%B1%20when%3A7d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: المحليات','https://news.google.com/rss/search?q=%D8%A7%D9%84%D9%85%D8%AD%D9%84%D9%8A%D8%A7%D8%AA%20%D9%85%D8%AD%D8%A7%D9%81%D8%B8%D8%A7%D8%AA%20%D9%85%D8%B5%D8%B1%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: مؤشرات البورصة','https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%A8%D9%88%D8%B1%D8%B5%D8%A9%20%D8%A7%D9%84%D9%85%D8%B5%D8%B1%D9%8A%D8%A9%20%D9%85%D8%A4%D8%B4%D8%B1%D8%A7%D8%AA%20%D8%A3%D8%B3%D9%87%D9%85%20when%3A1d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('القاهرة الإخبارية (يوتيوب)','https://www.youtube.com/feeds/videos.xml?channel_id=UCktyejXTxWaKfrgp1Oq7CMQ','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('إكسترا نيوز (يوتيوب)','https://www.youtube.com/feeds/videos.xml?channel_id=UCGyS7uRX_tmdfAgf-4tsUlg','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('dmc (يوتيوب)','https://www.youtube.com/feeds/videos.xml?channel_id=UCshyvSl2tWbBjPbgHX1mLMg','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('MBC مصر (يوتيوب)','https://www.youtube.com/feeds/videos.xml?channel_id=UCnFKsbAof9fRv614I4wJX_w','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('سكاي نيوز عربية (يوتيوب)','https://www.youtube.com/feeds/videos.xml?channel_id=UCIJXOvggjKtCagMfxvcCzAA','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('الجزيرة (يوتيوب)','https://www.youtube.com/feeds/videos.xml?channel_id=UCfiwzLy-8yKzIbsmZTzxDgw','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('الشرق للأخبار (يوتيوب)','https://www.youtube.com/feeds/videos.xml?channel_id=UCRJUVYt9gjg8MnlGacySUdg','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: القاهرة الكبرى','https://news.google.com/rss/search?q=%D8%A7%D9%84%D9%82%D8%A7%D9%87%D8%B1%D8%A9%20%D8%A7%D9%84%D8%AC%D9%8A%D8%B2%D8%A9%20%D8%A7%D9%84%D9%82%D9%84%D9%8A%D9%88%D8%A8%D9%8A%D8%A9%20when%3A2d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: الإسكندرية والساحل','https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%A5%D8%B3%D9%83%D9%86%D8%AF%D8%B1%D9%8A%D8%A9%20%D8%A7%D9%84%D8%A8%D8%AD%D9%8A%D8%B1%D8%A9%20%D9%85%D8%B7%D8%B1%D9%88%D8%AD%20%D8%AF%D9%85%D9%8A%D8%A7%D8%B7%20when%3A3d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: الدلتا','https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%AF%D9%82%D9%87%D9%84%D9%8A%D8%A9%20%D8%A7%D9%84%D8%B4%D8%B1%D9%82%D9%8A%D8%A9%20%D8%A7%D9%84%D9%85%D9%86%D9%88%D9%81%D9%8A%D8%A9%20%D9%83%D9%81%D8%B1%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20when%3A3d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: الصعيد','https://news.google.com/rss/search?q=%D8%A3%D8%B3%D9%8A%D9%88%D8%B7%20%D8%B3%D9%88%D9%87%D8%A7%D8%AC%20%D8%A7%D9%84%D9%85%D9%86%D9%8A%D8%A7%20%D9%82%D9%86%D8%A7%20%D8%A7%D9%84%D8%A3%D9%82%D8%B5%D8%B1%20%D8%A3%D8%B3%D9%88%D8%A7%D9%86%20when%3A3d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: القناة وسيناء','https://news.google.com/rss/search?q=%D8%A8%D9%88%D8%B1%D8%B3%D8%B9%D9%8A%D8%AF%20%D8%A7%D9%84%D8%A5%D8%B3%D9%85%D8%A7%D8%B9%D9%8A%D9%84%D9%8A%D8%A9%20%D8%A7%D9%84%D8%B3%D9%88%D9%8A%D8%B3%20%D8%B3%D9%8A%D9%86%D8%A7%D8%A1%20when%3A3d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: المحافظات','https://news.google.com/rss/search?q=%D9%85%D8%AD%D8%A7%D9%81%D8%B8%20%D9%85%D8%AD%D8%A7%D9%81%D8%B8%D8%A9%20when%3A2d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('أريج (صحافة استقصائية)','https://arij.net/feed/','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('درج','https://daraj.media/feed/','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('رصيف22','https://raseef22.net/feed/','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('إنكفاضة','https://inkyfada.com/ar/feed/','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('حبر','https://www.7iber.com/feed/','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('مدى مصر (جوجل نيوز)','https://news.google.com/rss/search?q=site%3Amadamasr.com%20when%3A7d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO sources (name,url,kind,trust_score) VALUES ('جوجل نيوز: تقارير مصرية','https://news.google.com/rss/search?q=%22%D8%AA%D9%82%D8%B1%D9%8A%D8%B1%22%20OR%20%22%D8%AA%D8%AD%D9%82%D9%8A%D9%82%22%20%D9%85%D8%B5%D8%B1%20when%3A3d&hl=ar&gl=EG&ceid=EG:ar','rss',NULL);
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','5 سنوات من الوعود والمخاطبات.. فمتى تنتهي معاناة محطات المحلة ومزلقان الغزل؟  منشية البكري.. غزل المحلة.. مزلقان الرجبي','.

ثلاث نقاط حيوية في مدينة المحلة الكبرى، يستخدمها يوميًا آلاف المواطنين والعمال والطلاب، لكنها لا تزال تنتظر التطوير والتأهيل.

القضية عادت إلى البرلمان من جديد، بعدما تقدم النائب أحمد بلال البرلسي بطلب إحاطة بشأن تأخر تطوير محطتي منشية البكري وغزل المحلة، وإعادة تأهيل مزلقان الغزل بمنطقة الرجبي.

واللافت أن الملف ليس جديدًا:

- ديسمبر 2021: مخاطبة وزارة النقل بشأن تطوير المحطتين.
- مايو 2023: مناقشة طلب إحاطة بشأن محطة منشية البكري.
- مارس 2024: إدراج محطة منشية البكري ضمن أعمال التطوير.
- يوليو 2026: لجنة من هيئة السكك الحديدية تعاين المحطتين.

ورغم كل هذه الخطوات، لا يزال المواطن ينتظر التنفيذ، بينما يمثل مزلقان الغزل نقطة عبور يومية لعمال شركة مصر للغزل والنسيج، وسط مخاوف تتعلق بسلامة المشاة والدراجات.

السؤال الآن: ما أسباب استمرار التأخير طوال هذه السنوات؟ ومتى تتحول الخطط والمعاينات إلى أعمال تطوير حقيقية؟

المحلة لا تحتاج إلى وعود جديدة.. المحلة تحتاج إلى تنفيذ يحمي أرواح أبنائها.','draft',NULL,NULL,'2026-11-25T01:56:32.462Z','checking','nmwvh2s3p');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','حذف المواطنين من بطاقات التموين ووقف إعادة تفعيلها بالغربية.','في إطار متابعة قضايا الحماية الاجتماعية وضمان وصول الدعم إلى مستحقيه، تقدم النائب أحمد بلال البرلسي، عضو الهيئة البرلمانية لحزب التجمع، بطلب إحاطة بشأن حذف المواطنين من منظومة التموين وعدم إعادة تفعيل البطاقات الموقوفة بمحافظة الغربية.

ويتناول طلب الإحاطة شكاوى المواطنين من عدم وضوح أسباب الاستبعاد، وصعوبة إجراءات التظلم، فضلًا عن استمرار وقف عدد من البطاقات انتظارًا لقرار لجنة المحافظة دون حسم واضح لموقف أصحابها.

ويطالب التحرك بمراجعة إجراءات الحذف والاستبعاد، والإعلان عن معايير وضوابط الاستحقاق، وإعادة فحص الحالات المتضررة، مع إعادة تفعيل البطاقات التي يثبت استحقاق أصحابها للدعم.

ويؤكد حزب التجمع أن ترشيد الدعم وتوجيهه إلى مستحقيه يجب أن يقترن بالشفافية والدقة، وضمان حق المواطنين في معرفة أسباب الاستبعاد والتظلم من القرارات وتصحيح الأخطاء الإدارية.

حماية حقوق المستحقين وضمان وصول الدعم إليهم ركيزة أساسية للعدالة الاجتماعية.','draft',NULL,NULL,'2026-11-25T16:11:27.782Z','checking','nmwwbme0a');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','شهد الطريق الدائري بمنطقة الوراق بمحافظة الجيزة، مساء الأربعاء 25..','شهد الطريق الدائري بمنطقة الوراق بمحافظة الجيزة، مساء الأربعاء 25 نوفمبر 2026، حادثًا مأساويًا إثر انقلاب سيارة نقل «فنطاس» محملة بالمواد البترولية، ما أدى إلى اشتعال النيران وانفجار الحمولة وامتداد ألسنة اللهب إلى عدد من السيارات التي تصادف مرورها بموقع الحادث.

30 حالة وفاة و25 مصابًا

وأعلنت النيابة العامة أن التقديرات المبدئية للحادث أسفرت عن وفاة 30 شخصًا وإصابة 25 آخرين، فضلًا عن تفحم 27 مركبة، ما بين سيارات ودراجات بخارية، فيما تتواصل أعمال حصر الخسائر والضحايا.

تفاصيل الحادث

وكشفت المعاينة الأولية للنيابة العامة أن سيارة نقل المواد البترولية انحرفت عن مسارها واصطدمت بالحاجز الخرساني للطريق، ما أدى إلى انفجار حمولتها واشتعال النيران، وامتدادها إلى المركبات المجاورة.

ودفعت الجهات المعنية بـ39 سيارة إسعاف للتعامل مع الحادث ونقل المصابين إلى المستشفيات، من بينها مستشفيات إمبابة العام والوراق المركزي وزايد التخصصي.

تحقيقات النيابة العامة

وباشرت النيابة العامة التحقيقات، حيث انتقل فريق من نيابة شمال الجيزة الكلية إلى موقع الحادث لإجراء المعاينة، كما انتقلت فرق أخرى إلى المستشفيات لسؤال المصابين ومناظرة جثامين المتوفين.

وأمرت النيابة بأخذ عينات DNA من الجثامين مجهولة الهوية، لإجراء التحاليل اللازمة والتعرف على أصحابها، مع فحص آثار الحريق وتحديد أسباب الحادث والمسؤوليات المرتبطة به.

تحرك حكومي لمتابعة تداعيات الحادث

وفي أعقاب الحادث، وجّه الرئيس عبد الفتاح السيسي بتوفير الرعاية الطبية المتكاملة للمصابين، وتقديم الدعم اللازم لأسر الضحايا، وسرعة إزالة آثار الحادث وإعادة انتظام الحركة المرورية.

كما وجّهت الحكومة بفتح تحقيق عاجل لكشف ملابسات الواقعة واتخاذ الإجراءات اللازمة.

وتواصل الجهات المختصة تحقيقاتها للوقوف على الأسباب النهائية للحادث، وسط مطالبات بتحقيق أعلى معايير السلامة في نقل المواد البترولية وحماية أرواح المواطنين.

خالص العزاء لأسر الضحايا، والدعاء للمصابين بالشفاء العاجل.','draft',NULL,NULL,'2026-11-26T01:29:02.725Z','checking','nmwwvjdxa');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','5 سنوات من الوعود والمخاطبات.. فمتى تنتهي معاناة محطات المحلة ومزلقان الغزل؟  منشية البكري.. غزل المحلة.. مزلقان الرجبي','.

ثلاث نقاط حيوية في مدينة المحلة الكبرى، يستخدمها يوميًا آلاف المواطنين والعمال والطلاب، لكنها لا تزال تنتظر التطوير والتأهيل.

القضية عادت إلى البرلمان من جديد، بعدما تقدم النائب أحمد بلال البرلسي بطلب إحاطة بشأن تأخر تطوير محطتي منشية البكري وغزل المحلة، وإعادة تأهيل مزلقان الغزل بمنطقة الرجبي.

واللافت أن الملف ليس جديدًا:

- ديسمبر 2021: مخاطبة وزارة النقل بشأن تطوير المحطتين.
- مايو 2023: مناقشة طلب إحاطة بشأن محطة منشية البكري.
- مارس 2024: إدراج محطة منشية البكري ضمن أعمال التطوير.
- يوليو 2026: لجنة من هيئة السكك الحديدية تعاين المحطتين.

ورغم كل هذه الخطوات، لا يزال المواطن ينتظر التنفيذ، بينما يمثل مزلقان الغزل نقطة عبور يومية لعمال شركة مصر للغزل والنسيج، وسط مخاوف تتعلق بسلامة المشاة والدراجات.

السؤال الآن: ما أسباب استمرار التأخير طوال هذه السنوات؟ ومتى تتحول الخطط والمعاينات إلى أعمال تطوير حقيقية؟

المحلة لا تحتاج إلى وعود جديدة.. المحلة تحتاج إلى تنفيذ يحمي أرواح أبنائها.','draft',NULL,NULL,'2026-11-25T01:56:32.462Z','checking','nmwvh2s3p');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','حذف المواطنين من بطاقات التموين ووقف إعادة تفعيلها بالغربية.','في إطار متابعة قضايا الحماية الاجتماعية وضمان وصول الدعم إلى مستحقيه، تقدم النائب أحمد بلال البرلسي، عضو الهيئة البرلمانية لحزب التجمع، بطلب إحاطة بشأن حذف المواطنين من منظومة التموين وعدم إعادة تفعيل البطاقات الموقوفة بمحافظة الغربية.

ويتناول طلب الإحاطة شكاوى المواطنين من عدم وضوح أسباب الاستبعاد، وصعوبة إجراءات التظلم، فضلًا عن استمرار وقف عدد من البطاقات انتظارًا لقرار لجنة المحافظة دون حسم واضح لموقف أصحابها.

ويطالب التحرك بمراجعة إجراءات الحذف والاستبعاد، والإعلان عن معايير وضوابط الاستحقاق، وإعادة فحص الحالات المتضررة، مع إعادة تفعيل البطاقات التي يثبت استحقاق أصحابها للدعم.

ويؤكد حزب التجمع أن ترشيد الدعم وتوجيهه إلى مستحقيه يجب أن يقترن بالشفافية والدقة، وضمان حق المواطنين في معرفة أسباب الاستبعاد والتظلم من القرارات وتصحيح الأخطاء الإدارية.

حماية حقوق المستحقين وضمان وصول الدعم إليهم ركيزة أساسية للعدالة الاجتماعية.','draft',NULL,NULL,'2026-11-25T16:11:27.782Z','checking','nmwwbme0a');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','شهد الطريق الدائري بمنطقة الوراق بمحافظة الجيزة، مساء الأربعاء 25..','شهد الطريق الدائري بمنطقة الوراق بمحافظة الجيزة، مساء الأربعاء 25 نوفمبر 2026، حادثًا مأساويًا إثر انقلاب سيارة نقل «فنطاس» محملة بالمواد البترولية، ما أدى إلى اشتعال النيران وانفجار الحمولة وامتداد ألسنة اللهب إلى عدد من السيارات التي تصادف مرورها بموقع الحادث.

30 حالة وفاة و25 مصابًا

وأعلنت النيابة العامة أن التقديرات المبدئية للحادث أسفرت عن وفاة 30 شخصًا وإصابة 25 آخرين، فضلًا عن تفحم 27 مركبة، ما بين سيارات ودراجات بخارية، فيما تتواصل أعمال حصر الخسائر والضحايا.

تفاصيل الحادث

وكشفت المعاينة الأولية للنيابة العامة أن سيارة نقل المواد البترولية انحرفت عن مسارها واصطدمت بالحاجز الخرساني للطريق، ما أدى إلى انفجار حمولتها واشتعال النيران، وامتدادها إلى المركبات المجاورة.

ودفعت الجهات المعنية بـ39 سيارة إسعاف للتعامل مع الحادث ونقل المصابين إلى المستشفيات، من بينها مستشفيات إمبابة العام والوراق المركزي وزايد التخصصي.

تحقيقات النيابة العامة

وباشرت النيابة العامة التحقيقات، حيث انتقل فريق من نيابة شمال الجيزة الكلية إلى موقع الحادث لإجراء المعاينة، كما انتقلت فرق أخرى إلى المستشفيات لسؤال المصابين ومناظرة جثامين المتوفين.

وأمرت النيابة بأخذ عينات DNA من الجثامين مجهولة الهوية، لإجراء التحاليل اللازمة والتعرف على أصحابها، مع فحص آثار الحريق وتحديد أسباب الحادث والمسؤوليات المرتبطة به.

تحرك حكومي لمتابعة تداعيات الحادث

وفي أعقاب الحادث، وجّه الرئيس عبد الفتاح السيسي بتوفير الرعاية الطبية المتكاملة للمصابين، وتقديم الدعم اللازم لأسر الضحايا، وسرعة إزالة آثار الحادث وإعادة انتظام الحركة المرورية.

كما وجّهت الحكومة بفتح تحقيق عاجل لكشف ملابسات الواقعة واتخاذ الإجراءات اللازمة.

وتواصل الجهات المختصة تحقيقاتها للوقوف على الأسباب النهائية للحادث، وسط مطالبات بتحقيق أعلى معايير السلامة في نقل المواد البترولية وحماية أرواح المواطنين.

خالص العزاء لأسر الضحايا، والدعاء للمصابين بالشفاء العاجل.','draft',NULL,NULL,'2026-11-26T01:29:02.725Z','checking','nmwwvjdxa');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','5 سنوات من الوعود والمخاطبات.. فمتى تنتهي معاناة محطات المحلة ومزلقان الغزل؟  منشية البكري.. غزل المحلة.. مزلقان الرجبي','.

ثلاث نقاط حيوية في مدينة المحلة الكبرى، يستخدمها يوميًا آلاف المواطنين والعمال والطلاب، لكنها لا تزال تنتظر التطوير والتأهيل.

القضية عادت إلى البرلمان من جديد، بعدما تقدم النائب أحمد بلال البرلسي بطلب إحاطة بشأن تأخر تطوير محطتي منشية البكري وغزل المحلة، وإعادة تأهيل مزلقان الغزل بمنطقة الرجبي.

واللافت أن الملف ليس جديدًا:

- ديسمبر 2021: مخاطبة وزارة النقل بشأن تطوير المحطتين.
- مايو 2023: مناقشة طلب إحاطة بشأن محطة منشية البكري.
- مارس 2024: إدراج محطة منشية البكري ضمن أعمال التطوير.
- يوليو 2026: لجنة من هيئة السكك الحديدية تعاين المحطتين.

ورغم كل هذه الخطوات، لا يزال المواطن ينتظر التنفيذ، بينما يمثل مزلقان الغزل نقطة عبور يومية لعمال شركة مصر للغزل والنسيج، وسط مخاوف تتعلق بسلامة المشاة والدراجات.

السؤال الآن: ما أسباب استمرار التأخير طوال هذه السنوات؟ ومتى تتحول الخطط والمعاينات إلى أعمال تطوير حقيقية؟

المحلة لا تحتاج إلى وعود جديدة.. المحلة تحتاج إلى تنفيذ يحمي أرواح أبنائها.','draft',NULL,NULL,'2026-11-25T01:56:32.462Z','checking','nmwvh2s3p');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','حذف المواطنين من بطاقات التموين ووقف إعادة تفعيلها بالغربية.','في إطار متابعة قضايا الحماية الاجتماعية وضمان وصول الدعم إلى مستحقيه، تقدم النائب أحمد بلال البرلسي، عضو الهيئة البرلمانية لحزب التجمع، بطلب إحاطة بشأن حذف المواطنين من منظومة التموين وعدم إعادة تفعيل البطاقات الموقوفة بمحافظة الغربية.

ويتناول طلب الإحاطة شكاوى المواطنين من عدم وضوح أسباب الاستبعاد، وصعوبة إجراءات التظلم، فضلًا عن استمرار وقف عدد من البطاقات انتظارًا لقرار لجنة المحافظة دون حسم واضح لموقف أصحابها.

ويطالب التحرك بمراجعة إجراءات الحذف والاستبعاد، والإعلان عن معايير وضوابط الاستحقاق، وإعادة فحص الحالات المتضررة، مع إعادة تفعيل البطاقات التي يثبت استحقاق أصحابها للدعم.

ويؤكد حزب التجمع أن ترشيد الدعم وتوجيهه إلى مستحقيه يجب أن يقترن بالشفافية والدقة، وضمان حق المواطنين في معرفة أسباب الاستبعاد والتظلم من القرارات وتصحيح الأخطاء الإدارية.

حماية حقوق المستحقين وضمان وصول الدعم إليهم ركيزة أساسية للعدالة الاجتماعية.','draft',NULL,NULL,'2026-11-25T16:11:27.782Z','checking','nmwwbme0a');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','شهد الطريق الدائري بمنطقة الوراق بمحافظة الجيزة، مساء الأربعاء 25..','شهد الطريق الدائري بمنطقة الوراق بمحافظة الجيزة، مساء الأربعاء 25 نوفمبر 2026، حادثًا مأساويًا إثر انقلاب سيارة نقل «فنطاس» محملة بالمواد البترولية، ما أدى إلى اشتعال النيران وانفجار الحمولة وامتداد ألسنة اللهب إلى عدد من السيارات التي تصادف مرورها بموقع الحادث.

30 حالة وفاة و25 مصابًا

وأعلنت النيابة العامة أن التقديرات المبدئية للحادث أسفرت عن وفاة 30 شخصًا وإصابة 25 آخرين، فضلًا عن تفحم 27 مركبة، ما بين سيارات ودراجات بخارية، فيما تتواصل أعمال حصر الخسائر والضحايا.

تفاصيل الحادث

وكشفت المعاينة الأولية للنيابة العامة أن سيارة نقل المواد البترولية انحرفت عن مسارها واصطدمت بالحاجز الخرساني للطريق، ما أدى إلى انفجار حمولتها واشتعال النيران، وامتدادها إلى المركبات المجاورة.

ودفعت الجهات المعنية بـ39 سيارة إسعاف للتعامل مع الحادث ونقل المصابين إلى المستشفيات، من بينها مستشفيات إمبابة العام والوراق المركزي وزايد التخصصي.

تحقيقات النيابة العامة

وباشرت النيابة العامة التحقيقات، حيث انتقل فريق من نيابة شمال الجيزة الكلية إلى موقع الحادث لإجراء المعاينة، كما انتقلت فرق أخرى إلى المستشفيات لسؤال المصابين ومناظرة جثامين المتوفين.

وأمرت النيابة بأخذ عينات DNA من الجثامين مجهولة الهوية، لإجراء التحاليل اللازمة والتعرف على أصحابها، مع فحص آثار الحريق وتحديد أسباب الحادث والمسؤوليات المرتبطة به.

تحرك حكومي لمتابعة تداعيات الحادث

وفي أعقاب الحادث، وجّه الرئيس عبد الفتاح السيسي بتوفير الرعاية الطبية المتكاملة للمصابين، وتقديم الدعم اللازم لأسر الضحايا، وسرعة إزالة آثار الحادث وإعادة انتظام الحركة المرورية.

كما وجّهت الحكومة بفتح تحقيق عاجل لكشف ملابسات الواقعة واتخاذ الإجراءات اللازمة.

وتواصل الجهات المختصة تحقيقاتها للوقوف على الأسباب النهائية للحادث، وسط مطالبات بتحقيق أعلى معايير السلامة في نقل المواد البترولية وحماية أرواح المواطنين.

خالص العزاء لأسر الضحايا، والدعاء للمصابين بالشفاء العاجل.','draft',NULL,NULL,'2026-11-26T01:29:02.725Z','checking','nmwwvjdxa');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','قلبها نطق بدل لسانها .. فرحة معتمرة  من البكم','قلبها نطق بدل لسانها .. فرحة معتمرة  من البكم

اكتب هنا وصف الفيديو في سطرين.','draft','https://youtube.com/shorts/xXgSJXkxBhI?si=ZuNncTwtUi6yKaxc','VideoYoum7 | قناة اليوم السابع','2026-11-26T06:46:09.096Z','checking','nmwx6val4');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','هل تنقلب واشنطن على حليفتها؟ تحرّك تشريعي يربك إسرائيل','هل تنقلب واشنطن على حليفتها؟ تحرّك تشريعي يربك إسرائيل Alkalima Online','draft','https://news.google.com/rss/articles/CBMiX0FVX3lxTE9SQk9veS1DUEk0U3N6c0R5eDM2OEJHVUVUM1NVWlBjaFUzLUxnMzFlTVhUSzFxR2VkamppZVNWeGxTWG14WkNLOEJrN1FNTzduenFhQlp1NlVwUkhxQjNr?oc=5','Alkalima Online','2026-11-27T22:34:57.956Z','checking','nmwzk7co9');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','بالتواريخ.. تفاصيل الظواهر الفلكية المرتقبة حتى نهاية ديسمبر','المصدر: اليوم السابع','draft','https://news.google.com/rss/articles/CBMi-wNBVV95cUxOSjlKbGYwSFU3UFM0X0k3bDI0dkN5UTZHMkJaZ09LdXhmRGRnWUZuMDJEV3dqdmdZenNiay01MmF2YnJKb0pnaDBSclp5WFlCT3Y5bnhpUk5mUHVpcWlJTDJ3eTF2TTVpdEtUWVJaeWlMY09zUlQ2VEIwei1PaU5EUXpoWEpzMUFTdXQtcjZSSk4zZ3BWZHNaR2U4Vmo3SFFCek5uZEhBdHFNSkszcFUwR0RuTC1BQ2xPYzd4RzQ4cHNGanJZNlYybWtuNjNEWGNFdU5ybTNaWmx1VzRDelVaTnFSeno1Vnp6VTR4WC1OVXFSTU9pd0NVZnFSbC1XaFA1cXVzV29BeUhTUWJvanZacEFQbWxhOUdUaUR3MjdSX0t3aFIyajZPdXNybklhLUFuZDN1NllOdWpvWTNYdXVIY2xCNlBjMWdyT0RtSzlkdDRISHFUMzFCRmNTUGUyOXQzemJNY1R5Ykw0dmpYZDlRVVBWeHRWcmVKUzlscHRGaDBQX0NCQ3ZoMGhrYnFjV09GZHhmRjNoaUdJSzlwd0tJdXRtVVFqNmo1eEozSDZwUGRJME81aFUtMGY2bWpkb1lpYzlLc1Z5X203NmpZVkQzZFhnNGtvckNTWDFqcDhnMUJpMmU5YkwxQmZyTTBLRUFvd3VPWWxoMHVmOEnSAfYDQVVfeXFMUDJTQ3FLVWNiRzE3blZUWE15d3VJRml4SjFEUGZRak1aZV9NX2JGZDI5cW90b3ZyRVRIMG5ralU5eld3M0NzaU9YLXJNZWJCSzE4SGF5cG1ScmQ3d3R3VWE1dnFNazZ5aE5faXdhcW9FWjhURjBsQmpyVFJnbXFickhpQ2VhVlA3bkkxWF8wdmZuTFZqMkdINUFXVFRTbk5uRzFVX3BTaUpVTlBLb0lCSWZHR1A2dVZ5ZW9NcUhaYjdZbUg2U2pHbHBWOVZEaFRNN0lsLTMtYUhzaG9jak15Mk1BQk0tcGFPOXdDbUt1Mi1YZVJRUGhTSWM0MElsX2hzTFlzeUEtSV9POUp2MnlPVFlSQmpBeHRIZlRnQ2g1X0x6RW4yeUQ2LUZrTXRleGdOVG84dF9URVB0T2JPWk9NM1Bnb19RUkw5QldWYkRPWkg4UVpRYWpWNWJoRWZ5UldEdFI0V1RLMEl2UWRjUFo5WFpKeTBDbFdtYnR3LTdYSGdVSk9XUFBTTHhjaVViXzZnejM0cUZPdUlpbDdzUFQ4c1kzMlJBdVB6bVkxZmFLR2hxeGc1czlpQTFkNVptWGlHVWdIM0F0VERXTjU2NUlONWg3NEZEblVpTzBiR3NmMEJWb25LM1poM1NBMXdQbjJvOEU5b0pnZw?oc=5','اليوم السابع','2026-12-03T23:00:00.000Z','checking','a983e680dc6c0');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','شاحن هاتف يحول منزلاً إلى مأساة.. وفاة شقيقين جراء حريق مروع في مصر','المصدر: شبكة تواصل الإخبارية','draft','https://news.google.com/rss/articles/CBMiU0FVX3lxTE9YMmFCbVhJR2FFZ3o1b0xiTTF5X0d1TnNQbGNQbXNPeUtlejNRX19TZV9yVGtTWkw2N3E2ZkN4U09uX0gzR3c2akt0VE1CWFpmWXQw?oc=5','شبكة تواصل الإخبارية','2026-12-04T04:43:31.000Z','checking','a4da3070fdf8c');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','لا مكان للبشر هنا.. جزيرة الثعابين تخفي سراً عمره 100 ألف عام','المصدر: البيان','draft','https://news.google.com/rss/articles/CBMiZ0FVX3lxTE9nVUtkMmZ4R0RkTE4yWmtldWJfZFFPemJDUXdpZmFweTZCQU9vU2Rwc1NZNS1LZE1nek9zemNmemFZMlRJWFppc0dyMVVHV2hjWlp2dk52YWZ5emZheUl2a2tMNFVZYkU?oc=5','البيان','2026-12-04T05:47:00.000Z','checking','af2033ca5153f');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مصرع 4 من أسرة واحدة في انهيار منزل غرب أسوان.. فيديو','المصدر: اليوم السابع','draft','https://news.google.com/rss/articles/CBMi_wJBVV95cUxOT1B6SjZHNXJ5azN0dVVoUmZLME5NQlRXRmplZlEwcFhucElZVlc2TWpPQ3VNTlN2aElVRDViaDBoSEl5d3llZWMya3RQdDM5Wk9fWG9qdFlVcjhUUldGLURPNzlaTDNQb1FLOXBlXzQzZkpybzkxZFh4UHBmODIzbW42clJHWmRjUUdVMWE2TmFxU0tYNWJsakV0NEctR3h0VlhoOVJrbWllOE92U3ZDZmNzTktHelhzWjJaXzMwb1l0SU9fRmxhY1I0ZmhVXzdmM25rd3FyLXZtSXI3T04weXV0THRKbl9ScjJYejB5dzdESnY0X0N2X3RNX0hYd2ZXSkRzakR0WXA1cldrT2ZSRkZOWkZOMEtTVXNpSkkyTEdTMUlIS01SUFVWVHlaRTJLMEZ2RWgtUWVhTkFOYjhLZTVDbHhjUi1BS2wyNUdGLUNzWGZwQ3RrZVVlenY3ejFyWFRYMlh5NUdGVF9oMXR5UDMwcDNwcFdpNjVBd3Y0WdIB-gJBVV95cUxNSnJaZDZJTnRHUFlrcWV5TG9XWFdQc0lmYkVTb3k0OFJhN2RlWk5GZGY3bTQ2UzZ4OEpOTGw0VzJ1WmtpUXVFZ0IwVlFwNXhtYkJfMnNmUnFvem14RWM2UVVqNW5ac3FvZnNpV182STRrV3dyMkxCUEVsSTJodmVGWlRBRW1UN0tCSjB0QWZ0b2p5bVp0NXJKRVFmWGhFX3RZUThmcnRyRjNGSVhVcG1XNXZGOXFWd2piRy1qT2VKNEwyYnU4MjlOQ1VJcm5oMjV6YmtvWkVRUi02VEg3c280WU5xTU1jWG1TbHNOaHM2U05qajZhamRNUXY5VEtfY2N1QTJmazBrYVNpejlQRHZZNERxV2F3TUgtNDdpZGR1dlpjQ0pjYmhKM1puX3JXcHYtVjd3VnVCbHFiRGJXQTBmbkpNMHlsdm9EQTFtaDBpLWVJcE9OdzktQUpUNS1ZMjRQcE5lbVg2NlBRY3lkUXVSQUItWEwyMlE1MWc?oc=5','اليوم السابع','2026-12-04T08:24:00.000Z','checking','a69d0ce36fdb9');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','السيطرة على حريق داخل مستشفى بنها التعليمى','المصدر: بوابة الدولة الاخبارية','draft','https://news.google.com/rss/articles/CBMiS0FVX3lxTE04T2pUd2RhUFNkakczNkxobGMxaTJxWnZ5TGRaZVFoYkpWN3c4S2JuWWpPY3BnendncGI3ZUhUS2ItbVJkbE5MWlBWMA?oc=5','بوابة الدولة الاخبارية','2026-12-04T08:24:39.000Z','checking','aa1aaca71e1f6');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مأساة أسرة سودانية في أسوان.. مصرع 4 وإصابة الأم','المصدر: تحيا مصر','draft','https://news.google.com/rss/articles/CBMiSEFVX3lxTFB6bE1qLTRJRG5ZMXM0NmRfbWtIMVFQVUZIUUJpcTJXZVk0NW1MR0Z2TGhHZ0liaVFhcTBhVWlGdWdNSUNBQjhRYg?oc=5','تحيا مصر','2026-12-04T08:40:25.000Z','checking','afa659b8699c9');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','انهيار منزل في أسوان يودي بحياة 4 أشخاص','المصدر: دار المعارف','draft','https://news.google.com/rss/articles/CBMiUkFVX3lxTE9MUm5HSWFYenpwamdabmFVbVJOVWxjVTl3YkZMM2hIZ1JPNm9OcGhDNjhIQkgtTXczLUx6ZUI4UGliT1VLWFlQYjVfMUhMZlA3NFE?oc=5','دار المعارف','2026-12-04T08:56:23.000Z','checking','afe70326953a0');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','ننشر أسماء ضحايا انهيار منزل على أسرة بأسوان: جدة و3 أشقاء بينهم توأمان وطفل -صور','المصدر: Masrawy','draft','https://news.google.com/rss/articles/CBMiiwVBVV95cUxQcGFuTnNLVmFyejFDRUhTRmtldFItcDVxYkdIOW4zZ3VVMm9oRHAxSG5VSl8xYzB1VUcwVHZ1d21jUUE3VmZZejAxYXM5dHl0QnB6cjA3REhRaVRRNnUzMlR6VU9TVWJ4LUNxdjNvUFZ5X3c5N2VpemNURnlDTUtCYmQ1WTdjR3hLMXJ0NW5kR2VFbzV5ZllzMVd1eEFGMXFEYnV6a09oN1dHNEpUZGRtWTRjV1p2MlA0SGJ3TUYyNUxsT3hJWGtodjhpempicU53YTBFU2ZaZlFnYzZMMjI0bkw1MDM3X0dLU0VRRVZEV3J4ZjI1LTZ5NkZmVUFmbUJGV1RZOUozR2FlNEJ6LU55cGNsX21mWGxKc3dSRTFpYzZDRDRKeUQ0d0NYWTZ4TWs3X0ZCUW1fdWlKa3pEU2RCUzYwYmw4TFVMTEVCZy1vZS1Pa0J1OVVXUFFfUUZMTkRjQndheGFDaXp3WkFMN2U5TUo3dy1COWtTaUJwRnNFWlhpdklKaVZUUjdDWVdLSnBUWFFxaDUxbVpkWjVFM284WGxLOTNwWVk2NW9VNFpHRklBakllYVFXQ0ZaTnZzQjhEb0hnZGVsczdPTTBPWFI4ZW1kQ2VTZlpWaUlmeEVSU0tKQTNwTnRCYlI4QkIzLU1tQWdnWXhNRkg0cXVVM2FYRkhISE10MTAwYmRWMFpDbTVFampuQUdEWHY3X01Kd3N0SC1vRXBsaEVWdUJ5TjFwQ2cxYUM3c0Rhdngyd3A2T2lyOTNBWjdJNzZxUnowWGw4aHRKX25IR3JucVpSdVJHMGFYTVNhV1ZYYmIxVVZ6TmktTjE2VFdNWnNOV0lLSzIyR0xLc3k0dFFtS2fSAZAFQVVfeXFMTXlnV2JSRExTY2xna2JaYmYta0o0S1VpV3dQWWk5STlEZUZTSHp1UmlINEZueUlxRjNTb29mTGJyS3JlX2gtRzh0ZWE1c1lwMlJ1MUp0QWZNLUpVRkJraXRCYWJLcmFqYkZUQVJiWlVpU2tfaktDc3llS3ZwaXRRNzBQanRJN01yRkw5U3FjX3ZTRGQzTTlON2dPbDFxbEhJb2xPbVd3bXlxUTJqYnVaSWVJbS1IcENZc1pmWUVNQ2tuR2pad3c2U2x2WmxlU3FXZzRWc0VUYjVhZHktN1E3MmJqUy1Kc3FtS2hJMzhqYTl4VHRkZkdtay1JX0xqX2pxQmRaQXcyVXhVUVhNNjlTM1FOR1k2SmFDRVpZNHVabnA2aWx4OTBwLXpyNi1YUkxDUEF3bUM2aWpEZEJpaHlmZ3p2ZXVlTlBWWmhQZ3VkRmIzc1RGb18yUmVmaF9OX3MxN2NjU1RIM2daM0NSMTVkVG4yMFpQU2J1QUhuN2s0NmEzb2l6a1hqRFZQNGVYOENlUFlFcjZ2Z3BIUVJORVFjNjRLMGt4LWo0eHJ0bk5XNVdXSmQ1ZXhGSDRncng5S3RfTDdBU2JZaW9CeWh0NXhlZU5lV21sUVd6YXBJREF3SlltVGgtbEVTX09vTkRtZEhoMHhidDc3bDBEZHYtcnJSN21wMTBLOEE5OGtNd0VNMUJKOXNwemNQcmQ5RHlEc0FKNlZiWmdFMnEwTHVJMTZFX05tRlJXWTlDMzA0WU5xOU0wRUVHOFFleUVSVW05TjgwX29MMHVUZlprd0ZSMnpERW8zVjdsVW5GLWI4RHBURUxaR3FRLWFXbkNEeUxKREJPWE5hYThoWFZycnFVb2Y4MEE?oc=5','Masrawy','2026-12-04T09:00:00.000Z','checking','a3131a1ba748d');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مصرع 4 أشخاص إثر انهيار منزل في قرية غرب أسوان','المصدر: اوان مصر','draft','https://news.google.com/rss/articles/CBMiwwJBVV95cUxPbFV4eUd6WW5NNkI3WEtYeUtqWWRjWVpBVnJCZmpYSWw5VjQ0VXdPY3lHSG9YUVlfV3dXSGs3eTU5NHREWldBbEt1Z2QzRTdGeGZnc1ZKY3FESVY4eG8ta1ZyV3BycWx1Uk9tVjlDYzFTeWE3eDU2OWVGZzNmOUNpaDZpTGlydXZCSF82dW1OamdIOXAyeDJadHNPV2tPenNSV3FITnFVWVhFYXpZSE5nTUF0OGNWV0tBdEtmeHhCVVVBMWdfVTZIMU5BQlRtYkVDdnluT0VPdjM4Q2NENEJCRTRIXzVoVVJ1S3lFREczZVJ6R25jRXdZc1RHLWJ6TEtfc1dwUkdUbG5tc19GQlZsZVhXa3JnaE80RUJFaEpJdHJxOUw3emdoMDQ0N1VHdXAtaVkzd0ZIOEVhR0FEU1JuUVBuZw?oc=5','اوان مصر','2026-12-04T09:03:32.000Z','checking','a283afa2a4214');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مصرع جدة و3 أحفادها وإصابة والدتهم في انهيار منزل بأسوان','المصدر: شبكة تواصل الإخبارية','draft','https://news.google.com/rss/articles/CBMiU0FVX3lxTE9VRmdzWk4tQWZZUFNtZTMxQWpOSjFabk9QaU40VWlzZm80UHJvemF2bkZsaEgxTzloZGpablgwMmZ2eVg0MG1NOTNMVWNBemVzclRv?oc=5','شبكة تواصل الإخبارية','2026-12-04T09:09:44.000Z','checking','ae237b69f5f54');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مأساة في أسوان.. انهيار منزل من الطوب اللبن يودي بحياة 4 أشخاص ويصيب سيدة (صور)','المصدر: elmaser.com','draft','https://news.google.com/rss/articles/CBMiSkFVX3lxTFA1TG9BdjI0X2FueU9BeVdyc2FMQ3ByZy1DNzJSaGZGWVJ6VXBwYV9SNlVGWEtuM1BtQTNjWldWSXJCNnl1NWtMUnpn?oc=5','elmaser.com','2026-12-04T09:18:23.000Z','checking','a28c2c7908bf8');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','من الصيدليات إلى البطاريات.. فيتامين B12 يدخل سباق الطاقة','المصدر: البيان','draft','https://news.google.com/rss/articles/CBMiYkFVX3lxTE5DelVLSFZzNVdvekxOMVBBcWpBa0tEUThUNDBxYkgyeEF4SERUSmNPa3VpbTZJbVl5V3hMbUh1X215QWxOcmd4eXNoLWwyTW5aSFMtdFBjZHRkRV9sc1M1SHdB?oc=5','البيان','2026-12-04T10:15:00.000Z','checking','aea3dc354c978');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مصرع 4 سودانيين وإصابة سيدة في انهيار منزل من الطوب اللبن بأسوان.. والنيابة تحقق','المصدر: النيل 24','draft','https://news.google.com/rss/articles/CBMixAJBVV95cUxNZzBzaWhuZ1U4TlN6dGVVM201bkJwOTl4c2NPb1JfQ2Iza3hLVGYtX1M4VS1KYlI1VjZNVVpwNFlGVVpMZVFsLVBKaXJQYVhMVFl2bkswM01Nenhwb0phSVRSZTgzbU9yb05FUDgxbUFSaWpIT1NaYjRIbTlzTUh2Wm1UbFJxdlROZ2k3RnMyb0ItMUJfb1F5Zm1tSDFfRTgwWWZaOHZkd2YyUEJfLW1wQ3FHMjdfV2FFUDBmalhhOVE5bThFRl8yOFUwdWIyYkRIRkV1aS05ZlV5eUJDcFQwXzlNLVlzZG5sMy1jc000NTRlNWM0M0VJNUN6NWJpT3BmT0VpUG1VaDRidEdSUmRhd3E5Z29iZ0hQdmhPX3hqQnFScWNGcElScTNWM3VXNVpkYlhQcksyQXpMMTV2c2VYMDhXSGU?oc=5','النيل 24','2026-12-04T10:24:17.000Z','checking','aa1b1d592d0d0');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','ضبط قضايا اتجار بالنقد الأجنبي بقيمة تتجاوز 3 ملايين جنيه خلال 24 ساعة','المصدر: موقع الموقع','draft','https://news.google.com/rss/articles/CBMiwwJBVV95cUxNOXFWdkFHQ19PTWxUTjA0bE9wd3VJdDZ5ZEU2WjBETWROUGZCLTRYUGlTTFprLTMzSGM5MGJjMW1lYW10ZkdzLXdFN3psN3V5b3MyVjgzbkdoOHpGVDRDWHZZRENKNUd6SDdiYTVVaTM3WnA3amlUWmp4WVg0bkZLWTBaM1BwWUxmdlU0R2dIb1RLenNEMGtQX0FVVE41RmxDSlJ2Um9RcUk2dVIzaFpkaUkyWDItUzE1WHFWWlhHMVYzUGlEXzc4RzRXM1BQQU04bW03TER3NXFZTEM1SVZ4MFZldkZNS3BlaUVCNDJFQWRQTW9PY2dJbmxSdFhQU3NEdFc2dWhwdDRySXZpVjNIcmJtbUEwTElXSkxHYng3UVJ6SE1vRXNkTlBQYlliVURsek1fRlIta3Z0Q1YxVjlqaHozRQ?oc=5','موقع الموقع','2026-12-04T11:20:33.000Z','checking','a6e585a4674e5');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','إحالة سائق نقل للمحاكمة بتهمة دهس قائد تروسيكل في الصف','المصدر: موقع الموقع','draft','https://news.google.com/rss/articles/CBMiwAJBVV95cUxPRGdlbnF0X0ctNFRCVEN1T29rTE12bXdseFRGSjJON1F5ZUppY3dQeGM0cTY3cFp3ckZJS0I2OVh0d0hoZkdfMFhmbVJLcHQ0Tm1pcGo0MXU1U25DNkx6WVEybXdxWTc2OEQ5MTQ0MjRoU1ZtVC1iZG92UV80eGxkVllRNU04dDJ5UHMySUJ3NHgta1psVWR0Q0FrRkRGb2xtVVh5c3ZIcUhUeUMwb29GSUhqV09zd3BocGxFRG1TTVRPRzBaUmZ3ZVYwT3g3WklaemJiU0NxZ3BSbVNRNWdJcEpyYlJNeDJJeVpudmVRY3Y1NjhWWHU1SW95cEpvVTFLMVBQSGRwS2JkLS1KYWJyMlB1U2N5QzYwNEdFem1WTnN3cGlmT2pVR18xem1KcjlzaS1QRUVWNGFHbXhLMS1NVA?oc=5','موقع الموقع','2026-12-04T11:20:45.000Z','checking','a72e164543187');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','انهيار المباني في مصر.. قتلى وجرحى في أسوان والإسكندرية | التلفزيون العربي','المصدر: التلفزيون العربي','draft','https://news.google.com/rss/articles/CBMitgNBVV95cUxPTnJxMW1vcHpJdDB3aDZOM1UxbWdza3EwU2l0dzJLbGxkbk1hQXRQckVYUXd2NHptRllucHowdFRWc2NtRmZLR09Ga01vbmhxaTZncWNOb2xoMnpRNGZHR1hPRDAybnl3ejktTnkzZC1McHc3VDJtUHRlQllFMlRoSzVxU29MOGdPUEExd3ZVNHFUZ29ELUQwVHBCeWp0ZDVsNVBhVzdzLXNJQ2RyWUoyc2Z5S3RtUHpLZERINFdnQmVLZTY2SVBKTWdUMldHSkdpRkU5ZE8wUVYyLVJjYUJrTEN4LWVLUkt1OTNva0V2elJtaUpiM1ZuTm85SnMwd0ZueF9fUGFZNmR5cWVOTXpVaW5aR3dVcGpRdEhyNlVGa2VJdVFCMHhyQ2lMNjhfYVVOQlppemtSSUZVenYyNEJic1hPMGtWeTQtZ2UydTc4QW0wX0dNUVRYRmlhOTFVQURTdi1YU0h6Tk5PQk1URk9qR2Q3RTZFdVlJcFIyLTBDdEcwQjgzLTZZNzVySjBVSkxBeFFwX01rOTEzNmdkaFdVQUpYaXlvUnBnUDJjamgxX2Z3bWJKVVHSAbsDQVVfeXFMUFNlN0lSZlQ0X3lBLVRoczRjbVRYM2JKWHBCcWpJclg3VEFJV2gyQnVPQ0RhNEdYelduaEVuR1poWG1lREFWVDRobFluWHZDYkJ5QWdlWFBmcHR0eXNEZFRkT3pkVEE3XzZXbm1COVhLV2VkVTlLX1EtVEdkR0xIMURUYTdBMUVNOHRtMW41MzJlSm96ZE1lS3F5aWY3X3h4MlNUM1RicnV1dUg4bGpieW41MVNHbUlKSmVkSXlub0l0WDR5S1ZtSVVPYl9TemVXeTVTLWtvMEwyTzVpMWxDV1BaeUFMOGhyTjlLclRwaDBNeGxteFUtQXhPeUVsbE1uWFFTVG5MZjk0UGx4Y1k5Q19oS2lTcFVCcFlEZHBZcGgzTS1KVkJOQmdqQjRGc3AzNVVaQjBaWXlhODY3Qk9uLTUtT3FBZDk0MVBMOHdWcS1Gb3UtbEowVjFlWkVWN0xGVUF5ZnF1eF9teTkxLW4xRmNXM1ZjVnM0ci14bFFBN0pIM0FXS2dIVk5NS3BPYWJDbnd3Ny0zSzRpTmZOUG84Q3BBeloyak9xVjZmVXh1ZlEwemFTclJzaEFrSXM?oc=5','التلفزيون العربي','2026-12-04T11:26:48.000Z','checking','a2554a4355bcc');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','شهادات تكشف تفاصيل انهيار منزل أسوان ونجاة الوالدين ووفاة الأبناء: "كنا نائمين في غرفة أخرى" -صور','المصدر: Masrawy','draft','https://news.google.com/rss/articles/CBMi_AVBVV95cUxOZmVtRUNEZWZaUTdBWDZueXA0VmlZRFpoMEphM25JVTFLVkJkc256a01HV1REb2c1X1Z0SlJ0dE9FaXM2WE9EcnJwM1FyUWs1cXhaRk1WZ2xicENwX0wzQ0dTSFlNTHdsUmh3bXNZSWg4TVl5ZmdWNEUxZU00UlRuVWZRdW1aQVFsY1dvQVl1cTUzdk16azE4dXJXaFdwdEtvTmhaNzloakxNT19Yc2w2SVZRVkRySERQQndaT21RbGVHb0VwSG92WFQ1aWNyRDgtREF0S3N1VnZCVzBxTG1pUGhDQlQ0TFBFdmN5RmpiU0tfSUVNQ1B3VDgxUG1PaUVySDRtOEJWSjhnV2xESkVMTENxWG1JSU9zSUlvclNtdjVsNTJ1cHV5T3Ita3hzX0MtRjZMSGMyTXNja3JBbEhtaGpRODduWlV5Nk0xejItUVhiZW1TUnhZZlExWFAyNXJiZ29GcUlGRGhMT2QwT2hSTHR0ZHFUVUJZLWZHUEFvZFpHZ3lrSzJBYzBaaU45enIzT2VjcF8xeVIteWtvU3JuWHhmbzVfakl4Ym0yYU0zUm1FUndVM0t5WkphN09nRUc0T2x0RkZ5alRZOVFBbFpXRF90dENmRkdzTFhLUzR2U2JfeGVuVnN3NzdGN2ZKQ1YyQ2hxRU1xVzNZSUR0VkVRelhrSWJxd3BpU1U5QmdyeGlvdVVmTmh3QlpIaDduR0tVVHNuVHVIb1dxbGh1eFl0V2pfaWFwODJRT0VGX1NENFJkTTVkREd4THZMcXpPeHpJZjVOZlNfbjZwU1hDVHpGYUpLRVR6c2d1SlVQVTgwY3g0NTRyeFlfM2JaTU9xQjl0V0ZqQTZnSnpzWGI4cUVMR1phODBmRGdtc1k5ZjU2NVJremY5LTdYa0hYbllJYnBWNFlvcEtCMTVxMDc1QlpNUDJyRTd1NzlwejFBcm5haHlVdVVSSWRXUjFpVms3blpxVWNDWk9Va1hwUDJWQUtlc0hidHk5V0VpaGFwN9IBggZBVV95cUxONDFqVldnYnAyaThXSDlZSXVmbGhad3VXaVRENVYtN2dOU2VESzRVcTdpUmVMYlY2cGJ6QmV5Y3FHVHV5MUhTQVpVRHVkRnVsYjRaczVqSVRuX1RIb0JxVGtFSTJlZHNqTk1rakJnWkw1Y1VZTGc2MGM0N3hXYWlDNFNnMXlmSFlxbXAteTg0QWpTSHZ3QUxTRlk0NTFCSG4wOW9QYkItTDdTTWVCQVdrTmRGV1pST3R3NzBCTVhPdUdUMVU3OVJQaXlhcjF4NlNxcklTWUpXNDZuRS1EM3JuQWpTblV1dEhrazdISnlIZ2dQRDFtVFJuZjY1bjhtYk5mckxkOTktQmxOVm10Q0VhNUlFT05kaEhMSFV2Y3pkM2tvVU0tdGE3RVBnZjZCWURnLVBNeG1CbEgwRFh0c0NhdTc3OTFZQjU3bmU0aHhiN3Y4X1VKUDlvM2hUeV9fbnFtY1R5UXRBRUtEdXVnZUlCVGNudGhPQThXRDJlWWZYX0xhZUlJR1htMHRZRF9vR3BEbnVVVGU2bWR3dURtUGllbklKMmhzTVZORmpnN09lQzI2VG5JLXF0WUNncFFZbGxzOFFSYlBXVjVkdHAtSnhkcWlreHdEMlc3RmVYaEpldW5zR1VVcFFMaDRCTmhuanRnZTJyb2RlS2h4ZUJERmpFUi1SbWtOc3otb1EySHpCelZLZVFoRHRER3k5NFYyYWNJZm5obEl6aGxJMmRLck1VVnJockFPNEZOQXJMbEtzeFkwcFB2c0VuWDFDYThMNFNWQ2wxX0k5TXBRTWdlcklXb3BIZ3NFa0V6ZmJCMWp5aDFCeWprSHhyaEV1Y24zekJJbWpSeUFOdzloRVhIckJXU2Y5MmdzZFVwVkFjdVZlRVNFVnV5em1lSTk1R3VVdGJBc01YNkZ1cWxMOGlQc3QxYUxDLUU1Slh2SnZadDAtOGxaU1daUnV6MVdtSFlYRW40SmozN0s0bVFmTlVPYUxqR3JyMjYwOEQtUzk0RWg5OERfZw?oc=5','Masrawy','2026-12-04T11:51:00.000Z','checking','a522dec9e571f');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','السفير البريطاني لدى مصر: جهود الرئيس السيسي لتحقيق الاستقرار بالمنطقة هائلة.. ومؤتمر شرم الشيخ خطوة رائعة إلى الأمام','المصدر: الوطن','draft','https://news.google.com/rss/articles/CBMiXEFVX3lxTE81bWlENUtGMGtLZW5xTkRHOVJrNnZHRFllX0xKT0xQaUd4YkZTSlM0azhXd2RLNE1yeUFIcDQ3dGhRa2Qzb0lxUWZteHBUQVBlcTUxVlNkRGMyeHJh?oc=5','الوطن','2026-12-04T11:51:04.000Z','checking','aef41d71e4b13');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','ماذا تفعل سوريا بعقوبة الإعدام وماذا تفعل العقوبة بها؟','يُحاكَم رجالات نظام الأسد في غياب قانون خاصّ للعدالة الانتقالية يحدّد الجرائم والعقوبات، وبموجب قوانين قائمة كلّها تبيح الإعدام. وهذا قد يهدّد مسار ملاحقة المطلوبين الدوليين الموجودين خارج سوريا، إذ يفتح حكم الإعدام الباب أمام تعذّر التسليم.

المصدر: درج','draft','https://daraj.media/%d9%85%d8%a7%d8%b0%d8%a7-%d8%aa%d9%81%d8%b9%d9%84-%d8%b3%d9%88%d8%b1%d9%8a%d8%a7-%d8%a8%d8%b9%d9%82%d9%88%d8%a8%d8%a9-%d8%a7%d9%84%d8%a5%d8%b9%d8%af%d8%a7%d9%85-%d9%88%d9%85%d8%a7%d8%b0%d8%a7-%d8%aa/?utm_source=rss&utm_medium=rss&utm_campaign=%25d9%2585%25d8%25a7%25d8%25b0%25d8%25a7-%25d8%25aa%25d9%2581%25d8%25b9%25d9%2584-%25d8%25b3%25d9%2588%25d8%25b1%25d9%258a%25d8%25a7-%25d8%25a8%25d8%25b9%25d9%2582%25d9%2588%25d8%25a8%25d8%25a9-%25d8%25a7%25d9%2584%25d8%25a5%25d8%25b9%25d8%25af%25d8%25a7%25d9%2585-%25d9%2588%25d9%2585%25d8%25a7%25d8%25b0%25d8%25a7-%25d8%25aa','درج','2026-12-04T12:04:08.000Z','checking','a158475cf8663');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','سوسيولوجيا “السوشيال ميديا”: السارق والعائلة والمنطقة والطائفة والنظام اللبناني','هذا العنف، الذي يُفترَض لكي يكون رمزياً، أن يكون خفيّاً، وفقاً لبورديو، والمستند إلى قوّة الرموز واللغة والثقافة السائدة، وفي لبنان هي الثقافة الطائفية، أصبح أقل خفاءً، وبدأ بالتحوّل إلى عنفٍ مُشرعَن ومكرّس اجتماعياً، يعيد ضحاياه إنتاجه بأنفسهم رغم إدراكهم، إلى هذا الحدّ أو ذاك، أنهم يمارسون نوعاً من العنف تجاه فئات لا

المصدر: درج','draft','https://daraj.media/%d9%85%d8%b3%d9%88%d8%af%d8%a9-%d8%aa%d9%84%d9%82%d8%a7%d8%a6%d9%8a%d8%a9-2/?utm_source=rss&utm_medium=rss&utm_campaign=%25d9%2585%25d8%25b3%25d9%2588%25d8%25af%25d8%25a9-%25d8%25aa%25d9%2584%25d9%2582%25d8%25a7%25d8%25a6%25d9%258a%25d8%25a9-2','درج','2026-12-04T12:11:36.000Z','checking','aa3705329698b');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','السفير البريطاني: جهود فخامة الرئيس السيسي لتحقيق الاستقرار الإقليمي هائلة','المصدر: اليوم السابع','draft','https://news.google.com/rss/articles/CBMi5gRBVV95cUxNQjduemxOVUpGR09XS2U4ZDFETm9IUXUyMnZTbFFiaDFmTmxOanIyOWVTSVRNR1JzX1h3cHgwbjQ3TGZOc2ZKQllTMXE4QmFGNzNYWm8tdm82TzRyTUk1WENyQlVVMEJYcjkyS2lRQ3ZtRWVTVURNUllwbV8xNVRQdzkxLU95THhSNXBTYnFTVVhIOTRhNkhWdXdzRWFXQVgzb0dVUXdpX0ZCblpfUjJEYVAwSFZNWlNoc2ZHUmNrUTAtNG5yaGM5am42bmdGNGpaUUJ1QVYzMWp0Vm5nVDd6dDY5Vnh6Q24tcGlSbmxmX1dRY0ktdGo3RGtQNHhRaWEteUxKeUhKTWRaVHdqMTFGWEM4WDVEWlZLSU4tX2RtVWpBcWpPcTR5TE45VHVob2lxTXBnNlQ2WmY5aGRxMWRVdEJNLW5oV2UyaEZjRHhORzVrNkpsTkkzNU5jTWRPOWlTYUxRbHRHUjhjYXNZbU5zSUh4NURmS0hNbndZSVlodUYxY3ZWbllFeEtJc0piYmJBQS1aaXJoOVl0dGRKbGtSYU9VeHlVWDZheHZuV2ZodUh2SFBYS2lyTkZRbFhtYm1VWGVPMjM5ZnZmTTFSYThoWGZHbF94QVV3RGRQcG0xUnI2QjZnZVhjVjY3RnMzX05sY1hWQXhZV2FFQzFRWHV0ZUxKS3AxNkFrUjIwWDltdzBPaGN0Y0VBQXd4c0dFYWgwb0FBYWFNcHJTTEhmdHdVdjVHdXo0TlhjNHRuUXN2NGxvRUpvQnFsdnZ4YjhVQVhQMmRJYXVnZUM2N08teHFVb000ejZGQdIB4ARBVV95cUxNQ2RTemN6aEtmMEt0Z2YtMk5BcEI4d2FrUVczWVU1d2lJR1FYUWgwc1ZFRlZObzlUQ19ycXpzYXFyMXJkemdCNDVMUzVoUTdON3dkUEdSVnZfYXhiY29NQW0ydXBlTGlPdHBqSnl4dzJsLWo1ODkya3ZoVHhvaDZGRjcya1oyMDM1NkFxS3J6ZGZaN25raHF1NFF6NDlnMkN0NkhSX0EtVmFucjBiOW5vdmtMX3VMOEczSmpEd2Z3REJHYVloTWNpUG05a2VHTmFwc2NIdjE4T3B5TTR1cWhSa2YtbWdnTVl1TEVBd3VQY0lBdFJ1Y2FFZ0h0aFp5UGhiZTNXQzBtWWtCMkhKZW9VSWxPUHpYTldPcVNneTg1d0FoVG1aWW9PdWszVi1pMXpZbFVHM0ZRMHA5UC1hR2xQTGYySWlZU3JsZ3dkTkQzMVdQNU5KMTM0WEU3R3A5UEw2c0FqVHA4NGNQaGZlU1NTVWZWcTBtWU1ENGRmNHdWWDNSWkNOcW5JTk9ac2huaDd4eHBJWmI4TzMyOEVQQ3ZudUhjcGVSb1cxcnRHWi1tc0gwaDdoTmFsN0dpWmtHOF9Oc2JJMm1rZUlwb3lNUDQya1ZpVnJqYnlPcnh1djRtYUo4WlpsQWtrWUlLZlhCSzRCNExjRkNXS2tPTW9LTWxBTEtrMnlsTHFZMDhwcnJZYXIxeWtlYVhZYWNtQnphMHAyRUhDZWVuLTVMM0lXN1hHZ3ZwSmpYSVNKOTJyX3ZMUGNQS05vel9OU2p4TWxZNXhWaU5wNE1lV3dsSmd4QWZYUQ?oc=5','اليوم السابع','2026-12-04T12:41:00.000Z','checking','a015571a231b3');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','من عمليات الإنقاذ والإسعاف والتحقيقات الجنائية إلى التعويضات وتسليم سيارات جديدة للمتضررين.. تفاصيل تحركات مؤسسات الدولة لاحتواء تداعيات حريق الوراق','المصدر: https://www.youlyou.com/','draft','https://news.google.com/rss/articles/CBMiREFVX3lxTE51UElhOXR4cWZzeHZqUHdsSG5FRlREdFJZOFFqVWRJNWJGOXowQ0tCZGpVS1NQVmhwUk5GQ0xId3djYmNX?oc=5','https://www.youlyou.com/','2026-12-04T12:43:22.000Z','checking','a1a188bb46c74');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','السفير البريطاني لـ"إكسترا نيوز": جهود فخامة الرئيس السيسي لتحقيق الاستقرار الإقليمي هائلة','المصدر: صوت الأمة','draft','https://news.google.com/rss/articles/CBMikARBVV95cUxPWmZRTTR3TXlZSDNvTGVwN1RuT055ZGhCd0tCT0NUWk5lMHRtdHlXMzVBVmlpUDZSeVcyVVZ0alZlQkwzUDRna3dDZkJPVWs3OE1odjlCNDVRRmZoWV85blVhS2l2YTJpRjdXbW4wd3ByZ0lqcDNKV2Q0QkRaMHQxNmlUN19aRlFOdXFJZThRc3V3U1Q1OTVBZF90NWtQX1JCRDd3TkhMZ3FQVnExZFdMbVBKcUYtcXl5VXpOV1ZrTkZSYUVJVFpRbWladm9iUmFsX0FOd3pGTHBjV1I2M1BkOTVhZnFkMDQ0WDRIOG1YVTU2Nk8xZlBBdi1zQm5QSmd2eTFWZTMxZVMyNnRTQlQ1RXl3Sm02ZnZOcWwzcUpMa01BTWVkcDM5ZXpDd0RBbVJ1cG5rRkllMS1zMGczX3Jyd0NqbDBscjlLZUxndHFCSWlBMERFVjV1TDU1a0sxM09ZckExZlp4cUV6VXUtc1ZUVnZXX3VGVWpOZEpuZDdrMGdsWUtkT0xTUS1jVW5HSTk4YmlGWU9yTkN2cUI3V0hFdjJlajNDNXVCSU5qRUtPbE5yc09qeHI4Wll4a0VST2FiekpwX3U0S2hzekhTc0ttUkp2WG9QcHMyYWpFZm1RRzVsYW11WWRhM1JjZEE3X0NJSXlCekVFME5BQ1NSeUhVN1VNRWRBS3Z4U1RrYXF2dDA?oc=5','صوت الأمة','2026-12-04T12:51:00.000Z','checking','a5ca849e61b26');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مهاجم المصري السابق.. تقرير: النجم الساحلي يفسخ تعاقد كينسجلي إيدوه','المصدر: شبكة تواصل الإخبارية','draft','https://news.google.com/rss/articles/CBMiU0FVX3lxTE5NREdiRG5XaEQ4bzY5Ul9xQmdySzF0Y3dZNm5TaV80emNET0U5YUZQOXpZYldNVnNlWVRJSHhMUzRYMUJFZFl2ZGdlelJDZjdONnBv?oc=5','شبكة تواصل الإخبارية','2026-12-04T12:53:19.000Z','checking','a24daaa9903c3');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','السيطرة على حريق شقة سكنية في زهراء المعادي','المصدر: بوابة مولانا','draft','https://news.google.com/rss/articles/CBMiSkFVX3lxTE0zQzhUa2R6UDNZdUlsUVY2RHg4YWxXUlNuNzVqOGUwU1V2UG1fLTkzdkY5ckx0c2hPbGtSTFNkSEg3SDcxZkhNZ1NR?oc=5','بوابة مولانا','2026-12-04T12:58:14.000Z','checking','a353a11e133f1');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','نوة قاسم تضرب الإسكندرية وتسبب إصابة 3 سيدات','المصدر: بوابة مولانا','draft','https://news.google.com/rss/articles/CBMiSkFVX3lxTE5vUnNBX1dRWTNfSFoyVFNidzhhTU0zeHBCY2NiUGs2SkZNTkJnanZQVWhoNExNX2NucHhpZzN3eF9UTHlHRzZ1a0x3?oc=5','بوابة مولانا','2026-12-04T13:07:29.000Z','checking','a8b08129548fc');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','هل الفيديو لحادث تصادم واحتراق مركبات على الطريق الدائري بمطروح في مصر أمس؟','المصدر: موقع مسبار','draft','https://news.google.com/rss/articles/CBMi5ARBVV95cUxQbEwxbHlwc2FEbzdORzVtYWt3alFMTERXb20ybU94RWFhQ1c2LWNaTVFrQWhSNkQ3cTZXc3hLTndpc0I3WlE4ajl3Z1NwX0JoOEE2ZjlmMkJwbk5sdmN2RXJUSmFFT3JBQ1l3SVpjR0hHVk9mNWtiaWZJRFEzSG1OQ050cTZKcF90VmpNX3hFa2E1LTFfS1BKSWlhdUFWYndrUnE0akJCUTNZZEhVckZxMlFPaEpISEtOM1lSMzMtVDdmRWoyUkM2WWZkSDR0LVZHd2otMmpyRFk1U2w1S25JbUZFSDAtTWRhSEd2UzFoOVNQdVFUZ1VWU3hKR3o2VUVGVmxVNnM5X0NRbXZyYzVhSnMwSDBZSXluWmFNWDJXNDhTLXhlcXFLMFVBQ3FDNXQta1ZuNzEyWjdsUDJGeXNJTkZCZUoxbTloV2hrdjJaM0NwV1lEMFdjNjV2bXpMYUlCaHctUXpiZ05JTVVFYy1aT3EwVzU4VTRvbzBEeVNZNjd3TDM0SDRNLTNzLTJReEl6UHBLbm1OYmJJN29qNUxUT0J0TmhwMzIyVlNyVEY1NktmbVQtWXRSd0FkV28wVmJwSXZkQ3V6OHk3WmRGM1FZQ0VDWFFqVExnNnowSktQbEkxY1pobW1mam4xX01QUXRwN3I4TWEwaU84cS1VZC1qaHFhVTB2QU5DS1BsR0dhc3V0RVRQaWxZdHNFNjFHeXZQeEdDMkV0SGhqQktyMlVmQzl1WWFBSHNLbjdvU1dyNHlNS1M3WVpFTDNIeFd3aS1XbnBzeThiVDBwWkJUb1JTeGpNMFQ?oc=5','موقع مسبار','2026-12-04T13:16:10.000Z','checking','a04e1ad8188c0');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','"منترك البلد أو منضلّ هون"؟… عن جيل يدفع ثمن أزمات لم يصنعها','كيف يبني الشباب اللبناني مستقبله في وطن ينهار؟ أزمات الاقتصاد وفرص العمل والواسطة تدفع الخريجين إلى الهجرة، فيما يتمسكون بأمل البقاء وبناء حياة مستقرة.

المصدر: رصيف22','draft','https://raseef22.net/article/1102779-%D9%85%D9%86%D8%AA%D8%B1%D9%83-%D8%A7%D9%84%D8%A8%D9%84%D8%AF-%D8%A3%D9%88-%D9%85%D9%86%D8%B6%D9%84-%D9%87%D9%88%D9%86-%D8%B9%D9%86-%D8%AC%D9%8A%D9%84-%D9%8A%D8%AF%D9%81%D8%B9-%D8%AB%D9%85%D9%86-%D8%A3%D8%B2%D9%85%D8%A7%D8%AA-%D9%84%D9%85-%D9%8A%D8%B5%D9%86%D8%B9%D9%87%D8%A7','رصيف22','2026-12-04T13:25:13.000Z','checking','a4fdb2c343272');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','من البرازيل إلى إسبانيا… الصوت الغائب الذي يقلب المعادلة الانتخابية','لم يكن الناخبون الذين خرجوا إلى الصناديق متشابهين، ولم تكن لديهم بالضرورة قناعة واحدة بالخيارات التي دعموها. ما جمعهم أنهم وجدوا، في لحظة معيّنة، سبباً يجعل التصويت أجدى من الامتناع. وعندما يحدث ذلك، لا تعود الكتلة الصامتة مجرد جمهور غائب عن الانتخابات؛ تصبح قادرة على تغيير موازين القوى.

المصدر: درج','draft','https://daraj.media/%d9%85%d9%86-%d8%a7%d9%84%d8%a8%d8%b1%d8%a7%d8%b2%d9%8a%d9%84-%d8%a5%d9%84%d9%89-%d8%a5%d8%b3%d8%a8%d8%a7%d9%86%d9%8a%d8%a7-%d8%a7%d9%84%d8%b5%d9%88%d8%aa-%d8%a7%d9%84%d8%ba%d8%a7%d8%a6%d8%a8-%d8%a7/?utm_source=rss&utm_medium=rss&utm_campaign=%25d9%2585%25d9%2586-%25d8%25a7%25d9%2584%25d8%25a8%25d8%25b1%25d8%25a7%25d8%25b2%25d9%258a%25d9%2584-%25d8%25a5%25d9%2584%25d9%2589-%25d8%25a5%25d8%25b3%25d8%25a8%25d8%25a7%25d9%2586%25d9%258a%25d8%25a7-%25d8%25a7%25d9%2584%25d8%25b5%25d9%2588%25d8%25aa-%25d8%25a7%25d9%2584%25d8%25ba%25d8%25a7%25d8%25a6%25d8%25a8-%25d8%25a7','درج','2026-12-04T13:34:01.000Z','checking','ae167f105b263');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تقرير حقوقي: حجب وثائق مواليد معارضات مصريات بالخارج “قمع عابر للحدود”','المصدر: علامات أونلاين','draft','https://news.google.com/rss/articles/CBMizwJBVV95cUxPald6RFhudkZmc0FxSFJwUVJ2b2FPNTdWSzJrNFlaazYzNlk4Rkw0Z1R1Vk53QTVHVlZvT0l1dzZwNmIzQVQwZFh5M3FWV2p5RHFFdlhscms0UXVFMEJCQjI5Q1RjS2xtVl9QSmgtQXY2YkpYRVJ5eHA4OW9GX1BteTh6bnc4NU5yUVdqRDB5VENYbDNEZzdBeEh3Z0V2Z19YVFRRR1VWNVVNQ0JUQ05sSFpzRkROcmJ3RWxVOUdjUmUyamZ5dXJ6dXVJOE12U3VBNWs4bEpZTmJZMEFHQjJFZkhEcXpuWjJhVFV3RnVqQWc3RE9yR08tS2FEbGhYNDFyMjRhWnJxa21SaGUxTV9jdzRyMFE0Q1NkUzctZHloc0ozeUdJaHBHRl9jNmtHdmxYaTR4cUY2TzZWUHR6cHpDbElJaUlodHFReGtJQW80UdIBzwJBVV95cUxPald6RFhudkZmc0FxSFJwUVJ2b2FPNTdWSzJrNFlaazYzNlk4Rkw0Z1R1Vk53QTVHVlZvT0l1dzZwNmIzQVQwZFh5M3FWV2p5RHFFdlhscms0UXVFMEJCQjI5Q1RjS2xtVl9QSmgtQXY2YkpYRVJ5eHA4OW9GX1BteTh6bnc4NU5yUVdqRDB5VENYbDNEZzdBeEh3Z0V2Z19YVFRRR1VWNVVNQ0JUQ05sSFpzRkROcmJ3RWxVOUdjUmUyamZ5dXJ6dXVJOE12U3VBNWs4bEpZTmJZMEFHQjJFZkhEcXpuWjJhVFV3RnVqQWc3RE9yR08tS2FEbGhYNDFyMjRhWnJxa21SaGUxTV9jdzRyMFE0Q1NkUzctZHloc0ozeUdJaHBHRl9jNmtHdmxYaTR4cUY2TzZWUHR6cHpDbElJaUlodHFReGtJQW80UQ?oc=5','علامات أونلاين','2026-12-04T13:39:44.000Z','checking','aa0be4bbce656');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','بسرعة 1400 كيلومتر في الثانية.. نجم نيوتروني "هارب" يدهش العلماء','المصدر: الجزيرة نت','draft','https://news.google.com/rss/articles/CBMiowJBVV95cUxOZnFENXZNbF9rUFJkaXVzZEw1aHd2MDNmSlZ4RkMyOWZiaVFfVndUVWxHNkdMSzBmWWFhWG1fZEVYOHc4M0FEeE1Hb21YRk9Sc0tQbDJBejg2Q1c1UHk2cHhNVWNwckVSUlY3eENyS21FLTBIbEdhZGQ3Q0dLOVFrb1hpWjZkYWhNOWlpd1EzUXppY3ptd1dPRVpkcmo5UW5DaDVnSWdGamFLaGRNQjFhdHUyUUZYWUVNR3VkOVBfckVqR3lhWlFjMlNkYjBZYkswdnNWMVNEd1BSUXRuc2pSWGFvZjVPaFdhMlVHdkZlYUkwNHJLaWFyYWowOWVyQlZZeFEzSzZWWGxCNGxxclMxbTZ6enRIcHFKN0Z6SHBmOWFYQ2s?oc=5','الجزيرة نت','2026-12-04T13:43:55.000Z','checking','a81b5363adf0d');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','المنهاج الخفيّ','هل نرى «المنهاج الخفي» حين تفرض الرقابة الذاتية والخطابات الإعلامية سردياتها؟ يكشف النص تداخل القمع والتجنيد وصناعة الوعي، ويدعو لمواجهة الحقيقة.

المصدر: رصيف22','draft','https://raseef22.net/article/1102777-%D8%A7%D9%84%D9%85%D9%86%D9%87%D8%A7%D8%AC-%D8%A7%D9%84%D8%AE%D9%81%D9%8A','رصيف22','2026-12-04T13:46:23.000Z','checking','a005a0811aa68');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','بريطانيا تؤكد دعم جهود مصر بقوة في قطاع غزة وتحقيق استقرار السودان','المصدر: شبكة تواصل الإخبارية','draft','https://news.google.com/rss/articles/CBMiU0FVX3lxTE5nQ0ZFdDFMV0ZmQ3UydXZTam8tZDZUZ2VqR1JEc3RHaXVRVVp6akZIM3Jpc2ZqbWhGYkxFNjBEal93OGZGSEU5dmxtMy1CN1hUZXhr?oc=5','شبكة تواصل الإخبارية','2026-12-04T13:48:13.000Z','checking','a2af5093b16b0');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','الكوميسا:مصر تتصدر قائمة أكبر الدول المستقبلة للاستثمارات في شرق وجنوب إفريقيا','المصدر: الهيئة الوطنية للإعلام','draft','https://news.google.com/rss/articles/CBMihAVBVV95cUxOdEVyaExuQjNuaGpLZFJkYS1VTHc4X3ZwN2I2TDhfMHRLVkdUV2h4QTk5SmVOMmJRQkJsajZCZUJUcnBWYURiN0UyRzBld2VQd2xnckZoOGp5QzkxcGZsMkNsQ1FyTFB1eDRxcWFJNm0yY3ZmWXBWVTVpUy1sbjQ5NENXR3FpQnR3LVRidWRRMDlvclpBbDAwOXZhSnJyYThFdjd4VlBtMWRTcjVqN3BCOTNOb0RYbjl0REYwY3poLV9IMGVXUUtpMGMwSGtHOEJYcU0xMnVaeEpqS25JNnkyNnlOQi1IS1NpQnFtd0pYcUtBOExuR09zUlpCWEh6SmEzR1VUXy1veE4xdDFnSDN6VmRnUTJMUm85azlPcTlJWUEwaHdPNHZtVF9lb2pnU3liQ2Z5dW1lQXR4WXltV0V3YkZ1eXpidFNhODJWTlJuNm93SWZSUlR1M3FIN2FDVm12VnFZUTlOejNsLVlpSVh6eG5aVHRiVFp1TnJIWExmVDd4cURvVWJINGtqNmUwSk1qWG01SWM2RVNwa2xYREQ3NkN4emIzdHdZNDVONUVsVTlET1BydTlzOWtuQi1ueTV3aXhDbVBGenFTVjhrd0E3NDNtRzJLTnRGRDdYUWc3UDdVbnIyb1VMY2g4QTRNOWNENnBTdXN4UzRHX1N1TzVRQnFWdFdkTUVwMXNjSm1zTDN4d3ZVMzVMOHNERkR4MjJhZGNoUW13M2tmZXJxUWZXMVRTcGlSMWhoU3YyUjM1OU1US0xsdnotRlFVSkV2bjlYVXZYU05LdFd5Z0JJUFJwc2U1VWNOY1p4WTRHc3hQQV8zOFNKOXNrWFdaekpyWjBZUkxtSQ?oc=5','الهيئة الوطنية للإعلام','2026-12-04T14:19:00.000Z','checking','acddb6b866a8b');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','"عنبر الموت"… حين تصبح المهن المقدّسة مأزقاً للدراما المصرية','هل يسيء مسلسل «عنبر الموت» إلى التمريض أم يدافع عن حرية الدراما؟ نقابة التمريض تطالب بوقفه، فيما يحتدم الجدل حول الفن والواقع وتأثيرهما في ثقة المرضى.

المصدر: رصيف22','draft','https://raseef22.net/article/1102771-%D8%B9%D9%86%D8%A8%D8%B1-%D8%A7%D9%84%D9%85%D9%88%D8%AA-%D8%AD%D9%8A%D9%86-%D8%AA%D8%B5%D8%A8%D8%AD-%D8%A7%D9%84%D9%85%D9%87%D9%86-%D8%A7%D9%84%D9%85%D9%82%D8%AF%D8%B3%D8%A9-%D9%85%D8%A3%D8%B2%D9%82%D8%A7-%D9%84%D9%84%D8%AF%D8%B1%D8%A7%D9%85%D8%A7-%D8%A7%D9%84%D9%85%D8%B5%D8%B1%D9%8A%D8%A9','رصيف22','2026-12-04T14:24:50.000Z','checking','abf9b9449f0cd');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','علوية في مجموعة مغلقة من الدروز... والتنكر ثالثنا','بعد عشرين عاماً من الصداقة مع أبناء السويداء، وجدت نفسي مضطرة لاستعارة هوية أخرى لأكون واحدة من المجموعة. عن المسافة بين قناعات الفرد وممارسات الجماعة.

المصدر: رصيف22','draft','https://raseef22.net/article/1102780-%D8%B9%D9%84%D9%88%D9%8A%D8%A9-%D9%81%D9%8A-%D9%85%D8%AC%D9%85%D9%88%D8%B9%D8%A9-%D9%85%D8%BA%D9%84%D9%82%D8%A9-%D9%85%D9%86-%D8%A7%D9%84%D8%AF%D8%B1%D9%88%D8%B2-%D9%88%D8%A7%D9%84%D8%AA%D9%86%D9%83%D8%B1-%D8%AB%D8%A7%D9%84%D8%AB%D9%86%D8%A7','رصيف22','2026-12-04T14:26:26.000Z','checking','a5086402e9910');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','«الأونكتاد»: مصر وكينيا تتصدران التحول الرقمي للاستثمار في منطقة الكوميسا و85% من الشركات بمصر تُؤسس إلكترونيًا','المصدر: بوابة التكنولوجيا المالية','draft','https://news.google.com/rss/articles/CBMiREFVX3lxTFBTX0p2RGxsTVZ4NmdZb3ZEOHpIZ3RMdVd1bzVRbk41T2xqOTNxeWpfaVJGUEFXSDBTS1hlN194cGMwYi15?oc=5','بوابة التكنولوجيا المالية','2026-12-04T14:39:51.000Z','checking','a54bb46c90caa');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مصر.. تحقيق موسع في اعتداءات على أطفال مدرسة دولية','المصدر: شبكة تواصل الإخبارية','draft','https://news.google.com/rss/articles/CBMiU0FVX3lxTE0yRk1lcE9oSjFvRnFJUWVwS2VWTHhuMzhja1FjeFJrZ2YyQ3ZGTzhwWjNXWGZ4UnFqS3hqbXdQUHFaY1NHenVaVHpPcHB3aE1vNXNn?oc=5','شبكة تواصل الإخبارية','2026-12-04T14:57:41.000Z','checking','ae418507aa8a8');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تحقيق رسمي في حفل عشاء الكرنك بمصر ومطالب بمحاسبة المسؤولين','المصدر: العربي الجديد','draft','https://news.google.com/rss/articles/CBMi5gNBVV95cUxNdEVNOTRlYklLdnhYRUt5R3E1YzRnLXV2cWVfZ2tuZmNkM21GcUlfcHJjeUg5UnVCMmJvLWtCYUI2VzlhU3ZoWU1laFpQYlhhNm9PN3kxd2U3ekMwT2RZaG5DYlR3YU93cG5UY3NQQ24zZFZ5Tm85d0RucEVMeGE2NlJqcFFOY0FQaElicF9rZ21VMzliQVdWY2x2NnV4RGs1US1HRFBWMlZXZ3FwRkdlYnRxa2ctLVFBOC1vSFVCRWp5emM3QUprc1VOem40MzE0SDBIdmd1OFpOMUlMRHQ1YkhNTHFQcjVUSDdfT2lIMElWV3R4aHdLNGpiSDNTZnJRZGh6Rk9QMXFjdFpPQy14UnJZa2dKSXdha1lIT3Vha1g0RnRKWWN2N3h5VmpMcFJpUnE2akdzbEFkajNLZEg3S3RiOEZSNWJtZW1UZzJMeXd0bHJmS1BfRUFqQWo4dE5MeVJ2OEIxc1M0WTRNVFlwbThhekVoNDN0WkpDV3VrM2xyYWo0aXI4d01jdGF1aTNDZ2FWS1Qwd3owUW5HM0ltSzkzQlNaTWNwZlNxOWZieVhsdDNxaHYyYjhDR2h5bDRkS0hkZDRuMGw4a21GeUZTWlBSUlg4c3cybkk5QlJEOXU2cG5scHfSAesDQVVfeXFMT3Z1eXJnNzVLOVFORzBranVIYVZwMEkyei1ILTBaLTR2SFluWVI0VmpBR004RVJDUzV0a1l4TEtzYTh2SnNpZTRPSWE3M1lQNjdySUtWUnAyRkhZZVFCbzdvZ1FjZXBvQUtqQzB3VzRnYW00bG43YmNxcTREY1A4enR5dWJRTWRaMkdpYlZlM25ZTFB1THJSVm85WDJFOG9tLXZ0Q19hai1udkRwVGlSZVlzQjRRWU93d01QYWFwTDNkVGx4NnYySkZGX09yMnpKdFRubVAyVnctYWE0Z3JiTUcyVnFfNTg1aWU4Z2MtajZYdVB3QlpZMGRrNm9COHJMNEpqdHpXRlduaXNyc1JEVHJlYTNwS3pqVkRPeG4xYmVEa0IyMVQ5bFJzY1NyVGczTHlfR3BpU2NQUlE2MEhEVUViMTZ3UUJETEJHRHZRREdlSFZiRUJNN3o5M1hKaGVtemVQdVJETlU2RlVsSGJ2S0x3S0c2S2hFVXVmRnJkM1hjYS15TVRMSkxtREIzY1Z0VUxVTnlHeHNXc0RfSHB3a08xb0xKTWVMZER0YzhVWTJjMW5xdU1xdHFaNVpLdzdfLU5DQVJoOHA0ZGw1YXduUFJEWUZjUGVudlVUMF9PbTFRdC1Zbi1neXBVcDA?oc=5','العربي الجديد','2026-12-04T14:58:44.000Z','checking','ae6d706aeb208');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','غرق التجمع الخامس يطيح بمسؤول مصري.. وإحالته للتحقيق','المصدر: العربية','draft','https://news.google.com/rss/articles/CBMingRBVV95cUxQVllwRno1NUs3bG91Tk1aV0EtcUtoQ0NlQWZhTUE0b3phb09FWlB1dmo3RGFuM3VlUGM5V2dfS3lhcnVSN0UzU2dpdnRNeUhmNjQtYVBpWjlaX1V3WmJkQkkxX2g2RldIWkVBMHVJbklwa0pIWUVPckNsaUZGa01zekR6RDFQNG9VMGZyaTFsdXhtT2E0TzN4U2t3Um5DaXc2VlhqVU1lS2dKZks4a0FiLXZwRUozdHh3OGZOY3dPTGVpUjhTakRxYTk4azJOeUFmNVM4dzBuY2JlOG9EeHZCQVQwVWpkLXd4U3Y0SmhRZld3VWp6WDhFdDhETmlpZ01UUHVOVGJadzlIcUp2N2p5ZTZXOFdxTXRTRXRGdVp5Z1RPV0ptR2lJdTlpMlY0UHdwWHJhQnBnTVIzQmo2SkpXeEZLS1F2dDVybUJVNFpaVkpvZEpiLUdtR0ZveHlJQnh5V3JhSmJIOGpZM05YeDlEYVhIdU5qVUtZaUcwSVJMZ1Y3UUJCMDlkTGwxLVQxT280S2tFM3V1bFRZdEVZQ2YxZUgyT3lzSDRrUkIza09EM21QdVdxUzB6cE5rSzJZdEZVcWxEZEdkSmZvN21uOTZ1bjR4ZUdXbDVxdVVVVGpLXzlHcE0tcFlTcXh4RXJncnZQcHFtWk1tWXNXWlNDaGc1MGN5c3daQzVMRHozV1hINTRGRlNDcjg0dWxxQm01QdIBowRBVV95cUxOajBuWDhFek02MzFpVmo3VXhGbnVCNHJpNnNMY1ljM240Z3ZMVzUtZ2JJTk1pWFZXWnU5RERyWGtmRHpsb3RvT2t1QVh3d3BnaXNsOUZQVlFFeGFMUW9MV2xUcXl5QlduX0pwNnFmSWxuOGpNSWtPdTV2aW9IR0Q2OWo3U1VPYm10T0ZYYlRVZGRVSTdJQVNCUHZDM1VaWkJXRF84QUthS2N3V215WGdOQWQ0WjNsem9XZGtOd24xb0VEOFFQM242VmRtdy1uNTJSendpQ2RTTEYxMnltMzJteUdsZW9IRHg1SnZReGNQOXg4aDVLUEN1UkRmelBYZWxfTE1QckNOVTl2N08wdnFLQ2prOEY0ZFU3amltV002RDdXSEF6VmNCRUFmdXl1Q2ZSWHJWQ1RkWmttNHMyblRDeUFRajZ6SjIyY0VPS0c3RExvem50YTU3NUxVTzBfNVFGcXIwbkw3TU5adEJUdFpKcHFqZVBLenB4bFNOVHZZQ0wzR2piT0NYaDdjQVZ0cG9JRVdROTlBMmR4a1ZlVG50VnVPOS1FbTdyazRkUE9ORTZpNVY0X2dMd3ZJR21zRk80Q21ja21yNmEtMnB4d29aSUNLcUFpZE01Rkg0elkyX0QybDJtdWxPdC1EclhDRUZ5dUNfZUxlLXNwbGE5Q0ZNUWpiTWdrcDljZUxLNTdRUTE3QUItN3FjRG5LRmlTdDd6Ymx3?oc=5','العربية','2026-12-04T15:00:06.000Z','checking','a61076c8b287c');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تربة القمر تتحول إلى مصدر للأكسجين.. ناسا تمهد لإقامة البشر','المصدر: العربية','draft','https://news.google.com/rss/articles/CBMi5ANBVV95cUxPalZlUHRRQ09aWGp3Tm5ZbURRYTU4R3VDT09JT1hkeXVWaTdmaG16X1BHclpXb19qeDI1SVNzNnpKWDJHWnd0bThOMmJzeFNkdGFKVEdZMFR1OHZ2ejdXd0tGRVZKQ1RuZWtFazFQalN0V0FPTW1CakZlYjFRRmlYeW9fdElVeGR6bEo0cGROV2NFcjl3d1Z6TlJ5bC1VT2pwS0tCWTU3RlFjRDFhQ1hCNWVyV1ZIWXVvTjBoOUVDa1F4LXR3dWZKbTY0NVBKaTczdmRicFJpNVlYZVk1NTZ4QjhrbmdJWExWMklNbW5EVWYzTWNNTFo4LUJMTjZuVl84V1RYbGZKN3kwMVJaalIzYzYtRnJuRUhwQlh4QkxtYjBCajVFdTFkN2FlQnF6NTF5YjE3azFLUEdGMHh3RWVaREZHU3ZrcWwtb29ZOEVIeXU4V2xWLWFxbEhDRkg4VVoyQ2lvQ0YtNGFJbmRwbUpsa1dHbW04NWk4UXZzcUZTZFFiLTROcnh2ZEI3QzVUMXZ6c3hCU2U3eU1NTlhaUzB5RjZhQmF2c2RPajlqakVrcXlCWEktb29BdFRqNjZmajRndHMtRV9YenJnVjF5Ni1VYVE1VWR6YnA5ZDQteTd2dElkRWVl0gHqA0FVX3lxTE9kQ1F3bmFjLVZmMDRJZUgzVTZTLVBGRFl2QTRfZERicTdPRVJXVmw2bl9fWVZaaGRPT0ZvUlJpWHp1aVY0ZDNxemhBNmZJUUZadTh3WkxQWFRXbmFUM0JTQzhvWVhpRHZNM0dVZVduUlR4NGhsMU5DeTlhaXptWGdNQ19oMEpILTdqRjMtWEN4bXY3ZDdfXzNIdlFMVDAyRGRMZi11Vjd2WV9ib2VoTzFzUzBybHV1TTZ3RmtmMmlaNG9FSER3LWZONldmX09iTzU4TG1CVFptS3ZwUnJaYkt0WllENEdlUVF3N0pGbkZibUloaVU0X0pLS2g3dHd2Q0ZSZlgwTEZQZnN3cEstejhiYzh0OE5lb2UwbFJSZ1h6dkZLN1ZoN0xVUTRGOVdwS2toWDA4UFZFZnI5ZzlVYnN0RGttMFpEc0xfVkEydnpJXzJOVGFWV1pYYUhScWYyM2FaZklHTEpPVnZiUnRzNHhtRVlZUFJKWVBaZGlEWVJlU3AzTEhkaUZWOHlrM0djYWpCYzkzakl5RXJJVy12bnRXd3o2NkhEc1ZFU3VuUi1ycUNkMmJPV0o1bWUyVWhqUmNNTnZhbjZaVmF1X25YWjdVV1F6Q1dveHdhZHEyYXplZ1NiUTFvdTNXbXc?oc=5','العربية','2026-12-04T16:17:00.000Z','checking','a91b5770fd6ae');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','نتنياهو يبدي استعداده لتشكيل لجنة تحقيق في هجوم 7 أكتوبر والتنحي مؤقتاً مقابل حكومة وحدة وطنية','المصدر: www.egypt-today.com','draft','https://news.google.com/rss/articles/CBMiuARBVV95cUxPNHNrS2hPS3lXamZWSDRMQlBnYUNQaExJWUFsX01TVmpkMHZsTHhBQU1Gdi14Nk56TW8wYmcxMFd1MndoaXE0cXBLb1R2MDJtSTdTRk5vTGVDRDhSNnN0R0NuVlRxbDJDb2hta004X3NnOUlldTg2TU94QnhLTi1CR0FBdXlYbzNwWXNfNDNsaTdHVGExbmdsdDBVeU9kdmRoR3d6NHhONWw4QjFwZ0tydm0waGlmR2JjS1N1T2RMekhsck9PX2s4b3BHenR6cmRlVjFYWTVNZ0dfdlU3ekx2SkJaNGhQYlNjU0hzWVc3dUxzVFA3by04ZFh6aDk2RGdMVjBpZVQ2ajhRWmpiZ3lXMzlKSzg4dHJpVVBSX0tPX3FiN1RqbldBOUl1QmRROHc3ZTJMOE5lc2MxLW1mZzE2bzJZaGJFMHNId1RzWTVPTzhGUVhHZEI4bm5Pc2JQR2RSZ0xYT0xzQUVPZlJTNmloZGZhSzVCSnlrejU5SjBWMXVjZFdsSFlyNVFERi1vVkNHZHZVWEp1MXBMTmFyLWFFT3RSanpQMVBxWWc4c3ZYQkdsYXBoQVZYWkswNC1SdzI1OXpCM0FqNTdTVHRGWFNmY2JPYi1GSHNMdUZPY21PVzZzQk9HeFZrdV8wdXhfTk9wLW53OXA3bGRKdUhOc0RVbGlvdXdnaG9MTG1neU1GaU1oRWducEJjc2lGNDcxNFNVMXNhMEs2N2REZ3JJR0UtVnNqNTlKY3Nq?oc=5','www.egypt-today.com','2026-12-04T16:26:00.000Z','checking','a62020575d846');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','انخفاض اكتشاف سرطان الثدي بالمراحل المتأخرة في مصر من 56% لـ 38.7%','المصدر: اليوم السابع','draft','https://news.google.com/rss/articles/CBMi0ANBVV95cUxOc0I4VE1SS2pTMWN0UmFkUFdyLUZYYVppUlhFd0hSTnVfQjhGbDJZS2dJOEVBOV92aGpDcUd4ZDJpQWtPdkp2blpsMXFmcS1nUjRYei1WdHJBazhJc3B1ZThxbzlZQ0NZMUYtX2thcHdjYmJjSTduMHFnZG85dzVXdUhTYXRnaUpGUU0zM2pUdnBZbG5JMWZ3WHB0UG1mNVF3MWFOOG5BSFpETXVfcXBGSDZpNHVucThDUmxvQjJrMGtIY3F5ai1mY2t2VkhBYkl2b0UybEg5QnZoQTY0c1hxSkxoT0tiNEJJMl9OMTEwdWZLeHY5M3JsNWNmcS1sbnZicl9mRGNuRG4zNEF5M185TVh6cmxhb2ZPVE9GUmwtelJXcS1heXhPMVZSYkdqRTB3ZHkxTG9qM0ZYeW1GY01OTnZCWFpSek1xZjdJd2E5NkwyMlN5VXBWR2NZTEFFQXFkek1IZ0JHVGtCaktySmVJN2NfaWk1Uk0zRFpjLUlRQjg0VHkxdEZTbEExSzR1eUM3a2pVV2hHVXNZTUxrWW9CeDNRSlQteUJDMURzS3lXVGpYNEc2S2Myd3JEdWZhTkRUTC00Mlp5V3FOX0hPdDA2RNIBywNBVV95cUxNVVBUNEQ4ZjdmZUVlWUlIRVF1YUR1UzIteC05VFhpcXVlZWlTQktmUXBOQjJJU0M3Z1lRX25FeWl5VEdQOVJVUDFlUk00MUdDRU1yUjB5MGFlWmRJdEVMX3VHWkNqdUI0U29hc2dueEk1Rzl5NWdqZVFqcXY2Qmg0eml4Vzk2Q1UtRW9wb19PalgxcFJ2eThsQnc3Wm1fWFNaYTRxNk5ZTGItQzZHc0VDTVlZQXhJbGtURGVVZm9rVzdzaWd1YWJpaVE5eV9WbENCbGhOWUlnU0lET2Z2YzRSa2dOQi1rSjBDSy02WWw3bWdzRVdpTm1icTA4Tkx2MUtkVUNvdTRPSk9oMC1OcGdoTUVvX183TFJYRi1mcXdzOS01WFl1ZnI3dzBSQkQzenpKV3NzdFJ1ZU45emlpZFlLZFVydHA4c2JwRWJtYjFTZXl1RGVxOTdZWnlZTzV2VTJqSDRLbzNFblFtZnpMY0tOdHBwb2VSUEJidXlYTHdGTXNIOTdPUkxLNzJnMEhYV3paMzc2WUkxcG43bFRMSlNiaW9XTE5pZGZWUFlaU2JwLUJaWGxkZFNyU0FCVWNNUUhySWI1MFNjXzRhUkU?oc=5','اليوم السابع','2026-12-04T17:34:00.000Z','checking','a172cf6e6473f');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','كيف دخلنا إلى وثائق «دويتشه بنك»؟','خديجة شريفة تكتب عن أكبر تسريب مصرفي للصحافيين، والفريق الذي يقف وراءه، ولماذا لا يمكن لتمركز السلطة في أيدٍ قليلة أن يتعايش مع الصالح العام.

المصدر: درج','draft','https://daraj.media/%d9%83%d9%8a%d9%81-%d8%af%d8%ae%d9%84%d9%86%d8%a7-%d8%a5%d9%84%d9%89-%d9%88%d8%ab%d8%a7%d8%a6%d9%82-%d8%af%d9%88%d9%8a%d8%aa%d8%b4%d9%87-%d8%a8%d9%86%d9%83%d8%9f/?utm_source=rss&utm_medium=rss&utm_campaign=%25d9%2583%25d9%258a%25d9%2581-%25d8%25af%25d8%25ae%25d9%2584%25d9%2586%25d8%25a7-%25d8%25a5%25d9%2584%25d9%2589-%25d9%2588%25d8%25ab%25d8%25a7%25d8%25a6%25d9%2582-%25d8%25af%25d9%2588%25d9%258a%25d8%25aa%25d8%25b4%25d9%2587-%25d8%25a8%25d9%2586%25d9%2583%25d8%259f','درج','2026-12-04T18:25:13.000Z','checking','a2c476044fb1f');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','أحمد خضري: الزمالك اعتاد على الأجواء في الجزائر ونتطلع لتحقيق الفوز أمام المولودية','المصدر: بوابة أخبار اليوم الإلكترونية','draft','https://news.google.com/rss/articles/CBMi8AJBVV95cUxPR2txOUdWZ2syTVQ3bGlTenRlME9wM2RQY0o3SXd0WVYtZEJTOGxZS1l2bzlIQTRKLXQ1bEY1MVpHdjNOZXVMOTRJcnp0Wkx0Skt0NDZXcVhuZ2tsZ2g2Z08yRFBTRDJwaE9NRXg2czVrUXVtejNQMGQzcnk4c0ZtbzBpcWJhLVV2cmlZTHhtdE1oUERPSGQ0Y2FVYXBFVlFZa2pVcHhrQjhaMEhTTVdWVVhPUk9uSGRmejdLa3BDNk5qaE9XRHB4X0V6ejJEeklQdUFoU19rV0g0SG95czJfUnlLTm1jUnZZUFJXWVFiWmNXS05LMXFCUnpia0dQWXVJNWs3MFhmQjhoamhTLTBlWktzaDVtdHFDOXA5UDBhbnJXanY0N0VtZEtSbXRDMWltZWZ5T2hUVGU3bXZqVVB2VWp0bEhDelZpbkUtSGltbGFQQnRMWGUzOHlXNi1KenFwSDZHU0EtSHRBMFVCVXRDXw?oc=5','بوابة أخبار اليوم الإلكترونية','2026-12-04T18:28:29.000Z','checking','aa3059a0e67b2');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','شركات الحفر في مصر.. جهود وطنية وشراكات تعزز الإنتاج (تقرير)','المصدر: الطاقة - أول منصة عربية متخصصة في أخبار الطاقة','draft','https://news.google.com/rss/articles/CBMixgJBVV95cUxNaFZzcDhzeVZhZVh3a2hrb2NoTndrOVlZNGVJQURZVUh3T3VUX2t5UWNsdVpzODQ0UnR3NVNfQnlaWnJCNFNMWkxzdUY2cmpnX0JYRmN0QWJYcVJtN3JOVFVrdERuaW1DUmhNYWtwaVNkLXF6c0R6VVY5SXY1cWZLWV9pOUdfUVh1YVhzS0Q0d1o4R2NtU3FqQ2VrMHRHXzRra2p0UjhtdEFEd3NMa3dGbTJPRnRpSV9PN3hhRkYyZ0JrOTNOUFIxQlBVOXpDWFd0SEdBVWgwdHkxcnJBMEpaNmxJVUlGaFVuekpKaTloMDNoamNOOFNHSnhjaldvY0oxRkVfSER1eGMtZXZrejI5c0w0LUNnVTdSQ1pMbEF3MG5Xd19zTmw0YWc3QlpxT1lBNEVxenE5c1liV3kyS010TWJTb0c5UQ?oc=5','الطاقة - أول منصة عربية متخصصة في أخبار الطاقة','2026-12-04T22:01:05.000Z','checking','abf32a40e8783');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','اقترانات بديعة وانقلاب شتوى.. تفاصيل الظواهر الفلكية المتوقعة حتى نهاية ديسمبر','المصدر: اليوم السابع','draft','https://news.google.com/rss/articles/CBMixgRBVV95cUxOYWk1ZnEwbkp6dkNURkZJcUcwRENCWTZWSElGTW0tRlJQR1RpUU1CM0duNk1UNDQ0MmVuVE1UbTkwR3ZEQ1FYX3pFWEViSVczSTFQaDBCeVNnLXdWMm9FanJ2UmhfdG1TSFR5NXE3VHlWX2RGN0pnSFlreGpCcjVmWWtwdHFwTEd4a19RWXFYSlJJbjBHQXpQY2xkOXRieWowYXNqQW5jdUhpd0xPWEQyT2U3MmlTRDNPODFjWENHN08yYmRyV2JCaThVdmNrREI4a01aWjdoVDhWdUV4a1lJVlFmTnZNU2xzYjBfRWY3Q290RHpWMGRtaTVjd0ZibEdrQWlDeTNXczV4bHFua3lkdUphaEJRaHljVmxLaUNTaDBOb0hIM08zZlB1N2hkMW01Z2pYcU1SUVJxTlFtXzNkNGt1REotQUdQU3RmbXNubVZHSlk1MnNDVWNtRVhWamZtamZyblF3N1RjOGFEdVhKNTlBc0J3ZVl0a0p4dUVJZTIyMWNBTUlMbmJRQzFuM2FHN2RsSVJvWFEtZC1pU210WFB2My1rNnlJMVh1Y3IzNExRQkJBUHBfZHdYSkRheGhWWWhfd3UzM3E1UUdILU1Yd09jVjNPZmpseGZWczJncklvT25WeHVuRVVMYlRUMDFvNHVJaWRzaS03dlp1NE5USUM5Rkk5MkR3cUg1elhqeDBLQjVsckxpQ3h5OUsydG1PQm0xeTdEOWlCTUZaYWJzTTNfQ01XUEpVcmZsV2c2eTNpN0VYVnfSAcAEQVVfeXFMTngwclZMNTBpQ2wwNWNmbFREbURkc0RmVUZwVkpHa3ZEQ0NBTV9PYU40WERjUVNsTjRLZmFuMHlnZ3BwT3FCTEFIWTM1aXdWSFhzS3c3MGYxTDhFUVk1LWUzdnoxekRpanBTOTRQblk5LWo2enRNNkVmQmdaODl2cTFwdWxiaFF0LUFZUDJxNnFVM2RKaVpQbGJoZTRUSUVxZkEwV2ZSbmRwVVNCNVhyWjlKV1BvNlN5ZEFpTkpKNGhoeGctRUtXQWJMX1RmYWxXeW01M3E5SnVVdXVQUVVRYnEwdFBzVlVGbkJheEh2MTRydk9XU1pZYy1pT1drTkNVWjFwcEZVelhOR0JSNE5sRG5mQmVxV3A4N21TMDF6UXRSeVlvbS1JS3oxckRNMEpsWTVTTFAxWjlGelBfUDdnUmVRbkx2eHh0bGRPX3FwNzJpOEhjbGhSSEg4QmVPRXVZUkFJTjg4VXhxQ1dKSEJhNEY0QnlCWmNacGRhbUNULXVXZ2FKSmNZREc0T0I3blVSd1RCRUppc05QOXd0eXVXSDVGSkd0bTRLTDFxT3RTeXhiTlRsREM5ZWdlSWVmOVQ0LUp0Tm1YX1U1TlV4bld1NDEzVWY0YndrbXJuVExlbFMtNk9nSDdtUlRHY3BTWC1Od1hISjBsM1N6eld4UU1QalRENkhoclJQSHhGLV9mRVcyTXVHZDZjbXVHakpHV0xvSEhYWWk5WFlJUUdBMW5FbjNENWFDN0V6REFxQ2FCQkRH?oc=5','اليوم السابع','2026-12-04T23:00:00.000Z','checking','a8e4c1e73281d');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','بقعة زيت تتسبب في تصادم مروع.. إصابة 8 أشخاص في حادث بمصر','المصدر: سواليف - والهرج للجميع','draft','https://news.google.com/rss/articles/CBMiyAJBVV95cUxQSThvUDdtM1FtSnF0WGh1TlRvSVl2ZUJOdFk3dWlDZEFodURRdjRrc21qMnVLMXJnR012TjJSX3NpSFcxOFF6aEtKLWRYYzdJRlhhVHoydEkxUVNKZXhkaUp3OUlta19YbzQxeWtfSUl1MF8yOXVaLUI2N2lSdnEwYmFhZ2xMaEdySHF3TmdfVjM0eENpN0xWVVNnLUo0emthMFdFamVBajI0Z29lWk92ZlpobHZFakozZzh2TE5vSGtZWHQzN3dPb09lX0xhT0VrRV9RVW4tVkFfSi1uLVNZRkxKT1hXX3BsNEdTMVgtMjNtcXEzX19sN0dmMHJBaGtnR0dQemRkeW1MakFjMWY2Z1pqd3BGWUFLUkpSb3c3dWZCTDA3TFhWOWswdlU2WTFsOGJtbnlldjk3aEZCX1ZHVF9YcUpDYUNW?oc=5','سواليف - والهرج للجميع','2026-12-05T00:20:45.000Z','checking','a6fc4142b64a5');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','اعتراض صاروخ باليستي أطلقه الحوثيون نحو منطقة الرياض بالسعودية','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMiwwJBVV95cUxPbC1Lai14SjZHRjl5MkZPem5fby13aE5ySHRIU3JndzlrMWZXRHR5UVM4amhjaGxtN0FkYldhREpiX1BybDd0cUUxVFFWdXlEQzdRQnBPNUxlLU8ybm9WMW9tQWN4NFV5M2ExWTktUFNNTVAyZDV2QW14NjlDS1dOa1lrSFVER1k2eWV4NlpQWVVhYzI0c0lhX2VUUkhLdUVQWF9GcTBSUnFyZGR4TlpuaU9mRGY3dEZaQW8wMndSMXNOQlVzSHl3QnV2eGN4Ym5xOHppQk5hdElERFlzZElxa3J3Z01SN1ZMelQtLTQtZjM3NENQNExIam1EczN3c0ZZazZpNU9OSlpqTmVtWXZfSnNWMTh4OW1sZzVkS2JvNGlHU3NkbFgzRElJbndjZFY2NDllUmVxOWNlMDhkU2V1M0tNOA?oc=5','أخبار الغد','2026-12-05T00:32:24.000Z','checking','a520d220e1039');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تعرف على آخر موعد للتقدم لجوائز الدولة 2026 ورابط التسجيل','المصدر: اليوم السابع','draft','https://news.google.com/rss/articles/CBMiywNBVV95cUxQSDVNLVZWbWtoU3Nsb3I4S3I5Y0tmbGJJTjVWbFUyMWNRS3B3Wm1QbkxGa2xpZ092Q19QcWNJYmJBNU9fQTUxbTNwSUFoTG5MXzhxR19tTVB6YW9qTFRPRzU5MG1yWXJkVnRVSE5ySy13MmJPcHIxWXdDYzRvRjNVZldhaWpmSGRxVldEOEJHWTVXc1Z6RUdZa3Y4WWpGUnlaa21QX1ZicEF2SkR6eDc5QVQwcHM2ZDZkV09meWdGMEdqQlYtcS14X2F1Y0J0SmM3emF6UENQRnZJWFNabVRlTEdsVGY5TDgwOW9Sb1h2U3o3MF85ZFEtQkpua3RlMmNURTF1ZWtwX2NVQm5RaUtWenA5NkVXREN2ajd4UFgtY0xCNEo3QUVwTmFVQXF6bTdEOU9PQnEyRFpCZnFFN0ZCd09hNEtDM3FlSlBoTC1wS2lLSHQ1WndJWjA2UUVVZkJ5ZTF5V1dFaWNJNFNTeFpBUGhMcjZtQk50UjhxbWtEdmlENUdtcE5WcnUyVmdRY28wSEgtYmF1NHlaY0hScF9MY3U3RVM1M2Z5N0wzTWtITnBKMVFUYlY1ZzZFa3hmMlFIYV9xZ3kzTHdBVnfSAcYDQVVfeXFMUDdydk56NldnNDdTR3JsaTI5SXBBX3BEZHJZeHRyS0NsTGV2ODg5emk5UUp1QVNkcnZudVlmTm5Iazl6NjNuQ1lBUllQbE5jNnNtNjJheHpFUnQ3dTVhUTNwUVltS09BLTdaWWIxc2JXcGEwYnJ2Y055Zk5VWWtJUUVaNTEtZUpoZUR0eU81eXdsQjhEOHFUMDJZTm9vb0dvRE9HWjJocnQtREpMLV9oREdGS0hqQVpraTRlRjZ0Z2FvYVIzVnNDcjNYTFRtQU5uVUFfbDI2VGt0ODBNYTBqVnZ6Q0hLa2lGbjR4ejNiMmRrSWhlSlZhbHJ6Z0hkZUQ4QndYWXFFTFhBWXdfNkhVbFByR200TnI3WVRUdGZla3M4d2M4VXo0UnRFTVNtdVJyZUM2OGgtdHF1TFFPOC1ZeXY3MVgyMlpxN21sVngwREVqQV9hQkp2MVRRTTdtYk55Y1QzMlpaa0lNSlpEOE1RX0F6Yl9reXJkUHllZ3NxV2xwQ0JZcUo5QUI0dHV2RW5mX1ZHeDlhek45UHBwdVVENmpDTHdqOVNaczBGdDNDOUZodE5zamdjOUM4TXk5VjJDMy1lME9wUQ?oc=5','اليوم السابع','2026-12-05T01:00:00.000Z','checking','a5647f02854ea');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','سعر توريد القمح: الفلاحون يطالبون بـ3 آلاف جنيه للأردب','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMimwJBVV95cUxQZTZnNEF1YzgzMXFWVENoeGktLXl1bWlkcHFhRzNPOUVLUFNyUlBHYTVfVzNTdmFnSzJCYmNVanZ0YlRGa290dnRkZFFWbkZzNEUzRGNmS3NkVFpsUlVTWEViS2VRNHhWd2ZaSVExQ2NDQ1JRVXVrN2ljWU03TlJkNGdNV2FJSUE5X1VPeDRDcERxbUJJSlhNQ3JxVFpVLTI3Mm4wT01ibVgwQlhzRGtSR2xXamRPWFB0VjhlcEtMLUxoSVpRVnprSFFET09iLWg3NDAwQ2ZZMFFDVlZ6Y1FnMF8xREJhMEJ1WTZxRkU3WHN0eGxUREZpUjFLUkRaUExuel9pSU50OHFuWjNCQmNNVFBUMnY4MlFDSDFn?oc=5','أخبار الغد','2026-12-05T01:22:04.000Z','checking','a0ccdb1227c74');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','الموت يفجع الفنان أحمد رفعت في والدته.. ورسائل دعم واسعة من نجوم الفن','المصدر: اخبارك نت','draft','https://news.google.com/rss/articles/CBMipARBVV95cUxOV3U3dFgxUEJsWjQzaWlpZ0dGd25QVnN6WnZ3ZnpzcV84Z3FDZnl2dkV2LTZRZnlodUx3bXc1cnAwM1JyT3FpNjltR3NLQ1ZUMzYxaGh4WkQzaWdQTGtHbkNwNnJFTmk2cjZLZWxieE9qcWJhUlZDamxITnJNSFFGMFV3aWlScFNvbF9DUzdQNUtTSG9qZFR4Y0dLQkllazdJQVRFSDBOaGM5X09yS2ZQVDZuTWxkbW1PbjVlM0oyNENrVmF2Y1hqY1ZLSmc4Rkh1UUZEcFJKRWdoZlNDUllaR3dqRy1iYVBDNGNRaGVERncwYUY0MVp5cUNnVXQzZWtldWM0bUlNSzV3OGw1NGpHRmQzT05scmxMSmx5UjZsdEs2c1V6bFlCbk5YanFHVzh2WHJOaS01LW92YUQwbm1KT2hkY2U5TVNyc0h6U1dqdFB3VWQ1T1pZcDN2R2gzOFVEZFVrblh2cDkxQkdvck1SNWdLQ3BhaEtVbWJZOVhldWtObmdmUGkzU1F5WUhGNVlrY2kzbmgzai1UZnhRbVBaQXZJczdjaHR2bFRyamtzRTJ5SHBIQnI4ZDdpdjlkNnFiQnFMNlFxM3hsVENuOVhrTm1OVzNQUTVmYXR4d200YV9MdkNfeU1HUy1QZWNlcGJtaG1FRE9RRkZERXVxQUstWnNjdVhCcXh2RS1xc0xWMk5rQzNOVXA5VHk2Y08xM2N3Wk1QTA?oc=5','اخبارك نت','2026-12-05T01:49:34.000Z','checking','a6d6f215049ac');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تقرير أممي حول السودان تقول مصادر إن البحرين منعت نشره مجددًا','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMiigJBVV95cUxQcGNxbS00Y1dJZ0daTVc2Y0VkX1UySHkxUXBSODdSV0FhUmh1MzZPYmFab3lkQmNmUVluUFlkTlpqMmNHdFd6R0stcFl3Y1hyajVPU0hFTnl4TVJ6djZUU2lwSmFvNzB1WURxQ0tzQ1JINUpTOGhtUjlobUswM1dPRHU0VGtHOWttUzgxVno2SmRKdTNDUXNyRWFoUzJpcjFLVml5ZW9ud1dwTUlKUzRFb08wYldlRTNvZkZMc0pfMkhKOGR6a2hKLUlhM1JsYWRfUHdjeE5hNTQzQ3ZfX1VfZnZONDB3bFl6QktWY1htSmtsTkJEQ3liNHpxT3J3VWx0ekhLSTdjNmZDZw?oc=5','أخبار الغد','2026-12-05T02:12:13.000Z','checking','a979d4f689190');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','احتجاز رهائن في باكستان إثر هجوم على موقع للتعدين','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMimwJBVV95cUxQVlg2dDY4Qkpadnl5T3llZFRJeEpYanRpZXE2anR2MkJhakhiUS1rNks4cGtzQzFFQW1lLW0wSlZYcmUzMDBrQlVfM3Bjek9JZUZSR1NidW5SVlFLd1VXSy1GX01vUmhOZ2lRYmpLZXpaakdDcmUzck9DTEwtRmVaMHJIMEM5OWtvN0tVVGpTczMxdmJ5Tk5uUlNtRVdCMWRWVl84V0xFYjJlSlNwM0JSdUhUdzNQZnBfUTBiT0lva3hqa3AtWURnbUtIaHBxaVdtY2o1TXVpcXFyYkd2TUhNTHNseHE1MHlYbzh5TWU2ZXJSc3ZCQy10RnNjNkFlYXRacDVUOWJIX0FSc2RzdmxvTEluVHYwVVVqZlY4?oc=5','أخبار الغد','2026-12-05T03:52:34.000Z','checking','a82e268bc4a4f');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تعرف على سعر الذهب في مصر اليوم السبت 5 ديسمبر 2026','المصدر: صباح مصر','draft','https://news.google.com/rss/articles/CBMiugJBVV95cUxQUldJZVlJZkZRSWpyQ2t5cEtoYnF0eV93R2hzeEN2ZURZSVVXejBPQTF0WVBCNXByT1lsSEdYWnhiN196NXZmUHNwdmkxUmlibE16Nk82bVpETF9kUDVtTThMOUVETGJob0p0aDhBVHY4RlkwSGZ6MHU4MVYzbW1Ea0dheko5T1NocEVQUm1Ka3JLYmE2dWkwZWRnV2c1ZW1DWGQzMmFrYk1rdUNhajF6OXc5YTY3c2w0MUFXTFRxaWFnN3lCZUdvbDhrRkdQakUyV1J2SGwzWXlQUW1IVFZVUW8xZk10Y3dlaUNNREFsemc2d0VKRVJrb3FISmFZdnRZWGFUREhER0VJd1lxcDhRRVVPTnNQVnpRSjNENlc1NjF0V3E5elNjUU9wSHB4bTdtVlFGOUdraDRJZw?oc=5','صباح مصر','2026-12-05T04:00:52.000Z','checking','a6edbb3a8680a');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تقرير عن الاستعمار الداخلي في قراءة الصغير الصالحي لتونس','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMi8AFBVV95cUxNeURSTGV3V3hMekVsTzZpVV96aG8zVVlrYjV5UUJYSTFOSUdWcHdLbXdwM3NWZXNKd2JQT2Rfc0JET3RCdXR2aFRjM3FsNGJxOUpKTEdvUkRvNDBQRy1rRDM1RTZxODgwRHVZSGJWcVluTEk1Y3otQlVMWFhKWUNzbFQxdUJZaWdUaWhGemZlMEVpaklHZzVRMEF0eF9IYVdMVnFGUjduQ01CZS1DUkdwLUVNNG5vdDFVa2xja0VrUWt1dEpqdU5maG1rU1A5VFlEOEdiQmlGUWE1ZnBpZTg5WV9mZ01EblB2SzkzWnI1VTY?oc=5','أخبار الغد','2026-12-05T04:41:53.000Z','checking','a23f9785c85ee');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','"عادل إمام هيزعل مني".. أحمد السعدني يفجر مفاجأة','المصدر: العربية','draft','https://news.google.com/rss/articles/CBMilANBVV95cUxOTHdQV29jaGh4SDBINzJJMHFLZVF4ZWstdkloUDZud3h2aGgzMkxBS0VvaU95RGpKLW04aWFJSzZCN3dwbmNEN3VETXJhbGxhdVd3cUIwWjdPcnFwMmJUSFBrYlMyT3U1QldlTmh4X1NubWhILVJocHlyTUtZT0Z0bnlsaXRualdoRGFURWkxUllaUE5LLWJ3TnIxREIxNTVvT2FhRzBpaVBSUFhBY0dpZVQtNG9meGVncUxYRk5CRWdKRDBHcTFyb1ZLVkt3blRnV0RoeENWUUxkbEZwNmluQm16eEJuRnJvendpVEdUTHpkOHF6bEw0RzNuUDJNNEV4UndaeW9WanE0RGFpdGtBSGpyWkxuMGxILWQxaWhiM3RPelRqZDlUZmRGYTNIU3FBSXBOa19ZbXdTX2hpUkMyWlE0bWFpTFNIRjBJa21HMUNaREFaN0dZQnctckZJV0xVblVERVk3U2hZVG5hclV3d0ZOYW9yZWpUT1pzN3Z5UUhFS05DemdmWDF5dGFKUHFTdFgyOdIBmgNBVV95cUxQSmt2eUhoWFdVZUVfYUdXc2FZTE9xRGJhM3hTM3pnYXo5THM0QXBFeVB0WDYzOE5HOE5iOUhheXFTQmdOQ2pfZGZMQTRuV0ZuWTJqYzdWZXo2WHRtMTRfMmRTUjZ1V0hWaUxOZDJqNFlkVFhac0ZQS2x6X292YkNDQjVObkRkbzAxekt0MFBVX3NnWWltQUJ5eVM5UW1tTFM0NmF3NGtMcVp4eFBwSXl4MkhXN0J3b0FRemxpWGQ2M3BNeXJPczZKd2pHbDNpZXRxRTAzWGN4dnhRTHowYUJhSFBocXU4SDlkMUV0VDFDRnNDYzJTUmFBbG9RRzVUbmNvWThwUUxnU0o0dXl6T0k3U1VTUFBaZFkxWnNBZTNndktJcUlXT0p6TTJpa010VDNOTV9wSTVPdWtqZkpuckhKaV9wQ2VVQmhPTi10T19DOS02TjN5NV8xaU9uelMwcUl3d3RyQXJjOGN6UXNsU3I3bFVkbkVoeUVua1A2WmZERVk1cUNvWFRLN2RObzl0a0ZwcGYwVjZ4MGplUQ?oc=5','العربية','2026-12-05T04:52:00.000Z','checking','a35f3923b5f65');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','اتصال أمير قطر وترامب يبحث خفض التوتر الإقليمي وأمن الملاحة','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMirAJBVV95cUxQdzFKblVKY0cxWTZ3Z0U1bXFMWnVIZXRWd2RwOFc0eVNGa2VnVFQ0ZXJjVEg4RVFkbklEeGQyWEZMRDRlam5YQWxMNkhnVEMzYVhXQkZ5QVRYQktiSGU0SndISWJoaE5DdEFzbVhJNVh2dkR1dGFqUGNWMnJBX2FscjhZSFhnc3p0aTNpRThBVVVUOTNPN0dMZDZwbEpuNVcwMWoyeGJZbUZfSk02d3QwVnhnZEdXZkF2enNWdUczXzhjVmFaRTl3R1V1bnVDNWkxWXgyOFhBWXBkTmIwbDNnRG12SUlmU2pmRmY2dnhCMUs4UDAzRkVLM2xKdmRoNmUwa1NhMDU1bUNTMnAxTmFkdTZyem1oWWpfYTllb2JWSEtTbXFubEZ4eURVWFM?oc=5','أخبار الغد','2026-12-05T05:32:41.000Z','checking','a394c8abb66b3');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','طقس مصر الأحد 6 ديسمبر 2026.. أمطار على السواحل الشمالية','المصدر: صحيفة الوئام','draft','https://news.google.com/rss/articles/CBMiogFBVV95cUxNd2lHbUJRTlJsRVdhNUJhR2twMkl3UHR2Nkh0Y1luYUpueXFCYmtUWGRGYkxjaVFxRTZPNnIwV09rdEN5NlB4TjA2UTZKQmRCYk50aHBGbjlCTUJWbVRQQ2wxWUxPSzA3Ukk3dGVsMkgwSlh4UVVacHFVWlZHMHhVZTBMSUhfeWo1NVJOSFV0MGpwZGx0ZzlBVUdDSjlqNDloWkE?oc=5','صحيفة الوئام','2026-12-05T06:16:55.000Z','checking','afe8539b84fb9');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','هل يواجه كوكب الأرض انقراضا جماعيا جديدا؟','المصدر: Alsumaria','draft','https://news.google.com/rss/articles/CBMigANBVV95cUxPdTY4elExRFlYdzY5Ung4aEIwNGRHT0RNbUFZUkdrVVhldnR5bmRFblZMV1lrVjJubE5VY2MwOUo3a3Ziam9MbVd3QmxIV3hvUEQxTnNGMXZvWDRiNHVRYnRYNkpfV2RCN3BpM2tpS2Q4SEJwZ3BreC05N0F3RjgyaHBDV1FLenB1VVFzcUVNSU1qLUdicEhHaC0xaVdEV2xpaWt3bTdDOWpBUElhSWFHT0psM19TM1lRakNFQTNjRXFTdDZFMUhyUWloUmFjVEtYd1U2MEhqMXQtSng2OEo5SVJwTThTMzAzZWhYSjZMZUxfSjBIWWp3TnFtN1duRWVuSkxNb0xGRFFZV2ZRZEZWV0tmLUtPcklaRlh3dEk3TnlSSGJ1RzFxMFpzcl9jdDFJR2dENTZKdkU2ZHN3ZDdvT3Y3TUVIanVzMHdma0JYT0V5WmNraWRwMW5YQlZrWi1PUF94VjhMVVdPNUF6eTNNVklLam5ldEp1MGdMV1hWWVA?oc=5','Alsumaria','2026-12-05T06:26:09.000Z','checking','a06a3c9f9dd71');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','في ذكرى وفاة ناهد فريد شوقي.. حكاية ابنة وحش الشاشة التي صنعت نجاحات سينمائية ودرامية لا تُنسى','المصدر: جريدة عالم النجوم','draft','https://news.google.com/rss/articles/CBMiwAJBVV95cUxQQnM5R1lEVGN4QlFaV2I4cU9FSHNiMTZyVDI1X2ZkZmZ4QlZ4eTdsR0tKbFF2OWxHYjNGeVJ0dHRrdi1oVkJyc0dSTHBwZHVVMm1Tb1N0MVdJWm96c1FnOGFNc1QtRzdBQ2ZhNkVLOTE1LV9BeENXeGJ5eExMVURzcVpYeXZ5OVpRYlZ2OWtjRGNCS0VnRW9HUFh6SFBRNjVBYTZLRXJpRHZSaU5BWHVNTkJGcnUzdWxTZWRlYWY3LVlPMzBFTFViUkNvQVU2aWdDV1ZPTTFTTzJwZ3lYYmlHMG1lTHdXcWRtczBqWDk5MjJfNHRKcno5ODFYQ0VObWpCRnBvbW9TRnBya0ZwbHVCb0pVOUhhZ1d2Y3RkeUN5dzNZUVlPSktxXzFxRHR1M1JESzBQYUdnRWlEcy1MXzViNQ?oc=5','جريدة عالم النجوم','2026-12-05T07:00:35.000Z','checking','ab27b25925823');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','نفي مدير أعمال محمد منير يضع تقارير العناية المركزة في مصر أمام الشك','المصدر: شبكة تواصل الإخبارية','draft','https://news.google.com/rss/articles/CBMiU0FVX3lxTE91TTVUVm5TVGJFRDdBQkttcXhWX0x4dEd2ZVNLYXk2MlFGbzZ5V09ETUR1T3FVNUw4TjdJeVhyRncwNGRUcjF3dUg5WC0xRzlyQWNv?oc=5','شبكة تواصل الإخبارية','2026-12-05T07:13:06.000Z','checking','acc1f2578da46');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تعيين مايك والتز متحدثًا للبيت الأبيض مطلع يناير 2027','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMi1AJBVV95cUxPa1ozelZ0emlTR0g3ZWlJTjRRRmR3Z2JWaUphZVpiVVJWU2M0UGtkQnBMckpNMGlGc0hQTFBkUlNSQnFLWmJDY2VyLUYyRmQzczYwN3pKWWJ5YW91Rkx0NERBQ1A5Tll5UUp0dWhMN3ZlX2xJU0pZdlZPaXhydU15bVhlRGoydS04LUlub2twSTlWRzdOQWNoajRuZmVtVVFfVlROME1yaG81S3ZHMWdVb01SVzNQZWJUcndiZW5Sc21CN2lSMHZwc3NRS3d6QmlDMGRBbV92QWJGUGs2aC1qYWVNSHFJSXdPOWIwd04zOG5nbUhkX1lxWXNwVE1mbVZnUmRxV2NuYXBTbnh4M3hQdm9lZEdyb3BEdGJaR01UdmNRaEZ0dnRjNENuUVZBYXJQMU4yZXllZVc4a0dsOG9KSkotRy1tZGgxdExMdFhwNkxsempT?oc=5','أخبار الغد','2026-12-05T07:17:59.000Z','checking','a5bfa5db6e63f');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','هجمات روسية على كييف تودي بحياة شخصين وتصيب 17 آخرين','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMiwAFBVV95cUxOLUJPZS0xZ05adVdrOENqdGQwOWg2RnozMldCMHNKRkZtVDFxLTRyT0sxVHVvcFFJbzNFWjFKOXZtVV9OSzhRWjEzSDlPdW1ldDhTZGp4YVFIb3F1aEVlLXZ1ckVhOHRWVy05M3JnTzRQOEVjbndBdkNaSXhJLUg3QlFTZVRaQ0RfQ1hfSXpGemNXdEI4SGg1dkh6RXhBNzBCRDZTRF9PdFM3SExJakRMUkFvUXJCRlVCTlczb0tJT2M?oc=5','أخبار الغد','2026-12-05T07:18:09.000Z','checking','a5452d1c10740');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','"المعكرونة بالبيشاميل والشاورما" داخل معابد الكرنك','هل تتحول معابد الكرنك إلى قاعات أفراح؟ حفل عشاء خالف ضوابط حماية الآثار، وأثار أسئلة عن الرقابة والمسؤولية وخطر الحفلات على تراث مصر وسمعتها السياحية والشفافية.

المصدر: رصيف22','draft','https://raseef22.net/article/1102778-%D8%A7%D9%84%D9%85%D8%B9%D9%83%D8%B1%D9%88%D9%86%D8%A9-%D8%A8%D8%A7%D9%84%D8%A8%D9%8A%D8%B4%D8%A7%D9%85%D9%8A%D9%84-%D9%88%D8%A7%D9%84%D8%B4%D8%A7%D9%88%D8%B1%D9%85%D8%A7-%D8%AF%D8%A7%D8%AE%D9%84-%D9%85%D8%B9%D8%A7%D8%A8%D8%AF-%D8%A7%D9%84%D9%83%D8%B1%D9%86%D9%83','رصيف22','2026-12-05T07:25:26.000Z','checking','a93466a6306fd');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','تعطيل الدراسة في محافظتين بمصر مع تقلبات جوية في 9 دول عربية','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMikgJBVV95cUxPNWJUTWJtV0I4dkpXdTAwNHFhQkljc3FLeHVMU19WR3RJRzFKRzBzU2Rfek01MW9BOTg0dnNGWWpxWVZxVjVsOTBXQThxOExQVXpqZS1QR3kwQUp3bzVUUnRhSjJGY0RYM2VNN05lTk1tWHk2XzJkdUp0SGFSeGdpWXBkQnZrVzJUVXBDZkUzMDAtbFZBM3FfUGwySGQyd21tYi00eEZNZEVRZ2RxYU95VVRKdUEwSU1XWWxoSjR4Q203SUs1MW5GTTdBN0Q0M09sWFVwV1ZYanVRVGlKYm1hYkhEMEhDSERIWHRkWHVzN2RwNVNNS3piUzFmdko3WU8yc3NTVW5wYkYzTkVROFFQUGN3?oc=5','أخبار الغد','2026-12-05T07:51:52.000Z','checking','a0eb93ca1f78d');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','فن 2016- صغيرات السينما المصرية أصبحن فتيات بمرحلة الشباب..من ضمنهن ابنة أحمد زاهر ومنة عرفة','المصدر: FilFan','draft','https://news.google.com/rss/articles/CBMiT0FVX3lxTFB6VXBZNXRxcy1Bcnl5M0hUUmtqdzlhREdnYkhZZjgwMDZCSXMxT3JLQXRvY1hqWE1xWmxVNkdEN0tPX1kzQ0M4aDU4cUZmSGs?oc=5','FilFan','2026-12-05T08:08:15.000Z','checking','adffee6735725');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','وزير الري : دعم مصر لرؤية المياه الأفريقية ٢٠٦٣ لتحقيق تطلعات شعوب القارة','المصدر: أخبار الناس اليوم','draft','https://news.google.com/rss/articles/CBMiXkFVX3lxTE93WkYxNnl0aGJES01JMmtoekFRT3FzYUFFX3E1R05ISzlqbWdDX3Z6bEFkTlZrNEg2QVJjUTRIMUZCUnhZenZoUVNURF9LekJUVURBZHZJMEtJNGlwUVE?oc=5','أخبار الناس اليوم','2026-12-05T08:20:17.000Z','checking','ab131fb1f8cd2');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','في ذكرى ميلاد سامي فهمي.. حكاية الفنان الذي ترك بصمة مميزة في الدراما المصرية واختار الابتعاد عن الأضواء','المصدر: شبكة تواصل الإخبارية','draft','https://news.google.com/rss/articles/CBMiU0FVX3lxTFBrMDEwT0YxNkVpcXlDRVo5T1pmU0xXcGZ2U3BhWDlFV3o3YWZTQk01QkxCSGpLcG1TaWEyb0JUbjJNeEN1ZHZCM1lrVVg5eGJRQ1l3?oc=5','شبكة تواصل الإخبارية','2026-12-05T08:28:53.000Z','checking','ac9bdc22413bd');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','هالة صدقي: أحمد زكي صفعني.. وعادل إمام فاجأني برد فعله','المصدر: العربية','draft','https://news.google.com/rss/articles/CBMivwNBVV95cUxPTGIwYk84MHBsNk9wNExNampSbDJVSHo0WnZodHEyTkJWVktxMHZUY3FVS2VEVXh6WDFzc0lfU09MQUhaWFZuQXl2dTZOQjhxWFRSN2FlNnVrRnI1VmpyY1B6Wm1fQWFwTFV2Ti1mNU4tN0FFMS14OWJZVE4xc0pLQnhtMlhPU3k5U19aOGg3djhudVNPeHJ4M0dYRC01Z210bEE2OXI0bEphQi1sVzRwU0JoR3F5aG9tT0daR1ZMT3V4YlpZQURjUDdkc3dfcXdfSWhSaUZwejBWQU8yZmlPeE5ISkh1dEZydVFuX0thNTkwQXlnNV9GUWF1bTJJSThFc25kSnRXYUU1YVprNkFBX2hkeTdBRjRnNDdZaTlnUzA3N3ByVnJCcTdqaWpBaWRYd0FxUlhDS0I5YmgzcDVTLV9SVmhDcFNySnRlNlBua2JrdGlCWUJ5QlBFSG5CZ24zakFiWTRPb0l4Z2dKMGJFUnk1TzB5MnlfWGdjWUxDcmhrSDdHS3k3OWFoR184cEJaSkFOUkpPT0Zrcy13dWNkVi1XdjI5a3IxSU5kUldiZ1YxTi1kUW9WbzJYYVpiM1U?oc=5','العربية','2026-12-05T08:46:00.000Z','checking','a987302c7fb03');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','إصابة ناقلة شرقي الفجيرة بمقذوف ونجاة جميع أفراد طاقمها','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMiqwJBVV95cUxOTW40WXBZVXlZZ19VVk5reFNlUnhka2p5RGJjNzJwcTlZU09CamZLcEMyR2g4OHQ4alJFTFRnRnZYMVQwMlZyb0ZxSlZSYlhnYW1EUElpWWoyeS01Q1poOWJRNVhVYWVXdnhKMlhSM2lsZnpzVTRQVUdlVi1MdjdlWkY0Q25xVkxrLThNZEZYMTBLMlBJZUhaYUZ1eUVJZlFWU09wWnZIWEJDNkNUMHE0dHdPdDYzQlZqa0I0WEE3SnhtN285VDh4ZEVEaXI1VVlSZlVDMDlNMmFFTlpOVGYzeUpzaVdsTlFBRFJWSEVFUkVxNUtuLXVzRnFDYmVreHZvVXZ3blR3MVBGUWhrUVczbm5EcmRtVVVyM21Mc1AzQXM4TzZzeGZuSkQ1UQ?oc=5','أخبار الغد','2026-12-05T08:51:55.000Z','checking','acd1deba5593c');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','الحرس الثوري يعلن الاستيلاء على مسيّرة بحرية أمريكية قرب هرمز','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMivAJBVV95cUxOY2xuMkh2UFhxQ0wzTVpDSFphd3RaTUFCNDZDNWZuX2k2NXRFbHF0QmZqVDBoOS1sMVZaUmhrZDBYUEF0dVBfSEZzc3V3NzhSOHJnemllTktOaFFUc19EbWZHSzNMVEFtUEhoZlB5ME1kbGQ2bHZWT3JtYXpnSlVFNFNpRTg0RktpNXctLWI2MFBlM1R6b0gyQkJiQk5CazFMbjJuMVZqekxWV1N5c01wSk5wVnJyTkhaTHJzcnN0NnJrRGhYQ3gyVFhCUHhTdWVDMkxQdTFLampOZGF2ZE12NlU3WHMzM0laTERWWmtLMXN6Q0JfZHg1UHdCdDZQN1NGeDhYdTdORVotXzJMMnI0T3hNQ3JweE9raE0wUFhVeUNrZVZyaFNCWEZFMHFRdzBTbG90VnRmSGQyOHBx?oc=5','أخبار الغد','2026-12-05T09:22:19.000Z','checking','a536be44b78ee');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','كيف تحوّلت حياة العابرة المصرية «حياة» إلى بيان أمني ووصم اجتماعي؟','بعد نشر صور العابرة "حياة" من قبل وزارة داخلية "بنها" تحوّلت العاملة البسيطة في مكتبة بني سويف، إلى "هارب" من أحكام قضائية في جرائم قتل، لجأ إلى التنكّر للإفلات من حبل المشنقة. وانتشرت تفاصيل متخيّلة عن عرسان تقدّموا لخطبتها، في مزيج من الإثارة والهلع الأخلاقي الذي يضمن أعلى معدّلات المشاركة والتعليقات الساخرة.

المصدر: درج','draft','https://daraj.media/%d9%83%d9%8a%d9%81-%d8%aa%d8%ad%d9%88%d9%91%d9%84%d8%aa-%d8%ad%d9%8a%d8%a7%d8%a9-%d8%a7%d9%84%d8%b9%d8%a7%d8%a8%d8%b1%d8%a9-%d8%a7%d9%84%d9%85%d8%b5%d8%b1%d9%8a%d8%a9-%d8%ad%d9%8a%d8%a7%d8%a9/?utm_source=rss&utm_medium=rss&utm_campaign=%25d9%2583%25d9%258a%25d9%2581-%25d8%25aa%25d8%25ad%25d9%2588%25d9%2591%25d9%2584%25d8%25aa-%25d8%25ad%25d9%258a%25d8%25a7%25d8%25a9-%25d8%25a7%25d9%2584%25d8%25b9%25d8%25a7%25d8%25a8%25d8%25b1%25d8%25a9-%25d8%25a7%25d9%2584%25d9%2585%25d8%25b5%25d8%25b1%25d9%258a%25d8%25a9-%25d8%25ad%25d9%258a%25d8%25a7%25d8%25a9','درج','2026-12-05T09:48:13.000Z','checking','a693338367e36');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مشاركة الإسلاميين في الحكم وفق 7 شروط من مركز حريات','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMi1AJBVV95cUxOb1RXTGFJNFBEcEhlTTA4d1RWY0FsMVdleWR5R19sb0UySEZhRVZ5MzFfSkRaeFFSbUs5TW5LQ05ySXhfYTEzanQ4cFk1OVZzdExuZTl2RkdPOHpVdmVJNm5mVXBzVVpSb21aVnNvVmJSSGF3eGRwOU01My1ocWxJOGZBWXFLVkFVRnBpY0NjYmFzOGhvd1k0UDVrMDBqS2dYcEdvRjVjczE3Z25jWXp1X0FkVm9GVHExaTZUcFE5ZE1wcG5qVW1icWlJdk83T293d1ZsVjVQR1Y0V0FSejFvNUFRYjNUWFloQ2hJQUp0U3BOaVZMbFRfSGdxekxBWUkzWG5jYjNCLVVtcUN6NHM1MGpRczI1cWtNMUVSQWtPc1gzcHllUURxeGhHbDBpWFhBQmN3bXpKZnJmMGdITFVQOHIzQmljYk0yUC0xRDdicFNFN08w?oc=5','أخبار الغد','2026-12-05T10:01:54.000Z','checking','a19a4fe918b6c');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','القدس الشرقية: هندسة المكان والذاكرة','يتتبّع أحمد عبد الحليم مشروع الاستيطان الإسرائيلي في القدس عبر ثلاثة محاور. يتناول الأول هدم البيوت وإخلاء العائلات في سلوان والطور وغيرهما من الأحياء والمناطق، ويقرأ الثاني التوسّع الاستيطاني وتغيير قواعد الوصول إلى المسجد الأقصى، كما يقف الثالث عند المدرسة والمؤسّسة، حيث تدور معركة أهدأ صوتاً وأبعد أثراً على هويّة ال

المصدر: درج','draft','https://daraj.media/%d8%a7%d9%84%d9%82%d8%af%d8%b3-%d8%a7%d9%84%d8%b4%d8%b1%d9%82%d9%8a%d8%a9-%d9%87%d9%86%d8%af%d8%b3%d8%a9-%d8%a7/?utm_source=rss&utm_medium=rss&utm_campaign=%25d8%25a7%25d9%2584%25d9%2582%25d8%25af%25d8%25b3-%25d8%25a7%25d9%2584%25d8%25b4%25d8%25b1%25d9%2582%25d9%258a%25d8%25a9-%25d9%2587%25d9%2586%25d8%25af%25d8%25b3%25d8%25a9-%25d8%25a7','درج','2026-12-05T10:02:18.000Z','checking','aaf199fed768b');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','مجدي يعقوب: الاستماع إلى آراء المرأة ضرورة لتحقيق التكامل والوصول إلى الحلول الصحيحة','المصدر: بوابة أخبار اليوم الإلكترونية','draft','https://news.google.com/rss/articles/CBMi9wJBVV95cUxPeUZoaXpiSHlOZVYwY09vYUJERThnVHh6eFBMR2tzYk85U19WLTBadlBDdnBIYzNZcV9vbVB6OWYzM2pQRldjTGIwRTVreWNYY3pVeXdwdDBFcHk2NnJrcm9Gc0pJems3VEVMa0pLbDNpdHlQMjRfUkRDaHJrQ29FU2F3c0JBSjBxZmhUMndKdWhxZmluWEJKRWNyeDVlZXE1VjNjdE9JNEFXYWtIejhDVVc4OW50akZBODhjMXVGRXd2NUxzRlhWbmhZdkJCUFl0eGhZYXNQd1RiVTU5QmlPVnZPZjdpSUhRbC1JQnVPbE5rblVVckZ1VUpOUXZid1JhWmpzVHVuUTM2OUxsMTZyNFlWR0N5UTNmQTJhMVlyUXpQWTUwR3Fvd0pETjBzdFFRdVZYdmNIWTN0dnhIODJRZGpLYi0zdy1ZTnR5d0k4MW5DUUJzX1FENnBRczlXNXNwQzRJSWdRa1phNmNfaGhzMDZ5UmppR0U?oc=5','بوابة أخبار اليوم الإلكترونية','2026-12-05T10:13:19.000Z','checking','af41cc457c7ab');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','نوة قاسم.. تفاصيل أخطر نوات الشتاء في الإسكندرية وقصة تسميتها.. 18 نوة تضرب عروس البحر على مدار العام أبرزها المكنسة والكرم والغطاس.. رياح عاصفة وأمطار غزيرة واضطراب البحر المتوسط أبرز ظواهرها','المصدر: اليوم السابع','draft','https://news.google.com/rss/articles/CBMi9gNBVV95cUxPa3dXWld4SExjTTRJSWJYUG9oazVJczdGaUktc0tHYnllVDlCNk90SjJQR2x0QVJnYlNkWUNWUjA2aWVfZkhkQ1dEc1ZVTmRpZHgzQ3kwdDdkb0sybklGTWpaN0RTNF9sSzZNZGRxcFVDUWo1QXh6aGdLcjZNSmRpd2MxX0t5Vkk4eW1yRVJaa0tjRVV6aGhDN2pQUGJtX0U5NEx6YlRiYjdXVERFbzlpdXVhTFVvVkdqdWMzRkVZdFpUY21qeHN5Q2hqb1JrS3VMX215TmNrT1ZCNy1uZEtKQU9WOXJIWG1sdkR3MEZMOEp1bEtOcjBCNDZXSmQwUm1YWUZONWwwYU51VjFvUjZ5SS1zX2k2d2RiSnlpSnFpbnpiaUduUm03T1BUdV9PZlpNMnZUYlRRODN3NV9ESmlCMmZ2LVRuQlEzNEw4MUpNV01zXzB6OWxSNmtFUDlRYW9ZTlNLQW5INUsyS1FDSjdScTUtSUY2dGdJZkl1eE11T1diR0tBZXI1UVN1SXZHOW1Wd0N6YTV6SXZBOEthU1Q1QXRWcTZGVGp0amlIS21DR21kMkN1WXFOeUxnbmROUl9LM3ZPRk42eXY2SndNWmV3b3dQNElNUEFNZWMyWjFlSTVPZkoweVQtWVJzWERlSXZaTUFiX3Jn0gHwA0FVX3lxTE1FQnBmaWhwWkRfOGxKRW1yc0hIc1VqZldlZjk4YXVXWTlNUk9jd28tSHZsLXhoVUNiZ2pQcjdpYVhFelZoSVYtVy1WOUZORDVKbjNmdExqSHdZbFRnRkFmS3lGUTFUUE1GXzFZYUV4RTAwdHJfYWlDcGozRHQ3V00yLUlnYnBQZnZhUHF1MnI2bEZQSWpCUVBKWUxKWlhzaDJYN2ZkbXZSTG5GWFQ3dzdMeVo1VEtBdXRHYmRXaVlzVkFxTXN5R1JrT0dfcndCbXNQQVE0eUgzRGpRR0hIbzBiUGppdW9mcWVWSHpuVUZBd3A0bmoxV1Vsa1g3OE16N3YyampoRFpyM240cVU0bHpTMkpXRmFCUHFtREdWNVZDYzJwNm8zQ1hyc3dWdFE3ZDdlRlQxUmtHNkdiamFOZXVUTmVuZDdNVTlVbDNwbUlGU2l1UVo1Rk5pSVh5bW9SYWE4NXYzYThvSmpUdTFvdjNIcDFQWG1qMTZkVjJEZ283dTh0Mk9fY0pmOXF0TjFoNzdydng0SVRZLUhjU294b2djaVpDODR0TDlxVTRfOW4yY01oQjAyanY5Y2Vab3VyeWFuYWR5VDBUNUJGQmpvU0tXV3VfTmxSM3ptdEZBbUZQbVdHTWN1QUt5aVUzTjVSdHU?oc=5','اليوم السابع','2026-12-05T10:30:00.000Z','checking','aae36d4ffd1d7');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','رسالة سلطان عُمان إلى بزشكيان يسلمها البوسعيدي في طهران','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMiggJBVV95cUxNSXQ1OXdocXlWT0xETUN1TDBRN01UelFNZUVpMHdZZE4zSmpmSktmX1BwZG1KQllZT05fQUllM0htLUIyQVdVTklEVXEwdUxHNF9tN3NIYnZmOTllcV9VLWVnRXBtTloyQnlRaXgzdi1jcE1NcVRjOW9sbG96X1JBWFNvbmR0bm1TOGZtT0ZUSFlRYkgzOFU1SEhwUVZTUDdvTlZSZkQtZWJyYmdpSFUxZ1ZtNU9FcEZOM3U1TFU2LWRKWklnSXBHQ0htN3NiUklBZGRPak1vSV8zWkJwbTVhY1lsNF84MkdBSEtyaUItTTFja2xOb2VZblowMHRCZm5IVHc?oc=5','أخبار الغد','2026-12-05T10:31:56.000Z','checking','a1788969f3d63');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','10 آلاف خطوة ليست شرطاً.. هذا شكل المشي الأنسب لطول العمر','المصدر: العربية','draft','https://news.google.com/rss/articles/CBMi4ANBVV95cUxOdUc5VlBETjB0QXlfbTZ0VExvdk5ScGdNZDRsWmY5R24wb21iek1tVkN1cGpIYlBpbUFIS24tLU5TSkR2amo1YXpBaDA3b0ZvMV94TXQ0UW8yNzhXSHhnY3RfakJtYjJIYTJtQkI0QV9QVW9CSlJ6eUxvUkxEZ0YtUE9heUVObEVCYzhpbE94TWEzZzBKRHMySUdBbHJIV09sS3hDQkU0Yk04MXpOdWdDRmVWMHlqOVR1bDloLV93dnVVWVpiSWplRngzVW82NEw5M0FNYzN4SlRROFlSWUQzREd2em9LTUZFOGJrUDI3cWRPU3hERXpWNjgtZWFBQmYtWDRlYjF6dWU3SUZjTWtCMU43dUhiMktjSU1mdWNrMU4wemduT3ZoX1ZyS3hBVGlWVWlfZ2NhZGZ2RFVRQkV3RXhXQXQyM0EyRzlRLVFtb0ZhczNVZnNSTXF4SmhhSzVZUjBmS2NLME50LTlpc210V043QUY5aVJUcG1DRTJpQlg3ZmZHY1pKRm9zLUdxc1FiNDlJS3c2T3Q0d0RFbVNFX3NSLVIxQmp3WE1NakRJSFBUR093dW1nMmNUamFjZ0RvblVrZ3R3RzROeklmT0xvcHdrYzFCaHNQc0dCRmpsTELSAeYDQVVfeXFMUFVhcDQtWExEVGFyU2FjUFpHMnBFUzFCak5SUW5wczAxMFU2Z3BqWC1jQUQ4TnpFX001X2lhUU5UTGNfYWVJWnVuNlVSWG50YURmUjVaWVRGMlBLSmhCZU52VGJLV21PeEZmbHp4Y0NsZTlXcHEybzNuSzM5cmtrWnpNUnNnNXRwaV81MWE2aWFUVklpRUFHeDY2T1ZBT3Q2NkY5cWp5WlVROHlMelpsczFMNzljZ1I2MHo0cnFfT1g5SUNMaEE4ZE42WDE3Z2o5dkdPZXM4VzRacUtFX0JYTlhrS1BtR2FVczA4T0tTbHhOOUpPOUQwd1R2WXM3NkttV0dpYjhWc1IyYnFQMkZVSUZVTEFoUUNHcWs2M1ZYdWZ2UFlHR09nNlotdWF4VjY4OThsTWl6WnRKajh4MHBFMFlNUUZEQm96cWNLUS1UY0hlQkN3NmN2WFUtRFEzYW9lbWpuRC1SNWN3akQzRnRTaW5leXlTOHpNNl9UZVFqUGc2UlF3dC1qdU0xUEhRTUV1eTJyYkFuVXdKQS1fRlN5ODNkd2VvV0FNcXQ4dm50cE5WdEk0T1c1WUt1NGxfQk5Qc1hGcXR0czBxNWRyM3lUUTJ0LWlFY3g2RzJlS1VWWGlYb1dCQ0x3?oc=5','العربية','2026-12-05T10:37:00.000Z','checking','a465b267eef18');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','روسيا تعلن استهداف سفينة في البحر الأسود قرب أوديسا','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMiowJBVV95cUxPQm1STEVna242MlQ4a1d4T3JtcW5hXzdNcEZqdk8yckRJMHZTTm1hNEVIMFlfRlRMcllLSzctNWs4SjJiSXpuamZuVnpkZDBuV3ZvWjFhVUQxVV94cjRlbjhTdkxwaDY4cmJlb3dsaVdOUzAtS2pKbUJtSG53MXhfbGJJMUNPbjZmbUMyTXExeXNSd0dkVGlqcXZXWnN0MGpnOFVjaEpBc2RPX3M2dE5hOXBVQ19VVXJOaUxEUW1PV1FoaWpQUFRQYWJIUENoX1FRT1g0UlVXZ19GZTZnZGMwOVdCaHBaWWNDd0N2MGNZOGVDN1M4dWoyaGRhQjZlQnV1amsxS2g2bVpmQWpWaThNTXMxY2dRbE5Iai15SW5RX1FCS1k?oc=5','أخبار الغد','2026-12-05T10:40:00.000Z','checking','a85329ef628f4');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','رغم تحقيق الاكتفاء الذاتي.. لماذا ارتفعت أسعار البطاطس في مصر؟','المصدر: صدى البلد','draft','https://news.google.com/rss/articles/CBMiR0FVX3lxTFB4clo0N3pFOHVmd2M4OTktMkNfOHB4OHNJbUNpc0ZqZUJlR2s2UlNoMzMya3BNMThHZkZtR0sxS2J1X2JDSWx3?oc=5','صدى البلد','2026-12-05T10:42:00.000Z','checking','a52fc1e547691');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','السيطرة على حريق بمزرعة دواجن في الفيوم دون وقوع إصابات','المصدر: www.dostor.org','draft','https://news.google.com/rss/articles/CBMiREFVX3lxTE5WTVRYVm8tc1dLOG55TlJmR3VBYVZjVlg5dlROa0sybVVxREk2RXRSLXdZMzdQSmstZVh2WlVqYjg4R3U5?oc=5','www.dostor.org','2026-12-05T10:47:01.000Z','checking','a6215fe595905');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','السيطرة على حريق بمخزن مواد بترولية غير مرخص في أسوان','المصدر: Masrawy','draft','https://news.google.com/rss/articles/CBMi4wNBVV95cUxQRWJjMzZESHAxdWl5WkU2NVl3TVpocmN0Z0s0elRXVGx4WGtodzFEZ2ZNQzRpeXRDeEZjeVZ2ZE13V1hKdTlJakZSdUhWWkRON25ZVHF4VWxkMl9DOU9fZVBmSGN2YnViQkhYVGRvRTB3UTBxNkRFcV9xeEoxbGx4QjEyWHBjY3JJYlA0Rm05UUZGYWR3eWRkbktlc1dKUDdXTHd4dWFud2kwRlpIMG00dm0zRWZZeHI0a0dsQ0g4ejdzamJfM1QxTW4zZnhET0VaR2FwUjJTUW5pUURBM1ZmZjNmdDdoc05SZ1VIVnE0M3kxQ01GY0dlUlYzai1RdUhPaVk3SEZSVkhCaUp6QlpmS0t4czg3ZVdFM1p1LV91NFpnU21sR19NU0ZPM0xLdzloZVhaSFRWMEdtRlIxb2dmMUdRRWhTRGdxb3c0djc2eGhLVWIxQzhFc05ScUc5YVlmdVR0ZnVOYU5FYi11VXJ1MmRRRXd4Q3hqT3hDc2x3MFpBSFY2a19rYWtEcXk2R0t3VG5iY0N2em9fbFc5VlY0YlR3eVdRNXJ0T0VzYVV4SlRqbjc5QzI3WjM3RDZoLVZhZU5KYUM0bDNmbjVaNmFZbldMNzI3dXJSXzZhN2tIZDBDZzjSAegDQVVfeXFMT2hCQy1NQS15X25Ic1R5cjFFZU9CbEhSMFlONHJUeXdEa0syUjh6WVNWRll5WTg1VUtYcWV4ZnZ4Um4zX2Vvb1dxbnpfZjZVZTliQTdnQU93UTF2UkViMzRpZ1NtbHV5QzBlZjNvTjRCZGxvdWdscF8xRTdRUGdteHQyb3FpZ1hwUWhnSUZ6QTM1XzBkb056dVlzdjZnUkZ3ZXp2YndkcHRUQmFBMXZsaEpsam1BUnpJRDl4MENvbkY4RU9TdDQ0UGI4Vy01VEpBUHRVcU5hckJxVXdvd3FPWmpUek1GV01kNC13MzhvZk1ZRGo5SGc5QVRZNFhVU21HLU1vajd1Nl9rYzhtMEcxQzVKbVdQekxMR3pSSHVZUHNybGxZTFZQX0EyN0VMeVBrWWRfRklPdEdydFl3c2w3TTZNWDhYSkhQcm8yQ3hJOHhYWXVDcGY5N0tCVi1XSXNDNmVaNTFXdkl2a0t1bkJVSVd0enNQYzE1a3RxVTllZ3dyRHZDZVZsR2NLRWxVRlhqNDR1b2V5RlJBZlJwQVRUQ3pnZGlkMWJzcHIxYm5jMDNNWGR3VklsVnZ5RE5RQUhyQzc1eXV5VE4wY3B0NnlSVTZILWZWWm1vVm1Gb2dMUjV6LVdXUHNuT1I?oc=5','Masrawy','2026-12-05T11:05:00.000Z','checking','a962d1570d7e5');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','طارق الشناوي يهاجم اعتراض نقابة التمريض على مسلسل عنبر الموت: لا يفهمون معنى الفن','المصدر: مصر الآن','draft','https://news.google.com/rss/articles/CBMijgNBVV95cUxOZHhPUjViek9pelVYeE51a3N6ektBbkNOTmo1SFF6ZHI3bEpkT1VUNWRSV2ZvQ1pGcVRwakpDTHF2UFplbFgwTXQ1ZEhEa0d5ZkJocEZVeGZqQTBoeWIzdzVpR1BVaW43SU15RHZTVnNxSnQ2WlJpTDRRYlA3QUZtTHA1MTFrMTYxSU5lV3REa3VORWNZajlRVzVseFY4YlRJUmo1Ymg3djFpd1dwVG90VVBna3FIbjdwRVRTREcwaEFvVXNyQ0VGMjVudUtjWmNHTjE4c3hzQmVER20yVkNNSl82dUFnY215RnRNMjZvNXJ6b1hWMFFLU3FHRnVsVVdja1RWVjRvTXBiazVxZkh0VkZBd0RRSkgwZWZpVno5R09qUUNBZzZQRDhLQ0I2LWlZdUI2U3owMTdtMkRfYV9EekFHaEF0OEdOSU4tSWg3WTc5alROWnh6elZRNHg1dWx2NXpHZ0ZuMDUyMzc0V003T20wVTNPb2FyblVWVnlxOWsxZUs1OG12QUxETEtPdw?oc=5','مصر الآن','2026-12-05T11:15:05.000Z','checking','ae3213aff81fd');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','الفن والأدب - ظافر العابدين يفتح قلبه عن أصعب محطات عائلته بين "وش الخير" والسرطان','المصدر: صحيفة المرصد','draft','https://news.google.com/rss/articles/CBMiS0FVX3lxTE5LRjZlaFAwZ1kwbE9oZzU4UXlBa0lNSlJjaHB0aDFLZE5TLUpUdWxNZ2NQSTBQeVh0YURlcTVRcU1uc0xPVV9ud0ROWQ?oc=5','صحيفة المرصد','2026-12-05T11:33:00.000Z','checking','a76a67f4a5bde');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','السيطرة على حريق نشب داخل محل تجاري في العمرانية','المصدر: تحيا مصر','draft','https://news.google.com/rss/articles/CBMiSEFVX3lxTFBMbHd0dzBtVEZRSHV5WlVjNkdHdDhwbFUxZEtucWJxeWZTWThDelBPU0N6T21VMU1aYlZHUVFJWUlpWVR0WlZzTA?oc=5','تحيا مصر','2026-12-05T11:35:36.000Z','checking','af5a487879bb8');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','في ذكرى وفاة هدى عيسى.. رحلة فنانة شاركت في «البخيل وأنا» و«ضمير أبلة حكمت» وتركت بصمة في الدراما المصرية','المصدر: جريدة عالم النجوم','draft','https://news.google.com/rss/articles/CBMiwAJBVV95cUxQRGdIZS1CVTVtdUNtOW1QOWNNVXNFbjRZY2lnSVR4TnZoanRCeXcwOWdWZ3o0RW1YdHBxQm16WFYxWG93b1c2RFhvYml5eFRaWnpQQnQyQV9ONlJ3a1hLTjJxc2pac1d4NkFNS0tkUkpyclFEOWg2Q0xiZmdsSmI0VVFscDBGakxKdEJkTjFGd25NWDFZdXU2a3JiOEZwMnY5WVhHSHVqYVAybFdsRVJmVDA4bWNiMm80LXlhUHFLNEtPVTVuQkwyNmhVNkUwTVZjbjFTXzZGZlYzaUdjTGVEOTVsbXcxZmNUVlhfOVY1SjhXVXhYVFB2cVpiRndBQml3QXVTOHVzMFVjV2pZU0tuWnl6YzlnYU14aU9GSnpsUVhYN0ZPcW9halpJaFRKNlRFSWxSMlJiaDdiLTVVZngzaQ?oc=5','جريدة عالم النجوم','2026-12-05T11:42:36.000Z','checking','ae3ab8aad84f1');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','ليبيا.. فرق بين إدارة الدولة وإدارة السلطة','المصدر: The Libya Observer','draft','https://news.google.com/rss/articles/CBMiU0FVX3lxTE5pTWhXVUQwQnZsQWZISEtiQkdIWHFhNV9GanltSkdsUDB0N1pOUnZaVGctdm56bGVYWlZGTGt5VzhLNWhFVHI5SHVkT2taODlGQ19r?oc=5','The Libya Observer','2026-12-05T11:48:47.000Z','checking','acb3834620eaf');
INSERT INTO content_items (kind,title,body,status,source_url,source_name,observed_at,verification,story_ref) VALUES ('news','إيرادات قناة السويس ترتفع 22.1% في تسعة أشهر مالية','المصدر: أخبار الغد','draft','https://news.google.com/rss/articles/CBMimwJBVV95cUxQZmdVNmJXeFpSS2NiTV9mTE1RNEdNUVh6T2hCMXF2WlptTkxQWklzLUZYX0dPWHdRSTRna3M3ZHNFeG9BVUtJa3N5Z05tR0poLXZfQk5tRUlrQlZZRFFZajNoV1psX1VISHJKaXZIRDlTb2h5RThWZzk3STZFenJGVGtFUGIyZzlhaEZkbVJOSHRESGNicklWeW9Vd3VFMElSclFNcS14dGtvdFBYUDlxcTcwbWlmMnQ5S2lsNG8tQ0tMcmxXUE15S3FQRzFicmNOZGotNkN1M2NmalA3T0pwWVFkeTFHRHRxdjlmUXZxbXJ2d2RqUEltd0FmRjVNMllDaUxzSjBIdjNYc25WVDhIRWxSZ0N4cjFnX2Fn?oc=5','أخبار الغد','2026-12-05T11:53:38.000Z','checking','ac79e66f63af5');
`,
};
