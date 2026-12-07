import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import { createUser } from '../lib/service.js';
import { createServer } from '../api/server.js';

process.env.MIRSAD_SETUP_TOKEN = 'setup-token-for-tests';

async function boot() {
  const db = openDb();
  createUser(db, { email: 'elsayedabosama4@gmail.com', name: 'المالك', role: 'owner' });
  const server = createServer({ db });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const close = () => new Promise((r) => { server.close(r); db.close(); });
  return { db, call, close };
}

test('التهيئة الأولى: رمز خاطئ يُرفض، والصحيح يعيّن كلمة سر المالك مرة واحدة', async () => {
  const t = await boot();
  const email = 'elsayedabosama4@gmail.com';
  const wrong = await t.call('POST', '/api/setup', { token: 'nope', email, password: 'owner pass phrase' });
  assert.equal(wrong.status, 400);

  const ok = await t.call('POST', '/api/setup', { token: 'setup-token-for-tests', email, password: 'owner pass phrase' });
  assert.equal(ok.status, 200);

  const again = await t.call('POST', '/api/setup', { token: 'setup-token-for-tests', email, password: 'another pass phrase' });
  assert.equal(again.status, 400, 'لا تُعاد التهيئة');

  const login = await t.call('POST', '/api/sessions', { email, password: 'owner pass phrase' });
  assert.equal(login.status, 200);
  assert.equal(login.json.user.role, 'owner');
  await t.close();
});
