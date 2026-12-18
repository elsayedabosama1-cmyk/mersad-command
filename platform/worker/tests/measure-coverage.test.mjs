// تغطية القياس: كل طريقة على env.DB بتتحسب — prepare/bind/run/all/first/batch/exec/withSession.
// وكمان إثبات إن الطلب الواحد بيمر على العدّاد (مش الاستعلامات اللي بتمر على safeAll بس).
import worker, { meteredDb } from '../src/index.js';
import { __resetBudget, utcDay } from '../src/d1-budget.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

// ---------- ١) كل طريقة لوحدها ----------
const raw = {
  prepare(sql) {
    const fin = {
      async first() { return { a: 1 }; },
      async all() { return { results: [{ a: 1 }], meta: { rows_read: 5 } }; },
      async run() { return { meta: { changes: 1, rows_written: 1, rows_read: 2 } }; },
    };
    return { bind() { return fin; }, first: fin.first, all: fin.all, run: fin.run };
  },
  async batch(stmts) { return stmts.map(() => ({ results: [], meta: { rows_read: 3, rows_written: 1 } })); },
  async exec(q) { return { count: 1, meta: { rows_read: 4 } }; },
  withSession(tag) { return { tag, prepare: raw.prepare, batch: raw.batch, exec: raw.exec }; },
};
raw.withSession = raw.withSession.bind(raw);

let m = meteredDb(raw);
await m.prepare('SELECT 1').bind().all();
check('all() بتتحسب (٥ صفوف)', m._acc.rows === 5, m._acc);
await m.prepare('SELECT 1').bind().first();
check('first() بتتحسب صف واحد', m._acc.rows === 6, m._acc);
await m.prepare('INSERT ...').bind().run();
check('run() بتتحسب (٢ صفوف)', m._acc.rows === 8, m._acc);
await m.batch([raw.prepare('a'), raw.prepare('b')]);
check('batch() بتتحسب (٦ صفوف لاستعلامين)', m._acc.rows === 14, m._acc);
await m.exec('CREATE TABLE x');
check('exec() بتتحسب (٤ صفوف)', m._acc.rows === 18, m._acc);
// withSession لازم تدخل في عدّاد الطلب نفسه، مش عدّاد منفصل: قراءتها من الجلسة
// بتتخصم من نفس الميزانية، ولو كان ليها عدّاد لوحدها كانت ضاعت من الحساب.
const before = m._acc.rows;
const sess = m.withSession('tag');
check('withSession() بتشاور على نفس عدّاد الطلب', sess._acc === m._acc, { same: sess._acc === m._acc });
await sess.prepare('SELECT 1').bind().all();
check('قراءة الجلسة اتضافت على عدّاد الطلب (٥ صفوف)', m._acc.rows === before + 5, { before, after: m._acc.rows });
check('مفيش عدّاد منفصل للجلسة', sess._acc.rows === m._acc.rows, { sess: sess._acc.rows, req: m._acc.rows });
check('عدد الاستعلامات اتعدّ', m._acc.queries >= 6, m._acc.queries);

// first() تقدير: بيتحسب صف واحد وبيتسجل إنه تقدير مش قياس.
check('first() سجّلت إنها تقدير', m._acc.first_estimated === 1, m._acc);

// ---------- ٢) الطلب الحقيقي بيمر على العدّاد ----------
const state = { meter: {}, statements: [] };
const db = {
  prepare(sql) {
    state.statements.push(sql);
    const fin = {
      async first() {
        if (/FROM sessions s JOIN users u/.test(sql)) return { id: 1, email: 'owner@example.com', name: 'Owner', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
        return null;
      },
      async all() { return { results: [], meta: { rows_read: 9 } }; },
      async run() {
        if (/INSERT INTO ops_meter/.test(sql)) {
          const day = fin._a && fin._a[0];
          if (day) state.meter[day] = (state.meter[day] || 0) + Number(fin._a[1] || 0);
        }
        return { meta: { changes: 1, rows_written: 1, rows_read: 0 } };
      },
    };
    const w = { bind(...a) { fin._a = a; return w; }, first: fin.first, all: fin.all, run: fin.run };
    return w;
  },
  async batch(stmts) { return stmts.map(() => ({ results: [], meta: { rows_read: 6 } })); },
  async exec() { return { meta: { rows_read: 2 } }; },
};

__resetBudget();
const ctx = { waitUntil: (p) => { if (p && p.catch) p.catch(() => {}); } };
const r = await worker.fetch(new Request('https://example.com/api/ops?limit=5', {
  headers: { authorization: 'Bearer ' + 'a'.repeat(64) },
}), { DB: db }, ctx);
const body = await r.json().catch(() => ({}));
check('/api/ops رد 200', r.status === 200, r.status);
check('/api/ops بيرجّع read_budget', !!body.read_budget, body.read_budget);
const counted = state.meter[utcDay()] || 0;
check('قراءات الطلب اتسجلت في العدّاد', counted > 0, { counted });
check('الرقم بيعكس قراءات الاستعلامات (٩ لكل all + ٦ للـbatch)', counted >= 6, { counted, statements: state.statements.length });

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
