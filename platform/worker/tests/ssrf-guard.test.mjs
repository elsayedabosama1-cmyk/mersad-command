// حماية SSRF: الرابط اللي بييجي من المستخدم أو من مصدر محفوظ ما يوصلش لشبكة داخلية،
// وإعادة التوجيه بتتفلتر خطوة بخطوة. الاختبار على مستوى الدالة والمسار الاتنين.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/entry.js';
import { blockedUrlReason, safeFetch, BlockedUrlError } from '../src/guard.js';

const bad = [
  'http://127.0.0.1/x', 'http://localhost:8080/', 'http://10.1.2.3/', 'http://172.20.0.1/',
  'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://0.0.0.0/',
  'http://[::1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://2130706433/',
  'http://0x7f000001/', 'http://metadata.google.internal/', 'http://foo.internal/',
  'http://printer.local/', 'http://intranet/', 'file:///etc/passwd', 'ftp://example.com/x',
  'gopher://example.com/', 'http://user:pass@example.com/', 'http://example.com:22/',
  'not a url', '',
];
const good = ['https://example.com/x', 'http://example.com/', 'https://news.bbc.co.uk/rss.xml', 'https://example.com:8443/x'];

test('روابط داخلية وممنوعة بتترفض بأسباب واضحة', () => {
  for (const u of bad) assert.notEqual(blockedUrlReason(u), null, 'لازم يترفض: ' + u);
  for (const u of good) assert.equal(blockedUrlReason(u), null, 'لازم يعدي: ' + u);
});

test('safeFetch ما بينفذش الطلب لرابط داخلي أصلًا', async () => {
  let calls = 0;
  const real = globalThis.fetch;
  globalThis.fetch = async () => { calls++; return new Response('leak', { status: 200 }); };
  try {
    await assert.rejects(() => safeFetch('http://169.254.169.254/latest/meta-data/'), (e) => e instanceof BlockedUrlError && e.code === 'link_local');
    assert.equal(calls, 0, 'مفيش طلب شبكة اتبعت');
  } finally { globalThis.fetch = real; }
});

test('إعادة التوجيه لرابط داخلي بترفض، والمشروعة بتكمل', async () => {
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (u, init) => {
    seen.push({ u: String(u), redirect: init && init.redirect });
    if (String(u) === 'https://public.example/start') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
    if (String(u) === 'https://public.example/ok') return new Response(null, { status: 301, headers: { location: 'https://public.example/final' } });
    return new Response('done', { status: 200, headers: { 'content-type': 'text/plain' } });
  };
  try {
    await assert.rejects(() => safeFetch('https://public.example/start'), (e) => e.code === 'loopback');
    assert.equal(seen.length, 1, 'الخطوة التانية ما اتبعتتش');
    assert.equal(seen[0].redirect, 'manual', 'إعادة التوجيه لازم تكون يدوية');
    const r = await safeFetch('https://public.example/ok');
    assert.equal(await r.text(), 'done');
    assert.equal(seen.length, 3);
  } finally { globalThis.fetch = real; }
});

// ---------- على مستوى المسار ----------
function makeDb() {
  const st = { args: [] };
  const finish = {
    async first() {
      if (/FROM sessions s JOIN users u/.test(st.sql)) return { id: 1, email: 'owner@example.com', name: 'Owner', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
      return null;
    },
    async all() { return { results: [] }; },
    async run() { return { meta: { changes: 1, last_row_id: 1 } }; },
  };
  return {
    prepare(sql) {
      st.sql = sql; st.args = [];
      return { bind(...a) { st.args = a; return finish; }, first: finish.first, run: finish.run, all: finish.all };
    },
    async batch(x) { return x.map(() => ({ meta: { changes: 1 }, results: [] })); },
    async exec() { return { count: 0 }; },
  };
}
const env = { DB: makeDb(), SESSION_DAYS: '30', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec', YOUTUBE_REFRESH_TOKEN: 'rt' };
const ctx = { waitUntil() {} };
const TOKEN = 'a'.repeat(64);
const call = (p, init) => worker.fetch(new Request('https://probe.test' + p, init), env, ctx);
const auth = { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' };

test('/api/diag/feed بيرفض الرابط الداخلي قبل أي fetch', async () => {
  let calls = 0;
  const real = globalThis.fetch;
  globalThis.fetch = async () => { calls++; return new Response('{}', { status: 200 }); };
  try {
    let r = await call('/api/diag/feed', { method: 'POST', headers: auth, body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/' }) });
    let j = await r.json();
    assert.equal(j.code, 'blocked_url');
    assert.equal(calls, 0);
    r = await call('/api/diag/feed', { method: 'POST', headers: auth, body: JSON.stringify({ url: 'https://example.com/feed.xml' }) });
    j = await r.json();
    assert.equal(calls, 1, 'الرابط العام بيعدي');
    assert.equal(j.url, 'https://example.com/feed.xml');
  } finally { globalThis.fetch = real; }
});

test('رفع فيديو تجريبي بيرفض رابط داخلي ويرفض محتوى مش فيديو', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => {
    if (String(u).indexOf('oauth2.googleapis.com/token') > -1) return new Response(JSON.stringify({ access_token: 'at_1', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (String(u) === 'https://example.test/notvideo.mp4') return new Response('hello', { status: 200, headers: { 'content-type': 'video/mp4' } });
    throw new Error('unexpected fetch ' + u);
  };
  try {
    let r = await call('/api/admin/youtube/upload-test', { method: 'POST', headers: auth, body: JSON.stringify({ url: 'https://127.0.0.1/secret.mp4' }) });
    assert.equal((await r.json()).code, 'blocked_url');
    r = await call('/api/admin/youtube/upload-test', { method: 'POST', headers: auth, body: JSON.stringify({ url: 'https://example.test/notvideo.mp4' }) });
    assert.equal(r.status, 415);
    assert.equal((await r.json()).code, 'bad_media_type');
  } finally { globalThis.fetch = real; }
});
