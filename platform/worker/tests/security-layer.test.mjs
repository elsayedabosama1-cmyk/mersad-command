import inner from '../src/index.js';
import wrapper from '../src/entry.js';

let failInner = false;
let changes = 1;
const calls = { claims: 0, releases: 0, inner: 0 };

globalThis.__setState = (o) => {
  if (o.failInner !== undefined) failInner = o.failInner;
  if (o.changes !== undefined) changes = o.changes;
};

let lastClaimSql = '';
const db = {
  prepare(sql) {
    if (sql.indexOf('SET use_count = 1') >= 0) lastClaimSql = sql;
    return {
      bind(...args) {
        return {
          async run() {
            if (sql.indexOf('SET use_count = 1') >= 0) {
              calls.claims++;
              return { meta: { changes } };
            }
            if (sql.indexOf('SET use_count = 0') >= 0) {
              calls.releases++;
              return { meta: { changes: 1 } };
            }
            throw new Error('unexpected sql');
          },
        };
      },
    };
  },
};

// الـwrapper اللي بنختبره، والنداء الداخلي بيتبدل بمزيّف

inner.fetch = async (request) => {
  calls.inner++;
  const url = new URL(request.url);
  if (failInner) return new Response('{"error":"boom"}', { status: 500, headers: { 'content-type': 'application/json' } });
  if (url.pathname === '/') return new Response('<html><body>app</body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (url.pathname === '/empty') return new Response(null, { status: 204 });
  return new Response('{"ok":true}', { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
};

const env = { DB: db };
const ctx = { waitUntil() {} };

const results = [];
function check(name, cond, extra) {
  results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
}

// 1) صفحة HTML: هيدرز + CSP الصفحة
let r = await wrapper.fetch(new Request('https://x.test/'), env, ctx);
check('html: x-content-type-options', r.headers.get('x-content-type-options') === 'nosniff');
check('html: x-frame-options', r.headers.get('x-frame-options') === 'DENY');
check('html: hsts', (r.headers.get('strict-transport-security') || '').indexOf('max-age=31536000') === 0);
check('html: csp page', (r.headers.get('content-security-policy') || '').indexOf("script-src 'self'") >= 0, r.headers.get('content-security-policy'));
check('html: body kept', (await r.text()).indexOf('<html>') >= 0);

// 2) JSON: CSP صارم
r = await wrapper.fetch(new Request('https://x.test/api/items'), env, ctx);
check('json: csp api', (r.headers.get('content-security-policy') || '') === "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
check('json: cache-control kept', r.headers.get('cache-control') === 'no-store');

// 3) 204 بلا جسم
r = await wrapper.fetch(new Request('https://x.test/empty'), env, ctx);
check('204: status kept', r.status === 204);
check('204: no body', r.body === null);
check('204: headers added', r.headers.get('referrer-policy') === 'no-referrer');

// 4) رابط مستعمل: مفيش نداء داخلي و401
calls.inner = 0; calls.claims = 0;
changes = 0;
r = await wrapper.fetch(new Request('https://x.test/api/auth/login-link', { method: 'POST', body: JSON.stringify({ t: 'ml_' + 'a'.repeat(48) }) }), env, ctx);
check('used link: 401', r.status === 401);
check('used link: inner not called', calls.inner === 0);
check('used link: claim attempted', calls.claims === 1);

// 5) رابط جديد: النداء الداخلي بيحصل
changes = 1;
calls.inner = 0; calls.claims = 0; calls.releases = 0;
r = await wrapper.fetch(new Request('https://x.test/api/auth/login-link', { method: 'POST', body: JSON.stringify({ t: 'ml_' + 'b'.repeat(48) }) }), env, ctx);
check('fresh link: 200', r.status === 200);
check('fresh link: inner called', calls.inner === 1);
check('fresh link: no release', calls.releases === 0);

// 6) فشل داخلي: الرابط يترجع
failInner = true;
calls.inner = 0; calls.releases = 0;
r = await wrapper.fetch(new Request('https://x.test/api/auth/login-link', { method: 'POST', body: JSON.stringify({ t: 'ml_' + 'c'.repeat(48) }) }), env, ctx);
check('inner fail: status passthrough', r.status === 500);
check('inner fail: link released', calls.releases === 1);
failInner = false;

// 7) توكن مش بالشكل: بيتساب للـhandler الأصلي
calls.inner = 0; calls.claims = 0;
r = await wrapper.fetch(new Request('https://x.test/api/auth/login-link', { method: 'POST', body: JSON.stringify({ t: 'not-a-link' }) }), env, ctx);
check('bad token: inner called', calls.inner === 1);
check('bad token: no claim', calls.claims === 0);

// 8) قاعدة مش جاهزة: مفيش تعطيل للدخول
const envBroken = { DB: { prepare() { throw new Error('no such table'); } } };
calls.inner = 0;
r = await wrapper.fetch(new Request('https://x.test/api/auth/login-link', { method: 'POST', body: JSON.stringify({ t: 'ml_' + 'd'.repeat(48) }) }), envBroken, ctx);
check('db broken: passes through', r.status === 200 && calls.inner === 1);

// 8b) صلاحية الرابط: شرط الـ٧ أيام لازم يكون جوه نفس استعلام الحجز
check('claim sql enforces 7-day window', lastClaimSql.indexOf('julianday(created_at)') >= 0 && lastClaimSql.indexOf("'-7 days'") >= 0, lastClaimSql);
check('claim sql still one-time', lastClaimSql.indexOf('use_count = 0') >= 0);

// 9) scheduled بينتقل
let scheduledCalled = false;
inner.scheduled = async () => { scheduledCalled = true; };
await wrapper.scheduled({ cron: '*/30 * * * *' }, env, ctx);
check('scheduled passthrough', scheduledCalled === true);

console.log(results.join('\n'));
const failed = results.filter((x) => x.indexOf('FAIL') === 0).length;
console.log('\n' + (results.length - failed) + '/' + results.length + ' passed');
process.exit(failed ? 1 : 0);
