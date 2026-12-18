// حد محاولات الدخول: العنوان الموثوق، حساب retry_after الحقيقي، تنظيف مش في كل طلب،
// وسلوك واضح لما D1 تكون واقفة.
import worker from '../src/index.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const state = { attempts: [], dbDown: false, deletes: 0 };

function makeDb() {
  return {
    prepare(sql) {
      const args = [];
      const fin = {
        async first() {
          if (state.dbDown) throw new Error('D1_ERROR: down');
          if (/FROM sessions s JOIN users u/.test(sql)) return { id: 1, email: 'o@e.com', name: 'O', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
          if (/count\(\*\) AS n, min\(at\) AS oldest FROM auth_attempts/.test(sql)) {
            const rows = state.attempts.filter((a) => a.bucket === args[0] && a.client === args[1]);
            return { n: rows.length, oldest: rows.length ? rows[0].at : null };
          }
          return null;
        },
        async all() { return { results: [], meta: { rows_read: 1 } }; },
        async run() {
          if (state.dbDown) throw new Error('D1_ERROR: down');
          if (/INSERT INTO auth_attempts/.test(sql)) state.attempts.push({ bucket: args[0], client: args[1], at: args[2] });
          if (/DELETE FROM auth_attempts/.test(sql)) state.deletes++;
          return { meta: { changes: 1 } };
        },
      };
      return { bind(...a) { args.length = 0; args.push(...a); return fin; }, first: fin.first, all: fin.all, run: fin.run };
    },
    async batch(stmts) { return stmts.map(() => ({ results: [], meta: { changes: 0 } })); },
  };
}

const ctx = { waitUntil: (p) => { if (p && p.catch) p.catch(() => {}); } };
const call = (headers, body) => worker.fetch(new Request('https://example.com/api/auth/login-link', {
  method: 'POST',
  headers: Object.assign({ 'content-type': 'application/json' }, headers),
  body: JSON.stringify(body || { t: 'ml_' + 'f'.repeat(48) }),
}), { DB: makeDb() }, ctx);

// ---------- ١) x-forwarded-for مش مستخدم ----------
state.attempts = [];
const fake = { 'x-forwarded-for': '1.2.3.4', 'cf-connecting-ip': '9.9.9.9' };
await call(fake);
check('العدّاد مفتاحه cf-connecting-ip مش x-forwarded-for', state.attempts.length === 1 && state.attempts[0].client === '9.9.9.9', state.attempts);

// ---------- ٢) من غير cf-connecting-ip: الحد بيتخطى بدل سلة مشتركة ----------
state.attempts = [];
let r = await call({ 'x-forwarded-for': '5.6.7.8' });
let body = await r.json().catch(() => ({}));
check('من غير عنوان موثوق: المحاولة بتعدي (مش بتتحجب)', r.status === 401, { status: r.status, body });
check('ومفيش صف اتسجل في العدّاد', state.attempts.length === 0, state.attempts);

// ---------- ٣) الحد بيشتغل بعد ١٠ محاولات، وretry_after محسوب من أقدم محاولة ----------
state.attempts = [];
const h = { 'cf-connecting-ip': '9.9.9.9' };
for (let i = 0; i < 10; i++) await call(h);
r = await call(h);
body = await r.json().catch(() => ({}));
check('المحاولة الـ11 → 429', r.status === 429, r.status);
check('retry_after رقم موجب ومعقول (≤ النافذة)', body.retry_after > 0 && body.retry_after <= 900, body.retry_after);
check('كود الحد موجود', body.code === 'rate_limited', body.code);

// لو أقدم محاولة قربت تنتهي، retry_after لازم يبقى أصغر من النافذة
state.attempts = Array.from({ length: 10 }, () => ({ bucket: 'login-link', client: '9.9.9.9', at: new Date(Date.now() - 880 * 1000).toISOString().replace('T', ' ').slice(0, 19) }));
r = await call(h);
body = await r.json().catch(() => ({}));
check('retry_after بيحسب الوقت المتبقي الحقيقي (مش النافذة كاملة)', r.status === 429 && body.retry_after <= 25, body.retry_after);

// ---------- ٤) التنظيف مش في كل طلب ----------
state.attempts = []; state.deletes = 0;
for (let i = 0; i < 49; i++) {
  state.attempts = []; // كل محاولة بتعدي الحد
  await call(h);
}
check('٥٠ محاولة في وقت قصير: مفيش تنظيف متكرر', state.deletes === 0, state.deletes);

// ---------- ٥) لما D1 تكون واقفة: فشل مفتوح ----------
state.dbDown = true;
state.attempts = [];
r = await call({ 'cf-connecting-ip': '8.8.8.8' });
check('D1 واقفة: الحد ما بيحجبش المحاولة (فشل مفتوح)', r.status !== 429, r.status);
state.dbDown = false;

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
