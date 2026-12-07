// برج التحكم: ثمانية عشر قسماً، كل قسم يقرأ مصدراً حقيقياً أو يقول صراحةً إنه بلا مصدر.
// لا نضع صفراً يبدو كأنه حالة حيّة. «لا مصدر» تعني أن القسم لا يُعرض كرقم حتى يوصَل.
const NO_SOURCE = (needs) => ({ status: 'no_source', value: null, needs });

function count(db, sql, ...args) {
  const row = db.prepare(sql).get(...args);
  return row ? (row.n ?? 0) : 0;
}

export function tower(db, now = new Date()) {
  const sections = [];
  const add = (key, title, fn) => {
    let s;
    try {
      s = fn();
    } catch (err) {
      s = { status: 'error', value: null, detail: String(err.message || err) };
    }
    sections.push({ key, title, ...s });
  };

  add('breaking_news', 'أخبار عاجلة', () => {
    const n = count(db, "SELECT count(*) AS n FROM content_items WHERE observed_at >= datetime('now','-60 minutes')");
    return { status: n ? 'ok' : 'empty', value: n, detail: 'عناصر وردت في آخر 60 دقيقة' };
  });
  add('early_warnings', 'تحذيرات مبكرة', () => {
    const n = count(db, "SELECT count(*) AS n FROM early_warnings WHERE status = 'pending_review'");
    return { status: n ? 'ok' : 'empty', value: n, detail: 'بانتظار مراجعة بشرية' };
  });
  add('stories_under_verification', 'قصص تحت التحقق', () => {
    const n = count(db, "SELECT count(*) AS n FROM follow_up_tasks WHERE status IN ('open','sent')");
    return { status: n ? 'ok' : 'empty', value: n, detail: 'متابعات مفتوحة أو مرسلة' };
  });
  add('investigation_cases', 'ملفات التحقيق', () => {
    const n = count(db, "SELECT count(*) AS n FROM investigation_cases WHERE status IN ('open','active')");
    return { status: n ? 'ok' : 'empty', value: n, detail: 'ملفات مفتوحة أو نشطة' };
  });
  add('pending_approvals', 'بانتظار الموافقة', () => {
    const n = count(db, "SELECT count(*) AS n FROM content_items WHERE status = 'pending_approval'");
    return { status: n ? 'ok' : 'empty', value: n, detail: 'لا نشر قبل الاعتماد' };
  });
  add('scheduled_publications', 'نشر مجدول', () => {
    const n = count(db, "SELECT count(*) AS n FROM content_items WHERE status = 'scheduled'");
    return { status: n ? 'ok' : 'empty', value: n, detail: 'مجدول ولم يُنشر بعد' };
  });
  add('publishing_failures', 'إخفاقات النشر', () => {
    const total = count(db, 'SELECT count(*) AS n FROM distribution_jobs');
    if (!total) return { status: 'empty', value: 0, detail: 'لا مهام توزيع بعد' };
    const blocked = count(db, "SELECT count(*) AS n FROM distribution_jobs WHERE status = 'blocked'");
    const failed = count(db, "SELECT count(*) AS n FROM distribution_jobs WHERE status = 'failed'");
    const top = db
      .prepare("SELECT block_reason, count(*) AS n FROM distribution_jobs WHERE block_reason IS NOT NULL GROUP BY block_reason ORDER BY n DESC LIMIT 1")
      .get();
    return {
      status: failed ? 'error' : blocked ? 'warn' : 'ok',
      value: failed,
      detail: `${blocked} مهام موقوفة${top ? ` — أكثر سبب: ${top.block_reason}` : ''}`,
    };
  });
  add('connected_accounts', 'الحسابات الموصولة', () => {
    const n = count(db, "SELECT count(*) AS n FROM destinations WHERE active = 1");
    const approval = count(db, "SELECT count(*) AS n FROM destinations WHERE approval_required = 1");
    return { status: n ? 'ok' : 'empty', value: n, detail: `${approval} منها لا تُنشر إلا بموافقة صريحة` };
  });
  add('source_health', 'صحة المصادر', () => {
    const total = count(db, "SELECT count(DISTINCT COALESCE(NULLIF(source_name,''), source_url)) AS n FROM content_items WHERE COALESCE(NULLIF(source_name,''), source_url) IS NOT NULL");
    const stale = count(db, "SELECT count(DISTINCT COALESCE(NULLIF(source_name,''), source_url)) AS n FROM content_items WHERE COALESCE(NULLIF(source_name,''), source_url) IS NOT NULL AND observed_at < datetime('now','-24 hours') AND COALESCE(NULLIF(source_name,''), source_url) NOT IN (SELECT COALESCE(NULLIF(source_name,''), source_url) FROM content_items WHERE observed_at >= datetime('now','-24 hours') AND COALESCE(NULLIF(source_name,''), source_url) IS NOT NULL)");
    return { status: total ? 'ok' : 'empty', value: total, detail: `${stale} مصدراً بلا خبر في 24 ساعة` };
  });
  add('audience_performance', 'أداء الجمهور', () => {
    const row = db.prepare('SELECT metric, value, captured_at FROM audience_metrics ORDER BY id DESC LIMIT 1').get();
    if (!row) return { status: 'empty', value: null, detail: 'لا نقاط قياس محفوظة' };
    return { status: 'ok', value: row.value, detail: `آخر نقطة: ${row.metric} — ${row.captured_at}` };
  });
  add('advertising_campaigns', 'الحملات الإعلانية', () => NO_SOURCE('لا بيانات معلنين أو حملات؛ الوحدة (#07) موقوفة على بيانات المالك'));
  add('financial_summary', 'الملخص المالي', () => NO_SOURCE('لا سجلات مالية؛ الوحدة (#08) لا تختلق إيراداً'));
  add('team_tasks', 'مهام الفريق', () => {
    const n = count(db, "SELECT count(*) AS n FROM item_assignments WHERE status = 'open'") + count(db, "SELECT count(*) AS n FROM follow_up_tasks WHERE status IN ('open','sent')");
    return { status: n ? 'ok' : 'empty', value: n, detail: 'تكليفات ومتابعات مفتوحة' };
  });
  add('critical_alerts', 'تنبيهات حرجة', () => {
    const n = count(db, "SELECT count(*) AS n FROM early_warnings WHERE level = 'CRITICAL' AND status = 'pending_review'");
    return { status: n ? 'ok' : 'empty', value: n, detail: 'تحذيرات حرجة بانتظار مراجعة' };
  });
  add('background_jobs', 'مهام الخلفية', () => {
    const pending = count(db, 'SELECT count(*) AS n FROM platform_events WHERE consumed_at IS NULL');
    const failed = count(db, 'SELECT count(*) AS n FROM platform_events WHERE attempts > 0 AND consumed_at IS NULL');
    return { status: pending ? 'ok' : 'empty', value: pending, detail: `${failed} منها أُعيدت بعد فشل` };
  });
  add('database_health', 'قاعدة البيانات والمساحة', () => {
    const items = count(db, 'SELECT count(*) AS n FROM content_items');
    const events = count(db, 'SELECT count(*) AS n FROM platform_events');
    return { status: 'ok', value: items, detail: `${events} حدثاً مسجّلاً` };
  });
  add('backup_status', 'حالة النسخ الاحتياطي', () => NO_SOURCE('لا آلية نسخ احتياطي مسجّلة بعد'));
  add('integration_health', 'صحة التكامل', () => {
    const last = db.prepare("SELECT max(observed_at) AS last FROM content_items WHERE observed_at IS NOT NULL").get();
    if (!last || !last.last) return { status: 'empty', value: null, detail: 'لا وقت آخر استيراد مسجّل' };
    // التواريخ تصل بصيغتين: ISO من فيسبوك، و«YYYY-MM-DD HH:MM:SS» من SQLite. لا نفترض صيغة واحدة.
    const raw = String(last.last);
    const iso = /[zZ]$|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`;
    const parsed = new Date(iso).getTime();
    const ageH = Number.isFinite(parsed) ? Math.round((now.getTime() - parsed) / 3600000) : null;
    if (ageH === null) return { status: 'error', value: null, detail: `تعذّر قراءة وقت آخر استيراد: ${raw}` };
    return { status: ageH > 24 ? 'stale' : 'ok', value: ageH, detail: `آخر استيراد قبل ${ageH} ساعة (${last.last})`, lastSuccessfulSync: last.last };
  });

  const byStatus = sections.reduce((a, s) => { a[s.status] = (a[s.status] || 0) + 1; return a; }, {});
  return {
    generatedAt: now.toISOString(),
    sections,
    counts: byStatus,
    noSource: sections.filter((s) => s.status === 'no_source').map((s) => s.key),
    note: 'كل قسم يقرأ مصدره أو يعلن أنه بلا مصدر؛ لا أرقام مزيفة لأغراض العرض',
  };
}
