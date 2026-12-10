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
