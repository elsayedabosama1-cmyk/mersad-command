// طبقة الخدمة: كل كتابة تمر من هنا، وكل قاعدة تُختبر، وكل حركة تُسجَّل في سجل التدقيق.
import crypto from 'node:crypto';
import { tx } from './db.js';

const APPROVER_ROLES = new Set(['owner', 'reviewer']);
const PUBLISH_ROLES = new Set(['owner', 'editor']);

function hashOf(title, body) {
  return crypto.createHash('sha256').update(`${title}\u0000${body}`).digest('hex');
}

function getUser(db, userId) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u || !u.active) throw new Error('user not found or inactive');
  return u;
}

export function audit(db, actor, action, entity, entityId, detail = null) {
  db.prepare(
    'INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)'
  ).run(String(actor), action, entity, entityId == null ? null : String(entityId), detail);
}

export function createUser(db, { email, name, role = 'editor', passwordHash = null }) {
  const r = db
    .prepare('INSERT INTO users (email, name, role, password_hash) VALUES (?, ?, ?, ?)')
    .run(email, name, role, passwordHash);
  const id = Number(r.lastInsertRowid);
  audit(db, email, 'user.create', 'users', id, role);
  return id;
}

export function createDestination(db, actor, d) {
  const r = db
    .prepare(
      `INSERT INTO destinations
        (key, name, kind, url, publish_mode, approval_required, content_review, notifications, scheduling, daily_cap)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      d.key,
      d.name,
      d.kind,
      d.url ?? null,
      d.publishMode ?? 'manual',
      d.approvalRequired ?? 1,
      d.contentReview ?? 1,
      d.notifications ?? 1,
      d.scheduling ?? 1,
      d.dailyCap ?? null
    );
  const id = Number(r.lastInsertRowid);
  audit(db, actor, 'destination.create', 'destinations', id, d.key);
  return id;
}

export function listDestinations(db) {
  return db.prepare('SELECT * FROM destinations ORDER BY id').all();
}

export function createItem(db, actor, { storyId = null, destinationId = null, kind = 'post', title, body = '' }) {
  return tx(db, () => {
    const u = getUser(db, actor);
    const r = db
      .prepare(
        `INSERT INTO content_items (story_id, destination_id, kind, title, body, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(storyId, destinationId, kind, title, body, actor);
    const id = Number(r.lastInsertRowid);
    db.prepare(
      `INSERT INTO content_versions (item_id, version, title, body, hash, created_by)
       VALUES (?, 1, ?, ?, ?, ?)`
    ).run(id, title, body, hashOf(title, body), actor);
    audit(db, u.email, 'content.create', 'content_items', id, kind);
    return id;
  });
}

/**
 * أي تعديل جوهري في النص = إصدار جديد، والموافقات السابقة لا تسري عليه.
 * تعديل لا يغيّر النص لا ينشئ إصدارًا.
 */
export function updateItem(db, actor, itemId, { title, body }) {
  return tx(db, () => {
    const u = getUser(db, actor);
    const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
    if (!item) throw new Error('item not found');
    if (item.status === 'frozen') throw new Error('item is frozen');
    if (item.status === 'published') throw new Error('published item cannot be edited, create a new item');

    const current = db
      .prepare('SELECT * FROM content_versions WHERE item_id = ? AND version = ?')
      .get(itemId, item.current_version);
    const nextTitle = title ?? current.title;
    const nextBody = body ?? current.body;
    const hash = hashOf(nextTitle, nextBody);
    if (hash === current.hash) return item.current_version;

    const nextVersion = item.current_version + 1;
    db.prepare(
      `INSERT INTO content_versions (item_id, version, title, body, hash, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(itemId, nextVersion, nextTitle, nextBody, hash, actor);
    db.prepare(
      `UPDATE content_items
         SET title = ?, body = ?, current_version = ?, status = 'draft', updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextTitle, nextBody, nextVersion, itemId);
    audit(db, u.email, 'content.revise', 'content_items', itemId, `v${nextVersion}`);
    return nextVersion;
  });
}

export function submitForApproval(db, actor, itemId) {
  return tx(db, () => {
    const u = getUser(db, actor);
    const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
    if (!item) throw new Error('item not found');
    if (item.status === 'frozen') throw new Error('item is frozen');
    db.prepare("UPDATE content_items SET status = 'pending_approval', updated_at = datetime('now') WHERE id = ?").run(itemId);
    audit(db, u.email, 'content.submit', 'content_items', itemId, `v${item.current_version}`);
  });
}

