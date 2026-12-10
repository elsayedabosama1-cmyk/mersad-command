// فجوات التغطية: ما تغطيه المصادر المرصودة بكثافة ولا نملك عنه شيئاً منشوراً.
// نعلن الأساس صريحاً: «تغطيتنا» = معتمد أو منشور، ولو لم ننشر شيئاً نقول ذلك بدل تلوين الرقم.
import * as ev from './events.js';

const MIN_EXTERNAL = 3;

export function detect(db, actor, { windowHours = 24, date = null } = {}) {
  const w = Number(windowHours);
  const topics = db.prepare("SELECT id, title FROM topics WHERE status = 'active'").all();
  const created = [];
  const skipped = [];
  for (const t of topics) {
    const ext = db
      .prepare(
        `SELECT count(DISTINCT ci.id) AS items,
                count(DISTINCT COALESCE(NULLIF(ci.source_name,''), ci.source_url)) AS sources
           FROM topic_items ti JOIN content_items ci ON ci.id = ti.item_id
          WHERE ti.topic_id = ? AND (ci.observed_at IS NULL OR ci.observed_at >= datetime('now', ?))`
      )
      .get(t.id, `-${w} hours`);
    const ours = db
      .prepare(
        `SELECT count(DISTINCT ci.id) AS items
           FROM topic_items ti JOIN content_items ci ON ci.id = ti.item_id
          WHERE ti.topic_id = ? AND ci.status IN ('approved','published')
            AND (ci.observed_at IS NULL OR ci.observed_at >= datetime('now', ?))`
      )
      .get(t.id, `-${w} hours`);
    if ((ext.items || 0) < MIN_EXTERNAL) { skipped.push({ topicId: t.id, reason: 'below_minimum_external' }); continue; }
    if ((ours.items || 0) > 0) { skipped.push({ topicId: t.id, reason: 'we_covered_it' }); continue; }
    const score = Math.round((ext.items || 0) * (1 + Math.min((ext.sources || 0) / 5, 1)) * 10) / 10;
    const day = date || new Date().toISOString().slice(0, 10);
    const dedupeKey = `topic:${t.id}:${day}:${w}`;
    const existing = db.prepare('SELECT * FROM coverage_gaps WHERE dedupe_key = ?').get(dedupeKey);
    if (existing) { skipped.push({ topicId: t.id, reason: 'already_recorded' }); continue; }
    const info = db
      .prepare('INSERT INTO coverage_gaps (topic_id, window_hours, external_items, external_sources, our_items, score, dedupe_key) VALUES (?,?,?,?,?,?,?)')
      .run(t.id, w, ext.items, ext.sources || 0, ours.items || 0, score, dedupeKey);
    const id = Number(info.lastInsertRowid);
    ev.emit(db, actor, 'gap.detected', { entity: 'coverage_gaps', entityId: id, payload: { topicId: t.id, score } });
    created.push({ id, topicId: t.id, title: t.title, externalItems: ext.items, externalSources: ext.sources || 0, score });
  }
  const published = db.prepare("SELECT count(*) AS n FROM content_items WHERE status IN ('approved','published')").get().n;
  return {
    windowHours: w,
    created,
    skipped,
    baseline: published ? 'our_published_content' : 'no_published_content_yet',
    note: published ? null : 'لا يوجد محتوى معتمد أو منشور بعد، فكل موضوع تغطيه المصادر بكثافة يظهر كفجوة حتى ننشر أول خبر',
  };
}

export function listGaps(db, { status = 'open', limit = 50 } = {}) {
  const args = [];
  let clause = '';
  if (status) { clause = 'WHERE g.status = ?'; args.push(status); }
  args.push(limit);
  return db
    .prepare(
      `SELECT g.*, t.title AS topic_title FROM coverage_gaps g JOIN topics t ON t.id = g.topic_id
       ${clause} ORDER BY g.score DESC, g.id DESC LIMIT ?`
    )
    .all(...args);
}

export function convert(db, actor, gapId, { status = 'converted' } = {}) {
  if (!['converted', 'dismissed'].includes(status)) throw new Error('status must be converted or dismissed');
  const gap = db.prepare('SELECT * FROM coverage_gaps WHERE id = ?').get(gapId);
  if (!gap) throw new Error('gap not found');
  if (gap.status !== 'open') throw new Error('gap already closed');
  db.prepare("UPDATE coverage_gaps SET status = ?, converted_at = datetime('now') WHERE id = ?").run(status, gapId);
  if (status === 'converted') ev.emit(db, actor, 'gap.converted', { entity: 'coverage_gaps', entityId: gapId, payload: { topicId: gap.topic_id } });
  return { id: gapId, status };
}
