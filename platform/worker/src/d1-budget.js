// ميزانية قراءات D1: عدّاد يومي (UTC) + مستوى تحذير، من غير ما نضيف قراءات على القاعدة.
//
// ليه الملف ده موجود: الخطة المجانية لـD1 بتسمح بـ٥ مليون صف قراءة في اليوم (UTC)،
// ولما السقف بيتعدّى كل الـAPI بيرجع 503 لحد منتصف الليل. العدّاد هنا بيخلينا نشوف
// الاستهلاك قبل ما نوصل للسقف، ونوقف القراءات الثقيلة بنفسنا بدل ما المنصة تقع.
//
// التخزين بالترتيب: Workers KV لو مربوطة (CACHE_KV)، وإلا صف واحد في جدول ops_meter،
// وإلا ذاكرة العامل (للاختبارات فقط). القراءة متخزّنة في الذاكرة ٦٠ ثانية عشان الفحص
// ما يبقاش هو نفسه حمل على القاعدة.

export const D1_DAILY_ROW_LIMIT = 5000000; // حد الخطة المجانية: ٥ مليون صف قراءة في اليوم
export const WARN_RATIO = 0.7; // ٧٠٪ = تحذير
export const CRITICAL_RATIO = 0.9; // ٩٠٪ = وقف القراءات الثقيلة

export const utcDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);

export function budgetLevel(rows, limit = D1_DAILY_ROW_LIMIT) {
  const n = Number(rows) || 0;
  const lim = Number(limit) || D1_DAILY_ROW_LIMIT;
  if (n >= lim * CRITICAL_RATIO) return 'critical';
  if (n >= lim * WARN_RATIO) return 'warn';
  return 'ok';
}

function shape(day, rows, source) {
  const limit = D1_DAILY_ROW_LIMIT;
  const n = Math.max(0, Number(rows) || 0);
  return {
    day,
    rows_read: n,
    limit,
    remaining: Math.max(0, limit - n),
    ratio: Math.round((n / limit) * 1000) / 1000,
    level: budgetLevel(n, limit),
    warn_at: Math.round(limit * WARN_RATIO),
    critical_at: Math.round(limit * CRITICAL_RATIO),
    source,
  };
}

const mem = { day: '', rows: 0, at: 0, lastFlush: 0, health: null, healthAt: 0 };
export function __resetBudget() {
  mem.day = ''; mem.rows = 0; mem.at = 0; mem.lastFlush = 0; mem.health = null; mem.healthAt = 0;
}

const hasKv = (env) =>
  !!(env && env.CACHE_KV && typeof env.CACHE_KV.get === 'function' && typeof env.CACHE_KV.put === 'function');
const hasDb = (env) => !!(env && env.DB && typeof env.DB.prepare === 'function');
const kvKey = (day) => 'd1reads:' + day;

// القراءة: KV → صف واحد في D1 → ذاكرة. متخزّنة ٦٠ ثانية في الذاكرة.
export async function readBudget(env, nowMs = Date.now()) {
  const day = utcDay(nowMs);
  if (mem.day === day && mem.at && nowMs - mem.at < 60000) return shape(day, mem.rows, mem.source || 'memory');
  let rows = 0;
  let source = 'memory';
  if (hasKv(env)) {
    try {
      const v = await env.CACHE_KV.get(kvKey(day));
      rows = Number(v) || 0;
      source = 'kv';
    } catch (_) { /* KV مش متاح — بنكمل باللي بعده */ }
  } else if (hasDb(env)) {
    try {
      const r = await env.DB.prepare('SELECT rows_read FROM ops_meter WHERE day = ?').bind(day).first();
      rows = Number(r && r.rows_read) || 0;
      source = 'd1';
    } catch (_) { /* الجدول لسه ما اتعملش أو القاعدة مش متاحة */ }
  }
  mem.day = day;
  mem.rows = rows;
  mem.at = nowMs;
  mem.source = source;
  return shape(day, rows, source);
}

// التسجيل: بنجمع في الذاكرة، وبنكتب على المخزن مرة كل ٦٠ ثانية على الأكثر
// (أو فورًا مع force في نهاية دورة الكرون) عشان الكتابة نفسها ما تبقاش حمل.
export async function addReadRows(env, n, opts = {}) {
  const add = Math.max(0, Math.round(Number(n) || 0));
  if (!add) return null;
  const nowMs = opts.nowMs || Date.now();
  const day = utcDay(nowMs);
  if (mem.day !== day) { mem.day = day; mem.rows = 0; }
  mem.rows += add;
  mem.at = nowMs;
  const minGap = opts.force ? 0 : 60000;
  if (mem.lastFlush && nowMs - mem.lastFlush < minGap) return null;
  mem.lastFlush = nowMs;
  if (hasKv(env)) {
    try {
      const cur = Number(await env.CACHE_KV.get(kvKey(day))) || 0;
      const base = Math.max(cur, mem.rows - add);
      await env.CACHE_KV.put(kvKey(day), String(base + add), { expirationTtl: 172800 });
      mem.rows = base + add;
      mem.source = 'kv';
      return 'kv';
    } catch (_) { /* بنكمل على D1 */ }
  }
  if (hasDb(env)) {
    try {
      await env.DB.prepare(
        'INSERT INTO ops_meter (day, rows_read, updated_at) VALUES (?,?,?) ' +
        'ON CONFLICT(day) DO UPDATE SET rows_read = ops_meter.rows_read + excluded.rows_read, updated_at = excluded.updated_at'
      ).bind(day, add, new Date(nowMs).toISOString()).run();
      mem.source = 'd1';
      return 'd1';
    } catch (_) { /* القاعدة مش متاحة: العدد يفضل في الذاكرة */ }
  }
  mem.source = 'memory';
  return 'memory';
}

// ---------- لقطة صحة رخيصة ----------
// /api/health ما بيلمسش D1 خالص. اللقطة بتتكتب في آخر دورة كرون، وبتتقرأ من KV أو من
// كاش الحافة؛ لو مفيش لقطة بيرد بقيمة ثابتة (ok) من غير أي استعلام.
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
