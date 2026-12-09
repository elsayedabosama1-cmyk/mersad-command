-- رجوع الدفعة ١: أمر واحد، بيتنفذ لو أي حاجة كسرت بعد النشر.
-- الاستخدام:
--   cd platform/worker
--   npx --yes wrangler@3 d1 execute mirsad_db --remote --file ../db/migrations/023_review_first.rollback.sql
-- بيرجّع المصادر والوجهات لوضع النشر التلقائي، ويشيل التريجرات وعلامة التحويل.
-- ملاحظة: مش بيرجّع الأخبار اللي اتحوّلت لـpending_approval — دول بيتحوّلوا بجملة منفصلة تحت لو لزم.

DROP TRIGGER IF EXISTS ci_publish_guard_insert;
DROP TRIGGER IF EXISTS ci_publish_guard_update;
DELETE FROM app_settings WHERE key = 'review_first_v1';
UPDATE sources SET review_mode = 'auto';
UPDATE destinations SET publish_mode = 'auto';

-- (اختياري) إرجاع الأخبار اللي اتحوّلت لـpending_approval بسبب التحويل:
-- UPDATE content_items SET status = 'published'
--  WHERE status = 'pending_approval' AND id IN (SELECT id FROM content_items WHERE status = 'pending_approval');
