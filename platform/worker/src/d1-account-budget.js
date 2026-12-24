// ميزانية قراءات D1 — من عدّاد كلاودفلير نفسه، مش من عدّاد العامل.
//
// ليه الملف ده: عدّاد العامل (d1-budget.js) بيقيس اللي العامل شافه، مش اللي الحساب
// اتحاسب عليه. يوم ٢١ ديسمبر عدّاد العامل سجّل ٩١٦,٨٥٨ (وكان كمان ٩ ساعات وربع مش يوم
// كامل) وعدّاد الحساب قال ١,٩٩٢,٧٨٦ لنفس اليوم؛ ويوم ٢٣ ديسمبر الحساب وصل ٤,١٩٥,٠٥٢
// ومحدش شاف التضاعف. المصدر هنا Cloudflare GraphQL لكل قاعدة.
//
// قاعدتان صارمتان:
//  ١) مفيش صفر بدل المجهول. التوكن الغايب أو الاستدعاء الفاشل بيتكتبوا حالة صريحة
//     (token_missing / fetch_failed) والرقم بيفضل null — الغياب يبان، مش يتقري كصفر.
//  ٢) كل رقم بيطلع معاه وقت القياس (UTC) والمدى اللي العدّاد بيغطيه، عشان محدش يقدر
//     يقتبس عدّاد جزئي كإنه رقم يوم.

export const ACCOUNT_CEILING = 5000000;      // حد الخطة المجانية: ٥ مليون صف قراءة/يوم (UTC)
export const ACCOUNT_ALERT_RATIO = 0.8;      // ٨٠٪ من سقف الحساب = تنبيه
export const ACCOUNT_WARN_RATIO = 0.6;       // ٦٠٪ = تحذير
export const MIRSAD_DB_ID = 'ffb2ca2a-a4cb-4de9-a9ef-2758fcfc34d7';
export const MIRSAD_ALERT_ROWS = 1500000;    // نصيب mirsad_db لوحده: تنبيه بدري قبل سقف الحساب
export const MIRSAD_WARN_ROWS = 1000000;
export const SAMPLE_STALE_MINUTES = 180;     // لقطة أقدم من ٣ ساعات = العدّاد مش شغال
export const ACCOUNT_ROW = '__account__';    // الصف اللي فيه مجموع الحساب كله
export const DB_LABELS = { [MIRSAD_DB_ID]: 'mirsad_db' };

const ACCOUNT_ID = 'e4f656a59c1a3a202978a47f955b15b4';
const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';
const SNAP_URL = 'https://d1budget.internal/account-budget';
const KV_KEY = 'readbudget:account';
const TIMEOUT_MS = 10000;
const DAY_MS = 86400000;

const QUERY = 'query($tag:String!,$start:Time!,$end:Time!){' +
  ' viewer{ accounts(filter:{accountTag:$tag}){' +
  ' d1AnalyticsAdaptiveGroups(limit:1000, filter:{datetime_geq:$start, datetime_leq:$end}){' +
  ' sum{ rowsRead } dimensions{ databaseId } } } } }';

export const utcDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
export const utcDayStartMs = (ms = Date.now()) => Math.floor(Number(ms) / DAY_MS) * DAY_MS;
export const iso = (ms) => new Date(Number(ms)).toISOString().replace(/\.\d{3}Z$/, 'Z');
export const dbLabel = (id) => DB_LABELS[id] || String(id || '').slice(0, 8) || 'unknown';

