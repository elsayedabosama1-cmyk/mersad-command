# خطوات رمز النشر (من الكمبيوتر، بلا مسار المناطق)

المشكلة الليلة كانت اختيار قالب جاهز يطلب Zone Resources وهو غير موجود. الحل: رمز مخصص، لا قالب.

1. افتح https://dash.cloudflare.com/profile/api-tokens
2. اضغط **Create Token** ثم **Create Custom Token** (لا تختار أي قالب مثل Edit Cloudflare Workers، فهو يطلب Zones).
3. الاسم: `mersad-platform-deploy`.
4. **Permissions** — صفّان فقط:
   - Account · **Workers Scripts** · **Edit**
   - Account · **D1** · **Edit**
5. **Account Resources**: Include · اسم الحساب.
   **Zone Resources**: اتركه فارغاً. لو ظهر أي حقل Zones أو DNS فأنت في القالب الخطأ، ارجع لـ Custom Token.
6. **Continue to summary** ثم **Create Token**.
7. القيمة تظهر **مرة واحدة** في صفحة "Your API token has been created". انسخها بزر Copy من نفس الصفحة. طولها 40 حرفاً. لو ضاعت، أنشئ رمزاً جديداً.

8. في GitHub: https://github.com/elsayedabosama1-cmyk/mersad-command/settings/secrets/actions
9. **New repository secret** · الاسم بالحرف: `CLOUDFLARE_API_TOKEN` · الصق القيمة بلا مسافات · **Add secret**.
   مهم: تبويب Secrets لا Variables، لأن المستودع عام.

10. التأكيد: افتح https://github.com/elsayedabosama1-cmyk/mersad-command/actions/workflows/deploy-platform.yml
    وشغّل **Run workflow**. في السجل يجب أن ترى `token present: 40 characters` ثم سطر النشر الناجح.

## هل يمكن الاستغناء عن صلاحية D1؟
غير مؤكد: wrangler يتحقق من وجود قاعدة D1 عند النشر لربط `DB`، ولو نقصت الصلاحية قد يفشل عند التحقق من الربط لا عند رفع الكود. لذلك نطلب الصلاحيتين، ومسار رمز واحد غير مختبر.

## ما لا يتغير
الربط `DB → mirsad_db` مكتوب في `platform/worker/wrangler.toml`، فلا حاجة لإضافته يدوياً في لوحة Cloudflare بعد النشر. والعامل يطبّق المخطط والبذرة تلقائياً عند أول طلب.
