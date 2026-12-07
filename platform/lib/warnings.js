// التحذير المبكر: إشارة تُحسب من بياناتنا، مع أدلتها، ومراجعة بشرية، ودقة تُقاس بعد المراجعة فقط.
// لا نستخدم كلمة «تنبؤ مؤكد»: المستوى تقدير، والثقة تُحسب من حجم العينة وتنوع المصادر وتُعلن كما هي.
import * as ev from './events.js';

const LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const MIN_ITEMS = 5;

export function signalsFor(db, topicId, { windowHours = 24 } = {}) {
  const topic = db.prepare('SELECT id, title FROM topics WHERE id = ?').get(topicId);
  if (!topic) throw new Error('topic not found');
  const w = Number(windowHours);
  const now = db
    .prepare(
      `SELECT count(DISTINCT ci.id) AS items,
              count(DISTINCT COALESCE(NULLIF(ci.source_name,''), ci.source_url)) AS sources
         FROM topic_items ti JOIN content_items ci ON ci.id = ti.item_id
        WHERE ti.topic_id = ? AND (ci.observed_at IS NULL OR ci.observed_at >= datetime('now', ?))`
    )
    .get(topicId, `-${w} hours`);
  const baseline = db
    .prepare(
      `SELECT count(DISTINCT ci.id) AS items
         FROM topic_items ti JOIN content_items ci ON ci.id = ti.item_id
        WHERE ti.topic_id = ?
          AND ci.observed_at IS NOT NULL
          AND ci.observed_at >= datetime('now', ?) AND ci.observed_at < datetime('now', ?)`
    )
    .get(topicId, `-${w * 8} hours`, `-${w} hours`);
  const baselineDaily = Math.round(((baseline.items || 0) / 7) * 10) / 10;
  const ratio = Math.round(((now.items || 0) / Math.max(baselineDaily, 1)) * 10) / 10;
  return {
    topicId,
    title: topic.title,
    items: now.items || 0,
    sources: now.sources || 0,
    baselineDaily,
    baselineItems: baseline.items || 0,
    ratio,
    windowHours: w,
    enough: (now.items || 0) >= MIN_ITEMS,
  };
}

// القاعدة معلنة وصريحة: العتبة على النسبة، والثقة على حجم العينة وتنوع المصادر.
export function assess(s) {
  if (!s.enough) return { level: null, confidence: 0, reason: 'insufficient_evidence', signals: s };
  // قاعدة بلا تاريخ أسبوع كافٍ لا تُنتج نسبة ذات معنى: أول يوم استيراد يبدو دائماً «قفزة» كاذبة.
  if (s.baselineDaily < 1) return { level: null, confidence: 0, reason: 'baseline_too_thin', signals: s };
  let level = null;
  if (s.ratio >= 4 && s.sources >= 3) level = 'CRITICAL';
  else if (s.ratio >= 3) level = 'HIGH';
  else if (s.ratio >= 2) level = 'MEDIUM';
  else if (s.ratio >= 1.5) level = 'LOW';
  if (!level) return { level: null, confidence: 0, reason: 'below_threshold', signals: s };
  const confidence = Math.round(Math.min(0.9, 0.4 + 0.1 * Math.min(s.sources, 3) + 0.05 * Math.min(Math.floor(s.items / 2), 4)) * 100) / 100;
  return { level, confidence, score: s.ratio, reason: 'threshold_met', signals: s };
}

export function raise(db, actor, topicId, { windowHours = 24, date = null } = {}) {
  const s = signalsFor(db, topicId, { windowHours });
  const a = assess(s);
  if (!a.level) return { raised: false, reason: a.reason, signals: s };
  const day = date || new Date().toISOString().slice(0, 10);
  const dedupeKey = `topic:${topicId}:${day}`;
  const existing = db.prepare('SELECT * FROM early_warnings WHERE dedupe_key = ?').get(dedupeKey);
  if (existing) return { raised: false, reason: 'already_raised_today', warning: existing };
  const headline = `${s.title}: ${s.items} خبراً في ${s.windowHours} ساعة (${s.ratio}× المعتاد) من ${s.sources} مصدراً`;
  const info = db
    .prepare('INSERT INTO early_warnings (topic_id, level, score, confidence, headline, dedupe_key) VALUES (?,?,?,?,?,?)')
    .run(topicId, a.level, s.ratio, a.confidence, headline, dedupeKey);
  const id = Number(info.lastInsertRowid);
  const addEvidence = db.prepare('INSERT INTO warning_evidence (warning_id, kind, ref, detail) VALUES (?,?,?,?)');
  addEvidence.run(id, 'volume', String(topicId), `${s.items} خبراً في ${s.windowHours} ساعة، والمعتاد ${s.baselineDaily} يومياً`);
  addEvidence.run(id, 'sources', String(topicId), `${s.sources} مصدراً مختلفاً`);
  addEvidence.run(id, 'threshold', 'ratio', `${s.ratio}× المعدل اليومي (العتبة ${a.level})`);
  ev.emit(db, actor, 'warning.created', { entity: 'early_warnings', entityId: id, payload: { level: a.level, confidence: a.confidence, topicId } });
  return { raised: true, warning: { id, level: a.level, confidence: a.confidence, headline, score: s.ratio }, signals: s };
}

export function review(db, actor, warningId, { decision, note = null } = {}) {
  if (!['confirmed', 'dismissed'].includes(decision)) throw new Error('decision must be confirmed or dismissed');
  const row = db.prepare('SELECT * FROM early_warnings WHERE id = ?').get(warningId);
  if (!row) throw new Error('warning not found');
  if (row.status !== 'pending_review') throw new Error('warning already reviewed');
  db.prepare("UPDATE early_warnings SET status = ?, reviewed_by = ?, reviewed_at = datetime('now'), review_note = ? WHERE id = ?").run(
    decision, actor, note, warningId
  );
  return { id: warningId, status: decision, reviewedBy: actor };
}

export function evidenceFor(db, warningId) {
  return db.prepare('SELECT kind, ref, detail FROM warning_evidence WHERE warning_id = ? ORDER BY id').all(warningId);
}

export function listWarnings(db, { status = 'pending_review', limit = 50 } = {}) {
  const args = [];
  let clause = '';
  if (status) { clause = 'WHERE w.status = ?'; args.push(status); }
  args.push(limit);
  return db
    .prepare(
      `SELECT w.*, t.title AS topic_title FROM early_warnings w JOIN topics t ON t.id = w.topic_id
       ${clause} ORDER BY w.created_at DESC LIMIT ?`
    )
    .all(...args);
}

// الدقة تُحسب من المراجعات فقط؛ التحذيرات غير المراجعة لا تُحسب لا نجاحاً ولا فشلاً.
export function accuracy(db) {
  const r = db.prepare("SELECT status, count(*) AS n FROM early_warnings GROUP BY status").all();
  const get = (k) => (r.find((x) => x.status === k) || {}).n || 0;
  const confirmed = get('confirmed');
  const dismissed = get('dismissed');
  const reviewed = confirmed + dismissed;
  return {
    confirmed,
    dismissed,
    pending: get('pending_review'),
    reviewed,
    accuracy: reviewed ? Math.round((confirmed / reviewed) * 100) : null,
    note: reviewed ? null : 'no_reviewed_warnings_yet',
  };
}