const hasDb = (env) => !!(env && env.DB && typeof env.DB.prepare === 'function');
const hasKv = (env) => !!(env && env.CACHE_KV && typeof env.CACHE_KV.get === 'function' && typeof env.CACHE_KV.put === 'function');
const edgeCache = () => (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;

function fail(code, message) {
  const e = new Error(String(message || code).slice(0, 240));
  e.code = code;
  return e;
}

// مجموع الحساب = مجموع كل المجموعات، ونصيب كل قاعدة لوحدها من نفس الرد.
export function sumGroups(groups) {
  const out = { [ACCOUNT_ROW]: 0 };
  (Array.isArray(groups) ? groups : []).forEach((g) => {
    const n = Number(g && g.sum && g.sum.rowsRead);
    const id = String((g && g.dimensions && g.dimensions.databaseId) || (g && g.databaseId) || '');
    const v = Number.isFinite(n) ? n : 0;
    out[ACCOUNT_ROW] += v;
    if (id) out[id] = (out[id] || 0) + v;
  });
  return out;
}

async function fetchGroups(env, start, end) {
  const token = String((env && (env.CF_ANALYTICS_TOKEN || env.CLOUDFLARE_ANALYTICS_TOKEN)) || '');
  const account = String((env && env.CF_ACCOUNT_ID) || ACCOUNT_ID);
  if (!token) throw fail('token_missing', 'متغير CF_ANALYTICS_TOKEN مش مربوط على العامل، فعدّاد كلاودفلير مش بيتقري');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let res;
  let text = '';
  try {
    res = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { tag: account, start, end } }),
      signal: ctl.signal,
    });
    text = await res.text();
  } catch (e) {
    throw fail('fetch_failed', 'استدعاء كلاودفلير فشل: ' + String((e && e.message) || e));
  } finally {
    clearTimeout(timer);
  }
  let body = null;
  try { body = JSON.parse(text); } catch (_) { /* تحت */ }
  if (!res.ok) throw fail('fetch_failed', 'كلاودفلير رد ' + res.status + ': ' + text.slice(0, 160));
  if (!body) throw fail('fetch_failed', 'رد كلاودفلير مش JSON: ' + text.slice(0, 160));
  if (body.errors && body.errors.length) {
    throw fail('fetch_failed', 'كلاودفلير رجّع خطأ: ' + body.errors.map((x) => (x && x.message) || '').join('; '));
  }
  const accounts = body.data && body.data.viewer && body.data.viewer.accounts;
  const groups = Array.isArray(accounts) && accounts[0] && accounts[0].d1AnalyticsAdaptiveGroups;
  if (!Array.isArray(groups)) throw fail('fetch_failed', 'شكل الرد مفيهوش d1AnalyticsAdaptiveGroups');
  return groups;
}

function rowOf(day, db, rowsRead, measuredAt, windowStart, windowEnd, state, note) {
  return {
    day, db,
    rows_read: rowsRead == null ? null : Number(rowsRead),
    measured_at: measuredAt, window_start: windowStart, window_end: windowEnd,
    source: 'cloudflare-graphql', state, note: note || null,
  };
}

async function persist(env, row) {
  if (!hasDb(env)) return false;
  try {
    await env.DB.prepare(
      'INSERT INTO read_budget_daily (day, db, rows_read, measured_at, window_start, window_end, source, state, note) ' +
      'VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(day, db) DO UPDATE SET rows_read = excluded.rows_read, ' +
      'measured_at = excluded.measured_at, window_start = excluded.window_start, window_end = excluded.window_end, ' +
      'source = excluded.source, state = excluded.state, note = excluded.note'
    ).bind(row.day, row.db, row.rows_read, row.measured_at, row.window_start, row.window_end, row.source, row.state, row.note).run();
    return true;
  } catch (e) {
    // فشل الحفظ ما بيمسحش الحقيقة: بنطبعها في اللوج وبنسيب الحالة تتقري من الكاش.
    console.error('read_budget_persist_failed: ' + String((e && e.message) || e).slice(0, 200));
    return false;
  }
}

