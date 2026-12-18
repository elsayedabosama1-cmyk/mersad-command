// ميزانية قراءات D1: عدّاد يومي (UTC) + مستوى تحذير، من غير ما نضيف قراءات على القاعدة.
//
// ليه الملف ده موجود: الخطة المجانية لـD1 بتسمح بـ٥ مليون صف قراءة في اليوم (UTC)،
// ولما السقف بيتعدّى كل الـAPI بيرجع 503 لحد منتصف الليل. العدّاد هنا بيخلينا نشوف
// الاستهلاك قبل ما نوصل للسقف، ونوقف القراءات الثقيلة بنفسنا بدل ما المنصة تقع.
//
// قرارات التصميم المهمة:
//   - D1 هو المصدر الوحيد للعدّاد، والزيادة بتحصل بجملة SQL واحدة ذرّية
//     (`rows_read = rows_read + ?`). مفيش أي read-modify-write على KV، لأن KV مش ذرّي:
//     نسختين من العامل كانوا هيكتبوا فوق بعض والعدّاد يقل.
//   - الزيادات اللي بتتجمّع في الذاكرة خلال نافذة الكبح (٦٠ ثانية) بتتحفظ كلها عند الكتابة،
//     مش آخر زيادة بس. اللي ما اتحفظش بيفضل في `pending` لحد الكتابة الجاية.
//   - لو قراءة العدّاد نفسها فشلت، الحالة بتبقى `unknown` مش صفر: الصفر معناها «مفيش استهلاك»،
//     وده أخطر رد ممكن نرجّعه وقت عطل. `unknown` بتتعامل معاملة التحذير الشديد (تمنع القراءة التقيلة).
//   - فحص الصحة ما بيقراش من D1 خالص. اللقطة بتتكتب في آخر دورة كرون في كاش الحافة + KV (لو مربوطة)
//     + صف واحد في D1 للاستخدام في /api/ops. لو مفيش لقطة، الصحة بتقول `unverified` مش `ok`.

export const D1_DAILY_ROW_LIMIT = 5000000; // حد الخطة المجانية: ٥ مليون صف قراءة في اليوم
export const WARN_RATIO = 0.7; // ٧٠٪ = تحذير
export const CRITICAL_RATIO = 0.9; // ٩٠٪ = وقف القراءات الثقيلة
export const SNAPSHOT_STALE_SECONDS = 2 * 60 * 60; // لقطة أقدم من ساعتين = قديمة
// نافذة الكبح: أقل زمن بين كتابتين، وأقصى صفوف تتجمّع قبل ما نكتب فورًا.
// الاتنين موجودين عشان لو الـisolate اتقفل في نص النافذة، أقصى اللي يضيع يبقى محدود ومعروف.
export const FLUSH_GAP_MS = 15000;
export const PENDING_FLUSH_ROWS = 25000;

export const utcDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);

export function budgetLevel(rows, limit = D1_DAILY_ROW_LIMIT) {
  const n = Number(rows) || 0;
  const lim = Number(limit) || D1_DAILY_ROW_LIMIT;
  if (n >= lim * CRITICAL_RATIO) return 'critical';
  if (n >= lim * WARN_RATIO) return 'warn';
  return 'ok';
}

function shape(day, rows, source, known = true) {
  const limit = D1_DAILY_ROW_LIMIT;
  const n = Math.max(0, Number(rows) || 0);
  return {
    day,
    rows_read: known ? n : null,
    limit,
    remaining: known ? Math.max(0, limit - n) : null,
    ratio: known ? Math.round((n / limit) * 1000) / 1000 : null,
    level: known ? budgetLevel(n, limit) : 'unknown',
    warn_at: Math.round(limit * WARN_RATIO),
    critical_at: Math.round(limit * CRITICAL_RATIO),
    source,
  };
}

const mem = {
  day: '', rows: 0, at: 0, lastFlush: 0,
  // المعلّقات: خريطة «يوم UTC ← صفوف لسه ما اتحفظتش». كل زيادة بتتسجل تحت يومها هي،
  // والتفريغ بيكتب كل يوم بجملته. كده مستحيل صفوف يومين يتخلطوا في صف واحد،
  // حتى لو كتابة يوم فشلت ورجعت تستنى.
  pending: {},
  health: null, healthAt: 0, tableReady: false,
};
export function __resetBudget() {
  mem.day = ''; mem.rows = 0; mem.at = 0; mem.lastFlush = 0;
  mem.pending = {};
  mem.health = null; mem.healthAt = 0; mem.tableReady = false;
}
// المعلّقات اللي بتخص يوم معيّن. أي يوم تاني مالوش دخل.
export const pendingFor = (day) => Math.max(0, Math.round(Number((mem.pending || {})[day]) || 0));
export const pendingDays = () => Object.keys(mem.pending || {}).filter((d) => pendingFor(d) > 0).sort();

