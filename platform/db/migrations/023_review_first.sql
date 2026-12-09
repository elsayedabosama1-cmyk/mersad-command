-- 023_review_first.sql — النشر بموافقة بشرية فقط (الدفعة ١)
-- 1) المصادر تتحول لوضع المراجعة بدل النشر التلقائي.
-- 2) الوجهات كلها تتطلب موافقة، ومفيش وجهة publish_mode='auto'.
-- 3) حارس على مستوى قاعدة البيانات: أي انتقال لحالة «منشور» لازم يكون قبله
--    صف موافقة على نفس الإصدار. الحارس على الانتقال بس (OLD <> published)،
--    فالأخبار المنشورة قبل كده ما بتتلمسش، ومسارات التجميد والأرشفة والإلغاء
--    (اللي بتكتب حالات تانية) ما بتتأثرش.

ALTER TABLE sources ADD COLUMN review_mode TEXT NOT NULL DEFAULT 'review';

UPDATE sources SET review_mode = 'review';

UPDATE destinations SET approval_required = 1;

UPDATE destinations SET publish_mode = 'manual' WHERE publish_mode = 'auto';

CREATE TRIGGER IF NOT EXISTS ci_publish_guard_insert
BEFORE INSERT ON content_items
WHEN NEW.status = 'published'
 AND NOT EXISTS (
   SELECT 1 FROM approvals
    WHERE item_id = NEW.id AND version = NEW.current_version AND decision = 'approved'
 )
BEGIN
  SELECT RAISE(ABORT, 'publish requires approval');
END;

CREATE TRIGGER IF NOT EXISTS ci_publish_guard_update
BEFORE UPDATE OF status ON content_items
WHEN NEW.status = 'published'
 AND OLD.status <> 'published'
 AND NOT EXISTS (
   SELECT 1 FROM approvals
    WHERE item_id = NEW.id AND version = NEW.current_version AND decision = 'approved'
 )
BEGIN
  SELECT RAISE(ABORT, 'publish requires approval');
END;
