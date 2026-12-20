// الفحص الصحي لازم يقول الحقيقة وقت انقطاع الكتابة.
// السيناريو اللي حصل فعلًا ٢٠ ديسمبر: حد الكتابة اليومي اتضرب، والدورة بتموت على أول
// INSERT في track_runs، فمفيش صفوف جديدة — واللقطة القديمة كانت بتخلي /api/health
// يرجّع ok. الاختبار هنا بيحاكي الحالتين: دورة قديمة (لازم 503) ودورة حديثة (لازم 200).
import worker from '../src/index.js';

const MIN = 60000;

function makeEnv(lastRunAgoMin, opts = {}) {
  const db = {
    prepare(sql) {
      const st = { sql, args: [] };
      const finish = {
        async first() {
          if (sql.indexOf('FROM track_runs ORDER BY id DESC') >= 0) {
            if (opts.readThrows) throw new Error('exceeded D1 daily row read limit');
            if (lastRunAgoMin == null) return null;
            return { id: 42, started_at: new Date(Date.now() - lastRunAgoMin * MIN).toISOString() };
          }
          if (sql.indexOf('SELECT 1 AS ok FROM users') >= 0) return { ok: 1 };
          return null;
        },
        async run() {
          if (opts.writeThrows) throw new Error('exceeded D1 daily row write limit');
          return { meta: { last_row_id: 7, changes: 1 } };
        },
        async all() { return { results: [] }; },
      };
      return { bind(...a) { st.args = a; return finish; }, first: finish.first, run: finish.run, all: finish.all };
    },
  };
  db.batch = async (stmts) => stmts.map(() => ({ meta: { changes: 1 }, results: [] }));
  return { DB: db };
}

async function health(env) {
  const res = await worker.fetch(new Request('https://x/api/health'), env, { waitUntil() {} });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('ok  - ' + name); }
  else { fail++; console.log('FAIL - ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

// ١) آخر دورة من ٥ ساعات: لازم unhealthy بسبب العمر، وده السيناريو الحقيقي
{
  const r = await health(makeEnv(300));
  check('دورة قديمة ٥ ساعات → 503', r.status === 503, r);
  check('السبب stale_cycle', r.body.reason === 'stale_cycle', r.body);
  check('عمر الدورة في الرد', r.body.last_run_age_minutes >= 299, r.body);
}

// ٢) آخر دورة من ٣ دقايق: سليمة
{
  const r = await health(makeEnv(3));
  check('دورة حديثة → 200', r.status === 200 && r.body.ok === true, r);
}

// ٣) قراءة القاعدة فاشلة (حد القراءة): لازم 503 بسبب صريح مش ok
{
  const r = await health(makeEnv(1, { readThrows: true }));
  check('قراءة فاشلة → 503', r.status === 503, r);
  check('السبب db_read_failed', r.body.reason === 'db_read_failed', r.body);
}

// ٤) مفيش أي صفوف دورات خالص: مفيش عمر نقيسه، والقاعدة شغالة → ok (ما نكدبش في الاتجاه التاني)
{
  const r = await health(makeEnv(null));
  check('مفيش دورات → 200 من غير عمر', r.status === 200 && r.body.last_run_age_minutes === undefined, r);
}

// ٥) الدورة نفسها: لو INSERT track_runs فشل، لازم يبقى فيه أثر — لقطة db_ok:false
{
  const snaps = [];
  globalThis.caches = { default: { async match() { return undefined; }, async put(req, res) { try { snaps.push(JSON.parse(await res.text())); } catch (_) {} } } };
  const env = makeEnv(60, { writeThrows: true });
  const pending = [];
  await worker.scheduled({ cron: '*/30 * * * *' }, env, { waitUntil(p) { pending.push(p); } });
  await Promise.all(pending);
  check('دورة بكتابة فاشلة بتسجل db_ok:false', snaps.some((x) => x && x.db_ok === false), snaps);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
