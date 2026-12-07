import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import { createUser } from '../lib/service.js';
import { hashPassword, verifyPassword } from '../lib/auth.js';
import { createServer } from '../api/server.js';

async function boot() {
  const db = openDb();
  createUser(db, {
    email: 'owner@mersad.test',
    name: 'المالك',
    role: 'owner',
    passwordHash: hashPassword('correct horse battery'),
  });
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
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const close = () =>
    new Promise((r) => {
      server.close(r);
      db.close();
    });
  return { db, call, close };
}

test('تجزئة كلمة السر والتحقق منها', () => {
  const h = hashPassword('a long enough password');
  assert.ok(h.startsWith('scrypt$'));
  assert.equal(verifyPassword(h, 'a long enough password'), true);
  assert.equal(verifyPassword(h, 'wrong password'), false);
  assert.equal(verifyPassword(null, 'x'), false);
  assert.notEqual(hashPassword('same password here'), hashPassword('same password here'), 'ملح مختلف كل مرة');
});

test('كلمة سر قصيرة مرفوضة عند التعيين', () => {
  assert.throws(() => hashPassword('short'), /at least 10/);
});

test('تسجيل الدخول: خطأ في كلمة السر يُرفض، والصحيح يعطي جلسة', async () => {
  const t = await boot();
  const bad = await t.call('POST', '/api/sessions', {
    body: { email: 'owner@mersad.test', password: 'wrong password' },
  });
  assert.equal(bad.status, 401);

  const ok = await t.call('POST', '/api/sessions', {
    body: { email: 'owner@mersad.test', password: 'correct horse battery' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.token.length, 64);
  assert.equal(ok.json.user.role, 'owner');

  const me = await t.call('GET', '/api/me', { token: ok.json.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.email, 'owner@mersad.test');
  await t.close();
});

test('تسجيل الخروج يُبطل الرمز', async () => {
  const t = await boot();
  const login = await t.call('POST', '/api/sessions', {
    body: { email: 'owner@mersad.test', password: 'correct horse battery' },
  });
  const token = login.json.token;
  assert.equal((await t.call('GET', '/api/me', { token })).status, 200);
  assert.equal((await t.call('DELETE', '/api/sessions', { token })).status, 200);
  assert.equal((await t.call('GET', '/api/me', { token })).status, 401);
  await t.close();
});

test('المالك يُنشئ مستخدمًا، والمحرر لا يستطيع إدارة المستخدمين ولا الوجهات', async () => {
  const t = await boot();
  const login = await t.call('POST', '/api/sessions', {
    body: { email: 'owner@mersad.test', password: 'correct horse battery' },
  });
  const ownerToken = login.json.token;

  const created = await t.call('POST', '/api/users', {
    token: ownerToken,
    body: { email: 'editor@mersad.test', name: 'محرر', role: 'editor', password: 'editor pass phrase' },
  });
  assert.equal(created.status, 201);

  const editorLogin = await t.call('POST', '/api/sessions', {
    body: { email: 'editor@mersad.test', password: 'editor pass phrase' },
  });
  assert.equal(editorLogin.status, 200);
  const editorToken = editorLogin.json.token;

  assert.equal((await t.call('GET', '/api/users', { token: editorToken })).status, 403);
  assert.equal(
    (await t.call('POST', '/api/destinations', {
      token: editorToken,
      body: { key: 'x', name: 'س', kind: 'facebook_page' },
    })).status,
    403
  );
  assert.equal((await t.call('POST', '/api/users', {
    token: ownerToken,
    body: { email: 'weak@mersad.test', name: 'ض', role: 'viewer', password: 'short' },
  })).status, 400);
  await t.close();
});

test('تغيير كلمة السر يُبطل الجلسات القديمة', async () => {
  const t = await boot();
  const login = await t.call('POST', '/api/sessions', {
    body: { email: 'owner@mersad.test', password: 'correct horse battery' },
  });
  const token = login.json.token;
  const me = await t.call('GET', '/api/me', { token });
  const userId = me.json.user.id;

  const changed = await t.call('POST', `/api/users/${userId}/password`, {
    token,
    body: { password: 'a brand new passphrase' },
  });
  assert.equal(changed.status, 200);
  assert.equal((await t.call('GET', '/api/me', { token })).status, 401, 'الجلسة القديمة انتهت');

  const relogin = await t.call('POST', '/api/sessions', {
    body: { email: 'owner@mersad.test', password: 'a brand new passphrase' },
  });
  assert.equal(relogin.status, 200);
  await t.close();
});
