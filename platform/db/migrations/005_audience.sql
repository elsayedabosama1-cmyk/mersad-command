-- 005: ذكاء التعليقات — تعليقات محفوظة فعلاً من الصفحات، تصنيف بقواعد، وتصنيف بشري عند الحاجة.
-- لا أسماء مؤلفين ولا بيانات تواصل: ما نحفظه هو ما نحتاجه للتحرير.

CREATE TABLE IF NOT EXISTS audience_comments (
  id              INTEGER PRIMARY KEY,
  platform        TEXT NOT NULL DEFAULT 'facebook',
  page_key        TEXT NOT NULL,
  external_id     TEXT NOT NULL UNIQUE,
  post_id         TEXT,
  message         TEXT NOT NULL,
  likes           INTEGER NOT NULL DEFAULT 0,
  replies         INTEGER NOT NULL DEFAULT 0,
  by_page         INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT,
  created_cairo   TEXT,
  captured_at     TEXT NOT NULL DEFAULT (datetime('now')),
  category        TEXT NOT NULL DEFAULT 'other'
                  CHECK (category IN ('question','complaint','praise','suggestion','other')),
  category_origin TEXT NOT NULL DEFAULT 'rule' CHECK (category_origin IN ('rule','manual')),
  reviewed_by     INTEGER REFERENCES users(id),
  reviewed_at     TEXT
);

CREATE INDEX IF NOT EXISTS comments_page ON audience_comments(page_key);
CREATE INDEX IF NOT EXISTS comments_category ON audience_comments(category);
CREATE INDEX IF NOT EXISTS comments_created ON audience_comments(created_at);
