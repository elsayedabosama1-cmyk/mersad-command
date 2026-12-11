// صفحات قانونية عامة: /privacy و/terms.
// المطلوب: تفتح من غير جلسة، 200، عربي RTL، وفيها إفصاح Limited Use ولينك سياسة جوجل
// وطريقة حذف البيانات — لأن ده شرط تحقق Google OAuth.
import worker from '../src/index.js';

const db = {
  prepare() {
    const finish = {
      async first() { return null; },
      async run() { return { meta: { changes: 0 } }; },
      async all() { return { results: [] }; },
    };
    return { bind() { return finish; }, first: finish.first, run: finish.run, all: finish.all };
  },
  async batch(stmts) { return stmts.map(() => ({ meta: { changes: 0 }, results: [] })); },
};
const env = { DB: db };
const get = (p) => worker.fetch(new Request('https://staging.example.com' + p), env, {});

let pass = 0, fail = 0;
const check = (n, ok, extra) => { if (ok) { pass++; console.log('ok   ' + n); } else { fail++; console.log('FAIL ' + n + ' :: ' + JSON.stringify(extra)); } };
const ar = (s) => /[\u0600-\u06FF]/.test(s);

for (const p of ['/privacy', '/terms']) {
  const r = await get(p);
  const t = await r.text();
  check(p + ' → 200 من غير جلسة', r.status === 200, r.status);
  check(p + ' → HTML عربي', (r.headers.get('content-type') || '').indexOf('text/html') === 0 && ar(t), r.headers.get('content-type'));
  check(p + ' → RTL', t.indexOf('dir="rtl"') >= 0 && t.indexOf('lang="ar"') >= 0, t.slice(0, 80));
  check(p + ' → فيها لينكات الصفحتين', t.indexOf('href="/privacy"') >= 0 && t.indexOf('href="/terms"') >= 0, p);
}

let r = await get('/privacy');
let t = await r.text();
check('الخصوصية فيها إفصاح Limited Use', t.indexOf('الاستخدام المحدود') >= 0 && t.indexOf('Limited Use') >= 0, 'no limited use');
check('الخصوصية فيها لينك سياسة بيانات مستخدمي Google API',
  t.indexOf('https://developers.google.com/terms/api-services-user-data-policy') >= 0, 'no policy link');
check('الخصوصية فيها طريقة حذف البيانات',
  t.indexOf('myaccount.google.com/permissions') >= 0 && t.indexOf('طلب حذف بيانات') >= 0, 'no deletion path');
check('الخصوصية بتذكر الصلاحية الفعلية youtube.upload', t.indexOf('youtube.upload') >= 0, 'no scope');
check('الخصوصية بتقول مفيش بيع ولا مشاركة', t.indexOf('مبنبيعش') >= 0, 'no no-sale line');

r = await get('/terms');
t = await r.text();
check('الشروط بتذكر القانون المصري', t.indexOf('جمهورية مصر العربية') >= 0, 'no governing law');

// الشرطة المائلة في الآخر متقبولة، والمسار الغريب لأ
r = await get('/privacy/');
check('/privacy/ → 200', r.status === 200, r.status);
r = await get('/privacyx');
check('/privacyx مش صفحة خصوصية', r.status !== 200 || (await r.text()).indexOf('Limited Use') < 0, r.status);

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
