// قياس first(): لازم يفضل صف واحد، ولازم الاستعلام ما يتنفذش كـall().
// العيب اللي كان ممكن يحصل: تحويل first() لـall() بيقرا كل صفوف الاستعلام لو مفيش LIMIT.
import worker from '../src/index.js';
import { __resetBudget, utcDay } from '../src/d1-budget.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const state = { allCalls: [], firstCalls: [], bigRows: 100, meter: {} };

const db = {
  prepare(sql) {
    const fin = {
      async first() {
        state.firstCalls.push(sql);
        if (/FROM sessions s JOIN users u/.test(sql)) {
          return { id: 1, email: 'owner@example.com', name: 'Owner', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
        }
        return null;
      },
      async all() {
        // لو أي حد حوّل first() لـall()، الاستعلام ده بيرجّع ١٠٠ صف.
        state.allCalls.push(sql);
        const rows = Array.from({ length: state.bigRows }, (_, i) => ({ id: i, n: 1 }));
        return { results: rows, meta: { rows_read: state.bigRows } };
      },
      async run() {
        if (/INSERT INTO ops_meter/.test(sql)) {
          const args = fin._args || [];
          const day = args[0];
          if (day) state.meter[day] = (state.meter[day] || 0) + Number(args[1] || 0);
        }
        return { meta: { changes: 1, rows_written: 1, rows_read: 0 } };
      },
    };
    const wrapper = {
      bind(...a) { fin._args = a; return wrapper; },
      first: fin.first, all: fin.all, run: fin.run,
    };
    return wrapper;
  },
  async batch(stmts) { return stmts.map(() => ({ results: [], meta: { rows_read: 0 } })); },
};

const ctx = { waitUntil: (p) => { if (p && p.catch) p.catch(() => {}); } };
const call = (path) => worker.fetch(new Request('https://example.com' + path, {
  headers: { authorization: 'Bearer ' + 'a'.repeat(64) },
}), { DB: db }, ctx);

__resetBudget();
state.allCalls = []; state.firstCalls = []; state.meter = {};
const r = await call('/api/me');
const body = await r.json().catch(() => ({}));

check('/api/me رد بجلسة صحيحة', r.status === 200 && body.user && body.user.id === 1, { status: r.status, body });
check('first() اتنفذت زي ما هي', state.firstCalls.some((q) => /FROM sessions s JOIN users u/.test(q)), state.firstCalls.length);
check('مافيش أي استعلام اتحول لـall()', state.allCalls.length === 0, { allCalls: state.allCalls });
const counted = state.meter[utcDay()] || 0;
check('العدّاد سجّل صف واحد للجلسة مش ١٠٠', counted > 0 && counted < state.bigRows, { counted, bigRows: state.bigRows });

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
