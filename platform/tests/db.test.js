import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { migrate } from '../db/migrate.js';

function tmpDbFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mersad-'));
  return path.join(dir, 'test.db');
}

function seedUser(db, email = 'owner@mersad.test', role = 'owner') {
  const r = db
    .prepare('INSERT INTO users (email, name, role) VALUES (?, ?, ?)')
    .run(email, 'مالك', role);
  return Number(r.lastInsertRowid);
}

function seedDestination(db, overrides = {}) {
  const d = {
    key: 'test-page',
    name: 'صفحة اختبار',
    kind: 'facebook_page',
    publish_mode: 'manual',
    approval_required: 1,
    ...overrides,
  };
  const r = db
    .prepare(
      `INSERT INTO destinations (key, name, kind, publish_mode, approval_required)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(d.key, d.name, d.kind, d.publish_mode, d.approval_required);
  return Number(r.lastInsertRowid);
}

function seedItem(db, userId, { destinationId = null, version = 1, status = 'draft' } = {}) {
  const r = db
    .prepare(
      `INSERT INTO content_items (kind, title, body, status, current_version, created_by, destination_id)
       VALUES ('post', ?, ?, ?, ?, ?, ?)`
    )
    .run('عنوان', 'نص', status, version, userId, destinationId);
  const id = Number(r.lastInsertRowid);
  for (let v = 1; v <= version; v++) {
    db.prepare(
      `INSERT INTO content_versions (item_id, version, title, body, hash, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, v, 'عنوان', 'نص', `h${v}`, userId);
  }
  return id;
}

function approve(db, itemId, version, userId, decision = 'approved', reason = null) {
  db.prepare(
    `INSERT INTO approvals (item_id, version, decision, reason, decided_by)
     VALUES (?, ?, ?, ?, ?)`
  ).run(itemId, version, decision, reason, userId);
}

test('الترحيلات تُطبَّق مرة واحدة فقط', () => {
  const file = tmpDbFile();
  const db = openDb(file);
  assert.deepEqual(migrate(db), [], 'لا ترحيلات جديدة عند إعادة التشغيل');
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()
    .map((r) => r.name);
  for (const t of ['users', 'destinations', 'content_items', 'content_versions', 'approvals', 'posts', 'publish_queue', 'alerts', 'audit_log']) {
    assert.ok(tables.includes(t), `الجدول ${t} موجود`);
  }
  db.close();
});

test('الإعدادات الافتراضية للوجهة: موافقة مطلوبة ونمط يدوي', () => {
  const db = openDb();
  const id = seedDestination(db, { key: 'defaults' });
  const d = db.prepare('SELECT * FROM destinations WHERE id = ?').get(id);
  assert.equal(d.approval_required, 1);
  assert.equal(d.content_review, 1);
  assert.equal(d.notifications, 1);
  assert.equal(d.scheduling, 1);
  assert.equal(d.publish_mode, 'manual');
  db.close();
});

test('وجهة تتطلب موافقة: لا نشر قبل الموافقة على نفس الإصدار', () => {
  const db = openDb();
  const uid = seedUser(db);
  const destId = seedDestination(db);
  const itemId = seedItem(db, uid, { destinationId: destId });

  assert.throws(
    () =>
      db
        .prepare('INSERT INTO posts (item_id, destination_id, version, published_by) VALUES (?, ?, ?, ?)')
        .run(itemId, destId, 1, uid),
    /requires approval/
  );

  approve(db, itemId, 1, uid);
  const r = db
    .prepare('INSERT INTO posts (item_id, destination_id, version, published_by) VALUES (?, ?, ?, ?)')
    .run(itemId, destId, 1, uid);
  assert.ok(Number(r.lastInsertRowid) > 0);
  db.close();
});

test('الموافقة على إصدار قديم لا تجيز الإصدار الجديد', () => {
  const db = openDb();
  const uid = seedUser(db);
  const destId = seedDestination(db);
  const itemId = seedItem(db, uid, { destinationId: destId, version: 2 });
  approve(db, itemId, 1, uid);
  assert.throws(
    () =>
      db
        .prepare('INSERT INTO posts (item_id, destination_id, version, published_by) VALUES (?, ?, ?, ?)')
        .run(itemId, destId, 2, uid),
    /requires approval/
  );
  db.close();
});

test('إصدارات المحتوى غير قابلة للتعديل أو الحذف', () => {
  const db = openDb();
  const uid = seedUser(db);
  const itemId = seedItem(db, uid);
  assert.throws(() => db.prepare("UPDATE content_versions SET body = 'x' WHERE item_id = ?").run(itemId), /immutable/);
  assert.throws(() => db.prepare('DELETE FROM content_versions WHERE item_id = ?').run(itemId), /immutable/);
  db.close();
});

test('سجل التدقيق يُضاف إليه فقط', () => {
  const db = openDb();
  db.prepare("INSERT INTO audit_log (actor, action, entity, entity_id) VALUES ('owner','create','post','1')").run();
  assert.throws(() => db.prepare("UPDATE audit_log SET action = 'x'").run(), /append-only/);
  assert.throws(() => db.prepare('DELETE FROM audit_log').run(), /append-only/);
  db.close();
});

test('المحتوى المجمّد لا يُنشر حتى بموافقة', () => {
  const db = openDb();
  const uid = seedUser(db);
  const destId = seedDestination(db);
  const itemId = seedItem(db, uid, { destinationId: destId, status: 'frozen' });
  approve(db, itemId, 1, uid);
  assert.throws(
    () =>
      db
        .prepare('INSERT INTO posts (item_id, destination_id, version, published_by) VALUES (?, ?, ?, ?)')
        .run(itemId, destId, 1, uid),
    /frozen/
  );
  db.close();
});

test('الرفض يتطلب سببًا', () => {
  const db = openDb();
  const uid = seedUser(db);
  const itemId = seedItem(db, uid);
  assert.throws(() => approve(db, itemId, 1, uid, 'rejected', null), /CHECK/);
  assert.throws(() => approve(db, itemId, 1, uid, 'rejected', '   '), /CHECK/);
  approve(db, itemId, 1, uid, 'rejected', 'رقم غير مؤكد');
  db.close();
});

test('منع تكرار التنبيهات بنفس المفتاح', () => {
  const db = openDb();
  const ins = db.prepare('INSERT INTO alerts (severity, kind, title, dedupe_key) VALUES (?, ?, ?, ?)');
  ins.run('important', 'price', 'بطاطس 50', 'staple:potato:2026-12-06:50');
  assert.throws(() => ins.run('important', 'price', 'بطاطس 50', 'staple:potato:2026-12-06:50'), /UNIQUE/);
  db.close();
});

test('الطابور لا يُعلَّم كمرسل قبل موافقة على الإصدار الحالي', () => {
  const db = openDb();
  const uid = seedUser(db);
  const destId = seedDestination(db);
  const itemId = seedItem(db, uid, { destinationId: destId });
  const q = db
    .prepare("INSERT INTO publish_queue (item_id, destination_id, run_at) VALUES (?, ?, '2026-12-07T10:00:00')")
    .run(itemId, destId);
  const qid = Number(q.lastInsertRowid);
  assert.throws(() => db.prepare("UPDATE publish_queue SET status = 'sent' WHERE id = ?").run(qid), /without approval/);
  approve(db, itemId, 1, uid);
  db.prepare("UPDATE publish_queue SET status = 'sent' WHERE id = ?").run(qid);
  assert.equal(db.prepare('SELECT status FROM publish_queue WHERE id = ?').get(qid).status, 'sent');
  db.close();
});
