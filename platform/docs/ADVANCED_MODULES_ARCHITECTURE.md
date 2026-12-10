# خريطة القدرات: ما يُعاد استخدامه، وما يُوسَّع، وما يُبنى جديداً

هذه نتيجة الخطوة الأولى في المرحلة A من الملحق: فحص المستودع قبل أي بناء، حتى لا تُبنى وحدة ثانية بنفس المنطق.

## ما هو موجود اليوم فعلاً (لا واجهات فارغة)
| المكوّن | الملف | ما يقدّمه |
|---|---|---|
| المحتوى والإصدارات | `lib/service.js`, `db/migrations/001_init.sql` | إنشاء عنصر، إصدار غير قابل للتعديل، تجميد، سجل تدقيق |
| محرك الاعتماد | `lib/review.js` (اعتماد/رفض/نشر) | لا نشر قبل اعتماد نفس الإصدار |
| الأخبار والمصادر | `lib/editorial.js` | موضوعات، اتجاه، ملف مصدر، استخراج ادعاءات |
| المشاعر | `lib/sentiment.js` | تصنيف بقواعد لغوية مع ثقة ومراجعة بشرية |
| الاستماع | `lib/listening.js` | كلمات مفتاحية على الأخبار والتعليقات |
| الجمهور | `lib/audience.js`, `lib/metrics.js` | تعليقات حقيقية ومقاييس صفحة |
| الإنتاج | `lib/production.js` | قصة واحدة إلى ست مسودات |
| التوقيت | `lib/timing.js` | أفضل ساعة نشر من تفاعل حقيقي |
| الحقوق | `lib/rights.js` | رخصة أصل ووسائط وبوابة نشر |
| التعاون | `lib/collab.js` | تكليف وتعليقات وسجل نشاط |
| بصمة الأسلوب | `lib/dna.js` | بصمة من نصوصنا المنشورة فقط |
| ناقل الأحداث | `lib/events.js`, `db/migrations/010_events.sql` | إصدار واستهلاك مرة واحدة وإعادة عند الفشل |
| سجل التدقيق | `audit_log` | كل عملية مؤثرة تُسجَّل باسم فاعلها ووقته |

## الوحدات الخمس عشرة
| الوحدة | يُعاد استخدامه | يُوسَّع | جديد | أحداث تُصدَّر |
|---|---|---|---|---|
| 01 Early Warning | موضوعات، اتجاه، مشاعر، مصادر | `topics` كمصدر إشارة | `early_warnings`, `warning_indicators`, `warning_evidence` | `warning.created`, `warning.escalated` |
| 02 Knowledge Graph | المصادر، الموضوعات، استخراج الادعاءات | `sources`, `topics` | `knowledge_entities`, `knowledge_relationships`, `entity_mentions` | `entity.linked` |
| 03 Media Forensics | سجل الحقوق | `media_assets` | `media_forensic_jobs`, `media_analysis_results` | `media.analysed`, `media.suspicious` |
| 04 Investigation Desk | التعاون، التدقيق، الصلاحيات | `item_assignments`, `item_comments` | `investigation_cases`, `investigation_evidence`, `investigation_questions` | `case.opened`, `case.evidence_added` |
| 05 News Gap Detector | الأخبار المستوردة، المنشور عندنا | ربط الخبر بالمصدر | `coverage_gaps` | `gap.detected` |
| 06 Follow-up Generator | مسار المسودات، التعاون | `item_assignments` | `follow_up_tasks` | `followup.created` |
| 07 Ad Manager | الوجهات، الاعتماد | `destinations` | `advertisers`, `ad_campaigns`, `ad_placements`, `ad_deliverables` | `campaign.approved` |
| 08 Business Intelligence | لا شيء | — | `financial_transactions`, `financial_categories` | `payment.recorded` |
| 09 Content Licensing | الحقوق | `media_assets` | `content_licenses`, `license_usage_records` | `license.expired`, `license.granted` |
| 10 Distribution Engine | محرك الاعتماد، النسخ، التدقيق | `destinations` | `distribution_jobs`, `distribution_destinations` | `distribution.queued`, `distribution.failed` |
| 11 Smart Thumbnail Lab | الإنتاج | `content_items` | `thumbnail_variants`, `thumbnail_experiments` | `thumbnail.measured` |
| 12 Content Accessibility | مسار المسودات | `content_versions` | `accessibility_reports`, `accessibility_assets` | `accessibility.reported` |
| 13 Content Syndication | مولد الصفحات والبيانات | — | `syndication_partners`, `syndication_deliveries` | `syndication.delivered` |
| 14 Control Tower | سجل التدقيق، ناقل الأحداث | اللوحة الحالية | `control_tower_events` | يستهلك الجميع |
| 15 Autonomous Agent | الاعتماد، التدقيق | — | `agent_definitions`, `agent_runs`, `agent_tasks`, `agent_permissions`, `agent_action_logs` | `agent.action_blocked` |

## أمثلة العبور التي طلبها في PART 4
1. تحذير مبكر يصدر `warning.created`، فتستهلكه Control Tower فتُنشئ تنبيهاً، ويُربط بقصة في الرادار عبر `entity_id`.
2. انتهاء رخصة يصدر `license.expired`، فيمنع Distribution أي محاولة توزيع لذلك الأصل.
3. فجوة تغطية تصدر `gap.detected`، فيستهلكها Follow-up Generator فيُنشئ مهمة متابعة مربوطة بالقصة.
4. كل استهلاك يُسجَّل في `platform_events` باسم المستهلك ووقته، والفشل يُعيد الحدث ويزيد عدد المحاولات ويحفظ الخطأ.

## قواعد ملزمة
- لا وحدة تُعلن مكتملة لأن صفحتها موجودة؛ المقياس هو اختبار على قاعدة البيانات الحقيقية.
- لا استنتاج علاقات حساسة في الرسم المعرفي، ولا تصنيف قاطع لوسيط مشكوك فيه، ولا ادعاء إيراد بلا سجل دفع.
- الصلاحيات على مستوى القضية والوحدة، والمالية مقيّدة الدور، وكل عملية مؤثرة تُسجَّل.
