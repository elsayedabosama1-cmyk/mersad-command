// تغطية المصادقة: كل مسار /api في العامل بيتفحص من غير جلسة، ومن غير أي توكن.
// المسارات العامة مسموح بيها بالاسم بس، وأي مسار جديد بيدخل التغطية تلقائيًا لأنه بيتقرأ
// من ملف التوجيه نفسه — مش من قائمة يدوية بتنسى.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/entry.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'src', 'index.js'), 'utf8');
const routes = [...new Set([...src.matchAll(/'(\/api\/[A-Za-z0-9_\/:.-]+)'/g)].map((m) => m[1]))].sort();

// المسارات العامة: بلا جلسة، ومسموحة عن قصد.
const PUBLIC = {
  '/api/health': [200],
  '/api/youtube': [200, 401, 503],     // GET عام للخلاصة؛ POST محمي (401)
  '/api/youtube.json': [200, 401, 503],
  '/api/youtube/callback': [400, 200, 401], // رجوع OAuth من جوجل (GET بلا جلسة، POST محمي)
  '/api/auth/login-link': [400, 401],  // استبدال رابط دخول بكود
  '/api/auth/login-link/': [400, 401],
  '/api/auth/recovery': [400, 401],    // كود الاسترجاع
};

let sessionRow = null; // null = مفيش جلسة
function makeDb() {
  const st = { sql: '', args: [] };
  const finish = {
    async first() {
      if (/FROM sessions s JOIN users u/.test(st.sql)) return sessionRow;
      return null;
    },
    async all() { return { results: [] }; },
    async run() { return { meta: { changes: 1, last_row_id: 1 } }; },
  };
  return {
    prepare(sql) { st.sql = sql; st.args = []; return { bind(...a) { st.args = a; return finish; }, first: finish.first, run: finish.run, all: finish.all }; },
    async batch(x) { return x.map(() => ({ meta: { changes: 1 }, results: [] })); },
    async exec() { return { count: 0 }; },
  };
}
const env = { DB: makeDb(), SESSION_DAYS: '30', IMPORT_TOKEN: 'import-secret' };
const ctx = { waitUntil() {} };
const TOKEN = 'a'.repeat(64);

const call = (p, init) => worker.fetch(new Request('https://probe.test' + p, init), env, ctx);

test('كل مسار /api محمي بيرفض الطلب بلا جلسة، ومفيش مسار بيرجع 200', async () => {
  const leaks = [];
  for (const p of routes) {
    const isPublic = Object.prototype.hasOwnProperty.call(PUBLIC, p);
    for (const method of ['GET', 'POST']) {
      const init = { method };
      if (method === 'POST') { init.headers = { 'content-type': 'application/json' }; init.body = '{}'; }
      const r = await call(p, init);
      const text = await r.text();
      if (isPublic) {
        assert.ok(PUBLIC[p].includes(r.status), p + ' ' + method + ' المفروض عام بستاتس ' + PUBLIC[p].join('/') + ' — رجع ' + r.status);
        continue;
      }
      if (r.status === 200) leaks.push(p + ' ' + method + ' → 200');
      assert.ok([401, 403, 404, 410].includes(r.status), p + ' ' + method + ' رجع ' + r.status + ' بدل رفض');
      assert.equal(/"(items|news|user|token|email|rows|results)"/.test(text), false, p + ' بيرجع بيانات بلا جلسة');
    }
  }
  assert.deepEqual(leaks, []);
});

test('فحص الصحة العام ما بيكشفش أي حاجة داخلية', async () => {
  const r = await call('/api/health');
  assert.equal(r.status, 200);
  const text = await r.text();
  assert.equal(text, '{"ok":true}');
  for (const w of ['d1', 'DB', 'row', 'version', 'account', 'binding', 'quota']) {
    assert.equal(text.toLowerCase().includes(w.toLowerCase()), false, 'الرد بيذكر ' + w);
  }
});

test('جلسة مستخدم موقوف أو منتهية = 401 زي مفيش جلسة', async () => {
  sessionRow = { id: 1, email: 'o@e.com', name: 'O', role: 'owner', active: 0, expires_at: new Date(Date.now() + 864e5).toISOString() };
  let r = await call('/api/me', { headers: { authorization: 'Bearer ' + TOKEN } });
  assert.equal(r.status, 401, 'مستخدم متوقف');
  sessionRow = { id: 1, email: 'o@e.com', name: 'O', role: 'owner', active: 1, expires_at: new Date(Date.now() - 1000).toISOString() };
  r = await call('/api/me', { headers: { authorization: 'Bearer ' + TOKEN } });
  assert.equal(r.status, 401, 'جلسة منتهية');
  sessionRow = { id: 1, email: 'o@e.com', name: 'O', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
  r = await call('/api/me', { headers: { authorization: 'Bearer ' + TOKEN } });
  assert.equal(r.status, 200, 'جلسة سارية بتعدي');
  sessionRow = null;
});

test('توكن بصيغة غلط أو توكن عشوائي ما بيفتحش أي مسار', async () => {
  for (const bad of ['Bearer', 'Bearer x', 'Bearer ' + 'z'.repeat(64), 'Basic ' + TOKEN]) {
    const r = await call('/api/me', { headers: { authorization: bad } });
    assert.equal(r.status, 401, 'الهيدر: ' + bad);
  }
});

test('مسارات الاستيراد: توكن الاستيراد بيفتح الكتابة بس، والقراءة للمالك', async () => {
  let r = await call('/api/review-queue', { headers: { 'x-import-token': 'import-secret' } });
  assert.equal(r.status, 401, 'توكن الاستيراد ما يقراش الطابور');
  r = await call('/api/review-queue', { method: 'POST', headers: { 'x-import-token': 'wrong', 'content-type': 'application/json' }, body: '{"items":[{"id":"x"}]}' });
  assert.equal(r.status, 401);
});

test('هيدرز الحماية كاملة على الصفحات والـAPI، والـCSP ممنوع فيه eval', async () => {
  for (const p of ['/', '/console', '/login', '/api/me', '/privacy']) {
    const r = await call(p);
    const h = r.headers;
    for (const name of ['x-content-type-options', 'x-frame-options', 'strict-transport-security', 'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy', 'content-security-policy']) {
      assert.ok(h.get(name), p + ' ناقصه ' + name);
    }
    const csp = h.get('content-security-policy');
    assert.ok(csp.includes("frame-ancestors 'none'"), p + ' CSP ناقص frame-ancestors');
    assert.ok(csp.includes("default-src 'none'") || csp.includes("default-src 'self'"), p + ' CSP بلا default-src');
    assert.equal(csp.includes('unsafe-eval'), false, p + ' CSP بيسمح بـeval');
    assert.equal(h.get('x-frame-options'), 'DENY');
  }
});
