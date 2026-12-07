-- 007: إشارة المشاعر بقواعد لغوية، مع ثقة محسوبة من عدد القرائن، ومراجعة بشرية ملزمة قبل أي استخدام تحريري.
CREATE TABLE IF NOT EXISTS comment_sentiment (
  comment_id   INTEGER PRIMARY KEY REFERENCES audience_comments(id),
  polarity     TEXT NOT NULL CHECK (polarity IN ('positive','negative','neutral')),
  positive_hits INTEGER NOT NULL DEFAULT 0,
  negative_hits INTEGER NOT NULL DEFAULT 0,
  confidence   REAL NOT NULL,
  origin       TEXT NOT NULL DEFAULT 'rule' CHECK (origin IN ('rule','manual')),
  computed_at  TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by  INTEGER REFERENCES users(id),
  reviewed_at  TEXT,
  review_note  TEXT,
  final_polarity TEXT CHECK (final_polarity IN ('positive','negative','neutral'))
);
CREATE INDEX IF NOT EXISTS sentiment_polarity ON comment_sentiment(polarity);
