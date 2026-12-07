// ذكاء الجمهور: تصنيف تعليقات محفوظة فعلاً. التصنيف الآلي بقواعد لغوية، والتصنيف البشري يتقدّم عليه دائماً.
import { audit } from './service.js';

const log = (db, actor, action, entity, entityId, detail = null) =>
  audit(db, actor, action, entity, entityId, detail == null ? null : JSON.stringify(detail));
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

const RULES = [
  ['complaint', ['شكوى', 'سيء', 'سيئة', 'زفت', 'حرام', 'مشكلة', 'انقطاع', 'تأخر', 'غلاء', 'فساد', 'كارثة', 'مفيش', 'مش لاقي', 'استغاثة', 'بلا حل', 'مهمل']],
  ['question', ['؟', 'ليه', 'لماذا', 'كيف', 'متى', 'هل ', 'ايه ', 'إيه ', 'فين', 'أين', 'كام ', 'يعني ايه']],
  ['suggestion', ['ياريت', 'يا ريت', 'لازم', 'نتمنى', 'اقتراح', 'المفروض', 'يفضل', 'أقترح']],
  ['praise', ['شكرا', 'شكراً', 'تسلم', 'تحيا', 'ممتاز', 'رائع', 'برافو', 'الله ينور', 'جميل', 'أحسنت']],
];

export function categorizeComment(text) {
  const body = String(text || '');
  for (const [category, markers] of RULES) {
    if (markers.some((m) => body.includes(m))) return category;
  }
  return 'other';
}

// الاستيعاب آمن التكرار: external_id فريد، وإعادة نفس الملف لا تُنشئ صفوفاً جديدة.
export function ingestComments(db, actor, pageKey, payload) {
  if (!pageKey) throw new Error('pageKey is required');
  const list = Array.isArray(payload) ? payload : (payload && payload.comments) || [];
  if (!Array.isArray(list)) throw new Error('payload must contain a comments array');
  const insert = db.prepare(
    `INSERT OR IGNORE INTO audience_comments
     (page_key, external_id, post_id, message, likes, replies, by_page, created_at, created_cairo, category)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  );
  let added = 0;
  let skipped = 0;
  for (const c of list) {
    const message = String(c.message || '').trim();
    if (!message || !c.id) { skipped += 1; continue; }
    const r = insert.run(
      pageKey,
      String(c.id),
      c.post_id || null,
      message,
      Number(c.likes || 0),
      Number(c.replies || 0),
      c.by_page ? 1 : 0,
      c.created_utc || null,
      c.created_cairo || null,
      categorizeComment(message)
    );
    if (r.changes) added += 1; else skipped += 1;
  }
  log(db, actor, 'comments.ingest', 'audience_comments', pageKey, { added, skipped });
  return { added, skipped, total: list.length };
}

export function listComments(db, { page = null, category = null, limit = 100 } = {}) {
  let sql = 'SELECT id, page_key, external_id, post_id, message, likes, replies, category, category_origin, created_cairo FROM audience_comments WHERE 1=1';
  const args = [];
  if (page) { sql += ' AND page_key = ?'; args.push(page); }
  if (category) { sql += ' AND category = ?'; args.push(category); }
  sql += ' ORDER BY COALESCE(created_at, captured_at) DESC LIMIT ?';
  args.push(Number(limit));
  return db.prepare(sql).all(...args);
}

// أرقام حقيقية فقط؛ أي فئة بلا تعليقات تظهر بصفر ولا تُخفى.
export function commentStats(db, { page = null } = {}) {
  const rows = page
    ? db.prepare('SELECT category, count(*) AS n FROM audience_comments WHERE page_key = ? GROUP BY category').all(page)
    : db.prepare('SELECT category, count(*) AS n FROM audience_comments GROUP BY category').all();
  const byCategory = { question: 0, complaint: 0, praise: 0, suggestion: 0, other: 0 };
  for (const r of rows) byCategory[r.category] = r.n;
  const total = Object.values(byCategory).reduce((a, b) => a + b, 0);
  const pages = db.prepare('SELECT page_key, count(*) AS n FROM audience_comments GROUP BY page_key ORDER BY n DESC').all();
  const manual = db.prepare('SELECT count(*) AS n FROM audience_comments WHERE category_origin = ?').get('manual').n;
  return { total, byCategory, pages, manualReviewed: manual, note: total === 0 ? 'no_data' : null };
}

export function setCommentCategory(db, actor, commentId, category) {
  if (!['question', 'complaint', 'praise', 'suggestion', 'other'].includes(category)) throw new Error('invalid category');
  const row = db.prepare('SELECT id FROM audience_comments WHERE id = ?').get(commentId);
  if (!row) throw new Error('comment not found');
  db.prepare("UPDATE audience_comments SET category = ?, category_origin = 'manual', reviewed_by = ?, reviewed_at = ? WHERE id = ?")
    .run(category, actor, stamp(), commentId);
  log(db, actor, 'comment.category', 'audience_comments', commentId, { category });
  return { category };
}
