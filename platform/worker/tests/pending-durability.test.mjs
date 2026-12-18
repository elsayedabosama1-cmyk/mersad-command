// ثبات العدّاد: مفيش صفوف تضيع عند تغيير اليوم (UTC)، وكل يوم بيتكتب لوحده،
// وفشل كتابة يوم ما بيخلطش صفوفه مع يوم تاني.
import { addReadRows, readBudget, __resetBudget, utcDay, pendingFor, pendingDays, FLUSH_GAP_MS, PENDING_FLUSH_ROWS } from '../src/d1-budget.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const db = {
  meter: {}, writes: [], failDays: new Set(),
  prepare(sql) {
    const args = [];
    const self = {
      bind(...a) { args.length = 0; args.push(...a); return self; },
      async first() { const n = db.meter[args[0]]; return n == null ? null : { rows_read: n }; },
      async all() { const n = db.meter[args[0]]; return { results: n == null ? [] : [{ rows_read: n }], meta: { rows_read: 1 } }; },
      async run() {
        if (/INSERT INTO ops_meter/.test(sql)) {
          const day = args[0], add = Number(args[1]);
          db.writes.push({ day, add });
          if (db.failDays.has(day)) throw new Error('write failed for ' + day);
          db.meter[day] = (db.meter[day] || 0) + add;
        }
        return { meta: { changes: 1, rows_written: 1, rows_read: 0 } };
      },
    };
    return self;
  },
  async batch(stmts) { return stmts.map(() => ({ results: [], meta: {} })); },
};

const env = { DB: db };
const D1 = '2026-12-18T23:59:00.000Z';
const D2 = '2026-12-19T00:01:00.000Z';
const day1 = utcDay(D1), day2 = utcDay(D2);
const reset = () => { __resetBudget(); db.meter = {}; db.writes = []; db.failDays = new Set(); };

// ---------- ١) تبديل اليوم: كل يوم بيتكتب بتاريخه، والقراءة الجديدة بتتسجل في اليوم الجديد ----------
reset();
await addReadRows(env, 400, { force: true, nowMs: Date.parse(D1) });
await addReadRows(env, 100, { nowMs: Date.parse(D1) + 1000 }); // جوه نافذة الكبح → معلّق
check('قبل منتصف الليل: ٤٠٠ في القاعدة و١٠٠ معلّقين', db.meter[day1] === 400 && pendingFor(day1) === 100, { meter: db.meter, pending: pendingFor(day1) });

db.writes = [];
await addReadRows(env, 50, { nowMs: Date.parse(D2) }); // يوم جديد
const w1 = db.writes.filter((w) => w.day === day1).reduce((a, w) => a + w.add, 0);
const w2 = db.writes.filter((w) => w.day === day2).reduce((a, w) => a + w.add, 0);
check('معلّقات اليوم السابق اترحّلت بتاريخ اليوم السابق', w1 === 100, { writes: db.writes });
check('٥٠ صف الجديدة اتكتبت بتاريخ اليوم الجديد', w2 === 50, { writes: db.writes });
check('قاعدة اليوم السابق بقت ٥٠٠', db.meter[day1] === 500, db.meter);
check('قاعدة اليوم الجديد ٥٠ (مش مختلطة)', db.meter[day2] === 50, db.meter);
check('مفيش أي كتابة خلطت اليومين', db.writes.every((w) => w.day === day1 || w.day === day2), db.writes);

const b2 = await readBudget(env, Date.parse(D2));
check('قراءة اليوم الجديد = ٥٠ بالظبط (مش تقريب ولا صفر)', b2.rows_read === 50, b2);
check('مفيش معلّقات متبقية على اليوم الجديد', pendingFor(day2) === 0, pendingFor(day2));

// ---------- ٢) فشل كتابة اليوم السابق: ما بيكملش على حساب اليوم الجديد ----------
reset();
await addReadRows(env, 400, { force: true, nowMs: Date.parse(D1) });
db.failDays = new Set([day1]);
db.writes = [];
await addReadRows(env, 300, { nowMs: Date.parse(D1) + 30000 }); // بعد النافذة → محاولة كتابة تفشل
check('الكتابة الفاشلة سابت ٣٠٠ معلّقين على اليوم السابق', pendingFor(day1) === 300, { pending: pendingFor(day1) });
check('وقاعدة اليوم السابق ما اتغيرتش', db.meter[day1] === 400, db.meter);

db.writes = [];
await addReadRows(env, 70, { nowMs: Date.parse(D2) }); // يوم جديد والقاعدة لسه بترفض اليوم السابق
const wDay2 = db.writes.filter((w) => w.day === day2).reduce((a, w) => a + w.add, 0);
const wroteDay1Total = db.writes.filter((w) => w.day === day1).reduce((a, w) => a + w.add, 0);
check('اليوم الجديد اتكتب لوحده (٧٠)', db.meter[day2] === 70, db.meter);
check('مفيش كتابة جمعت ٣٠٠+٧٠ تحت أي يوم', !db.writes.some((w) => w.add === 370), db.writes);
check('محاولة اليوم السابق لسه بتتكرر بصفوفه هو (٣٠٠)', wroteDay1Total === 300, { writes: db.writes });
check('معلّقات اليوم السابق ما اتنقلتش لليوم الجديد', pendingFor(day1) === 300 && pendingFor(day2) === 0, { p1: pendingFor(day1), p2: pendingFor(day2) });

// القاعدة رجعت: التفريغ الجاي بيكتب نصيب اليوم السابق بتاريخه
db.failDays = new Set();
await addReadRows(env, 1, { force: true, nowMs: Date.parse(D2) + 1000 });
check('بعد رجوع القاعدة: اليوم السابق بقى ٧٠٠', db.meter[day1] === 700, db.meter);
check('واليوم الجديد فضل ٧١', db.meter[day2] === 71, db.meter);
check('مفيش معلّقات متبقية', pendingDays().length === 0, pendingDays());

// ---------- ٣) حد الصفوف بيفرّغ فورًا حتى جوه نافذة الكبح ----------
reset();
const t3 = Date.parse('2026-12-20T10:00:00.000Z');
await addReadRows(env, 100, { force: true, nowMs: t3 });
await addReadRows(env, PENDING_FLUSH_ROWS + 5, { nowMs: t3 + 1000 });
check('الحد الأقصى للصفوف بيفرّغ فورًا', db.meter[utcDay(t3)] === 100 + PENDING_FLUSH_ROWS + 5, db.meter[utcDay(t3)]);

// ---------- ٤) المعلّقات بتعيش عبر القراءة (ما بتتصفّرش بالقراءة) ----------
reset();
const t4 = Date.parse('2026-12-21T10:00:00.000Z');
await addReadRows(env, 200, { force: true, nowMs: t4 });
await addReadRows(env, 300, { nowMs: t4 + 500 });
const mid = await readBudget(env, t4 + 600);
check('القراءة بتشوف المعلّق', mid.rows_read === 500, mid);
await addReadRows(env, 1, { force: true, nowMs: t4 + 700 });
check('التفريغ التالي كتب المجموع (٥٠١)', db.meter[utcDay(t4)] === 501, db.meter[utcDay(t4)]);

// ---------- ٥) حدود معلنة ----------
check('نافذة الكبح ١٥ ثانية', FLUSH_GAP_MS === 15000, FLUSH_GAP_MS);
check('حد المعلّقات ٢٥٠٠٠ صف', PENDING_FLUSH_ROWS === 25000, PENDING_FLUSH_ROWS);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
