-- 015: مولد المتابعات. المهمة تُنشأ من إشارة حقيقية في الخبر (رقم، مصدر ناقص، جهة لم يُطلب تعليقها)،
-- وتحمل مسؤولاً وموعداً، ولا تُنشر أي اتهامات تلقائياً.
CREATE TABLE IF NOT EXISTS follow_up_tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id     INTEGER REFERENCES content_items(id) ON DELETE CASCADE,
  gap_id      INTEGER REFERENCES coverage_gaps(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('question','missing_info','comment_request','assignment')),
  body        TEXT NOT NULL,
  reason      TEXT NOT NULL,
  assignee    INTEGER REFERENCES users(id),
  due_on      TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','sent','answered','closed')),
  response    TEXT,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at   TEXT,
  UNIQUE (item_id, kind, body)
);
CREATE INDEX IF NOT EXISTS follow_ups_status ON follow_up_tasks(status, due_on);
