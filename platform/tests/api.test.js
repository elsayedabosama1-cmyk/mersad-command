import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import { createUser } from '../lib/service.js';
import { createServer, createSession } from '../api/server.js';
import { seedDestinations, APPROVAL_ONLY } from '../db/seed.js';

async function boot() {
  const db = openDb();
  const owner = createUser(db, { email: 'owner@mersad.test', name: 'المالك', role: 'owner' });
  const editor = createUser(db, { email: 'editor@mersad.test', name: 'محرر', role: 'editor' });
  const viewer = createUser(db, { email: 'viewer@mersad.test', name: 'مشاهد', role: 'viewer' });
  const tokens = {
    owner: createSession(db, owner),
    editor: createSession(db, editor),
    viewer: createSession(db, viewer),
  };
  const server = createServer({ db });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token, body } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  };
  const close = () =>
    new Promise((r) => {
      server.close(r);
      db.close();
    });
  return { db, tokens, call, close };
}

test('health مفتوح، وباقي الواجهة تتطلب مصادقة', async () => {
  const t = await boot();
  const health = await t.call('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);
  assert.equal((await t.call('GET', '/api/destinations')).status, 401);
  await t.close();
});

test('بذر الوجهات الحقيقية: 12 وجهة، منها 5 بموافقة صريحة فقط', async () => {
  const t = await boot();
  const added = seedDestinations(t.db);
  assert.equal(added, 12);
  const list = await t.call('GET', '/api/destinations', { token: t.tokens.owner });
  assert.equal(list.status, 200);
  assert.equal(list.json.destinations.length, 12);
  const locked = list.json.destinations.filter((d) => APPROVAL_ONLY.has(d.key));
  assert.equal(locked.length, 5);
  for (const d of list.json.destinations) {
    assert.equal(d.approval_required, 1, `${d.key} يبدأ بموافقة مطلوبة`);
    assert.equal(d.content_review, 1);
  }
  await t.close();
});

test('دورة كاملة: إنشاء، نشر مرفوض، موافقة، نشر', async () => {
  const t = await boot();
  seedDestinations(t.db);
  const dest = t.db.prepare("SELECT id FROM destinations WHERE key = 'fb-mahalla'").get();

  const created = await t.call('POST', '/api/items', {
    token: t.tokens.editor,
    body: { kind: 'post', title: 'خبر تجريبي', body: 'نص الخبر', destinationId: dest.id },
  });
  assert.equal(created.status, 201);
  const itemId = created.json.id;

  await t.call('POST', `/api/items/${itemId}/submit`, { token: t.tokens.editor });
  const blocked = await t.call('POST', `/api/items/${itemId}/publish`, {
    token: t.tokens.editor,
    body: { destinationId: dest.id },
  });
  assert.equal(blocked.status, 409);
  assert.match(blocked.json.error, /approval required/);

  const viewerTry = await t.call('POST', `/api/items/${itemId}/decisions`, {
    token: t.tokens.viewer,
    body: { decision: 'approved' },
  });
  assert.equal(viewerTry.status, 403);

  const approved = await t.call('POST', `/api/items/${itemId}/decisions`, {
    token: t.tokens.owner,
    body: { decision: 'approved' },
  });
  assert.equal(approved.status, 200);

  const published = await t.call('POST', `/api/items/${itemId}/publish`, {
    token: t.tokens.editor,
    body: { destinationId: dest.id, url: 'https://www.facebook.com/share/153aTpcAJ52/' },
  });
  assert.equal(published.status, 201);
  assert.ok(published.json.postId > 0);

  const audit = await t.call('GET', `/api/audit/content_items/${itemId}`, { token: t.tokens.owner });
  assert.deepEqual(
    audit.json.entries.map((e) => e.action),
    ['content.create', 'content.submit', 'content.approved', 'content.publish']
  );
  await t.close();
});

test('تعديل جوهري بعد الموافقة يمنع النشر من جديد', async () => {
  const t = await boot();
  seedDestinations(t.db);
  const dest = t.db.prepare("SELECT id FROM destinations WHERE key = 'grp-belal'").get();
  const created = await t.call('POST', '/api/items', {
    token: t.tokens.editor,
    body: { kind: 'post', title: 'ع', body: 'ن', destinationId: dest.id },
  });
  const itemId = created.json.id;
  await t.call('POST', `/api/items/${itemId}/decisions`, { token: t.tokens.owner, body: { decision: 'approved' } });
  const edit = await t.call('PATCH', `/api/items/${itemId}`, {
    token: t.tokens.editor,
    body: { body: 'نص مختلف تمامًا' },
  });
  assert.equal(edit.json.version, 2);
  const blocked = await t.call('POST', `/api/items/${itemId}/publish`, {
    token: t.tokens.editor,
    body: { destinationId: dest.id },
  });
  assert.equal(blocked.status, 409);
  await t.close();
});

test('رفض بلا سبب يُرفض، ورفض بسبب يُسجَّل', async () => {
  const t = await boot();
  seedDestinations(t.db);
  const dest = t.db.prepare("SELECT id FROM destinations WHERE key = 'fb-tagamoa'").get();
  const created = await t.call('POST', '/api/items', {
    token: t.tokens.editor,
    body: { kind: 'post', title: 'ع', body: 'ن', destinationId: dest.id },
  });
  const itemId = created.json.id;
  const noReason = await t.call('POST', `/api/items/${itemId}/decisions`, {
    token: t.tokens.owner,
    body: { decision: 'rejected' },
  });
  assert.equal(noReason.status, 400);
  const withReason = await t.call('POST', `/api/items/${itemId}/decisions`, {
    token: t.tokens.owner,
    body: { decision: 'rejected', reason: 'لا يخص الصفحة' },
  });
  assert.equal(withReason.status, 200);
  const row = t.db.prepare('SELECT * FROM approvals WHERE item_id = ?').get(itemId);
  assert.equal(row.reason, 'لا يخص الصفحة');
  await t.close();
});
