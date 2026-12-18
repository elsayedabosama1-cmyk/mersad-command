// حراسة النشر المباشر (compose) وكاش الحافة.
// - المحرر ممنوع من النشر المباشر على وجهة approval_required=1، ومن حذف المنشورات.
// - مفتاح الكاش من SHA-256 كامل لهيدر Authorization، ومسارات الأدمن والدخول مش بتتكاشّى.
// الـD1 والكاش مزيّفين: مفيش أي اتصال خارجي ولا بيانات حقيقية.
import worker from '../src/index.js';

let role = 'owner';
let destRow = null;

const db = {
  prepare(sql) {
    const st = { args: [] };
    const finish = {
      async first() {
        if (sql.indexOf('FROM sessions s JOIN users u') >= 0) {
          return { id: 1, email: 'user@example.com', name: 'User', role, active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
        }
        if (sql.indexOf('FROM destinations WHERE key') >= 0) return destRow;
        return null;
      },
      async run() { return { meta: { last_row_id: 5, changes: 1 } }; },
      async all() { return { results: [] }; },
    };
    return { bind(...args) { st.args = args; return finish; }, first: finish.first, run: finish.run, all: finish.all };
  },
};
db.batch = async (stmts) => stmts.map(() => ({ meta: { changes: 1 }, results: [] }));

// كاش مزيّف: بيسجّل المفاتيح اللي اتسألت واللي اتكتبت.
const store = new Map();
const matched = [];
const put = [];
globalThis.caches = {
  default: {
    async match(req) { matched.push(req.url); return store.get(req.url) || undefined; },
    async put(req, res) { put.push(req.url); store.set(req.url, res); },
  },
};

const env = { DB: db, SESSION_DAYS: '30' };
const ctxFor = () => { const pending = []; return { waitUntil(p) { pending.push(p); }, done: () => Promise.all(pending) }; };
const TOKEN = 'a'.repeat(64);
const BLOCK_MSG = 'بتتطلب موافقة';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

async function composePublish(key) {
  const form = new FormData();
  form.set('key', key);
  form.set('text', 'نص تجريبي');
  return worker.fetch(new Request('https://staging.example.com/api/compose/publish', {
    method: 'POST', body: form, headers: { authorization: 'Bearer ' + TOKEN },
  }), env, ctxFor());
}
async function composeReel(key) {
  return worker.fetch(new Request('https://staging.example.com/api/compose/reel?key=' + key + '&text=x', {
    method: 'POST', body: new Uint8Array(16), headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'video/mp4', 'content-length': '16' },
  }), env, ctxFor());
}
const post = (path, body) => worker.fetch(new Request('https://staging.example.com' + path, {
  method: 'POST', body: JSON.stringify(body), headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
}), env, ctxFor());

// ١) المحرر على وجهة بتطلب موافقة: ممنوع في النشر والريلز
role = 'editor';
destRow = { id: 1, key: 'fb-mahalla', kind: 'facebook_page', name: 'بتوقيت المحلة', approval_required: 1 };
let r = await composePublish('fb-mahalla');
let j = await r.json();
check('محرر: compose/publish على وجهة بموافقة → 403', r.status === 403 && String(j.error).indexOf(BLOCK_MSG) >= 0, { s: r.status, j });
r = await composeReel('fb-mahalla');
j = await r.json();
check('محرر: compose/reel على وجهة بموافقة → 403', r.status === 403 && String(j.error).indexOf(BLOCK_MSG) >= 0, { s: r.status, j });

// ٢) المحرر على وجهة بلا موافقة: الحراسة ما تمنعش (الفشل بعدها لسبب تاني مش حراسة الموافقة)
destRow = { id: 2, key: 'fb-direct', kind: 'facebook_page', name: 'وجهة مباشرة', approval_required: 0 };
r = await composePublish('fb-direct');
j = await r.json().catch(() => ({}));
check('محرر: وجهة approval_required=0 مش متمنوعة بحراسة الموافقة', String(j.error || '').indexOf(BLOCK_MSG) < 0, { s: r.status, j });

// ٣) المالك مش متأثر بالحراسة
role = 'owner';
destRow = { id: 1, key: 'fb-mahalla', kind: 'facebook_page', name: 'بتوقيت المحلة', approval_required: 1 };
r = await composePublish('fb-mahalla');
j = await r.json().catch(() => ({}));
check('مالك: مش متمنوع بحراسة الموافقة', String(j.error || '').indexOf(BLOCK_MSG) < 0, { s: r.status, j });

// ٤) حذف المنشورات للمالك بس
role = 'editor';
r = await post('/api/compose/delete', { key: 'fb-mahalla', postId: '123_456' });
check('محرر: compose/delete → 403', r.status === 403);
role = 'owner';
r = await post('/api/compose/delete', { key: 'fb-mahalla', postId: '123_456' });
check('مالك: compose/delete مش 403', r.status !== 403, { s: r.status });

// ٥) الكاش: مفتاح SHA-256 كامل، ومسارات الأدمن/الدخول مش بتتكاشّى
const getAs = (path, auth) => worker.fetch(new Request('https://staging.example.com' + path, { headers: auth ? { authorization: auth } : {} }), env, ctxFor());
matched.length = 0; put.length = 0;
r = await getAs('/api/destinations', 'Bearer ' + TOKEN);
await new Promise((res) => setTimeout(res, 20));
check('GET /api/destinations بيتكاشّى (200)', r.status === 200, { s: r.status });
const key1 = matched[0] || '';
check('مفتاح الكاش فيه k= + ٦٤ hex (SHA-256)', /[?&]k=[0-9a-f]{64}$/.test(key1), { key1 });
check('مفتاح الكاش بيحتوي ? لما مفيش query', key1.indexOf('/api/destinations?k=') >= 0, { key1 });

matched.length = 0;
await getAs('/api/destinations', 'Bearer ' + 'b'.repeat(64));
check('هيدر Authorization مختلف → مفتاح كاش مختلف', matched[0] && matched[0] !== key1, { a: key1, b: matched[0] });

matched.length = 0; put.length = 0;
for (const p of ['/api/admin/recovery-code', '/api/admin/login-links', '/api/auth/sessions', '/api/auth/passkeys']) {
  await getAs(p, 'Bearer ' + TOKEN);
}
await new Promise((res) => setTimeout(res, 20));
check('مسارات /api/admin/ و/api/auth/ مش بتدخل الكاش أبدًا', matched.length === 0 && put.length === 0, { matched, put });

// ٦) الرد من الكاش مش public
const hitRes = await getAs('/api/destinations', 'Bearer ' + TOKEN);
check('رد HIT من الكاش: private, no-store', hitRes.headers.get('x-cache') === 'HIT' && /no-store/.test(hitRes.headers.get('cache-control') || ''), { x: hitRes.headers.get('x-cache'), cc: hitRes.headers.get('cache-control') });

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
