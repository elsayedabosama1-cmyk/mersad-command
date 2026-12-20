// خلاصة يوتيوب العامة: بيانات القناة العامة بس، بلا أي حالة داخلية، وبحد على الطلبات.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/entry.js';

function makeDb(state) {
  const st = { sql: '', args: [] };
  const finish = {
    async first() {
      if (/count\(\*\) AS n, min\(at\) AS oldest FROM auth_attempts/.test(st.sql)) {
        const key = st.args[0] + '|' + st.args[1];
        return { n: state.counts[key] || 0, oldest: new Date().toISOString().replace('T', ' ').slice(0, 19) };
      }
      if (/FROM app_settings WHERE key = 'youtube_json'/.test(st.sql)) return state.snapshot;
      return null;
    },
    async all() { return { results: [] }; },
    async run() {
      if (/INSERT INTO auth_attempts/.test(st.sql)) {
        const key = st.args[0] + '|' + st.args[1];
        state.counts[key] = (state.counts[key] || 0) + 1;
      }
      return { meta: { changes: 1, last_row_id: 1 } };
    },
  };
  return {
    prepare(sql) { st.sql = sql; st.args = []; return { bind(...a) { st.args = a; return finish; }, first: finish.first, run: finish.run, all: finish.all }; },
    async batch(x) { return x.map(() => ({ meta: { changes: 1 }, results: [] })); },
    async exec() { return { count: 0 }; },
  };
}

const snapshot = {
  value: JSON.stringify({ ok: true, generated_at: '2026-12-19T08:53:42.721Z', source: 'YouTube Data API v3', channel: { id: 'UC_x', title: 'مرصد', url: 'https://youtube.com/channel/UC_x', subscribers: 4, views: 3446, video_count: 34 }, count: 1, videos: [{ id: 'v1', title: 'خبر', published_at: '2026-12-19T00:00:00Z', url: 'https://youtube.com/watch?v=v1' }] }),
  updated_at: '2026-12-19T08:53:42.721Z',
};
const state = { counts: {}, snapshot };
const env = { DB: makeDb(state), SESSION_DAYS: '30' };
const ctx = { waitUntil() {} };
const get = (p) => worker.fetch(new Request('https://probe.test' + p, { headers: { 'cf-connecting-ip': '203.0.113.9' } }), env, ctx);

test('الرد فيه أرقام القناة العامة بس — بلا توكن ولا بريد ولا حالة داخلية', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"error":{"message":"quota"}}', { status: 403, headers: { 'content-type': 'application/json' } });
  try {
    const r = await get('/api/youtube');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    const j = await r.json();
    assert.deepEqual(Object.keys(j).sort(), ['cached_at', 'channel', 'count', 'generated_at', 'ok', 'source', 'stale', 'videos']);
    assert.equal('stale_reason' in j, false, 'سبب التعطل الداخلي ما يظهرش');
    assert.deepEqual(Object.keys(j.channel).sort(), ['id', 'subscribers', 'title', 'url', 'video_count', 'views']);
    const raw = JSON.stringify(j).toLowerCase();
    for (const w of ['token', 'secret', 'password', 'email', 'refresh', 'client_id', 'no_key', 'quota']) {
      assert.equal(raw.includes(w), false, 'الرد بيذكر ' + w);
    }
  } finally { globalThis.fetch = real; }
});

test('لما مفيش لقطة محفوظة: رد عام بلا تفاصيل داخلية', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('no_key'); };
  state.snapshot = null;
  try {
    const r = await get('/api/youtube.json');
    assert.equal(r.status, 503);
    const j = await r.json();
    assert.deepEqual(j, { ok: false, error: 'feed_unavailable', videos: [] });
    assert.equal(JSON.stringify(j).includes('no_key'), false);
  } finally { globalThis.fetch = real; state.snapshot = snapshot; }
});

test('حد الطلبات على الخلاصة العامة: ٦٠ في الربع ساعة وبعدها 429', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ items: [{ snippet: { title: 'مرصد' }, statistics: {}, contentDetails: { relatedPlaylists: { uploads: 'u' } } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  state.counts = {};
  try {
    let last = null;
    for (let i = 0; i < 61; i++) last = await get('/api/youtube');
    assert.equal(last.status, 429);
    const j = await last.json();
    assert.equal(j.code, 'rate_limited');
    assert.ok(j.retry_after > 0);
    assert.equal(last.headers.get('access-control-allow-origin'), '*', 'الموقع العام لازم يقرا الـ429');
  } finally { globalThis.fetch = real; }
});
