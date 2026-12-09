import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import {
  createUser,
  createDestination,
  createItem,
  updateItem,
  submitForApproval,
  decide,
  enqueue,
  publish,
  raiseAlert,
  auditTrail,
} from '../lib/service.js';

function setup() {
  const db = openDb();
  const owner = createUser(db, { email: 'owner@mersad.test', name: 'المالك', role: 'owner' });
  const editor = createUser(db, { email: 'editor@mersad.test', name: 'محرر', role: 'editor' });
  const viewer = createUser(db, { email: 'viewer@mersad.test', name: 'مشاهد', role: 'viewer' });
  const page = createDestination(db, owner, {
    key: 'mirsad-news',
    name: 'مرصد الاقتصادية',
    kind: 'facebook_page',
  });
  return { db, owner, editor, viewer, page };
}

test('إنشاء محتوى ينشئ إصدارًا أولًا', () => {
  const { db, editor, page } = setup();
  const id = createItem(db, editor, { destinationId: page, title: 'عنوان', body: 'نص' });
  const v = db.prepare('SELECT * FROM content_versions WHERE item_id = ?').all(id);
  assert.equal(v.length, 1);
  assert.equal(v[0].version, 1);
  assert.ok(v[0].hash.length === 64);
  db.close();
});

test('تعديل بلا تغيير نصي لا ينشئ إصدارًا جديدًا', () => {
  const { db, editor, page } = setup();
  const id = createItem(db, editor, { destinationId: page, title: 'عنوان', body: 'نص' });
  const v = updateItem(db, editor, id, { title: 'عنوان', body: 'نص' });
  assert.equal(v, 1);
  db.close();
});

test('تعديل جوهري = إصدار جديد، والموافقة القديمة لا تسري عليه', () => {
  const { db, owner, editor, page } = setup();
  const id = createItem(db, editor, { destinationId: page, title: 'عنوان', body: 'نص' });
  submitForApproval(db, editor, id);
  decide(db, owner, id, { decision: 'approved' });

  const v2 = updateItem(db, editor, id, { body: 'نص معدّل جوهريًا' });
  assert.equal(v2, 2);
  assert.equal(db.prepare('SELECT status FROM content_items WHERE id = ?').get(id).status, 'draft');
  assert.throws(() => publish(db, editor, id, { destinationId: page }), /approval required/);

  decide(db, owner, id, { decision: 'approved' });
  const postId = publish(db, editor, id, { destinationId: page });
  assert.ok(postId > 0);
  assert.equal(db.prepare('SELECT version FROM posts WHERE id = ?').get(postId).version, 2);
  db.close();
});

test('الموافقة مقصورة على المالك والمراجع', () => {
  const { db, editor, viewer, page } = setup();
  const id = createItem(db, editor, { destinationId: page, title: 'ع', body: 'ن' });
  assert.throws(() => decide(db, viewer, id, { decision: 'approved' }), /cannot approve/);
  assert.throws(() => decide(db, editor, id, { decision: 'approved' }), /cannot approve/);
  db.close();
});

test('الرفض يتطلب سببًا مكتوبًا ويُسجَّل', () => {
  const { db, owner, editor, page } = setup();
  const id = createItem(db, editor, { destinationId: page, title: 'ع', body: 'ن' });
  submitForApproval(db, editor, id);
  assert.throws(() => decide(db, owner, id, { decision: 'rejected' }), /requires a reason/);
  decide(db, owner, id, { decision: 'rejected', reason: 'رقم غير مؤكد' });
  const row = db.prepare('SELECT * FROM approvals WHERE item_id = ?').get(id);
  assert.equal(row.decision, 'rejected');
  assert.equal(row.reason, 'رقم غير مؤكد');
  assert.equal(db.prepare('SELECT status FROM content_items WHERE id = ?').get(id).status, 'rejected');
  db.close();
});

test('النشر ممنوع قبل الموافقة على وجهة تتطلب موافقة', () => {
  const { db, editor, page } = setup();
  const id = createItem(db, editor, { destinationId: page, title: 'ع', body: 'ن' });
  assert.throws(() => publish(db, editor, id, { destinationId: page }), /approval required/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM posts').get().n, 0);
  db.close();
});

test('النشر بموافقة بشرية بس: وجهة من غير شرط موافقة برضه ما بتنشرش، وdraft_only ما بتنشرش', () => {
  const { db, owner, editor } = setup();
  const site = createDestination(db, owner, {
    key: 'mirsad-web',
    name: 'موقع مرصد',
    kind: 'website',
    approvalRequired: 0,
    publishMode: 'auto',
  });
  const id = createItem(db, editor, { destinationId: site, title: 'ع', body: 'ن' });
  assert.throws(() => publish(db, editor, id, { destinationId: site }), /approval required/);
  decide(db, owner, id, { decision: 'approved' });
  assert.ok(publish(db, editor, id, { destinationId: site }) > 0);

  const draftOnly = createDestination(db, owner, {
    key: 'draft-page',
    name: 'مسودات فقط',
    kind: 'facebook_page',
    publishMode: 'draft_only',
  });
  const id2 = createItem(db, editor, { destinationId: draftOnly, title: 'ع', body: 'ن' });
  decide(db, owner, id2, { decision: 'approved' });
  assert.throws(() => publish(db, editor, id2, { destinationId: draftOnly }), /draft only/);
  db.close();
});

test('المحتوى المجمّد لا يُعدَّل ولا يُنشر', () => {
  const { db, editor, page } = setup();
  const id = createItem(db, editor, { destinationId: page, title: 'ع', body: 'ن' });
  db.prepare("UPDATE content_items SET status = 'frozen' WHERE id = ?").run(id);
  assert.throws(() => updateItem(db, editor, id, { body: 'تغيير' }), /frozen/);
  assert.throws(() => publish(db, editor, id, { destinationId: page }), /frozen/);
  db.close();
});

test('الطابور يحترم تعطيل الجدولة', () => {
  const { db, owner, editor } = setup();
  const noSched = createDestination(db, owner, {
    key: 'no-sched',
    name: 'بلا جدولة',
    kind: 'facebook_group',
    scheduling: 0,
  });
  const id = createItem(db, editor, { destinationId: noSched, title: 'ع', body: 'ن' });
  assert.throws(() => enqueue(db, editor, id, noSched, '2026-12-07T10:00:00'), /scheduling disabled/);
  db.close();
});

test('التنبيهات لا تتكرر بنفس المفتاح', () => {
  const { db } = setup();
  const a = raiseAlert(db, { severity: 'important', kind: 'price', title: 'بطاطس 50', dedupeKey: 'k1' });
  const b = raiseAlert(db, { severity: 'important', kind: 'price', title: 'بطاطس 50', dedupeKey: 'k1' });
  assert.equal(a.created, true);
  assert.equal(b.created, false);
  assert.equal(db.prepare('SELECT count(*) AS n FROM alerts').get().n, 1);
  db.close();
});

test('سجل التدقيق يتابع العنصر من الإنشاء إلى النشر', () => {
  const { db, owner, editor, page } = setup();
  const id = createItem(db, editor, { destinationId: page, title: 'ع', body: 'ن' });
  submitForApproval(db, editor, id);
  decide(db, owner, id, { decision: 'approved' });
  publish(db, editor, id, { destinationId: page });
  const actions = auditTrail(db, 'content_items', id).map((r) => r.action);
  assert.deepEqual(actions, ['content.create', 'content.submit', 'content.approved', 'content.publish']);
  db.close();
});
