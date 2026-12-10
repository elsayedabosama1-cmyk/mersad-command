// الذكاء التحريري: رادار القصص، ذكاء المصادر، مدقق الادعاءات، عقل التحرير.
// قاعدة صارمة: كل رقم هنا محسوب من صفوف فعلية في قاعدة البيانات.
// عند نقص البيانات نُعيد insufficient_data أو null، ولا نستبدلها بتقدير أو نتيجة مولّدة.
import { audit } from './service.js';

// audit() يسجّل نصاً؛ نُمرّر التفاصيل كـ JSON حتى تبقى قابلة للقراءة في سجل التدقيق.
const log = (db, actor, action, entity, entityId, detail = null) =>
  audit(db, actor, action, entity, entityId, detail == null ? null : JSON.stringify(detail));

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

// ───────────────────────────── رادار القصص ─────────────────────────────
export function createTopic(db, actor, { slug, title, keywords = '' }) {
  if (!slug || !title) throw new Error('slug and title are required');
  const dup = db.prepare('SELECT id FROM topics WHERE slug = ?').get(slug);
  if (dup) throw new Error('topic already exists');
  const r = db
    .prepare('INSERT INTO topics (slug, title, keywords, created_by) VALUES (?,?,?,?)')
    .run(slug, title, keywords, actor);
  log(db, actor, 'topic.create', 'topics', r.lastInsertRowid, { slug });
  return r.lastInsertRowid;
}

export function listTopics(db, { status = null } = {}) {
  const rows = status
    ? db.prepare('SELECT * FROM topics WHERE status = ? ORDER BY id DESC').all(status)
    : db.prepare('SELECT * FROM topics ORDER BY id DESC').all();
  return rows.map((t) => ({
    ...t,
    itemCount: db.prepare('SELECT count(*) AS n FROM topic_items WHERE topic_id = ?').get(t.id).n,
  }));
}

export function linkItemToTopic(db, actor, topicId, itemId) {
  const topic = db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId);
  if (!topic) throw new Error('topic not found');
  const item = db.prepare('SELECT id FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  db.prepare('INSERT OR IGNORE INTO topic_items (topic_id, item_id, added_by) VALUES (?,?,?)').run(
    topicId,
    itemId,
    actor
  );
  db.prepare("UPDATE topics SET last_seen_at = ? WHERE id = ?").run(stamp(), topicId);
  log(db, actor, 'topic.link', 'topics', topicId, { itemId });
}

// لقطة حقيقية: عدد الأخبار ومصادرها داخل نافذة زمنية.
export function snapshotTopic(db, topicId, windowHours = 24) {
  const topic = db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId);
  if (!topic) throw new Error('topic not found');
  const row = db
    .prepare(
      `SELECT count(DISTINCT ci.id) AS items,
              count(DISTINCT COALESCE(NULLIF(ci.source_name, ''), ci.source_url)) AS sources
         FROM topic_items ti
         JOIN content_items ci ON ci.id = ti.item_id
        WHERE ti.topic_id = ?
          AND (ci.observed_at IS NULL OR ci.observed_at >= datetime('now', ?))`
    )
    .get(topicId, `-${Number(windowHours)} hours`);
  db.prepare(
    'INSERT INTO topic_snapshots (topic_id, window_hours, item_count, source_count) VALUES (?,?,?,?)'
  ).run(topicId, Number(windowHours), row.items, row.sources);
  return { items: row.items, sources: row.sources, windowHours: Number(windowHours) };
}

// الاتجاه من لقطتين حقيقيتين على الأقل؛ لقطة واحدة تعني «لا بيانات كافية».
export function computeTrend(db, topicId) {
  const snaps = db
    .prepare('SELECT item_count, taken_at FROM topic_snapshots WHERE topic_id = ? ORDER BY id DESC LIMIT 2')
    .all(topicId);
  if (snaps.length < 2) {
    db.prepare("UPDATE topics SET trend = 'insufficient_data' WHERE id = ?").run(topicId);
    return { trend: 'insufficient_data', delta: null };
  }
  const delta = snaps[0].item_count - snaps[1].item_count;
  const trend = delta > 0 ? 'rising' : delta < 0 ? 'falling' : 'flat';
  db.prepare('UPDATE topics SET trend = ?, score = ? WHERE id = ?').run(trend, snaps[0].item_count, topicId);
  return { trend, delta };
}

