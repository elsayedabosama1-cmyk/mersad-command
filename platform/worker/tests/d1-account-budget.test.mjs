// ميزانية قراءات D1 من عدّاد كلاودفلير: التوكن الغايب حالة صريحة مش صفر،
// والتنبيه على ٨٠٪ من سقف الحساب وعلى نصيب mirsad_db لوحده، وكل رقم معاه وقته ومداه.
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import {
  sampleReadBudget, sampleFullDay, readAccountBudget, composeView, sumGroups,
  ACCOUNT_ROW, MIRSAD_DB_ID, ACCOUNT_CEILING,
} from '../src/d1-account-budget.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
};

const DAY = 86400000;
const NOW = Date.parse('2026-12-24T06:00:00Z');

// ---------- D1 مزيّف ----------
const store = new Map();
const makeDb = () => ({
  prepare(sql) {
    const st = { sql, args: [] };
    st.bind = (...a) => { st.args = a; return st; };
    st.first = async () => {
      if (/FROM sessions s JOIN users u/.test(sql)) {
        return { id: 1, email: 'owner@example.com', name: 'Owner', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
      }
      return null;
    };
    st.all = async () => {
      if (/FROM read_budget_daily/.test(sql)) {
        const day = st.args[0];
        return { results: [...store.values()].filter((r) => r.day === day) };
      }
      return { results: [] };
    };
    st.run = async () => {
      if (/INSERT INTO read_budget_daily/.test(sql)) {
        const [day, db, rows_read, measured_at, window_start, window_end, source, state, note] = st.args;
        store.set(day + '|' + db, { day, db, rows_read, measured_at, window_start, window_end, source, state, note });
      }
      return { meta: { changes: 1 } };
    };
    return st;
  },
  async batch(stmts) { return stmts.map(() => ({ results: [], meta: { rows_read: 1, rows_written: 0 }, success: true })); },
});

const groupsPayload = (rows) => {
  const body = JSON.stringify({
    data: { viewer: { accounts: [{ d1AnalyticsAdaptiveGroups: rows.map((r) => ({ sum: { rowsRead: r.rowsRead }, dimensions: { databaseId: r.id } })) }] } },
  });
  return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
};
const setFetch = (impl) => { const prev = globalThis.fetch; globalThis.fetch = impl; return () => { globalThis.fetch = prev; }; };

// ---------- ١) التوكن الغايب: حالة صريحة، ومفيش صفر مكان الرقم ----------
store.clear();
let env = { DB: makeDb() };
let v = await sampleReadBudget(env, NOW);
check('من غير توكن: الحالة token_missing', v.state === 'token_missing', v.state);
check('من غير توكن: الرقم null مش صفر', v.account.rows_read === null && v.mirsad_db.rows_read === null, v.account);
check('من غير توكن: المستوى unknown مش ok', v.level === 'unknown' && v.account.level === 'unknown', v.level);
check('من غير توكن: فيه تنبيه واضح', v.alerts.some((a) => a.indexOf('التوكن مش مربوط') >= 0), v.alerts);
const saved = store.get('2026-12-24|' + ACCOUNT_ROW);
check('من غير توكن: الفشل محفوظ صف بحالة ورقم null', !!saved && saved.state === 'token_missing' && saved.rows_read === null, saved);

// ---------- ٢) لقطة ناجحة: المجموع + نصيب كل قاعدة + الوقت والمدى ----------
store.clear();
env = { DB: makeDb(), CF_ANALYTICS_TOKEN: 't', CF_ACCOUNT_ID: 'acc' };
let restore = setFetch(async (url, init) => {
  check('الاستدعاء بيروح على GraphQL بكلاودفلير', String(url).indexOf('api.cloudflare.com/client/v4/graphql') >= 0, String(url));
  const b = JSON.parse(init.body);
  check('المتغيرات فيها الحساب والمدى', b.variables.tag === 'acc' && /T00:00:00Z$/.test(b.variables.start), b.variables);
  return groupsPayload([{ id: MIRSAD_DB_ID, rowsRead: 1600000 }, { id: 'aaaa-bbbb', rowsRead: 2500000 }]);
});
v = await sampleReadBudget(env, NOW);
restore();
check('المجموع = مجموع القواعد', v.account.rows_read === 4100000, v.account);
check('نصيب mirsad_db لوحده', v.mirsad_db.rows_read === 1600000, v.mirsad_db);
check('٤.١ مليون = تنبيه على سقف الحساب (٨٠٪)', v.account.level === 'alert' && v.account.alert_at === Math.round(ACCOUNT_CEILING * 0.8), v.account);
check('١.٦ مليون على mirsad = تنبيه لوحده', v.mirsad_db.level === 'alert', v.mirsad_db);
check('الرقم معاه وقت القياس', v.measured_at === '2026-12-24T06:00:00Z' && v.age_minutes === 0, v.measured_at);
check('الرقم معاه مداه: ٦ ساعات من نص الليل UTC', v.window_start === '2026-12-24T00:00:00Z' && v.window_end === '2026-12-24T06:00:00Z' && v.hours_covered === 6, [v.window_start, v.window_end, v.hours_covered]);
check('اليوم الجاري معلّم إنه جزئي', v.partial === true, v.partial);
check('التنبيهات فيها الرقم والسقف', v.alerts.some((a) => a.indexOf('4100000') >= 0), v.alerts);

// ---------- ٣) الحدود ----------
restore = setFetch(async () => groupsPayload([{ id: MIRSAD_DB_ID, rowsRead: 3999999 - 1000000 }, { id: 'x', rowsRead: 1000000 }]));
v = await sampleReadBudget({ DB: makeDb(), CF_ANALYTICS_TOKEN: 't' }, NOW);
restore();
check('تحت ٨٠٪ = مش alert', v.account.level !== 'alert' && v.account.rows_read === 3999999, v.account);
const at = composeView({ day: '2026-12-24', db: ACCOUNT_ROW, rows_read: 4000000, measured_at: '2026-12-24T06:00:00Z', window_start: '2026-12-24T00:00:00Z', window_end: '2026-12-24T06:00:00Z', state: 'ok' }, null, NOW);
check('بالظبط ٨٠٪ = alert', at.account.level === 'alert', at.account);
const mirAt = composeView({ day: '2026-12-24', db: ACCOUNT_ROW, rows_read: 1000000, measured_at: '2026-12-24T06:00:00Z', window_start: '2026-12-24T00:00:00Z', window_end: '2026-12-24T06:00:00Z', state: 'ok' }, { db: MIRSAD_DB_ID, rows_read: 1500000 }, NOW);
check('mirsad عند ١.٥ مليون = alert', mirAt.mirsad_db.level === 'alert' && mirAt.level === 'alert', mirAt.mirsad_db);

// ---------- ٤) فشل الاستدعاء: مش صفر ----------
restore = setFetch(async () => {
  const body = JSON.stringify({ errors: [{ message: 'auth error' }] });
  return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
});
v = await sampleReadBudget({ DB: makeDb(), CF_ANALYTICS_TOKEN: 't' }, NOW);
restore();
check('خطأ من كلاودفلير = fetch_failed', v.state === 'fetch_failed', v.state);
check('الفشل ما بيتحولش لصفر', v.account.rows_read === null, v.account);
check('سبب الفشل محفوظ', /auth error/.test(String(v.note || '')), v.note);
restore = setFetch(async () => ({ ok: false, status: 500, text: async () => 'boom', json: async () => ({}) }));
v = await sampleReadBudget({ DB: makeDb(), CF_ANALYTICS_TOKEN: 't' }, NOW);
restore();
check('رد 500 = fetch_failed بالكود', v.state === 'fetch_failed' && /500/.test(String(v.note)), v.note);

// ---------- ٥) اللقطة القديمة = المراقبة مش شغالة ----------
const stale = composeView({ day: '2026-12-24', db: ACCOUNT_ROW, rows_read: 900000, measured_at: '2026-12-24T02:00:00Z', window_start: '2026-12-24T00:00:00Z', window_end: '2026-12-24T02:00:00Z', state: 'ok' }, null, NOW);
check('لقطة عمرها ٤ ساعات = stale', stale.state === 'stale' && stale.age_minutes === 240, [stale.state, stale.age_minutes]);
check('stale بيطلع تنبيه', stale.alerts.some((a) => a.indexOf('المراقبة مش شغالة') >= 0), stale.alerts);

// ---------- ٦) مفيش لقطة خالص: null مش صفر ----------
store.clear();
const none = await readAccountBudget({ DB: makeDb() }, NOW);
check('من غير لقطة: no_sample ورقم null', none.state === 'no_sample' && none.account.rows_read === null, none);

// ---------- ٧) يوم أمس كامل: مدى ٢٤ ساعة مقفول ----------
store.clear();
restore = setFetch(async () => groupsPayload([{ id: MIRSAD_DB_ID, rowsRead: 4195052 }]));
v = await sampleFullDay({ DB: makeDb(), CF_ANALYTICS_TOKEN: 't' }, NOW - DAY, NOW);
restore();
check('اليوم الكامل مداه ٢٤ ساعة', v.hours_covered === 24 && v.partial === false, [v.hours_covered, v.partial]);
check('اليوم الكامل مسجّل على يومه', v.day === '2026-12-23' && v.account.rows_read === 4195052, [v.day, v.account.rows_read]);

// ---------- ٨) الحساب ----------
check('sumGroups بيجمع الحساب وكل قاعدة', JSON.stringify(sumGroups([{ sum: { rowsRead: 5 }, dimensions: { databaseId: 'a' } }, { sum: { rowsRead: 7 }, dimensions: { databaseId: 'b' } }])) === JSON.stringify({ [ACCOUNT_ROW]: 12, a: 5, b: 7 }));

// ---------- ٩) التوصيل في العامل ----------
const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
check('جدول read_budget_daily في التهيئة', /CREATE TABLE IF NOT EXISTS read_budget_daily/.test(src));
// سقف الحساب المجاني ٥ كرونات (code 10072): أي كرون سادس بيفشّل النشر كله.
const cronLine = (toml.match(/crons = \[[^\]]*\]/) || [''])[0];
check('مفيش كرون سادس (حد الحساب ٥)', !/"0 \* \* \* \*"/.test(cronLine) && (cronLine.match(/\*/g) || []).length >= 2, cronLine);
check('العينة بتتاخد من كرون النص ساعة نفسه', /cron === '\*\/30 \* \* \* \*'/.test(src) && /getUTCMinutes\(\) >= 30/.test(src) && /sampleReadBudget\(env, now\.getTime\(\)\)/.test(src));
check('العينة مرة في الساعة بس', /if \(now\.getUTCMinutes\(\) >= 30\) return;/.test(src));
check('يوم أمس الكامل بعد منتصف الليل', /getUTCHours\(\) === 0\) await sampleFullDay/.test(src));
check('/api/ops بيرجّع account_budget', /account_budget: await readAccountBudget\(env\)/.test(src));
check('فيه مسار سجل بالأيام', /'\/api\/ops\/read-budget'/.test(src));

// ---------- ١٠) /api/ops لسه بيرد 200 وبيفضل فيه account_budget ----------
const ctx = { waitUntil: (p) => { if (p && p.catch) p.catch(() => {}); } };
const r = await worker.fetch(new Request('https://example.com/api/ops?limit=5', {
  headers: { authorization: 'Bearer ' + 'a'.repeat(64) },
}), { DB: makeDb() }, ctx);
const j = await r.json().catch(() => ({}));
check('/api/ops بيرد 200', r.status === 200, r.status);
check('/api/ops فيه account_budget بحالة مش صفر', !!(j.account_budget && j.account_budget.account && j.account_budget.account.rows_read === null && j.account_budget.state), j.account_budget);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
