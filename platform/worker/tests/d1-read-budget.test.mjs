// ميزانية قراءات D1: اختبارات تغطي العيوب الخمسة اللي رجعت من المراجعة المستقلة.
//   P0-1 مجموع الزيادات (مش آخر زيادة)
//   P0-2 الذرّية مع تعدد نسخ العامل
//   P0-3 فشل قراءة العدّاد = unknown (مش صفر) وبيمنع القراءة التقيلة
//   P0-4 فحص الصحة بيقول unverified/stale مش ok من غير تحقق
//   P1-5 قياس first() وbatch() وباقي مسارات القراءة
import worker from '../src/index.js';
import {
  budgetLevel, utcDay, readBudget, addReadRows, __resetBudget,
  writeHealthSnapshot, readHealthSnapshot, healthState,
  D1_DAILY_ROW_LIMIT, SNAPSHOT_STALE_SECONDS,
} from '../src/d1-budget.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

// ---------- D1 مزيّف: بيطبّق الزيادة الذرّية زي SQL الحقيقي ----------
const db = {
  meter: {},           // day -> rows_read
  writes: [],          // كل زيادة اتبعتت (عشان نتحقق من المجموع)
  rowsPerQuery: 3,     // عدد الصفوف اللي كل استعلام بيرجّعه (للقياس)
  failReads: false,
  failWrites: false,
  prepare(sql) {
    const args = [];
    const self = {
      bind(...a) { args.push(...a); return self; },
      async first() { return (await self.all()).results[0] || null; },
      async all() {
        if (/FROM ops_meter WHERE day/.test(sql)) {
          if (db.failReads) throw new Error('D1_ERROR: unavailable');
          const n = db.meter[args[0]];
          return { results: n == null ? [] : [{ rows_read: n }], meta: { rows_read: n == null ? 0 : 1 } };
        }
        if (/FROM sessions s JOIN users u/.test(sql)) {
          return { results: [{ id: 1, email: 'owner@example.com', name: 'Owner', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() }], meta: { rows_read: 1 } };
        }
        if (/FROM track_runs|FROM tasks|FROM item_checks|FROM job_requests/.test(sql)) {
          return { results: [], meta: { rows_read: db.rowsPerQuery } };
        }
        return { results: [], meta: { rows_read: db.rowsPerQuery } };
      },
      async run() {
        if (/INSERT INTO ops_meter/.test(sql)) {
          if (db.failWrites) throw new Error('D1_ERROR: write failed');
          const [day, add] = args;
          db.writes.push(Number(add));
          db.meter[day] = (db.meter[day] || 0) + Number(add);
        }
        return { meta: { changes: 1, rows_written: 1, rows_read: 0 } };
      },
    };
    return self;
  },
  async batch(stmts) {
    const out = [];
    for (const st of stmts) out.push(await st.all());
    return out;
  },
};

const kvThatMustNotBeUsed = {
  async get() { throw new Error('KV مالوش لازمة في العدّاد — المفروض ما يتقراش'); },
  async put() { throw new Error('KV مالوش لازمة في العدّاد — المفروض ما يتكتبش'); },
};

const clearRouteCache = () => { for (const k of [...cacheStore.keys()]) if (k.indexOf('d1cache.internal') >= 0) cacheStore.delete(k); };
const ctx = { waitUntil: (p) => { if (p && p.catch) p.catch(() => {}); } };
const call = (env, path) => worker.fetch(new Request('https://example.com' + path, {
  headers: { authorization: 'Bearer ' + 'a'.repeat(64) },
}), env, ctx);

// ---------- P0-1: مجموع الزيادات ----------
__resetBudget();
db.meter = {}; db.writes = []; db.failReads = false; db.failWrites = false;
const env = { DB: db };
const day = utcDay();
await addReadRows(env, 100, { force: true });
await addReadRows(env, 50);          // جوه نافذة الكبح
await addReadRows(env, 25);          // جوه نافذة الكبح
const midRead = await readBudget(env);
await addReadRows(env, 5, { force: true }); // تفريغ
check('P0-1: الزيادات المتجمعة اتكتبت كلها (180 مش 5)', db.meter[day] === 180, { meter: db.meter[day], writes: db.writes });
check('P0-1: كل زيادة اتبعتت كـdelta مش قيمة مطلقة', db.writes.every((w) => w > 0 && w <= 180), db.writes);
check('P0-1: القراءة بتشمل اللي لسه ما اتحفظش', midRead.rows_read >= 175, midRead);

// ---------- P0-2: الذرّية مع تعدد النسخ ----------
__resetBudget();
db.meter = {}; db.writes = [];
await Promise.all(Array.from({ length: 50 }, () => addReadRows(env, 10, { force: true })));
check('P0-2: ٥٠ زيادة متوازية × ١٠ = ٥٠٠ بلا فقد', db.meter[day] === 500, { meter: db.meter[day], writes: db.writes.length });
check('P0-2: مفيش أي استخدام لـKV في العدّاد', await (async () => {
  __resetBudget();
  db.meter = {};
  await addReadRows({ DB: db, CACHE_KV: kvThatMustNotBeUsed }, 10, { force: true });
  const b = await readBudget({ DB: db, CACHE_KV: kvThatMustNotBeUsed });
  return b.source === 'd1' && b.rows_read === 10;
})(), 'KV اتحاول يتقرا أو يتكتب');

