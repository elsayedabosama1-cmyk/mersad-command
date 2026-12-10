-- 010: ناقل أحداث داخلي بين الوحدات. الوحدة التي تفعل شيئاً تُصدر حدثاً،
-- والوحدة التي تهتم به تستهلكه مرة واحدة، وإن فشلت يُعاد ويُسجَّل الخطأ وعدد المحاولات.
-- هذا ما يجعل «التحذير المبكر يُنشئ تنبيهاً» و«الفرصة تُنشئ متابعة» حقيقة لا وعداً.
CREATE TABLE IF NOT EXISTS platform_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT NOT NULL,
  entity      TEXT,
  entity_id   TEXT,
  payload     TEXT,
  actor       TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  consumed_at TEXT,
  consumer    TEXT,
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT
);
CREATE INDEX IF NOT EXISTS platform_events_pending ON platform_events(consumed_at, id);
CREATE INDEX IF NOT EXISTS platform_events_type ON platform_events(type, id);
