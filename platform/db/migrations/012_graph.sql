-- 012: الرسم المعرفي. كل علاقة تحمل دليلها: رابط أو خبر أو ملف مصدر.
-- لا تُقبل علاقة بلا مصدر، ولا تُستنتج علاقات حساسة (قرابة، اتهام، انتماء) من تشابه أسماء.
CREATE TABLE IF NOT EXISTS knowledge_entities (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL CHECK (kind IN ('person','organization','location','event','story','source')),
  name          TEXT NOT NULL,
  aliases       TEXT NOT NULL DEFAULT '',
  notes         TEXT,
  merged_into   INTEGER REFERENCES knowledge_entities(id),
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kind, name)
);
CREATE INDEX IF NOT EXISTS knowledge_entities_kind ON knowledge_entities(kind, merged_into);

CREATE TABLE IF NOT EXISTS knowledge_relationships (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id      INTEGER NOT NULL REFERENCES knowledge_entities(id),
  to_id        INTEGER NOT NULL REFERENCES knowledge_entities(id),
  kind         TEXT NOT NULL,
  evidence_url TEXT,
  evidence_item_id INTEGER REFERENCES content_items(id),
  evidence_note TEXT,
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (evidence_url IS NOT NULL OR evidence_item_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS knowledge_rel_from ON knowledge_relationships(from_id);
CREATE INDEX IF NOT EXISTS knowledge_rel_to ON knowledge_relationships(to_id);

CREATE TABLE IF NOT EXISTS entity_mentions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id  INTEGER NOT NULL REFERENCES knowledge_entities(id),
  item_id    INTEGER NOT NULL REFERENCES content_items(id),
  surface    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (entity_id, item_id)
);
CREATE INDEX IF NOT EXISTS entity_mentions_item ON entity_mentions(item_id);
