// طابور مراجعة مِرصد: المخزن الدائم في D1 بدل الملف العام.
// - الكتابة: توكن سيرفر الاستيراد (x-import-token) أو جلسة المالك.
// - القراءة: جلسة المالك بس.
// - لو IMPORT_TOKEN مش متظبط: 503، وسيرفر الاستيراد بيكمل على الكاش.
// الـD1 مزيّف بالكامل: مفيش اتصال خارجي.
import worker from '../src/index.js';

const TOKEN = 'a'.repeat(64);
let role = 'owner';
let inserts = [];
let insertSqls = [];
let changeVal = 1;
let deletes = [];
let updates = [];
let rows = [];

const db = {
  prepare(sql) {
    const st = { args: [] };
    const finish = {
      async first() {
        if (sql.indexOf('FROM sessions s JOIN users u') >= 0) {
          return role ? { id: 1, email: 'owner@example.com', name: 'Owner', role, active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() } : null;
        }
        return null;
      },
      async run() {
        if (sql.indexOf('INSERT INTO review_queue') >= 0) { inserts.push(st.args); insertSqls.push(sql); }
        if (sql.indexOf('DELETE FROM review_queue') >= 0) deletes.push(st.args);
        if (sql.indexOf('UPDATE review_queue SET state') >= 0) updates.push(st.args);
        return { meta: { last_row_id: 1, changes: changeVal } };
      },
      async all() {
        if (sql.indexOf('FROM review_queue') >= 0) return { results: rows };
        return { results: [] };
      },
    };
    return { bind(...args) { st.args = args; return finish; }, first: finish.first, run: finish.run, all: finish.all };
  },
};
db.batch = async (stmts) => stmts.map(() => ({ meta: { changes: 1 }, results: [] }));

const env = { DB: db, SESSION_DAYS: '30', IMPORT_TOKEN: 'import-secret-123' };
const ctx = { waitUntil() {} };

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const post = (headers, body, e = env) =>
  worker.fetch(new Request('https://staging.example.com/api/review-queue', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  }), e, ctx);
const get = (headers, e = env) =>
  worker.fetch(new Request('https://staging.example.com/api/review-queue', { headers }), e, ctx);

// 1) من غير توكن ولا جلسة: مرفوض
let r = await post({}, { items: [{ id: 'r1', st: 'review', t: 'مسودة' }] });
check('POST من غير توكن ولا جلسة → 401', r.status === 401, r.status);

// 2) توكن غلط: مرفوض
r = await post({ 'x-import-token': 'wrong' }, { items: [{ id: 'r1', st: 'review' }] });
check('POST بتوكن غلط → 401', r.status === 401, r.status);

// 3) توكن صح: بيتخزن
inserts = [];
r = await post({ 'x-import-token': 'import-secret-123' }, { items: [{ id: 'r1', st: 'review', t: 'مسودة', src: 'مصدر' }, { id: 'r2', st: 'returned' }] });
let j = await r.json();
check('POST بتوكن الاستيراد → 200 واتخزن 2', r.status === 200 && j.stored === 2, { s: r.status, j });
check('الـinsert فيه المعرّف والحالة والمصدر', inserts.length === 2 && inserts[0][0] === 'r1' && inserts[0][2] === 'review' && inserts[0][3] === 'مصدر', inserts[0]);
check('الـpayload محفوظ كامل', inserts[0] && JSON.parse(inserts[0][1]).t === 'مسودة');

// 4) عنصر من غير معرّف: بيتخطى من غير ما يفشل الطلب
inserts = [];
r = await post({ 'x-import-token': 'import-secret-123' }, { items: [{ st: 'review' }, { id: 'r3', st: 'review' }] });
j = await r.json();
check('عنصر بلا معرّف بيتخطى', r.status === 200 && j.stored === 1, j);

// 5) قائمة فاضية: 400
r = await post({ 'x-import-token': 'import-secret-123' }, { items: [] });
check('قائمة فاضية → 400', r.status === 400, r.status);

// 6) IMPORT_TOKEN مش متظبط: 503 ورسالة واضحة (الاستيراد بيكمل على الكاش)
r = await post({ 'x-import-token': 'import-secret-123' }, { items: [{ id: 'r4', st: 'review' }] }, { DB: db, SESSION_DAYS: '30' });
j = await r.json();
check('من غير IMPORT_TOKEN → 503 import_token_missing', r.status === 503 && j.code === 'import_token_missing', { s: r.status, j });

// 7) القراءة بجلسة المالك
rows = [{ id: 'r1', payload: JSON.stringify({ id: 'r1', st: 'review', t: 'مسودة' }), state: 'review', source: 'مصدر', created_at: 'x', updated_at: 'x' }];
r = await get({ authorization: 'Bearer ' + TOKEN });
j = await r.json();
check('GET بجلسة المالك → 200 ويرجّع العناصر', r.status === 200 && j.count === 1 && j.items[0].t === 'مسودة', { s: r.status, j });

