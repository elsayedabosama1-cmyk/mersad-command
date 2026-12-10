// مسار رجوع يوتيوب: عام عن قصد (جوجل بترجّع المتصفح من غير ترويسة جلسة)،
// فالمطلوب إنه يرجّع صفحة عربية مفهومة بدل 401 أو 500.
import worker from '../src/index.js';

const db = {
  prepare(sql) {
    const st = { sql, args: [] };
    const finish = {
      async first() { return null; },
      async run() { return { meta: { changes: 1 } }; },
      async all() { return { results: [] }; },
    };
    return { bind(...a) { st.args = a; return finish; }, first: finish.first, run: finish.run, all: finish.all };
  },
  async batch(stmts) { return stmts.map(() => ({ meta: { changes: 1 }, results: [] })); },
};
const env = { DB: db };
const get = (p) => worker.fetch(new Request('https://staging.example.com' + p), env, {});

let pass = 0, fail = 0;
const check = (n, ok, extra) => { if (ok) { pass++; console.log('ok   ' + n); } else { fail++; console.log('FAIL ' + n + ' :: ' + JSON.stringify(extra)); } };

let r = await get('/api/youtube/callback');
let t = await r.text();
check('callback بلا state → 400 مش 401/500', r.status === 400, r.status);
check('صفحة HTML عربية', (r.headers.get('content-type') || '').indexOf('text/html') === 0 && /[\u0600-\u06FF]/.test(t), r.headers.get('content-type'));
check('الرسالة بتقول الرابط انتهت صلاحيته', t.indexOf('الرابط انتهت صلاحيته') >= 0, t.slice(0, 120));

r = await get('/api/youtube/callback?state=v1.123.bad&code=abc');
t = await r.text();
check('state غلط → 400 عربي', r.status === 400 && t.indexOf('الرابط انتهت صلاحيته') >= 0, r.status);

r = await get('/api/youtube/callback?error=access_denied');
t = await r.text();
check('رفض جوجل → 400 بيوضح الرفض', r.status === 400 && t.indexOf('access_denied') >= 0, r.status);

r = await get('/api/youtube/oauth/status');
check('status من غير جلسة → 401 (للمالك بس)', r.status === 401, r.status);

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