// ---------- P0-3: فشل قراءة العدّاد = unknown ----------
__resetBudget();
db.failReads = true;
const unknown = await readBudget(env);
check('P0-3: فشل القراءة بيرجع level=unknown مش ok', unknown.level === 'unknown', unknown);
check('P0-3: rows_read=null مش صفر', unknown.rows_read === null, unknown);
let r = await call(env, '/api/dashboard');
let body = await r.json().catch(() => ({}));
check('P0-3: القراءة التقيلة اتمنعت (503)', r.status === 503, r.status);
check('P0-3: الكود بيقول إن الحالة غير معروفة', body.code === 'd1_read_budget_unknown', body);
db.failReads = false;

// ---------- P0-4: فحص الصحة ----------
__resetBudget();
let hs = await readHealthSnapshot({ DB: db });
check('P0-4: مفيش لقطة → null', hs === null, hs);
const noSnap = healthState(null);
check('P0-4: من غير لقطة الحالة unverified مش ok', noSnap.ok === false && noSnap.status === 'unverified', noSnap);
r = await call(env, '/api/health');
body = await r.json().catch(() => ({}));
check('P0-4: /api/health من غير لقطة → ok=false وstatus=unverified', body.ok === false && body.status === 'unverified', body);

// لقطة جديدة → ok
__resetBudget();
const cacheStore = new Map();
globalThis.caches = { default: {
  async match(req) { const v = cacheStore.get(req.url); return v ? new Response(v, { headers: { 'content-type': 'application/json' } }) : undefined; },
  async put(req, res) { cacheStore.set(req.url, await res.text()); },
} };
await writeHealthSnapshot({ DB: db }, { at: new Date().toISOString(), db_ok: true, run_id: 99 });
__resetBudget();
const fresh = await readHealthSnapshot({ DB: db });
check('P0-4: اللقطة بتتقرا بعد الكتابة', !!fresh && fresh.run_id === 99, fresh);
const stFresh = healthState(fresh);
check('P0-4: لقطة جديدة → ok', stFresh.ok === true && stFresh.status === 'ok', stFresh);
r = await call(env, '/api/health');
body = await r.json().catch(() => ({}));
check('P0-4: /api/health بلقطة جديدة → ok=true', body.ok === true && body.status === 'ok', body);

// لقطة قديمة → stale
__resetBudget();
clearRouteCache();
await writeHealthSnapshot({ DB: db }, { at: new Date(Date.now() - (SNAPSHOT_STALE_SECONDS + 60) * 1000).toISOString(), db_ok: true });
__resetBudget();
const oldSnap = await readHealthSnapshot({ DB: db });
const stOld = healthState(oldSnap);
check('P0-4: لقطة قديمة → stale وok=false', stOld.status === 'stale' && stOld.ok === false, stOld);

// لقطة بتقول إن القاعدة واقعة → 503
__resetBudget();
clearRouteCache(); // كاش المسارات بيخزّن /api/health، فبنمسحه عشان الفحص يقرا اللقطة الجديدة
await writeHealthSnapshot({ DB: db }, { at: new Date().toISOString(), db_ok: false, error: 'D1 down' });
__resetBudget();
r = await call(env, '/api/health');
body = await r.json().catch(() => ({}));
check('P0-4: لقطة db_ok=false → 503 degraded', r.status === 503 && body.status === 'degraded', { status: r.status, body });
delete globalThis.caches;

// ---------- P1-5: قياس first() وbatch() وباقي المسارات ----------
__resetBudget();
db.meter = {}; db.writes = []; db.rowsPerQuery = 7;
const envM = { DB: db };
await call(envM, '/api/ops?limit=5');
const afterOps = db.meter[day] || 0;
check('P1-5: /api/ops سجّل قراءات (batch + first)', afterOps > 0, { afterOps });
check('P1-5: الرقم مش صفر ولا أقل من استعلام واحد', afterOps >= 7, { afterOps });

__resetBudget();
db.meter = {}; db.writes = []; db.rowsPerQuery = 4;
await call(envM, '/api/health');
check('P1-5: /api/health ما سجّلش أي قراءة (صفر D1)', (db.meter[day] || 0) === 0, { meter: db.meter });

// ---------- مستويات الميزانية ----------
check('budgetLevel: نص الحد = ok', budgetLevel(D1_DAILY_ROW_LIMIT / 2) === 'ok');
check('budgetLevel: ٧٥٪ = warn', budgetLevel(D1_DAILY_ROW_LIMIT * 0.75) === 'warn');
check('budgetLevel: ٩٥٪ = critical', budgetLevel(D1_DAILY_ROW_LIMIT * 0.95) === 'critical');

// عند ٩٥٪: القراءة التقيلة بتتوقف و/api/ops بيفضل شغال
__resetBudget();
db.meter = { [day]: Math.round(D1_DAILY_ROW_LIMIT * 0.95) };
r = await call(envM, '/api/dashboard');
body = await r.json().catch(() => ({}));
check('عند ٩٥٪: dashboard → 503 d1_read_budget', r.status === 503 && body.code === 'd1_read_budget', { status: r.status, code: body.code });
r = await call(envM, '/api/ops?limit=5');
check('عند ٩٥٪: /api/ops بيفضل شغال', r.status === 200, r.status);

// ---------- الكاش ----------
const src = (await import('node:fs')).readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
check('كاش المسارات التقيلة ٣٠٠ ثانية', /ttl = 300/.test(src));
check('كاش /api/ops ١٢٠ ثانية', /'\/api\/ops'\) ttl = 120/.test(src));
check('كاش افتراضي ٩٠ ثانية', /let ttl = 90/.test(src));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