// 8) القراءة من غير جلسة
r = await get({});
check('GET من غير جلسة → 401', r.status === 401, r.status);

// 9) القراءة بدور أقل من المالك
role = 'editor';
r = await get({ authorization: 'Bearer ' + TOKEN });
check('GET بدور محرر → 401', r.status === 401, r.status);
role = 'owner';

// 10) توكن الاستيراد مش بيفتح القراءة
r = await get({ 'x-import-token': 'import-secret-123' });
check('GET بتوكن الاستيراد بس → 401', r.status === 401, r.status);

// 11) CORS: الأصل المسموح بياخد هيدر، وغير المسموح لأ
const pre = (origin) => worker.fetch(new Request('https://staging.example.com/api/review-queue', { method: 'OPTIONS', headers: { origin } }), env, ctx);
r = await pre('https://elsayedabosama1-cmyk.github.io');
check('OPTIONS من أصل مسموح → 204 + allow-origin', r.status === 204 && r.headers.get('access-control-allow-origin') === 'https://elsayedabosama1-cmyk.github.io', r.status);
r = await pre('https://evil.example');
check('OPTIONS من أصل غريب → مفيش allow-origin', r.status === 204 && !r.headers.get('access-control-allow-origin'), r.status);
r = await get({ origin: 'https://elsayedabosama1-cmyk.github.io', authorization: 'Bearer ' + TOKEN });
check('GET بجلسة المالك من اللوحة بياخد allow-origin', r.headers.get('access-control-allow-origin') === 'https://elsayedabosama1-cmyk.github.io');

// 12) اعتماد عنصر من الطابور
const resolve = (headers, body, e = env) => worker.fetch(new Request('https://staging.example.com/api/review-queue/resolve', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
}), e, ctx);
deletes = []; updates = [];
r = await resolve({}, { id: 'r1', state: 'published' });
check('resolve من غير جلسة → 401', r.status === 401, r.status);
r = await resolve({ authorization: 'Bearer ' + TOKEN }, { id: 'r1', state: 'published' });
j = await r.json();
check('اعتماد عنصر → 200 واتشال من الطابور', r.status === 200 && j.removed === 1 && deletes.length === 1 && deletes[0][0] === 'r1', { s: r.status, j });
r = await resolve({ authorization: 'Bearer ' + TOKEN }, { id: 'r2', state: 'returned' });
j = await r.json();
check('إرجاع عنصر → بيتحدّث حالته', r.status === 200 && j.state === 'returned' && updates.length === 1, { s: r.status, j });
r = await resolve({ authorization: 'Bearer ' + TOKEN }, { state: 'published' });
check('resolve من غير id → 400', r.status === 400, r.status);
role = 'editor';
r = await resolve({ authorization: 'Bearer ' + TOKEN }, { id: 'r3', state: 'published' });
check('resolve بدور محرر → 401', r.status === 401, r.status);
role = 'owner';


// 8) حارس التغيير: الاستعلام نفسه بيقارن المحتوى قبل ما يكتب
inserts = []; insertSqls = [];
r = await post({ 'x-import-token': 'import-secret-123' }, { items: [{ id: 'r9', st: 'review', t: 'مسودة' }] });
check('الـupsert فيه شرط تغيير على payload/state/source',
  insertSqls.length === 1 && /ON CONFLICT\(id\) DO UPDATE[\s\S]*WHERE review_queue\.payload <> excluded\.payload/.test(insertSqls[0]) &&
  /COALESCE\(review_queue\.state/.test(insertSqls[0]) && /COALESCE\(review_queue\.source/.test(insertSqls[0]), insertSqls[0]);

// 9) صف ما اتغيرش (changes=0) → الرد يقول written=0
changeVal = 0;
r = await post({ 'x-import-token': 'import-secret-123' }, { items: [{ id: 'r9', st: 'review', t: 'مسودة' }] });
j = await r.json();
check('إعادة إرسال صف ثابت → stored=1 و written=0', r.status === 200 && j.stored === 1 && j.written === 0, j);

// 10) صف اتغير (changes=1) → الرد يقول written=1
changeVal = 1;
r = await post({ 'x-import-token': 'import-secret-123' }, { items: [{ id: 'r9', st: 'published', t: 'مسودة' }] });
j = await r.json();
check('صف متغير → written=1', r.status === 200 && j.written === 1, j);

console.log('\n' + pass + ' نجح، ' + fail + ' فشل');
process.exit(fail ? 1 : 0);
