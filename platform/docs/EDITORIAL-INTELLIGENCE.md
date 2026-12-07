# الذكاء التحريري (الأولوية 1)

أربع وحدات تعمل على نفس قاعدة البيانات ونفس المصادقة ونفس سجل التدقيق. لا بطاقات واجهة بلا وظيفة: كل رقم يُحسب من صفوف فعلية، وعند نقص البيانات يُعاد `insufficient_data` أو `null` بدل تقدير.

| الوحدة | الجداول | المسارات | ما تعطيه فعلياً |
|---|---|---|---|
| رادار القصص | topics, topic_items, topic_snapshots | GET/POST /api/topics، POST /api/topics/:id/items، POST /api/topics/:id/snapshot، POST /api/topics/refresh | موضوع + الأخبار المرتبطة به + عدد المصادر + الاتجاه من لقطتين حقيقيتين |
| ذكاء المصادر | source_profiles, source_events, source_relations | GET /api/sources/leaderboard، GET /api/sources/:id/profile، POST /api/sources/:id/events، POST /api/source-relations | موثوقية = نشر/(نشر+تصحيح+سحب)، تاريخ التصحيحات، علاقات المصادر |
| مدقق الادعاءات | claims, claim_evidence, claim_reviews | GET/POST /api/claims، POST /api/items/:id/claims، POST /api/claims/:id/evidence، POST /api/claims/:id/review | استخراج ادعاءات بقواعد لغوية (origin=rule)، دليل برابط مصدر إلزامي، تحقق بشري فقط |
| عقل التحرير | brand_styles, editorial_prefs, coverage_log | GET/PUT /api/brands/:brand/style، POST /api/terminology/check | نبرة ومفردات معتمدة وممنوعة لكل علامة، فحص نص قبل النشر |

## قواعد ثابتة
- لا تحقق لادعاء بلا دليل داعم، ولا تكذيب بلا دليل نافٍ (يرفض الطلب).
- كل تعديل يُكتب في audit_log.
- النتائج المولّدة (origin=ai) لا تُعتبر حقائق، وتبقى `unverified` حتى مراجعة بشرية.
- لا اعتماديات خارجية ولا مفاتيح مطلوبة لهذه الوحدات الأربع.

## إثبات على البيانات الحقيقية
موضوع «الذهب»: 46 خبراً مستورداً من 18 مصدراً، أعلاها اليوم السابع (11) ثم المصري اليوم (8) ثم شبكة تواصل الإخبارية (6). الاتجاه `insufficient_data` حتى تُؤخذ لقطة ثانية، وهذا مقصود.