// الحالة والتنبيهات من صفين: الحساب كله، وmirsad_db لوحده.
export function composeView(accountRow, mirsadRow, nowMs = Date.now()) {
  const now = Number(nowMs) || Date.now();
  const accN = accountRow && accountRow.rows_read != null ? Number(accountRow.rows_read) : null;
  const mirN = mirsadRow && mirsadRow.rows_read != null ? Number(mirsadRow.rows_read) : null;
  const measuredAt = (accountRow && accountRow.measured_at) || null;
  const measuredMs = measuredAt ? Date.parse(measuredAt) : NaN;
  const ageMinutes = Number.isFinite(measuredMs) ? Math.max(0, Math.round((now - measuredMs) / 60000)) : null;

  let state = (accountRow && accountRow.state) || 'no_sample';
  if (state === 'ok' && accN == null) state = 'no_sample';
  if ((state === 'ok' || state === 'warn' || state === 'alert') && ageMinutes != null && ageMinutes > SAMPLE_STALE_MINUTES) state = 'stale';

  const windowStart = (accountRow && accountRow.window_start) || null;
  const windowEnd = (accountRow && accountRow.window_end) || null;
  const hours = (windowStart && windowEnd)
    ? Math.round(((Date.parse(windowEnd) - Date.parse(windowStart)) / 3600000) * 100) / 100 : null;
  // جزئي = المدى ما بيغطيش اليوم اللي بيخصه بالكامل. المقارنة مع نهاية يوم اللقطة نفسه،
  // مش مع نهاية النهارده — عشان لقطة يوم أمس الكاملة تبقى كاملة مش جزئية.
  const partial = (windowStart && windowEnd)
    ? Date.parse(windowEnd) < utcDayStartMs(Date.parse(windowStart)) + DAY_MS - 60000 : null;

  const account = {
    rows_read: accN,
    ceiling: ACCOUNT_CEILING,
    alert_at: Math.round(ACCOUNT_CEILING * ACCOUNT_ALERT_RATIO),
    warn_at: Math.round(ACCOUNT_CEILING * ACCOUNT_WARN_RATIO),
    ratio: accN == null ? null : Math.round((accN / ACCOUNT_CEILING) * 1000) / 1000,
  };
  account.level = accN == null ? 'unknown'
    : accN >= account.alert_at ? 'alert'
    : accN >= account.warn_at ? 'warn' : 'ok';

  const mirsad = {
    db: 'mirsad_db',
    rows_read: mirN,
    alert_at: MIRSAD_ALERT_ROWS,
    warn_at: MIRSAD_WARN_ROWS,
    level: mirN == null ? 'unknown' : mirN >= MIRSAD_ALERT_ROWS ? 'alert' : mirN >= MIRSAD_WARN_ROWS ? 'warn' : 'ok',
  };

  const alerts = [];
  if (state === 'token_missing') alerts.push('عدّاد كلاودفلير مش بيتقري: التوكن مش مربوط (CF_ANALYTICS_TOKEN). الأرقام دي مش صفر، دي مجهولة.');
  else if (state === 'fetch_failed') alerts.push('عدّاد كلاودفلير فشل: ' + String((accountRow && accountRow.note) || 'خطأ غير معروف'));
  else if (state === 'stale') alerts.push('آخر لقطة لعدّاد كلاودفلير عمرها ' + ageMinutes + ' دقيقة — المراقبة مش شغالة.');
  else if (state === 'no_sample') alerts.push('مفيش لقطة لعدّاد كلاودفلير لليوم ده.');
  if (account.level === 'alert') alerts.push('قراءة الحساب وصلت ' + accN + ' من ' + ACCOUNT_CEILING + ' (' + Math.round(account.ratio * 100) + '٪).');
  else if (account.level === 'warn') alerts.push('قراءة الحساب عند ' + Math.round(account.ratio * 100) + '٪ من السقف.');
  if (mirsad.level === 'alert') alerts.push('mirsad_db لوحده قرا ' + mirN + ' صف — فوق حد التنبيه ' + MIRSAD_ALERT_ROWS + '.');
  else if (mirsad.level === 'warn') alerts.push('mirsad_db لوحده قرا ' + mirN + ' صف.');

  return {
    state,
    level: account.level === 'alert' || mirsad.level === 'alert' ? 'alert'
      : account.level === 'warn' || mirsad.level === 'warn' ? 'warn'
      : account.level === 'unknown' ? 'unknown' : 'ok',
    source: (accountRow && accountRow.source) || 'cloudflare-graphql',
    day: (accountRow && accountRow.day) || utcDay(now),
    measured_at: measuredAt,
    age_minutes: ageMinutes,
    window_start: windowStart,
    window_end: windowEnd,
    hours_covered: hours,
    partial,
    account,
    mirsad_db: mirsad,
    alerts,
    note: (accountRow && accountRow.note) || null,
  };
}

async function cacheSnapshot(env, payload) {
  const body = JSON.stringify(payload || {});
  const c = edgeCache();
  if (c) {
    try {
      await c.put(new Request(SNAP_URL), new Response(body, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=7200' },
      }));
    } catch (_) { /* كاش الحافة اختياري */ }
  }
  if (hasKv(env)) {
    try { await env.CACHE_KV.put(KV_KEY, body, { expirationTtl: 172800 }); } catch (_) { /* اختياري */ }
  }
}