export function decide(db, actor, itemId, { decision, reason = null }) {
  return tx(db, () => {
    const u = getUser(db, actor);
    if (!APPROVER_ROLES.has(u.role)) throw new Error(`role ${u.role} cannot approve`);
    if (decision === 'rejected' && !(reason && reason.trim())) throw new Error('rejection requires a reason');
    const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
    if (!item) throw new Error('item not found');
    db.prepare(
      `INSERT INTO approvals (item_id, version, decision, reason, decided_by)
       VALUES (?, ?, ?, ?, ?)`
    ).run(itemId, item.current_version, decision, reason, actor);
    db.prepare("UPDATE content_items SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      decision === 'approved' ? 'approved' : 'rejected',
      itemId
    );
    audit(db, u.email, `content.${decision}`, 'content_items', itemId, `v${item.current_version}${reason ? `: ${reason}` : ''}`);
  });
}

export function enqueue(db, actor, itemId, destinationId, runAt) {
  return tx(db, () => {
    const u = getUser(db, actor);
    const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
    if (!item) throw new Error('item not found');
    const dest = db.prepare('SELECT * FROM destinations WHERE id = ?').get(destinationId);
    if (!dest) throw new Error('destination not found');
    if (dest.scheduling !== 1) throw new Error('scheduling disabled for this destination');
    const r = db
      .prepare('INSERT INTO publish_queue (item_id, destination_id, run_at) VALUES (?, ?, ?)')
      .run(itemId, destinationId, runAt);
    audit(db, u.email, 'queue.enqueue', 'publish_queue', Number(r.lastInsertRowid), dest.key);
    return Number(r.lastInsertRowid);
  });
}

/** النشر: يرفض إن كانت الوجهة تتطلب موافقة ولا موافقة على الإصدار الحالي، أو المحتوى مجمّد. */
export function publish(db, actor, itemId, { destinationId, externalId = null, url = null }) {
  return tx(db, () => {
    const u = getUser(db, actor);
    if (!PUBLISH_ROLES.has(u.role)) throw new Error(`role ${u.role} cannot publish`);
    const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
    if (!item) throw new Error('item not found');
    if (item.status === 'frozen') throw new Error('item is frozen');
    const dest = db.prepare('SELECT * FROM destinations WHERE id = ?').get(destinationId);
    if (!dest) throw new Error('destination not found');
    if (!dest.active) throw new Error('destination is not active');
    if (dest.publish_mode === 'draft_only') throw new Error('destination is draft only');

    if (dest.approval_required === 1) {
      const ok = db
        .prepare(
          `SELECT 1 FROM approvals
            WHERE item_id = ? AND version = ? AND decision = 'approved' LIMIT 1`
        )
        .get(itemId, item.current_version);
      if (!ok) throw new Error('approval required for the current version');
    }

    const r = db
      .prepare(
        `INSERT INTO posts (item_id, destination_id, version, external_id, url, published_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(itemId, destinationId, item.current_version, externalId, url, actor);
    db.prepare("UPDATE content_items SET status = 'published', updated_at = datetime('now') WHERE id = ?").run(itemId);
    const postId = Number(r.lastInsertRowid);
    audit(db, u.email, 'content.publish', 'posts', postId, dest.key);
    audit(db, u.email, 'content.publish', 'content_items', itemId, `${dest.key}#${postId}`);
    return postId;
  });
}

/** تنبيه مع منع تكرار: نفس المفتاح لا يُنشئ تنبيهًا ثانيًا. */
export function raiseAlert(db, { severity, kind, title, body = '', sourceRef = null, dedupeKey }) {
  const r = db
    .prepare(
      `INSERT OR IGNORE INTO alerts (severity, kind, title, body, source_ref, dedupe_key)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(severity, kind, title, body, sourceRef, dedupeKey);
  return { created: r.changes === 1, id: Number(r.lastInsertRowid) };
}

export function recentAlerts(db, limit = 20) {
  return db.prepare('SELECT * FROM alerts ORDER BY id DESC LIMIT ?').all(limit);
}

export function auditTrail(db, entity, entityId) {
  return db
    .prepare('SELECT * FROM audit_log WHERE entity = ? AND entity_id = ? ORDER BY id')
    .all(entity, String(entityId));
}
