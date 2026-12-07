-- 004: الصحافة المحلية — بلاغات المواطنين، متتبع الخدمات، النبض المحلي.
-- البلاغ يُحفظ كما وصل: النص والتوقيت والمكان والقناة. التحقق بشري، والقرار مُسجَّل.

CREATE TABLE IF NOT EXISTS citizen_reports (
  id             INTEGER PRIMARY KEY,
  ref            TEXT NOT NULL UNIQUE,
  channel        TEXT NOT NULL CHECK (channel IN ('whatsapp','telegram','web','facebook','sms','in_person')),
  reporter_name  TEXT,
  reporter_contact TEXT,
  text           TEXT NOT NULL,
  lat            REAL,
  lon            REAL,
  place_label    TEXT,
  captured_at    TEXT,
  received_at    TEXT NOT NULL DEFAULT (datetime('now')),
  status         TEXT NOT NULL DEFAULT 'received'
                 CHECK (status IN ('received','needs_info','verified','rejected','published')),
  verification   TEXT,
  reviewed_by    INTEGER REFERENCES users(id),
  reviewed_at    TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS report_media (
  id          INTEGER PRIMARY KEY,
  report_id   INTEGER NOT NULL REFERENCES citizen_reports(id),
  kind        TEXT NOT NULL CHECK (kind IN ('photo','video','document','audio')),
  url         TEXT NOT NULL,
  caption     TEXT,
  captured_at TEXT,
  added_by    INTEGER REFERENCES users(id),
  added_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS service_issues (
  id                   INTEGER PRIMARY KEY,
  kind                 TEXT NOT NULL
                       CHECK (kind IN ('water','sanitation','roads','electricity','garbage','transport','other')),
  title                TEXT NOT NULL,
  description          TEXT NOT NULL DEFAULT '',
  area                 TEXT,
  lat                  REAL,
  lon                  REAL,
  severity             TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low','medium','high','critical')),
  status               TEXT NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open','acknowledged','in_progress','resolved','reopened')),
  from_report_id       INTEGER REFERENCES citizen_reports(id),
  first_reported_at    TEXT NOT NULL DEFAULT (datetime('now')),
  acknowledged_at      TEXT,
  resolved_at          TEXT,
  assigned_to          TEXT,
  created_by           INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS service_updates (
  id       INTEGER PRIMARY KEY,
  issue_id INTEGER NOT NULL REFERENCES service_issues(id),
  kind     TEXT NOT NULL CHECK (kind IN ('report','response','escalation','resolution','reopen')),
  note     TEXT NOT NULL,
  url      TEXT,
  actor    TEXT,
  at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS reports_status ON citizen_reports(status);
CREATE INDEX IF NOT EXISTS reports_place ON citizen_reports(place_label);
CREATE INDEX IF NOT EXISTS issues_status ON service_issues(status);
CREATE INDEX IF NOT EXISTS issues_kind ON service_issues(kind);
CREATE INDEX IF NOT EXISTS updates_issue ON service_updates(issue_id, at);