// لقطة لمدى محدد: من بداية اليوم (UTC) لحد الوقت اللي بيتقاس، أو يوم كامل بعد ما يخلص.
export async function sampleWindow(env, opts = {}) {
  const now = Number(opts.measuredMs) || Date.now();
  const dayStartMs = Number.isFinite(Number(opts.dayStartMs)) ? Number(opts.dayStartMs) : utcDayStartMs(now);
  const endMs = Number.isFinite(Number(opts.endMs)) ? Number(opts.endMs) : now;
  const windowStart = iso(dayStartMs);
  const windowEnd = iso(endMs);
  const measuredAt = iso(now);
  const day = utcDay(dayStartMs);

  let rows = null;
  let state = 'ok';
  let note = null;
  try {
    rows = sumGroups(await fetchGroups(env, windowStart, windowEnd));
  } catch (e) {
    state = (e && e.code) || 'fetch_failed';
    note = String((e && e.message) || e);
  }

  const out = [];
  if (rows) {
    Object.keys(rows).forEach((id) => out.push(rowOf(day, id, rows[id], measuredAt, windowStart, windowEnd, state, note)));
    // قاعدة مفيهاش أي مجموعة في الرد = صفر قراءة فعلًا، وده بنكتبه صريح.
    if (!Object.prototype.hasOwnProperty.call(rows, MIRSAD_DB_ID)) {
      out.push(rowOf(day, MIRSAD_DB_ID, 0, measuredAt, windowStart, windowEnd, state, note));
    }
  } else {
    // الفشل بيتكتب صف بحالة، والرقم بيفضل null — مش صفر.
    out.push(rowOf(day, ACCOUNT_ROW, null, measuredAt, windowStart, windowEnd, state, note));
    out.push(rowOf(day, MIRSAD_DB_ID, null, measuredAt, windowStart, windowEnd, state, note));
  }

  let saved = 0;
  for (const r of out) { if (await persist(env, r)) saved++; }

  const acc = out.filter((r) => r.db === ACCOUNT_ROW)[0] || null;
  const mir = out.filter((r) => r.db === MIRSAD_DB_ID)[0] || null;
  const view = composeView(acc, mir, now);
  if (opts.cache !== false) await cacheSnapshot(env, { account: acc, mirsad: mir, saved });
  return view;
}

export async function sampleReadBudget(env, nowMs = Date.now()) {
  const now = Number(nowMs) || Date.now();
  return sampleWindow(env, { dayStartMs: utcDayStartMs(now), endMs: now, measuredMs: now });
}

// يوم أمس كامل: مدى مقفول ٢٤ ساعة، بيتاخد مرة واحدة بعد منتصف الليل UTC.
export async function sampleFullDay(env, dayMs = Date.now() - DAY_MS, measuredMs = Date.now()) {
  const start = utcDayStartMs(dayMs);
  return sampleWindow(env, { dayStartMs: start, endMs: start + DAY_MS, measuredMs, cache: false });
}

// القراءة لسطح /api/ops: كاش الحافة → KV → صف واحد في D1. مفيش صفر بدل المجهول.
export async function readAccountBudget(env, nowMs = Date.now()) {
  const now = Number(nowMs) || Date.now();
  const c = edgeCache();
  if (c) {
    try {
      const hit = await c.match(new Request(SNAP_URL));
      if (hit) {
        const j = JSON.parse(await hit.text());
        if (j && (j.account || j.mirsad)) return composeView(j.account, j.mirsad, now);
      }
    } catch (_) { /* بنكمل */ }
  }
  if (hasKv(env)) {
    try {
      const txt = await env.CACHE_KV.get(KV_KEY);
      if (txt) {
        const j = JSON.parse(txt);
        if (j && (j.account || j.mirsad)) return composeView(j.account, j.mirsad, now);
      }
    } catch (_) { /* بنكمل */ }
  }
  if (hasDb(env)) {
    try {
      const r = await env.DB.prepare(
        'SELECT day, db, rows_read, measured_at, window_start, window_end, source, state, note FROM read_budget_daily WHERE day = ?'
      ).bind(utcDay(now)).all();
      const rows = (r && r.results) || [];
      if (rows.length) {
        return composeView(rows.filter((x) => x.db === ACCOUNT_ROW)[0] || null, rows.filter((x) => x.db === MIRSAD_DB_ID)[0] || null, now);
      }
    } catch (_) { /* الجدول لسه ما اتعملش */ }
  }
  return composeView(null, null, now);
}
