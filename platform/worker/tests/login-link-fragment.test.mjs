// رابط الدخول: الرمز في الـfragment مش في الـquery string، والصفحة بتنضّف العنوان بعد القراءة.
// السبب: أي رمز في ?t= بيتسجل في تاريخ المتصفح وبيتسرب في referrer لأي رابط خارجي.
import worker from '../src/index.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const env = { DB: null };
const ctx = { waitUntil: () => {} };
const res = await worker.fetch(new Request('https://media-command-center.example.workers.dev/login'), env, ctx);
const html = await res.text();

check('صفحة الدخول بترد 200', res.status === 200, res.status);
check('بتقرا الرمز من الـfragment', /location\.hash/.test(html));
check('الـfragment هو المصدر الأول قبل الـquery', html.indexOf("_h.get('t')||_q.get('t')") > -1);
check('بتنضّف العنوان بعد قراءة الرمز', /history\.replaceState\(\{\},'',\'\/login\'\)/.test(html));
check('لسه بتقبل الروابط القديمة ?t=', html.indexOf('location.search') > -1);

// توليد الروابط في العامل: كل مكان بيعمل رابط دخول لازم يستخدم #
const src = await (await import('node:fs')).promises.readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const bad = src.match(/\/login\?t=/g) || [];
const good = src.match(/\/login#t=/g) || [];
check('مفيش توليد لرابط بـ?t=', bad.length === 0, bad);
check('توليد الروابط بيستخدم #t=', good.length >= 2, good.length);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
