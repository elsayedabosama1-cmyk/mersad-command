// تصدير ما في قاعدة البيانات إلى ملف تقرأه لوحة القيادة.
// اللوحة تقرأ من هذا الملف، ومصدره قاعدة البيانات، لا ملفات ثابتة.
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { APPROVAL_ONLY } from './seed.js';

const dbFile = process.env.MIRSAD_DB || path.join(import.meta.dirname, '..', 'data', 'mersad.db');
const outFile = process.env.MIRSAD_PLATFORM_JSON || '/downloads/mersad/src/platform.json';

const KIND_AR = {
  facebook_page: 'صفحة فيسبوك',
  facebook_group: 'جروب فيسبوك',
  youtube: 'يوتيوب',
  website: 'موقع',
  android: 'تطبيق',
};
const MODE_AR = { auto: 'تلقائي', manual: 'يدوي', conditional: 'شرطي', draft_only: 'مسودات', contextual: 'سياقي' };
const AUDIT_AR = {
  'destination.create': 'إضافة وجهة',
  'content.create': 'إنشاء محتوى',
  'content.revise': 'إصدار جديد',
  'content.submit': 'إرسال للموافقة',
  'content.approved': 'موافقة',
  'content.rejected': 'رفض',
  'content.publish': 'نشر',
  'user.create': 'إضافة مستخدم',
  'auth.login': 'تسجيل دخول',
  'auth.logout': 'تسجيل خروج',
  'auth.password': 'تغيير كلمة السر',
  'queue.enqueue': 'جدولة',
};
const STATUS_AR = {
  draft: 'مسودة',
  pending_approval: 'بانتظار الموافقة',
  approved: 'معتمد',
  rejected: 'مرفوض',
  scheduled: 'مجدول',
  published: 'منشور',
  frozen: 'مجمّد',
};

export function exportPlatform(db, file = outFile) {
  const count = (sql, ...args) => db.prepare(sql).get(...args).n;
  const byStatus = Object.fromEntries(
    db.prepare('SELECT status, count(*) AS n FROM content_items GROUP BY status').all().map((r) => [r.status, r.n])
  );
  const payload = {
    generated: new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' '),
    source: 'sqlite',
    counts: {
      items: count('SELECT count(*) AS n FROM content_items'),
      withSource: count('SELECT count(*) AS n FROM content_items WHERE source_url IS NOT NULL'),
      destinations: count('SELECT count(*) AS n FROM destinations'),
      approvalRequired: count('SELECT count(*) AS n FROM destinations WHERE approval_required = 1'),
      approvalOnly: db.prepare('SELECT count(*) AS n FROM destinations WHERE key IN (' + [...APPROVAL_ONLY].map(() => '?').join(',') + ')').get(...APPROVAL_ONLY).n,
      sources: count('SELECT count(*) AS n FROM sources'),
      alerts: count('SELECT count(*) AS n FROM alerts'),
      audit: count('SELECT count(*) AS n FROM audit_log'),
      users: count('SELECT count(*) AS n FROM users'),
      byStatus,
    },
    destinations: db
      .prepare('SELECT key, name, kind, publish_mode, approval_required, active FROM destinations ORDER BY id')
      .all()
      .map((d) => ({
        key: d.key,
        name: d.name,
        kind: KIND_AR[d.kind] || d.kind,
        mode: MODE_AR[d.publish_mode] || d.publish_mode,
        approval: d.approval_required === 1,
        active: d.active === 1,
      })),
    items: db
      .prepare(
        `SELECT title, source_name, status, observed_at FROM content_items
          ORDER BY id DESC LIMIT 14`
      )
      .all()
      .map((i) => ({
        title: i.title,
        source: i.source_name || 'غير متاح',
        status: STATUS_AR[i.status] || i.status,
        at: i.observed_at ? i.observed_at.slice(0, 16).replace('T', ' ') : 'غير متاح',
      })),
    audit: db
      .prepare(
        `SELECT action, count(*) AS n, max(at) AS at, max(actor) AS actor
           FROM audit_log WHERE action <> 'seed.run'
          GROUP BY action ORDER BY max(id) DESC LIMIT 6`
      )
      .all()
      .map((a) => ({ ...a, action_ar: AUDIT_AR[a.action] || a.action })),
    alerts: db.prepare('SELECT severity, title, created_at FROM alerts ORDER BY id DESC LIMIT 5').all(),
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload, null, 1));
  return { file, counts: payload.counts };
}

if (process.argv[1] && process.argv[1].endsWith('export.js')) {
  const db = openDb(dbFile);
  const out = exportPlatform(db);
  db.close();
  console.log(JSON.stringify(out));
}
