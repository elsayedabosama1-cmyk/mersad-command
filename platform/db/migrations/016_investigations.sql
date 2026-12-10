-- 016: مكتب التحقيقات. الوصول على مستوى القضية لا على مستوى المنصة:
-- عضو فقط، وكل قراءة تُسجَّل، والمصادر المحمية لا تظهر في أي قائمة.
CREATE TABLE IF NOT EXISTS investigation_cases (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  summary     TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','active','dormant','closed')),
  sensitivity TEXT NOT NULL DEFAULT 'restricted' CHECK (sensitivity IN ('internal','restricted','confidential')),
  owner       INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at   TEXT
);
CREATE TABLE IF NOT EXISTS investigation_members (
  case_id  INTEGER NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES users(id),
  role     TEXT NOT NULL DEFAULT 'collaborator' CHECK (role IN ('owner','collaborator','viewer')),
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (case_id, user_id)
);
CREATE TABLE IF NOT EXISTS investigation_evidence (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id          INTEGER NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
  kind             TEXT NOT NULL CHECK (kind IN ('document','link','photo','video','note','interview')),
  ref              TEXT,
  description      TEXT NOT NULL,
  protected_source INTEGER NOT NULL DEFAULT 0,
  sha256           TEXT,
  added_by         INTEGER REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS investigation_questions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id     INTEGER NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','dropped')),
  answer      TEXT,
  answered_by INTEGER REFERENCES users(id),
  answered_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS investigation_timeline (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id    INTEGER NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
  at_time    TEXT NOT NULL,
  body       TEXT NOT NULL,
  evidence_id INTEGER REFERENCES investigation_evidence(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS investigation_access_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL,
  user_id INTEGER,
  action  TEXT NOT NULL,
  allowed INTEGER NOT NULL,
  at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS inv_access_case ON investigation_access_log(case_id, at);
