بيئة تجريبية (staging)

العامل: media-command-center-staging
القاعدة: mirsad_db_staging (D1 مستقلة)
الكرون: مقفول (الـtriggers مش بتتورّث للبيئات)
النشر: فرع `staging` بس، عبر .github/workflows/deploy-staging.yml

هذا الملف موجود عشان أي دفع على platform/d1/** يعيد نشر نسخة التجربة. مش جزء من الإنتاج.
