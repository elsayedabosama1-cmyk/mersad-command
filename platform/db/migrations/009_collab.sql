-- 009: التعاون داخل غرفة التحرير. التكليف له مسؤول وموعد، والنقاش على الخبر نفسه لا في محادثة منفصلة،
-- وقرار الإغلاق يُسجَّل باسم من أغلقه ووقته حتى لا يضيع من قال ماذا.
CREATE TABLE IF NOT EXISTS item_assignments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id     INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  assignee    INTEGER NOT NULL REFERENCES users(id),
  assigned_by INTEGER NOT NULL REFERENCES users(id),
  note        TEXT,
  due_on      TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dropped')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at   TEXT
);
CREATE INDEX IF NOT EXISTS item_assignments_open ON item_assignments(status, assignee);
CREATE INDEX IF NOT EXISTS item_assignments_item ON item_assignments(item_id);

CREATE TABLE IF NOT EXISTS item_comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id     INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  author      INTEGER NOT NULL REFERENCES users(id),
  body        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','question','decision')),
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS item_comments_item ON item_comments(item_id, id);
