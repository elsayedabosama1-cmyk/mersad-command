// إدخال رابط يدوياً: نُسجّل ما جاء فعلاً، ونُسجّل ما مُنع بسببه. لا صفّ بلا رابط أصلي.
import { audit } from './service.js';

const TRACKING = [/^fbclid$/, /^mibextid$/, /^utm_/, /^si$/, /^igsh/, /^ref$/, /^_r$/, /^_t$/];

export function platformOf(url) {
  const u = String(url || '').toLowerCase();
  if (/facebook\.com|fb\.watch/.test(u)) return 'facebook';
  if (/youtube\.com|youtu\.be/.test(u)) return 'youtube';
  if (/tiktok\.com/.test(u)) return 'tiktok';
  if (/(^|\/\/)(x\.com|twitter\.com)/.test(u)) return 'x';
  if (/instagram\.com/.test(u)) return 'instagram';
  return 'other';
}

// نحفظ الرابط نظيفاً من معاملات التتبع، ونبقي ما يحدّد المحتوى (v= في فيسبوك).
export function normalizeUrl(url) {
  const raw = String(url || '').trim();
  if (!/^https?:\/\//i.test(raw)) throw new Error('url must start with http:// or https://');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('url is not valid');
  }
  for (const key of [...u.searchParams.keys()]) {
    if (TRACKING.some((re) => re.test(key))) u.searchParams.delete(key);
  }
  return u.toString();
}

// فيسبوك يضع «192K views · 2.4K reactions | » قبل العنوان الحقيقي؛ نزيلها ولا نحفظها كعنوان.
function cleanTitle(text) {
  return String(text || '')
    .replace(/^[\d.,]+[KM]?\s*views?\s*·\s*[\d.,]+[KM]?\s*reactions?\s*\|\s*/i, '')
    .replace(/^[\d.,]+[KM]?\s*(views?|مشاهدة)\s*\|\s*/i, '')
    .trim();
}

function firstLine(text, max = 180) {
  const line = String(text || '').split('\n').map((s) => s.trim()).find(Boolean) || '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export function recordIntake(db, actor, payload = {}) {
  const url = normalizeUrl(payload.url);
  const platform = payload.platform || platformOf(url);
  const prior = db.prepare('SELECT * FROM manual_intake WHERE url = ? AND state != ? ORDER BY id DESC LIMIT 1').get(url, 'blocked');
  if (prior) return { intake: prior, duplicate: true };

  const caption = String(payload.caption || payload.description || '').trim();
  // العنوان من نص المنشور إن وُجد، وإلا من عنوان الصفحة بعد تنظيفه.
  const title = firstLine(caption) || firstLine(cleanTitle(payload.title)) || `${platform} link`;
  const publishedAt = payload.publishedAt || null;
  const hasMedia = Boolean(payload.mediaPath);

  const info = db
    .prepare(
      `INSERT INTO content_items (kind, title, body, status, current_version, source_url, source_name, observed_at, verification, story_ref)
       VALUES (?, ?, ?, 'draft', 1, ?, ?, ?, 'checking', ?)`
    )
    .run(
      hasMedia ? 'video' : 'post',
      title,
      caption,
      url,
      payload.publisher || null,
      publishedAt,
      `manual:${platform}`
    );
  const itemId = Number(info.lastInsertRowid);

  let mediaId = null;
  if (hasMedia) {
    const meta = JSON.stringify({
      duration: payload.durationSeconds ?? null,
      width: payload.width ?? null,
      height: payload.height ?? null,
      codec: payload.codec ?? null,
      platform,
      sourceUrl: url,
    });
    const m = db
      .prepare('INSERT INTO media (kind, path, sha256, meta) VALUES (?, ?, ?, ?)')
      .run('video', payload.mediaPath, payload.sha256 || 'unknown', meta);
    mediaId = Number(m.lastInsertRowid);
  }

  const state = hasMedia ? 'fetched' : 'metadata_only';
  const row = db
    .prepare(
      `INSERT INTO manual_intake
        (item_id, url, platform, state, title, caption, publisher, published_at, thumbnail_url,
         media_path, media_bytes, duration_seconds, width, height, codec, fetched_by, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      itemId,
      url,
      platform,
      state,
      title,
      caption || null,
      payload.publisher || null,
      publishedAt,
      payload.thumbnailUrl || null,
      payload.mediaPath || null,
      Number.isFinite(Number(payload.mediaBytes)) ? Number(payload.mediaBytes) : null,
      Number.isFinite(Number(payload.durationSeconds)) ? Number(payload.durationSeconds) : null,
      Number.isFinite(Number(payload.width)) ? Number(payload.width) : null,
      Number.isFinite(Number(payload.height)) ? Number(payload.height) : null,
      payload.codec || null,
      String(actor),
      payload.detail ? JSON.stringify(payload.detail) : null
    );
  audit(db, actor, `intake.${state}`, 'manual_intake', Number(row.lastInsertRowid), `${platform} item ${itemId}`);
  return {
    intake: db.prepare('SELECT * FROM manual_intake WHERE id = ?').get(Number(row.lastInsertRowid)),
    itemId,
    mediaId,
    duplicate: false,
  };
}

// المنع يُسجَّل ولا يُخفى: رابط يحتاج جلسة، أو حساب خاص، أو موقع يحجب الجلب.
export function recordBlocked(db, actor, { url, blocker, detail = null } = {}) {
  const clean = normalizeUrl(url);
  if (!String(blocker || '').trim()) throw new Error('a blocked intake needs a reason');
  const row = db
    .prepare(
      `INSERT INTO manual_intake (url, platform, state, blocker, fetched_by, detail)
       VALUES (?, ?, 'blocked', ?, ?, ?)`
    )
    .run(clean, platformOf(clean), String(blocker).trim(), String(actor), detail ? JSON.stringify(detail) : null);
  audit(db, actor, 'intake.blocked', 'manual_intake', Number(row.lastInsertRowid), blocker);
  return db.prepare('SELECT * FROM manual_intake WHERE id = ?').get(Number(row.lastInsertRowid));
}

export function listIntake(db, { state = null, limit = 20 } = {}) {
  return db
    .prepare(
      `SELECT i.*, c.status AS item_status FROM manual_intake i
         LEFT JOIN content_items c ON c.id = i.item_id
        WHERE (? IS NULL OR i.state = ?)
        ORDER BY i.id DESC LIMIT ?`
    )
    .all(state, state, Math.min(Number(limit) || 20, 100));
}

export function summary(db) {
  const rows = db.prepare('SELECT state, COUNT(*) AS n FROM manual_intake GROUP BY state').all();
  const last = db.prepare('SELECT * FROM manual_intake ORDER BY id DESC LIMIT 1').get();
  const byPlatform = db.prepare('SELECT platform, COUNT(*) AS n FROM manual_intake GROUP BY platform').all();
  return {
    counts: rows,
    byPlatform,
    total: rows.reduce((s, r) => s + r.n, 0),
    last: last || null,
    no_source: rows.length ? null : 'no_manual_intake_yet',
  };
}
