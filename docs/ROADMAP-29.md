
## النشر من المستودع
`platform/worker/wrangler.toml` يعرّف العامل باسم `media-command-center` مع ربط D1 باسم `DB` إلى قاعدة `mirsad_db`.
`.github/workflows/deploy-platform.yml` ينشر عند كل دفع إلى `platform-dev` يمس مجلد العامل، أو يدوياً من تبويب Actions.
الخطوة الوحيدة المطلوبة من المالك: إضافة `CLOUDFLARE_API_TOKEN` في أسرار المستودع. لا لصق كود في المتصفح بعد الآن.
