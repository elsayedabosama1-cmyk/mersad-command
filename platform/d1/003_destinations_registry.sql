-- تنبيه: الملف ده مرجع فقط. الأعمدة دي بتتضاف وقت التشغيل من ensureDestRegistry
-- (platform/worker/src/index.js) بعد فحص pragma_table_info. متنفذوش لوحده: ADD COLUMN
-- هيفشل بـ duplicate column على أي قاعدة اتضافت فيها الأعمدة. أي نظام migrations جاي
-- لازم يكون عنده ledger ويتسامح مع الأعمدة الموجودة.
-- 003: حقول سجل الحالة لكل وجهة نشر.
-- ليه: الدايركتيف بيطلب لكل وجهة: المشروع، حالة الاتصال، حالة الصلاحيات، آخر خطأ.
-- مفيش أي حاجة منهم متخزنة دلوقتي. الأعمدة دي بتتعبأ يدوي أو من مزامنة لاحقًا،
-- والقيم الافتراضية بتقول الحقيقة: «مش متحقق».
-- آمنة على قاعدة فيها بيانات: كلها ADD COLUMN بقيم افتراضية، مفيش أي فقدان.
ALTER TABLE destinations ADD COLUMN project TEXT;
ALTER TABLE destinations ADD COLUMN connection_status TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE destinations ADD COLUMN permission_status TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE destinations ADD COLUMN status_note TEXT;
ALTER TABLE destinations ADD COLUMN status_checked_at TEXT;