const hasKv = (env) =>
  !!(env && env.CACHE_KV && typeof env.CACHE_KV.get === 'function' && typeof env.CACHE_KV.put === 'function');
const hasDb = (env) => !!(env && env.DB && typeof env.DB.prepare === 'function');

async function ensureMeterTable(env) {
  if (mem.tableReady || !hasDb(env)) return mem.tableReady;
  try {
    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS ops_meter (day TEXT PRIMARY KEY, rows_read INTEGER NOT NULL DEFAULT 0, updated_at TEXT)'
    ).run();
    mem.tableReady = true;
  } catch (_) { /* القاعدة مش متاحة: بنسيبها false ونحاول تاني */ }
  return mem.tableReady;
}

// القراءة: صف واحد من ops_meter (أو ذاكرة العامل لو لسه مفيش كتابة في النافذة).
// أي فشل بيرجع known=false — مش صفر.
export async function readBudget(env, nowMs = Date.now()) {
  const day = utcDay(nowMs);
  if (mem.day === day && mem.at && nowMs - mem.at < 60000) {
    return shape(day, mem.rows, mem.source || 'memory', mem.known !== false);
  }
  if (!hasDb(env)) {
    mem.day = day; mem.at = nowMs; mem.source = 'memory';
    return shape(day, mem.rows, 'memory', mem.known !== false);
  }
  try {
    await ensureMeterTable(env);
    const r = await env.DB.prepare('SELECT rows_read FROM ops_meter WHERE day = ?').bind(day).first();
    const rows = Number(r && r.rows_read) || 0;
    // الزيادات المعلّقة بتتضاف للقراءة بس لو بتخص نفس اليوم، عشان رقم امبارح ما يتحسبش النهاردة.
    const pendingToday = pendingFor(day);
    const withPending = rows + pendingToday;
    mem.day = day; mem.rows = withPending; mem.at = nowMs; mem.source = 'd1'; mem.known = true;
    return shape(day, withPending, 'd1', true);
  } catch (_) {
    mem.day = day; mem.at = nowMs; mem.source = 'd1_unavailable'; mem.known = false;
    return shape(day, 0, 'd1_unavailable', false);
  }
}

// التسجيل: بنجمع الزيادات في معلّقات اليوم نفسه، والكتابة بتحصل كل ١٥ ثانية على الأكثر (أو فورًا مع force).
// كل يوم بيتكتب لوحده، فمفيش أي احتمال إن صفوف يومين يتجمعوا في صف واحد.
export async function addReadRows(env, n, opts = {}) {
  const add = Math.max(0, Math.round(Number(n) || 0));
  if (!add) return null;
  const nowMs = opts.nowMs || Date.now();
  const day = utcDay(nowMs);
  if (mem.day !== day) { mem.day = day; mem.rows = 0; mem.lastFlush = 0; }
  // الزيادة بتتسجل تحت يومها هي، مش تحت «آخر يوم شفناه».
  mem.pending[day] = pendingFor(day) + add;
  mem.rows += add;
  mem.at = nowMs;
  const gap = opts.force ? 0 : FLUSH_GAP_MS;
  const bigEnough = pendingFor(day) >= PENDING_FLUSH_ROWS;
  if (!bigEnough && mem.lastFlush && nowMs - mem.lastFlush < gap) return null; // لسه في النافذة: الزيادة محفوظة في معلّقات اليوم
  if (!hasDb(env)) { mem.source = 'memory'; return 'memory'; }
  const ok = await flushPending(env, nowMs);
  return ok ? 'd1' : null;
}