export function refreshTopics(db) {
  const ids = db.prepare("SELECT id FROM topics WHERE status = 'active'").all().map((r) => r.id);
  const out = [];
  for (const id of ids) {
    snapshotTopic(db, id);
    out.push({ topicId: id, ...computeTrend(db, id) });
  }
  return out;
}

export function topicDetail(db, topicId) {
  const topic = db.prepare('SELECT * FROM topics WHERE id = ?').get(topicId);
  if (!topic) throw new Error('topic not found');
  const items = db
    .prepare(
      `SELECT ci.id, ci.title, ci.source_name, ci.source_url, ci.observed_at, ci.verification
         FROM topic_items ti JOIN content_items ci ON ci.id = ti.item_id
        WHERE ti.topic_id = ? ORDER BY COALESCE(ci.observed_at, ci.created_at) DESC LIMIT 100`
    )
    .all(topicId);
  const snapshots = db
    .prepare('SELECT taken_at, item_count, source_count, window_hours FROM topic_snapshots WHERE topic_id = ? ORDER BY id DESC LIMIT 24')
    .all(topicId);
  const sources = db
    .prepare(
      `SELECT COALESCE(NULLIF(ci.source_name, ''), ci.source_url) AS source, count(*) AS n
         FROM topic_items ti JOIN content_items ci ON ci.id = ti.item_id
        WHERE ti.topic_id = ? GROUP BY 1 ORDER BY n DESC`
    )
    .all(topicId);
  return { topic, items, snapshots, sources };
}

// ───────────────────────────── ذكاء المصادر ─────────────────────────────
export function recordSourceEvent(db, actor, sourceId, { kind, detail = null, url = null }) {
  if (!['publish', 'correction', 'error', 'retraction'].includes(kind)) throw new Error('invalid event kind');
  const src = db.prepare('SELECT id FROM sources WHERE id = ?').get(sourceId);
  if (!src) throw new Error('source not found');
  const r = db
    .prepare('INSERT INTO source_events (source_id, kind, detail, url, recorded_by) VALUES (?,?,?,?,?)')
    .run(sourceId, kind, detail, url, actor);
  log(db, actor, 'source.event', 'sources', sourceId, { kind });
  return r.lastInsertRowid;
}

// الموثوقية = نشر / (نشر + تصحيح + سحب). بلا أحداث = null، لا رقم مخترع.
export function sourceProfile(db, sourceId) {
  const source = db.prepare('SELECT * FROM sources WHERE id = ?').get(sourceId);
  if (!source) throw new Error('source not found');
  const counts = { publish: 0, correction: 0, error: 0, retraction: 0 };
  let lastPublished = null;
  for (const row of db
    .prepare('SELECT kind, count(*) AS n, max(at) AS last FROM source_events WHERE source_id = ? GROUP BY kind')
    .all(sourceId)) {
    counts[row.kind] = row.n;
    if (row.kind === 'publish') lastPublished = row.last;
  }
  const denom = counts.publish + counts.correction + counts.retraction;
  const reliability = denom > 0 ? Number((counts.publish / denom).toFixed(3)) : null;
  db.prepare(
    `INSERT INTO source_profiles (source_id, reliability, corrections, published_count, last_published_at, updated_at)
     VALUES (?,?,?,?,?,?)
     ON CONFLICT(source_id) DO UPDATE SET reliability = excluded.reliability,
       corrections = excluded.corrections, published_count = excluded.published_count,
       last_published_at = excluded.last_published_at, updated_at = excluded.updated_at`
  ).run(sourceId, reliability, counts.correction, counts.publish, lastPublished, stamp());
  const relations = db
    .prepare(
      `SELECT r.kind, r.weight, r.evidence_url,
              CASE WHEN r.source_a = ? THEN r.source_b ELSE r.source_a END AS related_id
         FROM source_relations r WHERE r.source_a = ? OR r.source_b = ?`
    )
    .all(sourceId, sourceId, sourceId);
  return {
    source,
    reliability,
    basis: denom > 0 ? { publish: counts.publish, correction: counts.correction, retraction: counts.retraction } : 'insufficient_data',
    errors: counts.error,
    lastPublishedAt: lastPublished,
    relations,
  };
}

export function sourceLeaderboard(db, limit = 20) {
  return db
    .prepare(
      `SELECT s.id, s.name, s.trust_score, p.reliability, p.published_count, p.corrections, p.last_published_at
         FROM sources s LEFT JOIN source_profiles p ON p.source_id = s.id
        WHERE s.active = 1 ORDER BY COALESCE(p.published_count, 0) DESC, s.name LIMIT ?`
    )
    .all(Number(limit));
}

