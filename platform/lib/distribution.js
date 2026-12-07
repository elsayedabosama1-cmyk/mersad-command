// محرك التوزيع: يبني لكل وجهة نسختها، ويحرس الموافقة، ويمنع التكرار.
// النشر نفسه مطفأ في هذا الإصدار: لا اتصال خارجي، ولا كتابة منشور. كل مهمة تتوقف عند حدّها وتقول لماذا.
import { createHash } from 'node:crypto';
import { audit } from './service.js';

export const PUBLISHING_ENABLED = false;
export const MAX_ATTEMPTS = 3;

function key(itemId, destinationId, version) {
  return createHash('sha256').update(`dist:${itemId}:${destinationId}:${version}`).digest('hex').slice(0, 32);
}

function configFor(db, destinationId) {
  return db.prepare('SELECT * FROM distribution_destinations WHERE destination_id = ?').get(destinationId);
}

// إعداد الوجهة لا يجعلها موصولة. الاتصال يُعلن صراحةً، ويُسجَّل سببه.
export function configureDestination(db, actor, destinationId, input = {}) {
  const dest = db.prepare('SELECT * FROM destinations WHERE id = ?').get(destinationId);
  if (!dest) throw new Error('destination not found');
  const existing = configFor(db, destinationId);
  const values = [
    Number.isFinite(Number(input.max_chars)) ? Number(input.max_chars) : existing?.max_chars ?? null,
    input.link_mode || existing?.link_mode || 'full',
    input.hashtags ?? existing?.hashtags ?? null,
    input.media_kind ?? existing?.media_kind ?? null,
    Number.isFinite(Number(input.rate_limit_per_hour)) ? Number(input.rate_limit_per_hour) : existing?.rate_limit_per_hour ?? null,
  ];
  if (existing) {
    db.prepare(
      `UPDATE distribution_destinations SET max_chars = ?, link_mode = ?, hashtags = ?, media_kind = ?,
         rate_limit_per_hour = ?, updated_by = ?, updated_at = datetime('now') WHERE destination_id = ?`
    ).run(...values, String(actor), destinationId);
  } else {
    db.prepare(
      `INSERT INTO distribution_destinations (max_chars, link_mode, hashtags, media_kind, rate_limit_per_hour, destination_id, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(...values, destinationId, String(actor));
  }
  audit(db, actor, 'distribution.configure', 'destinations', destinationId, input.link_mode || 'keep');
  return configFor(db, destinationId);
}

export function setConnection(db, actor, destinationId, state, note = null) {
  if (!['not_connected', 'connected', 'expired'].includes(state)) throw new Error('invalid connection state');
  if (state === 'connected' && !String(note || '').trim()) {
    throw new Error('a connection needs a note naming the authorized connection used');
  }
  const cfg = configFor(db, destinationId);
  if (!cfg) throw new Error('configure the destination first');
  db.prepare(
    "UPDATE distribution_destinations SET connection_state = ?, connection_note = ?, updated_by = ?, updated_at = datetime('now') WHERE destination_id = ?"
  ).run(state, note, String(actor), destinationId);
  audit(db, actor, `distribution.connection.${state}`, 'destinations', destinationId, note);
  return configFor(db, destinationId);
}

// نسخة الوجهة: نفس الخبر بصياغة تليق بمكانها، لا نسخة واحدة للجميع.
export function formatFor(db, itemId, destinationId) {
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  const cfg = configFor(db, destinationId) || {};
  const maxChars = cfg.max_chars || 2000;
  let body = String(item.body || '');
  if (body.length > maxChars) body = `${body.slice(0, maxChars - 1).trimEnd()}…`;
  const link = cfg.link_mode === 'none' ? null : item.source_url || null;
  const tags = String(cfg.hashtags || '')
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((t) => (t.startsWith('#') ? t : `#${t}`));
  const media = db
    .prepare('SELECT id, kind, path FROM media WHERE meta IS NOT NULL ORDER BY id LIMIT 1')
    .get?.() || null;
  return {
    itemId,
    destinationId,
    title: String(item.title || '').slice(0, 120),
    body,
    link,
    hashtags: tags,
    media: media && (!cfg.media_kind || cfg.media_kind === media.kind) ? { id: media.id, kind: media.kind } : null,
    version: item.current_version,
  };
}

function latestApproval(db, itemId, version) {
  return db
    .prepare('SELECT * FROM approvals WHERE item_id = ? AND version = ? ORDER BY id DESC LIMIT 1')
    .get(itemId, version);
}

// فشل معالجة الوسائط يمنع النشر: لا نرسل خبراً بصورته ناقصة.
function mediaFailed(db, itemId) {
  return (
    db
      .prepare("SELECT COUNT(*) AS n FROM media_forensic_jobs WHERE item_id = ? AND status = 'failed'")
      .get(itemId).n > 0
  );
}

export function enqueue(db, actor, itemId, destinationId, { scheduledFor = null } = {}) {
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  const dest = db.prepare('SELECT * FROM destinations WHERE id = ?').get(destinationId);
  if (!dest) throw new Error('destination not found');
  if (!dest.active) throw new Error('destination is not active');
  const idem = key(itemId, destinationId, item.current_version);

  const same = db.prepare('SELECT * FROM distribution_jobs WHERE idempotency_key = ?').get(idem);
  if (same) return same; // نفس الإصدار لنفس الوجهة لا يُجدول مرتين

  const posted = db
    .prepare('SELECT id FROM posts WHERE item_id = ? AND destination_id = ? AND status != ? LIMIT 1')
    .get(itemId, destinationId, 'failed');
  let status = 'ready';
  let blockReason = null;
  if (posted) {
    status = 'skipped_duplicate';
    blockReason = 'already published to this destination';
  } else if (dest.approval_required === 1) {
    const ap = latestApproval(db, itemId, item.current_version);
    if (!ap || ap.decision !== 'approved') {
      status = 'blocked';
      blockReason = 'approval required for the current version';
    }
  }
  if (status === 'ready' && mediaFailed(db, itemId)) {
    status = 'blocked';
    blockReason = 'media processing failed';
  }
  if (status === 'ready' && scheduledFor) status = 'queued';

  const info = db
    .prepare(
      `INSERT INTO distribution_jobs (item_id, destination_id, version, idempotency_key, scheduled_for, status, block_reason, payload, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      itemId,
      destinationId,
      item.current_version,
      idem,
      scheduledFor,
      status,
      blockReason,
      JSON.stringify(formatFor(db, itemId, destinationId)),
      String(actor)
    );
  audit(db, actor, 'distribution.enqueue', 'distribution_jobs', Number(info.lastInsertRowid), `${dest.key} ${status}`);
  return db.prepare('SELECT * FROM distribution_jobs WHERE id = ?').get(Number(info.lastInsertRowid));
}

// التشغيل: يفحص كل شرط قبل أي إرسال، ثم يتوقف لأن النشر مطفأ.
export function runDue(db, actor, now = new Date()) {
  const stamp = now.toISOString();
  const jobs = db
    .prepare(
      `SELECT j.*, d.key AS dest_key FROM distribution_jobs j
         JOIN destinations d ON d.id = j.destination_id
        WHERE j.status IN ('ready','queued') AND (j.scheduled_for IS NULL OR j.scheduled_for <= ?)
        ORDER BY j.id`
    )
    .all(stamp);
  const result = { examined: jobs.length, blocked: 0, sent: 0, reasons: {} };
  for (const job of jobs) {
    const block = (reason) => {
      db.prepare("UPDATE distribution_jobs SET status = 'blocked', block_reason = ?, updated_at = datetime('now') WHERE id = ?").run(reason, job.id);
      db.prepare("INSERT INTO distribution_attempts (job_id, result, reason) VALUES (?, 'blocked', ?)").run(job.id, reason);
      result.blocked += 1;
      result.reasons[reason] = (result.reasons[reason] || 0) + 1;
    };
    const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(job.item_id);
    if (!item) {
      block('item removed');
      continue;
    }
    // تعديل جوهري بعد الموافقة يُبطلها.
    if (item.current_version !== job.version) {
      block('approval invalidated by a newer version');
      continue;
    }
    const dest = db.prepare('SELECT * FROM destinations WHERE id = ?').get(job.destination_id);
    if (dest.approval_required === 1) {
      const ap = latestApproval(db, job.item_id, job.version);
      if (!ap || ap.decision !== 'approved') {
        block('approval required for the current version');
        continue;
      }
    }
    const cfg = configFor(db, job.destination_id);
    if (!cfg || cfg.connection_state !== 'connected') {
      block('destination not connected');
      continue;
    }
    if (!PUBLISHING_ENABLED) {
      block('publishing disabled in this build');
      continue;
    }
  }
  if (jobs.length) audit(db, actor, 'distribution.run', 'distribution_jobs', null, JSON.stringify(result.reasons));
  return result;
}

export function retry(db, actor, jobId) {
  const job = db.prepare('SELECT * FROM distribution_jobs WHERE id = ?').get(jobId);
  if (!job) throw new Error('job not found');
  if (job.attempts >= MAX_ATTEMPTS) throw new Error('retry limit reached');
  if (!['blocked', 'failed'].includes(job.status)) throw new Error(`job is ${job.status}`);
  db.prepare("UPDATE distribution_jobs SET status = 'ready', attempts = attempts + 1, block_reason = NULL, updated_at = datetime('now') WHERE id = ?").run(jobId);
  db.prepare("INSERT INTO distribution_attempts (job_id, result, reason) VALUES (?, 'failed', ?)").run(jobId, job.block_reason);
  audit(db, actor, 'distribution.retry', 'distribution_jobs', jobId, job.block_reason);
  return db.prepare('SELECT * FROM distribution_jobs WHERE id = ?').get(jobId);
}

export function report(db, { from = null, to = null } = {}) {
  const rows = db
    .prepare(
      `SELECT d.key AS destination, j.status, COUNT(*) AS jobs
         FROM distribution_jobs j JOIN destinations d ON d.id = j.destination_id
        WHERE (? IS NULL OR j.created_at >= ?) AND (? IS NULL OR j.created_at <= ?)
        GROUP BY d.key, j.status ORDER BY d.key, j.status`
    )
    .all(from, from, to, to);
  const reasons = db
    .prepare(
      `SELECT block_reason, COUNT(*) AS n FROM distribution_jobs
        WHERE block_reason IS NOT NULL AND (? IS NULL OR created_at >= ?)
        GROUP BY block_reason ORDER BY n DESC`
    )
    .all(from, from);
  return { rows, reasons, publishingEnabled: PUBLISHING_ENABLED };
}

export function summary(db) {
  const total = db.prepare('SELECT COUNT(*) AS n FROM distribution_jobs').get().n;
  const byStatus = db.prepare('SELECT status, COUNT(*) AS n FROM distribution_jobs GROUP BY status').all();
  const connected = db
    .prepare("SELECT COUNT(*) AS n FROM distribution_destinations WHERE connection_state = 'connected'")
    .get().n;
  return {
    total,
    byStatus,
    connectedDestinations: connected,
    publishingEnabled: PUBLISHING_ENABLED,
    no_source: connected ? null : 'no_connected_destinations',
  };
}
