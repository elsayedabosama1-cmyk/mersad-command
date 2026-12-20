// ميزانية قراءات D1: الفحص الصحي ما بيلمسش القاعدة، والـops بيتجمع في batch واحد،
// والعدّاد اليومي بيوقف القراءة التقيلة عند ٩٠٪ بدل ما المنصة تقع.
import worker from '../src/index.js';
import { budgetLevel, utcDay, readBudget, addReadRows, __resetBudget, D1_DAILY_ROW_LIMIT } from '../src/d1-budget.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

// ---------- D1 مزيّف بيسجّل كل استعلام ----------
const state = { prepares: [], batches: [], healthRowsRead: 0 };
const makeDb = () => ({
  prepare(sql) {
    state.prepares.push(sql);
    const finish = {
      async first() {
        if (sql.indexOf('FROM sessions s JOIN users u') >= 0) {
          return { id: 1, email: 'owner@example.com', name: 'Owner', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
        }
        return null;
      },
      async all() { return { results: [], meta: { rows_read: 4 } }; },
      async run() { return { meta: { changes: 1, rows_written: 1, rows_read: 1 } }; },
    };
    return { bind(...args) { return finish; }, first: finish.first, run: finish.run, all: finish.all };
  },
  async batch(stmts) {
    state.batches.push(stmts.length);
    return stmts.map((s) => ({ results: [], meta: { rows_read: 2, rows_written: 0 }, success: true }));
  },
});

// KV مزيّف للعدّاد
const kvStore = new Map();
const kv = {
  async get(k) { return kvStore.has(k) ? kvStore.get(k) : null; },
  async put(k, v) { kvStore.set(k, String(v)); },
};

const { readFileSync: readSrc } = await import('node:fs');
const srcEarly = readSrc(new URL('../src/index.js', import.meta.url), 'utf8');

const ctx = { waitUntil: (p) => { if (p && p.catch) p.catch(() => {}); } };
const call = (env, path) => worker.fetch(new Request('https://example.com' + path, {
  headers: { authorization: 'Bearer ' + 'a'.repeat(64) },
}), env, ctx);

// ---------- ١) فحص الصحة ما بيلمسش D1 ----------
__resetBudget();
state.prepares = []; state.batches = [];
let env = { DB: makeDb() };
let r = await call(env, '/api/health');
let j = await r.json().catch(() => ({}));
check('health بيرد 200', r.status === 200, r.status);
// العقد اتغيّر بقرار المالك (٢١ ديسمبر): الفحص لازم يقيس عمر آخر دورة فعلية من القاعدة،
// مش من لقطة — لأن وقت انقطاع الكتابة الدورة بتموت قبل ما تكتب اللقطة، فكان بيقول ok
// في عز العطل. فبقى مسموح باستعلام قراءة واحد (آخر صف track_runs) وممنوع أي كتابة.
check('health بيقرا آخر دورة باستعلام واحد بس', state.prepares.length === 1 && state.batches.length === 0, { prepares: state.prepares.length, batches: state.batches.length });
check('health قرا track_runs', String(state.prepares[0] || '').indexOf('track_runs') >= 0, state.prepares[0]);
// الرد العام لسه مقفول: ok + عمر الدورة بس، مفيش db ولا نص خطأ ولا تفاصيل داخلية تانية.
check('health بيرجّع ok + عمر الدورة بس', j.ok === true && Object.keys(j).every((k) => k === 'ok' || k === 'last_run_age_minutes'), j);
check('health متخزّن على الحافة ٦٠ ثانية', /max-age=60/.test(r.headers.get('cache-control') || ''), r.headers.get('cache-control'));

// ---------- ٢) /api/ops: batch واحد لكل الأرقام ----------
__resetBudget();
state.prepares = []; state.batches = [];
env = { DB: makeDb() };
r = await call(env, '/api/ops?limit=5');
j = await r.json().catch(() => ({}));
check('/api/ops بيرد 200', r.status === 200, r.status);
// آخر batch في النداء ده هو batch الـops نفسه (اللي قبله DDL التهيئة)
check('/api/ops بيجمع استعلاماته في batch واحد', state.batches[state.batches.length - 1] === 4, { batches: state.batches });
check('/api/ops ما بيعملش استعلام منفصل لكل رقم', !/SELECT max\(COALESCE\(finished_at, started_at\)\) AS t FROM track_runs/.test(srcEarly), {});
check('/api/ops بيرجّع read_budget', !!(j.read_budget && j.read_budget.limit === D1_DAILY_ROW_LIMIT), j.read_budget);

// ---------- ٣) مستويات الميزانية ----------
check('budgetLevel: نص الحد = ok', budgetLevel(D1_DAILY_ROW_LIMIT / 2) === 'ok');
check('budgetLevel: ٧٥٪ = warn', budgetLevel(D1_DAILY_ROW_LIMIT * 0.75) === 'warn');
check('budgetLevel: ٩٥٪ = critical', budgetLevel(D1_DAILY_ROW_LIMIT * 0.95) === 'critical');

// ---------- ٤) العدّاد على KV ----------
__resetBudget();
kvStore.clear();
env = { DB: makeDb(), CACHE_KV: kv };
await addReadRows(env, 1200, { force: true });
const b1 = await readBudget(env);
check('العدّاد بيسجّل على KV', b1.rows_read === 1200 && b1.source === 'kv', b1);
await addReadRows(env, 800, { force: true, nowMs: Date.now() });
const b2 = await readBudget({ DB: makeDb(), CACHE_KV: kv });
check('العدّاد بيتراكم', b2.rows_read === 2000, b2);

// ---------- ٥) عند ٩٠٪ القراءة التقيلة بتتوقف قبل أي استعلام ----------
__resetBudget();
kvStore.clear();
kvStore.set('d1reads:' + utcDay(), String(Math.round(D1_DAILY_ROW_LIMIT * 0.95)));
state.prepares = []; state.batches = [];
env = { DB: makeDb(), CACHE_KV: kv };
r = await call(env, '/api/dashboard');
j = await r.json().catch(() => ({}));
check('dashboard عند ٩٥٪ → 503 بكود الميزانية', r.status === 503 && j.code === 'd1_read_budget', { status: r.status, code: j.code });
check('dashboard عند ٩٥٪ ما قراش من D1', state.prepares.length === 0 && state.batches.length === 0, { prepares: state.prepares.length });
// و/pis/ops بيفضل شغال عشان المراقبة
state.prepares = []; state.batches = [];
r = await call(env, '/api/ops?limit=5');
check('/api/ops بيفضل شغال عند ٩٥٪', r.status === 200, r.status);

// ---------- ٦) كاش الحافة: الطلب التاني ما بيقراش من D1 ----------
__resetBudget();
const cacheStore = new Map();
globalThis.caches = {
  default: {
    async match(req) {
      const hit = cacheStore.get(req.url);
      return hit ? new Response(hit.body, { status: 200, headers: hit.headers }) : undefined;
    },
    async put(req, res) {
      const body = await res.text();
      const headers = {};
      res.headers.forEach((v, k) => { headers[k] = v; });
      cacheStore.set(req.url, { body, headers });
    },
  },
};
state.prepares = []; state.batches = [];
env = { DB: makeDb() };
const pending = [];
const call2 = (e, path) => worker.fetch(new Request('https://example.com' + path, {
  headers: { authorization: 'Bearer ' + 'a'.repeat(64) },
}), e, { waitUntil: (pr) => pending.push(pr) });
const r1 = await call2(env, '/api/ops?limit=5');
await Promise.allSettled(pending.splice(0));
const firstPrepares = state.prepares.length;
const storedTtl = [...cacheStore.values()].map((v) => v.headers['cache-control'] || '').join(',');
const r2 = await call2(env, '/api/ops?limit=5');
await Promise.allSettled(pending.splice(0));
check('الطلب التاني من الكاش (x-cache=HIT)', r2.headers.get('x-cache') === 'HIT', r2.headers.get('x-cache'));
check('الطلب التاني ما عملش أي استعلام', state.prepares.length === firstPrepares, { before: firstPrepares, after: state.prepares.length });
check('الطلب من الكاش بيرجّع x-d1-rows=0', r2.headers.get('x-d1-rows') === '0', r2.headers.get('x-d1-rows'));
check('كاش /api/ops مدته ١٢٠ ثانية', /max-age=120/.test(storedTtl), storedTtl);
delete globalThis.caches;

// ---------- ٧) مدة الكاش في الكود ----------
const { readFileSync } = await import('node:fs');
const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
check('كاش المسارات التقيلة ٣٠٠ ثانية', /ttl = 300/.test(src));
check('كاش /api/ops ١٢٠ ثانية', /'\/api\/ops'\) ttl = 120/.test(src));
check('كاش افتراضي ٩٠ ثانية (٤٥ كانت قليلة)', /let ttl = 90/.test(src) && !/max-age=' \+ 45/.test(src));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