export function addSourceRelation(db, actor, { sourceA, sourceB, kind, evidenceUrl = null }) {
  if (sourceA === sourceB) throw new Error('a source cannot relate to itself');
  if (!['syndicates', 'cites', 'sister', 'competes'].includes(kind)) throw new Error('invalid relation kind');
  for (const id of [sourceA, sourceB]) {
    if (!db.prepare('SELECT id FROM sources WHERE id = ?').get(id)) throw new Error('source not found');
  }
  const r = db
    .prepare('INSERT INTO source_relations (source_a, source_b, kind, evidence_url) VALUES (?,?,?,?)')
    .run(sourceA, sourceB, kind, evidenceUrl);
  log(db, actor, 'source.relation', 'sources', sourceA, { sourceB, kind });
  return r.lastInsertRowid;
}

// ───────────────────────────── مدقق الادعاءات ─────────────────────────────
const CLAIM_MARKERS = /(قال|أعلن|صرح|أفاد|ذكر|أكد|نفى|بحسب|وفقًا|وفقا|كشف|أشار|أوضح)/;

// استخراج قائم على قواعد لغوية، لا على نموذج لغوي: origin = rule ويبقى unverified حتى مراجعة بشرية.
export function extractClaims(db, actor, itemId) {
  const item = db.prepare('SELECT id, body FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  const sentences = String(item.body || '')
    .split(/[.!؟?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && CLAIM_MARKERS.test(s));
  let added = 0;
  const seen = new Set(
    db.prepare('SELECT text FROM claims WHERE item_id = ?').all(itemId).map((r) => r.text)
  );
  for (const text of sentences.slice(0, 50)) {
    if (seen.has(text)) continue;
    db.prepare("INSERT INTO claims (item_id, text, origin, status) VALUES (?,?,'rule','unverified')").run(itemId, text);
    seen.add(text);
    added += 1;
  }
  log(db, actor, 'claim.extract', 'content_items', itemId, { added });
  return { added, considered: sentences.length };
}

export function addClaim(db, actor, { itemId = null, text, origin = 'manual' }) {
  if (!text || text.trim().length < 5) throw new Error('claim text is required');
  if (!['manual', 'rule', 'ai'].includes(origin)) throw new Error('invalid origin');
  if (itemId && !db.prepare('SELECT id FROM content_items WHERE id = ?').get(itemId)) throw new Error('item not found');
  const r = db
    .prepare("INSERT INTO claims (item_id, text, origin, status) VALUES (?,?,?,'unverified')")
    .run(itemId, text.trim(), origin);
  log(db, actor, 'claim.create', 'claims', r.lastInsertRowid, { origin });
  return r.lastInsertRowid;
}

export function addEvidence(db, actor, claimId, { sourceUrl, excerpt = null, stance, origin = 'manual' }) {
  const claim = db.prepare('SELECT id FROM claims WHERE id = ?').get(claimId);
  if (!claim) throw new Error('claim not found');
  if (!sourceUrl) throw new Error('sourceUrl is required: evidence without a source is not evidence');
  if (!['supports', 'refutes', 'neutral'].includes(stance)) throw new Error('invalid stance');
  const r = db
    .prepare('INSERT INTO claim_evidence (claim_id, source_url, excerpt, stance, origin, added_by) VALUES (?,?,?,?,?,?)')
    .run(claimId, sourceUrl, excerpt, stance, origin, actor);
  log(db, actor, 'claim.evidence', 'claims', claimId, { stance });
  return r.lastInsertRowid;
}

// المراجعة بشرية فقط، وبدليل: لا تحقق بدون دليل داعم، ولا تكذيب بدون دليل نافٍ.
export function reviewClaim(db, actor, claimId, { decision, note = null }) {
  const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(claimId);
  if (!claim) throw new Error('claim not found');
  const evidence = db.prepare('SELECT stance, count(*) AS n FROM claim_evidence WHERE claim_id = ? GROUP BY stance').all(claimId);
  const supports = evidence.find((e) => e.stance === 'supports')?.n || 0;
  const refutes = evidence.find((e) => e.stance === 'refutes')?.n || 0;
  let status;
  if (decision === 'verify') {
    if (!supports) throw new Error('cannot verify without supporting evidence');
    status = 'verified';
  } else if (decision === 'refute') {
    if (!refutes) throw new Error('cannot refute without refuting evidence');
    status = 'refuted';
  } else if (decision === 'dispute') {
    if (!supports && !refutes) throw new Error('cannot dispute without evidence');
    status = 'disputed';
  } else if (decision === 'reopen') {
    status = 'unverified';
  } else {
    throw new Error('invalid decision');
  }
  db.prepare('UPDATE claims SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?').run(status, actor, stamp(), claimId);
  db.prepare('INSERT INTO claim_reviews (claim_id, reviewer, decision, note) VALUES (?,?,?,?)').run(claimId, actor, decision, note);
  log(db, actor, 'claim.review', 'claims', claimId, { decision, status });
  return { status, supports, refutes };
}

export function claimDetail(db, claimId) {
  const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(claimId);
  if (!claim) throw new Error('claim not found');
  return {
    claim,
    evidence: db.prepare('SELECT id, source_url, excerpt, stance, origin, added_at FROM claim_evidence WHERE claim_id = ? ORDER BY id').all(claimId),
    reviews: db.prepare('SELECT decision, note, at FROM claim_reviews WHERE claim_id = ? ORDER BY id').all(claimId),
  };
}

export function listClaims(db, { status = null, itemId = null } = {}) {
  if (status && itemId) return db.prepare('SELECT * FROM claims WHERE status = ? AND item_id = ? ORDER BY id DESC LIMIT 200').all(status, itemId);
  if (status) return db.prepare('SELECT * FROM claims WHERE status = ? ORDER BY id DESC LIMIT 200').all(status);
  if (itemId) return db.prepare('SELECT * FROM claims WHERE item_id = ? ORDER BY id DESC LIMIT 200').all(itemId);
  return db.prepare('SELECT * FROM claims ORDER BY id DESC LIMIT 200').all();
}

// ───────────────────────────── عقل التحرير ─────────────────────────────
const parseList = (v, fallback = []) => {
  if (v == null) return fallback;
  if (Array.isArray(v)) return v;
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

export function setBrandStyle(db, actor, brand, data = {}) {
  if (!brand) throw new Error('brand is required');
  const existing = db.prepare('SELECT * FROM brand_styles WHERE brand = ?').get(brand) || {};
  const row = {
    tone: data.tone ?? existing.tone ?? null,
    audience: data.audience ?? existing.audience ?? null,
    approved: JSON.stringify(parseList(data.approvedTerms ?? existing.approved_terms)),
    banned: JSON.stringify(parseList(data.bannedTerms ?? existing.banned_terms)),
    rules: JSON.stringify(parseList(data.styleRules ?? existing.style_rules)),
    visual: data.visualIdentity ?? existing.visual_identity ?? null,
  };
  db.prepare(
    `INSERT INTO brand_styles (brand, tone, audience, approved_terms, banned_terms, style_rules, visual_identity, updated_by, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(brand) DO UPDATE SET tone = excluded.tone, audience = excluded.audience,
       approved_terms = excluded.approved_terms, banned_terms = excluded.banned_terms,
       style_rules = excluded.style_rules, visual_identity = excluded.visual_identity,
       updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).run(brand, row.tone, row.audience, row.approved, row.banned, row.rules, row.visual, actor, stamp());
  log(db, actor, 'brand.style', 'brand_styles', brand, null);
  return getBrandStyle(db, brand);
}

export function getBrandStyle(db, brand) {
  const row = db.prepare('SELECT * FROM brand_styles WHERE brand = ?').get(brand);
  if (!row) return null;
  return {
    brand: row.brand,
    tone: row.tone,
    audience: row.audience,
    approvedTerms: parseList(row.approved_terms),
    bannedTerms: parseList(row.banned_terms),
    styleRules: parseList(row.style_rules),
    visualIdentity: row.visual_identity,
    updatedAt: row.updated_at,
  };
}

export function checkTerminology(db, brand, text) {
  const style = getBrandStyle(db, brand);
  if (!style) return { brand, ok: null, note: 'no_style_defined', banned: [], approvedMissing: [] };
  const body = String(text || '');
  const banned = style.bannedTerms.filter((t) => t && body.includes(t));
  const approvedMissing = style.approvedTerms.filter((t) => t && !body.includes(t));
  return { brand, ok: banned.length === 0, banned, approvedMissing };
}

export function logCoverage(db, { brand = null, topicId = null, itemId = null }) {
  const r = db.prepare('INSERT INTO coverage_log (brand, topic_id, item_id) VALUES (?,?,?)').run(brand, topicId, itemId);
  return r.lastInsertRowid;
}
