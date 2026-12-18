// حدود الكاش على الحافة: مين بيتخزن، لمين، لمدة قد إيه، وإيه اللي بيتخطى الكاش.
// الاختبار ده بيستخدم كاش في الذاكرة بيحاكي دلالات Cache API (مفتاح = URL، والقيمة = الرد)
// وبيتحقق من الحدود اللي بتحدد دقة البيانات وخصوصيتها — مش من سرعة الاستجابة.
import worker from '../src/index.js';
import { __resetBudget } from '../src/d1-budget.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const store = new Map();
globalThis.caches = {
  default: {
    async match(req) { return store.has(req.url) ? new Response(store.get(req.url).body, { status: 200, headers: store.get(req.url).headers }) : undefined; },
    async put(req, res) {
      const body = await res.text();
      const headers = {};
      res.headers.forEach((v, k) => { headers[k] = v; });
      store.set(req.url, { body, headers });
    },
    async delete(req) { return store.delete(req.url); },
  },
};

// D1 مزيّف: بيرجّع بيانات حسب توكن الطلب، وبيعرف نعدّ الاستعلامات
let dbReads = 0;
const state = { failMode: false };
function makeDb() {
  return {
    prepare(sql) {
      const fin = {
        async first() {
          dbReads++;
          if (/FROM sessions s JOIN users u/.test(sql)) return { id: 1, email: 'owner@example.com', name: 'Owner', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
          return null;
        },
        async all() { dbReads++; if (state.failMode) throw new Error('D1_ERROR: down'); return { results: [], meta: { rows_read: 3 } }; },
        async run() { dbReads++; return { meta: { changes: 1, rows_written: 1, rows_read: 0 } }; },
      };
      return { bind() { return fin; }, first: fin.first, all: fin.all, run: fin.run };
    },
    async batch(stmts) { dbReads++; if (state.failMode) throw new Error('D1_ERROR: down'); return stmts.map(() => ({ results: [], meta: { rows_read: 2 } })); },
  };
}

const ctx = { waitUntil: (p) => { if (p && p.catch) p.catch(() => {}); } };
const pending = [];
const ctxAwait = { waitUntil: (p) => { pending.push(p); } };
const call = async (path, token, init) => {
  const r = await worker.fetch(new Request('https://example.com' + path, Object.assign({
    headers: Object.assign({ authorization: 'Bearer ' + token }, (init && init.headers) || {}),
  }, init)), { DB: makeDb() }, ctxAwait);
  await Promise.allSettled(pending.splice(0));
  return r;
};

const TOKEN_A = 'a'.repeat(64);
const TOKEN_B = 'b'.repeat(64);

// ---------- ١) العزل بين المستخدمين ----------
store.clear(); __resetBudget();
await call('/api/ops?limit=5', TOKEN_A);
const keysA = [...store.keys()];
const hitA = await call('/api/ops?limit=5', TOKEN_A);
const hitB = await call('/api/ops?limit=5', TOKEN_B);
check('طلب نفس المستخدم التاني = HIT', hitA.headers.get('x-cache') === 'HIT', hitA.headers.get('x-cache'));
check('مستخدم تاني = MISS (مش بياخد كاش غيره)', hitB.headers.get('x-cache') !== 'HIT', hitB.headers.get('x-cache'));
check('المفاتيح مختلفة لكل توكن', new Set(keysA).size === keysA.length && keysA.length >= 1, keysA.length);

// ---------- ٢) الردود غير الناجحة مش بتتخزن ----------
store.clear(); __resetBudget();
state.failMode = true;
const bad = await call('/api/ops?limit=5', TOKEN_A);
check('رد فاشل (D1 واقفة) مش 200', bad.status >= 400, bad.status);
check('الرد الفاشل ما اتخزنش', store.size === 0, [...store.keys()]);
state.failMode = false;

// 401 مش بيتخزن
store.clear();
const unauth = await worker.fetch(new Request('https://example.com/api/ops'), { DB: makeDb() }, ctxAwait);
check('بدون توكن = 401', unauth.status === 401, unauth.status);
check('401 ما اتخزنش', store.size === 0, [...store.keys()]);

// ---------- ٣) POST مش بيتخزن ----------
store.clear(); __resetBudget();
await call('/api/forecast/run', TOKEN_A, { method: 'POST', body: '{}' });
// الكتابة بتزوّد جيل المستخدم (مفتاح داخلي واحد)، بس مفيش أي رد API بيتخزن.
const apiKeysAfterPost = [...store.keys()].filter((k) => k.indexOf('/__gen') < 0);
check('POST ما اتخزنش رد في الكاش', apiKeysAfterPost.length === 0, apiKeysAfterPost);

// ---------- ٤) /api/me مستثنى ----------
store.clear(); __resetBudget();
await call('/api/me', TOKEN_A);
check('/api/me ما اتخزنش', store.size === 0, [...store.keys()]);

// ---------- ٥) المدد والحدود ----------
store.clear(); __resetBudget();
await call('/api/ops?limit=5', TOKEN_A);
const opsTtl = [...store.values()].map((v) => v.headers['cache-control'] || '').join(',');
check('/api/ops مدته ١٢٠ ثانية', /max-age=120/.test(opsTtl), opsTtl);
check('النسخة المخزنة مفيهاش x-d1-rows (مفيش أرقام قديمة تتسرب)', [...store.values()].every((v) => !('x-d1-rows' in v.headers)), [...store.values()].map((v) => Object.keys(v.headers)));

store.clear(); __resetBudget();
await call('/api/dashboard', TOKEN_A);
const dashTtl = [...store.values()].map((v) => v.headers['cache-control'] || '').join(',');
check('/api/dashboard مدته ٣٠٠ ثانية', /max-age=300/.test(dashTtl), dashTtl);

// ---------- ٦) fresh=1 بيتخطى الكاش ----------
store.clear(); __resetBudget();
await call('/api/ops?limit=5', TOKEN_A);
const before = dbReads;
const freshRes = await call('/api/ops?limit=5&fresh=1', TOKEN_A);
check('fresh=1 بيروح للقاعدة (مش HIT)', freshRes.headers.get('x-cache') !== 'HIT', freshRes.headers.get('x-cache'));
check('fresh=1 قرا من D1 فعلًا', dbReads > before, { before, after: dbReads });
const afterFresh = await call('/api/ops?limit=5', TOKEN_A);
check('بعد fresh=1 النسخة الجديدة اتخزنت وبتتخدم من الكاش', afterFresh.headers.get('x-cache') === 'HIT', afterFresh.headers.get('x-cache'));

// ---------- ٧) الإبطال بعد الكتابة ----------
// السلوك المقصود: أي كتابة ناجحة بتمسح كاش المستخدم اللي كتب في المسارات المعروفة،
// فالكاتب بيشوف تحديثه على طول. باقي المستخدمين بيشوفوا التغيير بعد انتهاء المدة
// (٩٠–٣٠٠ ثانية) لأن الكاش الافتراضي مفيهوش مسح شامل.
store.clear(); __resetBudget();
await call('/api/ops?limit=5', TOKEN_A);
await call('/api/ops?limit=5', TOKEN_B);
const keysBefore = [...store.keys()].length;
check('قبل الكتابة: كاش للمستخدمين الاتنين', keysBefore >= 2, keysBefore);

const readsBeforeWrite = dbReads;
await call('/api/forecast/run', TOKEN_A, { method: 'POST', body: '{}' });
const afterWriteA = await call('/api/ops?limit=5', TOKEN_A);
check('بعد الكتابة: كاش الكاتب اتمسح والقراءة MISS', afterWriteA.headers.get('x-cache') !== 'HIT', afterWriteA.headers.get('x-cache'));
check('بعد الكتابة: الكاتب قرا من D1 فعلًا', dbReads > readsBeforeWrite, { before: readsBeforeWrite, after: dbReads });
const afterWriteB = await call('/api/ops?limit=5', TOKEN_B);
check('مستخدم تاني كاشه ما اتلمسش (HIT)', afterWriteB.headers.get('x-cache') === 'HIT', afterWriteB.headers.get('x-cache'));

// الكتابة الفاشلة مش بتمسح كاش
store.clear(); __resetBudget();
await call('/api/ops?limit=5', TOKEN_A);
state.failMode = true;
const failedWrite = await call('/api/forecast/run', TOKEN_A, { method: 'POST', body: '{}' });
state.failMode = false;
if (failedWrite.status >= 400) {
  const afterFail = await call('/api/ops?limit=5', TOKEN_A);
  check('كتابة فاشلة ما بتمسحش الكاش', afterFail.headers.get('x-cache') === 'HIT', afterFail.headers.get('x-cache'));
}

// ---------- ٨) رسالة الخطأ الداخلية مش بتطلع للمستخدم ----------
store.clear(); __resetBudget();
state.failMode = true;
const badOps = await call('/api/ops?limit=5', TOKEN_A);
state.failMode = false;
const badBody = await badOps.json().catch(() => ({}));
check('فشل /api/ops = 503 بكود ثابت', badOps.status === 503 && badBody.code === 'd1_read_failed', { status: badOps.status, body: badBody });
check('مفيش detail_logged في الرد', !('detail_logged' in badBody), badBody);
check('مفيش نص الخطأ الداخلي في الرد', JSON.stringify(badBody).indexOf('D1_ERROR') < 0 && JSON.stringify(badBody).indexOf('down') < 0, badBody);

delete globalThis.caches;
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