// بيكتب معلّقات كل يوم لوحده. بيرجع true بس لو كل الأيام اتحفظت.
// لو كتابة يوم فشلت، نصيبه بيرجع لنفس اليوم (مش ليوم تاني) وبيفضل مستني دوره،
// والأيام التانية بتكمل عادي.
async function flushPending(env, nowMs) {
  const days = pendingDays();
  if (!days.length) return true;
  if (!hasDb(env)) { mem.source = 'memory'; return true; }
  mem.lastFlush = nowMs;
  let allOk = true;
  for (const d of days) {
    const toWrite = pendingFor(d);
    if (!toWrite) continue;
    mem.pending[d] = 0; // بنحجز الشريحة قبل أي await
    try {
      await ensureMeterTable(env);
      await env.DB.prepare(
        'INSERT INTO ops_meter (day, rows_read, updated_at) VALUES (?,?,?) ' +
        'ON CONFLICT(day) DO UPDATE SET rows_read = ops_meter.rows_read + excluded.rows_read, updated_at = excluded.updated_at'
      ).bind(d, toWrite, new Date(nowMs).toISOString()).run();
      mem.source = 'd1';
      mem.known = true;
    } catch (_) {
      // فشلت الكتابة: الزيادة بترجع لنفس اليوم، ما بتتنقلش ليوم تاني وما بتضيعش.
      mem.pending[d] = pendingFor(d) + toWrite;
      mem.source = 'd1_unavailable';
      allOk = false;
    }
  }
  return allOk;
}

// اسم قديم بنفس السلوك، عشان أي كود قديم بينادي writePending يفضل شغال.
async function writePending(env, _day, nowMs) {
  return flushPending(env, nowMs);
}

// ---------- لقطة صحة رخيصة ----------
// /api/health ما بيلمسش D1 خالص. اللقطة بتتكتب في آخر دورة كرون في كاش الحافة وKV (لو مربوطة)،
// وصف واحد في D1 للاستخدام في /api/ops. لو مفيش لقطة، الصحة بترجع unverified مش ok.
const HEALTH_KEY = 'health:snapshot';
const HEALTH_URL = 'https://d1budget.internal/health';
const edgeCache = () =>
  (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;

export async function writeHealthSnapshot(env, snap) {
  const body = JSON.stringify(snap || {});
  mem.health = body;
  mem.healthAt = Date.now();
  const c = edgeCache();
  if (c) {
    try {
      await c.put(new Request(HEALTH_URL), new Response(body, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=86400' },
      }));
    } catch (_) { /* كاش الحافة اختياري */ }
  }
  if (hasKv(env)) {
    try { await env.CACHE_KV.put(HEALTH_KEY, body, { expirationTtl: 604800 }); } catch (_) { /* اختياري */ }
  }
  // نسخة دائمة في D1 (صف واحد): بتخلي الحالة تعيش بعد انتهاء صلاحية الكاش، وبتتقرأ من /api/ops.
  if (hasDb(env)) {
    try {
      await env.DB.prepare(
        'CREATE TABLE IF NOT EXISTS health_snapshot (one INTEGER PRIMARY KEY, body TEXT, at TEXT)'
      ).run();
      await env.DB.prepare(
        'INSERT INTO health_snapshot (one, body, at) VALUES (1,?,?) ' +
        'ON CONFLICT(one) DO UPDATE SET body = excluded.body, at = excluded.at'
      ).bind(body, new Date().toISOString()).run();
    } catch (_) { /* اختياري */ }
  }
  return true;
}

export async function readHealthSnapshot(env) {
  if (mem.health) { try { return JSON.parse(mem.health); } catch (_) { /* بنكمل */ } }
  const c = edgeCache();
  if (c) {
    try {
      const hit = await c.match(new Request(HEALTH_URL));
      if (hit) {
        const txt = await hit.text();
        mem.health = txt;
        return JSON.parse(txt);
      }
    } catch (_) { /* بنكمل */ }
  }
  if (hasKv(env)) {
    try {
      const txt = await env.CACHE_KV.get(HEALTH_KEY);
      if (txt) { mem.health = txt; return JSON.parse(txt); }
    } catch (_) { /* بنكمل */ }
  }
  return null;
}

// حالة الصحة المشتقة من اللقطة: مفيش لقطة = unverified (مش ok)، ولقطة قديمة = stale.
export function healthState(snap, nowMs = Date.now()) {
  if (!snap || !snap.at) return { ok: false, status: 'unverified', age_seconds: null, db_ok: null };
  const at = Date.parse(snap.at);
  const age = Number.isFinite(at) ? Math.max(0, Math.round((nowMs - at) / 1000)) : null;
  const dbOk = typeof snap.db_ok === 'boolean' ? snap.db_ok : null;
  if (dbOk === false) return { ok: false, status: 'degraded', age_seconds: age, db_ok: false };
  if (age == null || age > SNAPSHOT_STALE_SECONDS) return { ok: false, status: 'stale', age_seconds: age, db_ok: dbOk };
  return { ok: true, status: 'ok', age_seconds: age, db_ok: dbOk };
}
