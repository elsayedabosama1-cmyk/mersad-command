// حد العمليات المكلّفة: سقف لكل مستخدم في الساعة على المسارات اللي بتستهلك حصة.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/entry.js';

// D1 مزيّف بيحسب عدد الصفوف اللي اتكتبت في auth_attempts للعميل الحالي.
function makeDb(state) {
  const st = { sql: '', args: [] };
  const finish = {
    async first() {
      if (/FROM sessions s JOIN users u/.test(st.sql)) return { id: state.userId, email: 'o@e.com', name: 'O', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
      if (/count\(\*\) AS n, min\(at\) AS oldest FROM auth_attempts/.test(st.sql)) {
        const key = st.args[0] + '|' + st.args[1];
        return { n: state.counts[key] || 0, oldest: new Date().toISOString().replace('T', ' ').slice(0, 19) };
      }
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

const state = { userId: 1, counts: {} };
const env = { DB: makeDb(state), SESSION_DAYS: '30' };
const ctx = { waitUntil() {} };
const post = (p, token = 'a'.repeat(64)) => worker.fetch(new Request('https://probe.test' + p, {
  method: 'POST',
  headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
  body: '{}',
}), env, ctx);

test('رفع يوتيوب تجريبي: ٥ في الساعة وبعدها 429 برقم إعادة المحاولة', async () => {
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    const r = await post('/api/admin/youtube/upload-test');
    statuses.push(r.status);
    if (r.status === 429) {
      const j = await r.json();
      assert.equal(j.code, 'rate_limited');
      assert.ok(j.retry_after > 0, 'لازم يقول بعد كام ثانية');
    }
  }
  assert.deepEqual(statuses.slice(0, 5), [400, 400, 400, 400, 400], 'الخمسة الأولانيين بيوصلوا للمسار نفسه');
  assert.equal(statuses[5], 429);
});

test('السقف لكل مستخدم: مستخدم تاني عنده عدّاده المستقل', async () => {
  state.userId = 2;
  const r = await post('/api/admin/youtube/upload-test', 'b'.repeat(64));
  assert.notEqual(r.status, 429, 'مستخدم جديد ما يتحسبش على حساب حد تاني');
  state.userId = 1;
});

test('المسارات المكلّفة التانية ليها سقف برضه، والقراءة مش محسوبة', async () => {
  state.counts = {};
  for (let i = 0; i < 6; i++) await post('/api/news/run');
  const blocked = await post('/api/news/run');
  assert.equal(blocked.status, 429);
  const read = await worker.fetch(new Request('https://probe.test/api/news/run', { headers: { authorization: 'Bearer ' + 'a'.repeat(64) } }), env, ctx);
  assert.notEqual(read.status, 429, 'GET مش عملية مكلّفة');
});
