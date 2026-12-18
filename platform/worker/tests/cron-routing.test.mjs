// كل موعد كرون بيتنفذ لوحده، وكل موعد بيعمل وظيفته هو بس.
// الهدف: إثبات إن إضافة جدول تالت ما بتشغّلش وظائف تقيلة أكتر، وإن أي موعد قديم/غير معروف
// بيتجاهل بدل ما يشغّل الدورة الكاملة.
import worker from '../src/index.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

function makeEnv() {
  const log = { statements: [], fetches: [], writes: [] };
  const db = {
    prepare(sql) {
      log.statements.push(sql);
      const fin = {
        async first() { return null; },
        async all() { return { results: [], meta: { rows_read: 1 } }; },
        async run() { log.writes.push(sql); return { meta: { changes: 1, rows_written: 1, rows_read: 0 } }; },
      };
      return { bind() { return fin; }, first: fin.first, run: fin.run, all: fin.all };
    },
    async batch(stmts) { log.statements.push('BATCH:' + stmts.length); return stmts.map(() => ({ results: [], meta: { changes: 0 } })); },
    exec(q) { log.statements.push('EXEC:' + q); },
  };
  return { env: { DB: db, AI: { run: async () => ({ response: '{}' }) }, MEMORY_DISPATCH_TOKEN: 'tok' }, log };
}

async function fire(cron) {
  const { env, log } = makeEnv();
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { log.fetches.push(String(url)); return { ok: true, status: 204, json: async () => ({}), text: async () => '' }; };
  try {
    await worker.scheduled({ cron, scheduledTime: Date.now() }, env, ctx);
    await Promise.allSettled(pending);
  } finally { globalThis.fetch = originalFetch; }
  return log;
}

const hasTrackRunInsert = (log) => log.writes.some((q) => /INSERT INTO track_runs/.test(q));
const hasJobRequestQuery = (log) => log.statements.some((q) => /job_requests/.test(q));
const dispatchedMemory = (log) => log.fetches.some((u) => u.indexOf('Mersad-new-memory') >= 0);

// ١) كرون الساعة: الدورة الكاملة بس
let log = await fire('0 * * * *');
check('0 * * * *: بيبدأ دورة (INSERT track_runs)', hasTrackRunInsert(log), { writes: log.writes.slice(0, 3) });
check('0 * * * *: مش بيفرّغ طلبات يدوية', !hasJobRequestQuery(log));
check('0 * * * *: مش بيبعت تحديث ذاكرة الأخبار', !dispatchedMemory(log), { fetches: log.fetches });

// ٢) كرون :15 و:45: تحديث ذاكرة الأخبار بس
log = await fire('15,45 * * * *');
check('15,45: بيبعت تحديث ذاكرة الأخبار مرة واحدة', dispatchedMemory(log) && log.fetches.length === 1, { fetches: log.fetches });
check('15,45: مش بيشغّل دورة', !hasTrackRunInsert(log), { writes: log.writes.slice(0, 3) });
check('15,45: مش بيفرّغ طلبات', !hasJobRequestQuery(log));

// ٣) كرون كل ١٠ دقايق: تفريغ الطلبات بس
log = await fire('*/10 * * * *');
check('*/10: بيسأل على طلبات التشغيل', hasJobRequestQuery(log), { statements: log.statements.slice(0, 3) });
check('*/10: مش بيشغّل دورة', !hasTrackRunInsert(log));
check('*/10: مش بيبعت تحديث ذاكرة', !dispatchedMemory(log));

// ٤) جدول قديم لسه موجود على Cloudflare: يتجاهل تمامًا
log = await fire('*/30 * * * *');
check('*/30 (قديم): مفيش أي دورة', !hasTrackRunInsert(log), { writes: log.writes.slice(0, 3) });
check('*/30 (قديم): مفيش تفريغ طلبات', !hasJobRequestQuery(log));
check('*/30 (قديم): مفيش تحديث ذاكرة', !dispatchedMemory(log));
check('*/30 (قديم): مفيش أي كتابة خالص', log.writes.length === 0, { writes: log.writes.length });

// ٥) cron فاضي أو غريب
log = await fire('');
check('cron فاضي: مفيش أي كتابة', log.writes.length === 0, { writes: log.writes.length });
log = await fire('7 3 * * *');
check('cron عشوائي: مفيش أي كتابة', log.writes.length === 0, { writes: log.writes.length });

// ٦) كرون الخمس دقايق القديم لسه مقبول كتفريغ (ما بيشغّلش دورة)
log = await fire('*/5 * * * *');
check('*/5 (قديم): تفريغ بس من غير دورة', hasJobRequestQuery(log) && !hasTrackRunInsert(log));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
