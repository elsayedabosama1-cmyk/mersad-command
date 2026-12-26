// MIRSAD PLATFORM — Cloudflare Worker + D1
// نفس قواعد المنصة: موافقة على نفس الإصدار قبل النشر، محتوى مجمّد لا يُنشر،
// سجل تدقيق، وإصدارات محتوى غير قابلة للتعديل (مفروضة في مخطط قاعدة البيانات).

import { PAGE } from './ui.js';
import { CONSOLE_HTML } from './console.js';
import { PRIVACY_PAGE, TERMS_PAGE } from './legal.js';
import { locate } from './geo.js';
import { triggerMemoryIngest } from './memory-trigger.js';
import {
  readBudget, addReadRows,
  writeHealthSnapshot, readHealthSnapshot,
} from './d1-budget.js';
// عدّاد كلاودفلير لكل قاعدة: المصدر الحقيقي لميزانية القراءة (عدّاد العامل بيقيس نفسه).
import { sampleReadBudget, sampleFullDay, readAccountBudget } from './d1-account-budget.js';

import { SQL_FILES } from './sql-bundle.js';
import { safeFetch, blockedUrlReason, BlockedUrlError } from './guard.js';
import { sniffMedia, sniffImage } from './media-type.js';
const enc = new TextEncoder();
// حد Cloudflare Workers لتكرارات PBKDF2 هو 100000، وأي قيمة أعلى ترفض الطلب كله.
const ITER = 100000;
// جلسة المالك على هاتفه: ٦٠ يوم، وتُجدَّد تلقائياً مع الاستخدام (قرار المالك، 10 ديسمبر).
const SESSION_DAYS = 60;
const SESSION_MS = SESSION_DAYS * 24 * 3600 * 1000;

// عدّاد الصفوف المقروءة من D1 في الطلب الواحد — للقياس فقط، بيظهر في هيدر x-d1-rows.
let __d1rows = 0;
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-d1-rows': String(__d1rows) },
  });

const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, key, 256);
  return new Uint8Array(bits);
}

async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 10) throw new Error('password must be at least 10 characters');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await pbkdf2(password, salt);
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(key)}`;
}

async function verifyPassword(stored, password) {
  if (!stored || typeof password !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const [, iter, saltB64, keyB64] = parts;
  const expected = unb64(keyB64);
  const key = await crypto.subtle
    .deriveBits(
      { name: 'PBKDF2', salt: unb64(saltB64), iterations: Number(iter), hash: 'SHA-256' },
      await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']),
      256
    )
    .then((b) => new Uint8Array(b));
  if (key.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key[i] ^ expected[i];
  return diff === 0;
}


const b64url = (bytes) => b64(bytes).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const fromB64url = (s) => unb64(String(s||'').replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(String(s||'').length/4)*4,'='));
function decodeCbor(input){
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input);let offset=0;
  function readLength(ai){
    if(ai<24)return ai;
    if(ai===24)return bytes[offset++];
    if(ai===25){const n=(bytes[offset]<<8)|bytes[offset+1];offset+=2;return n}
    if(ai===26){const n=new DataView(bytes.buffer,bytes.byteOffset+offset,4).getUint32(0);offset+=4;return n}
    if(ai===27){const n=Number(new DataView(bytes.buffer,bytes.byteOffset+offset,8).getBigUint64(0));offset+=8;return n}
    throw new Error('unsupported CBOR length');
  }
  function read(){
    if(offset>=bytes.length)throw new Error('truncated CBOR');
    const first=bytes[offset++],major=first>>5,ai=first&31;
    if(major===0)return readLength(ai);
    if(major===1)return -1-readLength(ai);
    if(major===2){const n=readLength(ai),v=bytes.slice(offset,offset+n);offset+=n;return v}
    if(major===3){const n=readLength(ai),v=new TextDecoder().decode(bytes.slice(offset,offset+n));offset+=n;return v}
    if(major===4){const n=readLength(ai),a=[];for(let i=0;i<n;i++)a.push(read());return a}
    if(major===5){const n=readLength(ai),m=new Map();for(let i=0;i<n;i++)m.set(read(),read());return m}
    if(major===7){if(ai===20)return false;if(ai===21)return true;if(ai===22)return null}
    throw new Error('unsupported CBOR value');
  }
  const value=read();return {value,offset};
}
function derEcdsaToRaw(sig){
  const b=sig instanceof Uint8Array?sig:new Uint8Array(sig);
  if(b.length===64)return b;
  if(b[0]!==0x30)throw new Error('invalid ECDSA signature');
  let i=2;if(b[1]&0x80)i=2+(b[1]&0x7f);
  if(b[i++]!==0x02)throw new Error('invalid ECDSA r');
  const rl=b[i++],r=b.slice(i,i+rl);i+=rl;
  if(b[i++]!==0x02)throw new Error('invalid ECDSA s');
  const sl=b[i++],s=b.slice(i,i+sl);
  const out=new Uint8Array(64);
  const rr=r[0]===0?r.slice(1):r,ss=s[0]===0?s.slice(1):s;
  out.set(rr.slice(-32),32-Math.min(32,rr.length));
  out.set(ss.slice(-32),64-Math.min(32,ss.length));
  return out;
}
// ---------- حد محاولات الدخول ----------
// عدّاد في D1: كل محاولة صف، والحد بيتحسب على نافذة زمنية. الهدف منع التخمين على
// روابط الدخول وأكواد الاسترجاع والبصمة. ما بيغيّرش أي منطق تحقق — بيوقف المحاولة قبلها فقط.
const AUTH_LIMITS = {
  'login-link': { max: 10, windowSec: 900 },
  // خلاصة يوتيوب العامة: الموقع العام بيقراها، وكل طلب منها (لو ملقاش كاش الحافة)
  // بينادي YouTube Data API. حد معتدل بيمنع أي حد يستنزف الحصة بضرب المسار.
  'yt_feed': { max: 60, windowSec: 900 },
  recovery: { max: 10, windowSec: 3600 },
  passkey: { max: 20, windowSec: 900 },
};
let AUTH_THROTTLE_READY = false;
// التنظيف بالوقت مش بعدد الطلبات: مرة كل ٥ دقايق على الأكثر، فمش بيدفع تكلفة كتابة كل طلب.
const AUTH_CLEANUP_EVERY_MS = 5 * 60 * 1000;
let AUTH_CLEANUP_AT = Date.now();
async function ensureAuthThrottle(env) {
  if (AUTH_THROTTLE_READY) return;
  AUTH_THROTTLE_READY = true;
  try {
    await env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS auth_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, bucket TEXT NOT NULL, client TEXT NOT NULL,
        at TEXT NOT NULL DEFAULT (datetime('now')))`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS auth_attempts_lookup ON auth_attempts(bucket, client, at)'),
    ]);
  } catch (_) { AUTH_THROTTLE_READY = false; }
}
// عنوان الشبكة كما تراه Cloudflare بس. ما بنعتمدش على x-forwarded-for لأنه هيدر بيبعته العميل
// وممكن يتزوّر لتجاوز الحد أو لتوريط عنوان حد تاني.
function clientOf(request) {
  const h = request.headers || {};
  const ip = h.get('cf-connecting-ip');
  return ip ? String(ip).trim().slice(0, 60) : null;
}
// بيرجع {blocked, retry_after, used, max, degraded}. لو مفيش عنوان شبكة موثوق، الحد بيتخطى
// وبيتسجل في الرد إنه متخطى — أحسن من إننا نحط كل الزوار في سلة واحدة.
// لو القاعدة واقفة، الفشل مفتوح (الدخول يفضل شغال) ومعلوم في الرد بـdegraded.
async function authThrottle(env, request, bucket) {
  const rule = AUTH_LIMITS[bucket] || { max: 20, windowSec: 900 };
  const client = clientOf(request);
  if (!client) return { blocked: false, used: 0, max: rule.max, client: null, degraded: true, reason: 'no_client_ip' };
  try {
    await ensureAuthThrottle(env);
    const sinceMs = Date.now() - rule.windowSec * 1000;
    const since = new Date(sinceMs).toISOString().replace('T', ' ').slice(0, 19);
    // أقدم محاولة في النافذة بتحدد إمتى الحد هيتفك، فـretry_after بيبقى الوقت الفعلي المتبقي.
    const row = await env.DB.prepare(
      'SELECT count(*) AS n, min(at) AS oldest FROM auth_attempts WHERE bucket = ? AND client = ? AND at >= ?'
    ).bind(bucket, client, since).first();
    const used = Number(row && row.n) || 0;
    if (used >= rule.max) {
      const oldestMs = row && row.oldest ? Date.parse(String(row.oldest).replace(' ', 'T') + 'Z') : 0;
      const leftMs = oldestMs ? Math.max(1, Math.round(oldestMs + rule.windowSec * 1000 - Date.now()) / 1000) : rule.windowSec;
      return { blocked: true, retry_after: Math.max(1, Math.ceil(leftMs)), used, max: rule.max, client };
    }
    await env.DB.prepare('INSERT INTO auth_attempts (bucket, client, at) VALUES (?,?,?)').bind(bucket, client, now()).run();
    if (Date.now() - AUTH_CLEANUP_AT > AUTH_CLEANUP_EVERY_MS) {
      AUTH_CLEANUP_AT = Date.now();
      await env.DB.prepare("DELETE FROM auth_attempts WHERE at < datetime('now','-2 days')").run().catch(() => {});
    }
    return { blocked: false, used: used + 1, max: rule.max, client };
  } catch (_) {
    // القاعدة مش متاحة: بنسمح بالمحاولة (ما نقفلش المنصة على المالك) وبنعلّم إن الحد متعطّل.
    return { blocked: false, used: 0, max: rule.max, client, degraded: true, reason: 'db_unavailable' };
  }
}
function tooManyAttempts(r) {
  return json({ error: 'too many attempts, try later', retry_after: r.retry_after, code: 'rate_limited' }, 429);
}

// ---------- حد العمليات المكلّفة والحساسة ----------
// مش كل المسارات محتاجة حد، لكن اللي بيستهلك حصة (D1 أو Workers AI أو نداءات خارجية)
// أو بيلمس حساب خارجي لازم يبقى ليه سقف لكل مستخدم في الساعة، وإلا ضغطة زر مكررة
// أو حلقة في الواجهة تقدر تحرق الحصة اليومية كلها.
const OP_LIMITS = [
  [/^\/api\/ai\//, { name: 'ai', max: 40, windowSec: 3600 }],
  [/^\/api\/news\/run$/, { name: 'news_run', max: 6, windowSec: 3600 }],
  [/^\/api\/forecast\/run$/, { name: 'forecast_run', max: 6, windowSec: 3600 }],
  [/^\/api\/jobs\/run$/, { name: 'jobs_run', max: 6, windowSec: 3600 }],
  [/^\/api\/news\/(cluster|geo|backfill-wp|flag-padding)$/, { name: 'news_heavy', max: 20, windowSec: 3600 }],
  [/^\/api\/sync(\/|$)/, { name: 'sync', max: 20, windowSec: 3600 }],
  [/^\/api\/track\/run$/, { name: 'track_run', max: 20, windowSec: 3600 }],
  [/^\/api\/intel\/[a-z\/]*scan$/, { name: 'intel_scan', max: 20, windowSec: 3600 }],
  [/^\/api\/intel\/forensics\/jobs$/, { name: 'forensics', max: 40, windowSec: 3600 }],
  [/^\/api\/intel\/graph\/mentions\/extract$/, { name: 'graph_extract', max: 20, windowSec: 3600 }],
  [/^\/api\/diag\//, { name: 'diag', max: 40, windowSec: 3600 }],
  [/^\/api\/admin\/youtube\/upload-test$/, { name: 'yt_upload', max: 5, windowSec: 3600 }],
  [/^\/api\/compose\/(video|reel)$/, { name: 'compose_media', max: 20, windowSec: 3600 }],
  [/^\/api\/reels\//, { name: 'reels', max: 20, windowSec: 3600 }],
];

function opLimitFor(path) {
  for (const [re, rule] of OP_LIMITS) if (re.test(path)) return rule;
  return null;
}

// نفس جدول محاولات الدخول، بس العميل هنا هو المستخدم مش عنوان الشبكة:
// المستخدم مسجّل دخول أصلًا، فالسقف بيتحسب على حسابه.
async function opThrottle(env, userId, rule) {
  const client = 'u:' + String(userId);
  const bucket = 'op:' + rule.name;
  try {
    await ensureAuthThrottle(env);
    const since = new Date(Date.now() - rule.windowSec * 1000).toISOString().replace('T', ' ').slice(0, 19);
    const row = await env.DB.prepare(
      'SELECT count(*) AS n, min(at) AS oldest FROM auth_attempts WHERE bucket = ? AND client = ? AND at >= ?'
    ).bind(bucket, client, since).first();
    const used = Number(row && row.n) || 0;
    if (used >= rule.max) {
      const oldestMs = row && row.oldest ? Date.parse(String(row.oldest).replace(' ', 'T') + 'Z') : 0;
      const leftMs = oldestMs ? Math.max(1, Math.round(oldestMs + rule.windowSec * 1000 - Date.now()) / 1000) : rule.windowSec;
      return { blocked: true, retry_after: Math.max(1, Math.ceil(leftMs)), used, max: rule.max };
    }
    await env.DB.prepare('INSERT INTO auth_attempts (bucket, client, at) VALUES (?,?,?)').bind(bucket, client, now()).run();
    return { blocked: false, used: used + 1, max: rule.max };
  } catch (_) {
    // القاعدة واقعة: بنسمح (ما نقفلش العملية على المالك) وبنعلّم إن الحد متعطّل.
    return { blocked: false, used: 0, max: rule.max, degraded: true };
  }
}

async function ensurePasskeys(env){
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS passkey_challenges (
      challenge TEXT PRIMARY KEY,user_id INTEGER,purpose TEXT NOT NULL CHECK(purpose IN ('register','login')),
      expires_at TEXT NOT NULL,consumed_at TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS passkey_credentials (
      credential_id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      public_key TEXT NOT NULL,algorithm INTEGER NOT NULL,sign_count INTEGER NOT NULL DEFAULT 0,
      transports TEXT NOT NULL DEFAULT '',label TEXT NOT NULL DEFAULT 'جهاز جديد',
      user_handle TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),last_used_at TEXT,revoked_at TEXT
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS passkey_user_active ON passkey_credentials(user_id,revoked_at)')
  ]);
  // قواعد قديمة: SQLite مش بيعرف ADD COLUMN IF NOT EXISTS، فبنحاول ونتجاهل لو موجود.
  await env.DB.prepare('ALTER TABLE passkey_credentials ADD COLUMN user_handle TEXT').run().catch(() => {});
  await env.DB.prepare('ALTER TABLE passkey_challenges ADD COLUMN user_handle TEXT').run().catch(() => {});
}
async function verifyWebAuthnClient(raw,expectedType,challenge,origin){
  const client=JSON.parse(new TextDecoder().decode(raw));
  if(client.type!==expectedType||client.challenge!==challenge||client.origin!==origin||client.crossOrigin===true)
    throw new Error('WebAuthn client data validation failed');
  return client;
}
async function verifyRpHash(authData,rpId){
  if(authData.length<37)throw new Error('authenticator data is too short');
  const expected=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(rpId)));
  let diff=0;for(let i=0;i<32;i++)diff|=authData[i]^expected[i];
  if(diff!==0)throw new Error('WebAuthn RP ID hash mismatch');
  const flags=authData[32];
  if(!(flags&1)||!(flags&4))throw new Error('User presence and user verification are required');
  return {flags,signCount:new DataView(authData.buffer,authData.byteOffset+33,4).getUint32(0)};
}
function coseToJwk(cose){
  const kty=cose.get(1),alg=cose.get(3);
  if(kty===2&&alg===-7&&cose.get(-1)===1){
    return {algorithm:-7,jwk:{kty:'EC',crv:'P-256',x:b64url(cose.get(-2)),y:b64url(cose.get(-3)),ext:true}};
  }
  if(kty===3&&alg===-257){
    return {algorithm:-257,jwk:{kty:'RSA',n:b64url(cose.get(-1)),e:b64url(cose.get(-2)),alg:'RS256',ext:true}};
  }
  throw new Error('Only ES256 and RS256 passkeys are supported');
}
const sha256hex = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

// ---------- رابط دخول مباشر للمالك ----------
// رمز عشوائي طويل (٢٤ بايت) يُخزَّن مُجزَّأً بـ SHA-256 فقط، فتسريب قاعدة البيانات
// لا يعطي رابطاً صالحاً. الرمز غرضه الوحيد فتح جلسة للمالك، ولا ينتهي بوقت:
// يبقى صالحاً حتى يُبطَل صراحةً بأمر المالك.
const LINK_RE = /^ml_[a-f0-9]{48}$/;
const randHex = (n) =>
  [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
let LINKS_READY = false;
// أعمدة سجل الحالة (003_destinations_registry.sql). بتتضاف مرة واحدة لو ناقصة، وآمنة للتكرار.
let _destRegistryReady = false;
async function ensureDestRegistry(env) {
  if (_destRegistryReady) return;
  const { results } = await env.DB.prepare("SELECT name FROM pragma_table_info('destinations')").all();
  const have = new Set((results || []).map((r) => r.name));
  const cols = [
    ['project', 'TEXT'],
    ['connection_status', "TEXT NOT NULL DEFAULT 'unknown'"],
    ['permission_status', "TEXT NOT NULL DEFAULT 'unknown'"],
    ['status_note', 'TEXT'],
    ['status_checked_at', 'TEXT'],
  ];
  for (const [n, t] of cols) {
    if (have.has(n)) continue;
    try {
      await env.DB.prepare('ALTER TABLE destinations ADD COLUMN ' + n + ' ' + t).run();
    } catch (e) {
      // طلبين متزامنين على نسختين من العامل: التاني بيلاقي العمود اتضاف. بنتجاهل ده بس.
      if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
    }
  }
  _destRegistryReady = true;
}

async function ensureLinksTable(env) {
  if (LINKS_READY) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS login_links (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       token_hash TEXT NOT NULL UNIQUE,
       user_id INTEGER NOT NULL,
       label TEXT,
       created_at TEXT NOT NULL,
       revoked_at TEXT,
       use_count INTEGER NOT NULL DEFAULT 0,
       last_used_at TEXT
     )`
  ).run();
  LINKS_READY = true;
}
// ينشئ جلسة كاملة (نفس مدة الجلسة العادية وتجديدها الانزلاقي) ويعيد رمزها.
async function openSession(env, user, how) {
  const token = randHex(32);
  const expires = new Date(Date.now() + SESSION_MS).toISOString();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)')
    .bind(await sha256hex(token), user.id, expires)
    .run();
  await audit(env, user.email, how, 'users', user.id);
  return { token, expires_at: expires };
}

async function audit(env, actor, action, entity, entityId, detail = null) {
  await env.DB.prepare('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES (?,?,?,?,?)')
    .bind(String(actor), action, entity, entityId == null ? null : String(entityId), detail)
    .run();
}

// ---------- خرائط شاشة الرئيسية ----------
// ربط مفتاح الوجهة بمفتاح الأصل الحقيقي في جدول assets (نفس الصفحة باسمين مختلفين).
const ASSET_LINK = {
  'fb-mirsad': 'mirsad',
  'fb-btw': 'btw',
  'fb-mahalla': 'mahalla',
  'fb-tagamoa': 'party_gharbia',
  'fb-belal': 'mp',
  'grp-mahalla': 'grp-mahalla',
  'yt-mirsad': 'yt-mirsad',
};
const KIND_AR = { facebook_page: 'صفحة فيسبوك', facebook_group: 'جروب فيسبوك', youtube: 'يوتيوب', website: 'موقع', android: 'تطبيق' };
const MODE_AR = { auto: 'تلقائي', manual: 'يدوي', conditional: 'بشرط', draft_only: 'مسودات فقط', contextual: 'حسب السياق' };
const pageIdOf = (u) => { const m = String(u || '').match(/(\d{6,})/); return m ? m[1] : null; };
const CAIRO_DAY = "date(COALESCE(observed_at, created_at), '+2 hours')";
const CAIRO_TODAY = CAIRO_DAY + " = date('now', '+2 hours')";
const safeAll = async (env, sql, ...args) => {
  try {
    const r = await env.DB.prepare(sql).bind(...args).all();
    __d1rows += (r.meta && r.meta.rows_read) || 0;
    return r.results || [];
  } catch (e) { return []; }
};
// بنود الخيوط: استعلام واحد لكل الخيوط بدل استعلام لكل خيط (كان لحد ٢٥ قراءة لفتح الصفحة).
async function attachThreadItems(env, threads, per) {
  const n = per || 8;
  for (const t of threads) t.items = [];
  if (!threads.length) return threads;
  const ids = threads.map((t) => t.id);
  const ph = ids.map(() => '?').join(',');
  const rows = await safeAll(env,
    `SELECT thread_id, source_name, source_url, title, published_at, added_at
       FROM thread_items WHERE thread_id IN (${ph}) ORDER BY added_at DESC`, ...ids);
  const by = {};
  for (const r of rows) (by[r.thread_id] = by[r.thread_id] || []).push(r);
  for (const t of threads) t.items = (by[t.id] || []).slice(0, n);
  return threads;
}
const safeFirst = async (env, sql, ...args) => {
  try {
    const r = await env.DB.prepare(sql).bind(...args).all();
    __d1rows += (r.meta && r.meta.rows_read) || 0;
    return (r.results && r.results[0]) || null;
  } catch (e) { return null; }
};

// ---------- جدول «آخر حالة»: الداشبورد يقرا منه بدل ما يمسح item_checks كلها ----------
let CHECK_LATEST_READY = false;
let DAILY_READY = false;
// لقطة يومية: صف واحد لكل (يوم، نطاق، مرجع) — أساس المقارنة بمخزون أمس وسلسلة المتابعين.
async function ensureDailySnapshots(env) {
  if (DAILY_READY) return;
  DAILY_READY = true;
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS check_daily_meta (one INTEGER PRIMARY KEY, filled_at TEXT)').run();
    const done = await env.DB.prepare('SELECT filled_at FROM check_daily_meta WHERE one = 1').first();
    if (done && done.filled_at) return;
    const sub = (col) => `(SELECT i.${col} FROM item_checks i WHERE i.scope = t.scope AND i.ref = t.ref AND date(i.checked_at) = t.day AND i.${col} IS NOT NULL ORDER BY i.checked_at DESC LIMIT 1)`;
    await env.DB.prepare(
      `INSERT OR REPLACE INTO check_daily (day, scope, ref, page, followers, views, reactions, comments, shares, taken_at)
       SELECT t.day, t.scope, t.ref, ${sub('page')}, ${sub('followers')}, ${sub('views')}, ${sub('reactions')}, ${sub('comments')}, ${sub('shares')},
              (SELECT MAX(i.checked_at) FROM item_checks i WHERE i.scope = t.scope AND i.ref = t.ref AND date(i.checked_at) = t.day)
         FROM (SELECT DISTINCT date(checked_at) AS day, scope, ref FROM item_checks WHERE checked_at >= date('now','-90 days')) t`).run();
    await env.DB.prepare('INSERT INTO check_daily_meta (one, filled_at) VALUES (1, ?) ON CONFLICT(one) DO UPDATE SET filled_at = excluded.filled_at').bind(now()).run();
  } catch (e) { DAILY_READY = false; }
}

async function snapshotDaily(env) {
  // بدون UPSERT: D1 بيرفض ON CONFLICT بعد SELECT، فبنمسح لقطة النهارده ونكتبها من جديد من آخر حالة.
  await env.DB.prepare("DELETE FROM check_daily WHERE day = date('now')").run();
  await env.DB.prepare(
    `INSERT INTO check_daily (day, scope, ref, page, followers, views, reactions, comments, shares, taken_at)
     SELECT date('now'), scope, ref, page, followers, views, reactions, comments, shares, checked_at FROM check_latest`).run();
  try { await refreshStatCache(env); } catch (_) { }
}

// أرقام الشاشات: تتعدّ مرة كل دورة وتتخزن في صف واحد لكل عدّاد، زي check_latest بالظبط.
// قبل كده كل فتح صفحة كان بيعيد count(*) على جداول كاملة (intel_comments وحدها ١٩٧٤ صف،
// وnews_items ٢٦ ألف صف)، والقراءات دي هي اللي وصلت الحساب لحد الـ٥ مليون في ساعة واحدة.
var STAT_CACHE_READY = false;
var STAT_CACHE_KEYS = [
  ['items', 'SELECT count(*) AS n FROM content_items'],
  ['sources', 'SELECT count(*) AS n FROM sources'],
  ['sources_on', 'SELECT count(*) AS n FROM sources WHERE active = 1'],
  ['claims', 'SELECT count(*) AS n FROM claims'],
  ['intake', 'SELECT count(*) AS n FROM intake'],
  ['rights', 'SELECT count(*) AS n FROM rights'],
  ['comments', 'SELECT count(*) AS n FROM intel_comments'],
  ['tasks', "SELECT count(*) AS n FROM tasks WHERE status = 'open'"]
];
async function ensureStatCache(env) {
  if (STAT_CACHE_READY) return;
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS stat_cache (key TEXT PRIMARY KEY, n INTEGER NOT NULL, computed_at TEXT NOT NULL)').run();
    STAT_CACHE_READY = true;
  } catch (_) { }
}
// بيعيد حساب كل العدّادات ويكتبها في صف واحد لكل واحد. لو أي عدّاد فشل، بيسيب النسخة القديمة
// زي ما هي بدل ما يكتب أصفار كاذبة.
async function refreshStatCache(env) {
  await ensureStatCache(env);
  const at = now();
  const vals = [];
  for (let i = 0; i < STAT_CACHE_KEYS.length; i++) {
    const k = STAT_CACHE_KEYS[i];
    try {
      const row = await env.DB.prepare(k[1]).first();
      vals.push([k[0], Number(row && row.n) || 0, at]);
    } catch (e) {
      console.error('stat_cache_count_failed: ' + k[0] + ' ' + String(e && e.message || e).slice(0, 120));
      return;
    }
  }
  try {
    await env.DB.batch(vals.map(function (v) {
      return env.DB.prepare('INSERT OR REPLACE INTO stat_cache (key, n, computed_at) VALUES (?, ?, ?)').bind(v[0], v[1], v[2]);
    }));
  } catch (e) {
    console.error('stat_cache_write_failed: ' + String(e && e.message || e).slice(0, 200));
  }
  // أرقام الأخبار: تمريرة واحدة على news_items بدل أربع، ومرة في الساعة بالكتير عشان الدورة
  // نفسها ما تبقاش بتدفع ٢٦ ألف صف كل نص ساعة.
  try {
    const last = await env.DB.prepare("SELECT computed_at FROM stat_cache WHERE key = 'news_items'").first();
    const stale = !last || !(Date.parse(last.computed_at) > Date.now() - 3600 * 1000);
    if (stale) {
      const c = await env.DB.prepare(
        `SELECT COALESCE(sum(CASE WHEN excluded IS NULL THEN 1 ELSE 0 END), 0) AS news_items,
                COALESCE(sum(CASE WHEN excluded IS NULL AND fetched_at >= datetime('now','-1 day') THEN 1 ELSE 0 END), 0) AS news_today,
                COALESCE(sum(CASE WHEN excluded IS NOT NULL THEN 1 ELSE 0 END), 0) AS news_excluded,
                COALESCE(sum(CASE WHEN excluded IS NULL AND body IS NOT NULL AND length(body) > 40 THEN 1 ELSE 0 END), 0) AS news_with_body
           FROM news_items`).first();
      const small = await env.DB.prepare(
        "SELECT (SELECT count(*) FROM threads) AS threads, (SELECT count(*) FROM news_sources WHERE last_error IS NULL) AS sources_ok, (SELECT count(*) FROM news_sources WHERE last_error IS NOT NULL) AS sources_bad").first();
      if (c && small) {
        const rows = [['news_items', c.news_items], ['news_today', c.news_today], ['news_excluded', c.news_excluded],
                      ['news_with_body', c.news_with_body], ['threads', small.threads],
                      ['sources_ok', small.sources_ok], ['sources_bad', small.sources_bad]];
        await env.DB.batch(rows.map(function (r) {
          return env.DB.prepare('INSERT OR REPLACE INTO stat_cache (key, n, computed_at) VALUES (?, ?, ?)').bind(r[0], Number(r[1]) || 0, at);
        }));
      }
    }
  } catch (e) {
    console.error('stat_cache_news_failed: ' + String(e && e.message || e).slice(0, 200));
  }
}
// بترجع null لو الكاش لسه ما اتعملهوش ولا صف واحد، عشان المسار يرجع للاستعلام القديم بدل ما يعرض صفر غلط.
async function readStatCache(env) {
  await ensureStatCache(env);
  try {
    const r = await env.DB.prepare('SELECT key, n, computed_at FROM stat_cache').all();
    const rows = (r && r.results) || [];
    if (!rows.length) return null;
    const out = {};
    for (const x of rows) {
      out[x.key] = Number(x.n) || 0;
      if (!out.stats_at || String(x.computed_at) > out.stats_at) out.stats_at = String(x.computed_at);
    }
    return out;
  } catch (_) { return null; }
}

// إعدادات متغيّرة (زي مفتاح يوتيوب) — من متغيّرات العامل لو موجودة، وإلا من الجدول.
async function getSetting(env, key) {
  const envName = String(key || '').toUpperCase();
  if (env && env[envName]) return String(env[envName]);
  try {
    const row = await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind(key).first();
    return row && row.value ? String(row.value) : null;
  } catch (e) { return null; }
}

// ربط قناة يوتيوب: الحالة موقّعة بمفتاح السر نفسه، فمفيش أي كتابة في القاعدة قبل ما المالك يوافق.
function ytEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
async function ytStateNew(env) {
  const secret = await getSetting(env, 'youtube_client_secret');
  if (!secret) return null;
  const ts = String(Date.now());
  const key = await crypto.subtle.importKey('raw', enc.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('v1.' + ts))));
  return 'v1.' + ts + '.' + sig;
}
async function ytStateValid(env, state) {
  const parts = String(state || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const ts = Number(parts[1]);
  if (!isFinite(ts) || Math.abs(Date.now() - ts) > 7 * 24 * 60 * 60 * 1000) return false;
  const secret = await getSetting(env, 'youtube_client_secret');
  if (!secret) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('v1.' + ts))));
  return sig === parts[2];
}
// صفحة بسيطة بالعربي: مفيش خطوات تقنية ولا أسرار.
function ytDonePage(title, note, ok) {
  const html = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + ytEsc(title) + '</title>'
    + '<body style="font-family:system-ui,-apple-system,Segoe UI,Tahoma,sans-serif;background:#0f1115;color:#e8eaf0;display:grid;place-items:center;min-height:100vh;margin:0">'
    + '<div style="max-width:440px;padding:28px;text-align:center;background:#171a21;border:1px solid #262b36;border-radius:16px">'
    + '<div style="font-size:40px">' + (ok ? '\u2705' : '\u26a0\ufe0f') + '</div>'
    + '<h1 style="font-size:20px;margin:12px 0">' + ytEsc(title) + '</h1>'
    + '<p style="color:#9aa4b2;line-height:1.8;font-size:15px">' + ytEsc(note) + '</p>'
    + '</div></body></html>';
  return new Response(html, { status: ok ? 200 : 400, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

async function setSetting(env, key, value) {
  await env.DB.prepare('INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?,?,?)').bind(key, String(value), now()).run();
}

// توكن وصول ليوتيوب من ال-refresh token. بيخزّن التوكن القصير في app_settings عشان ما نطلبهوش كل مرة،
// ولو جوجل رفضت (401/invalid_grant) بيسجل الحالة في مكان واحد باين من /api/youtube/oauth/status.
async function ytAccessToken(env, opts) {
  const refresh = await getSetting(env, 'youtube_refresh_token');
  if (!refresh) return { ok: false, error: 'no_refresh_token' };
  if (!opts || !opts.force) {
    const cached = await getSetting(env, 'youtube_access_token');
    const exp = Number(await getSetting(env, 'youtube_access_exp') || 0);
    if (cached && exp > Math.floor(Date.now() / 1000) + 60) return { ok: true, token: cached, cached: true };
  }
  const cid = await getSetting(env, 'youtube_client_id');
  const csec = await getSetting(env, 'youtube_client_secret');
  if (!cid || !csec) return { ok: false, error: 'client_credentials_missing' };
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cid, client_secret: csec, refresh_token: refresh, grant_type: 'refresh_token' }).toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const err = String(j.error || ('HTTP ' + r.status));
    const prev = await getSetting(env, 'youtube_token_state');
    let wasOk = true;
    try { wasOk = JSON.parse(prev || '{}').ok !== false; } catch (e) {}
    await setSetting(env, 'youtube_token_state', JSON.stringify({ ok: false, error: err, status: r.status, at: now() })).catch(() => {});
    if (wasOk) await audit(env, 'system', 'youtube.token_fail', 'app_settings', null, err).catch(() => {});
    return { ok: false, error: err, status: r.status };
  }
  await setSetting(env, 'youtube_access_token', j.access_token).catch(() => {});
  await setSetting(env, 'youtube_access_exp', String(Math.floor(Date.now() / 1000) + (Number(j.expires_in) || 3600))).catch(() => {});
  const prev = await getSetting(env, 'youtube_token_state');
  let wasBad = false;
  try { wasBad = JSON.parse(prev || '{}').ok === false; } catch (e) {}
  await setSetting(env, 'youtube_token_state', JSON.stringify({ ok: true, at: now() })).catch(() => {});
  if (wasBad) await audit(env, 'system', 'youtube.token_recovered', 'app_settings', null, null).catch(() => {});
  return { ok: true, token: j.access_token };
}

const YT_CHANNEL_ID = 'UC_AaGEyOmpe8bmDF1iQDRkg';

// أرقام قناة يوتيوب من YouTube Data API v3 — مفيش أي رقم تقديري: لو النداء فشل بنكتب الخطأ ومش بنلمس الأرقام القديمة.
async function refreshYouTubeAsset(env) {
  const key = await getSetting(env, 'youtube_key');
  const at = now();
  if (!key) {
    await env.DB.prepare("UPDATE assets SET health = 'no_key', checked_at = ? WHERE kind = 'youtube'").bind(at).run().catch(() => {});
    return { ok: false, reason: 'no_key' };
  }
  const api = async (path, params) => {
    const q = new URLSearchParams(Object.assign({ key }, params)).toString();
    const r = await fetch('https://www.googleapis.com/youtube/v3/' + path + '?' + q);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(path + ': ' + ((j.error && j.error.message) || ('HTTP ' + r.status)));
    return j;
  };
  try {
    const ch = await api('channels', { part: 'statistics,contentDetails', id: YT_CHANNEL_ID });
    const item = (ch.items || [])[0];
    if (!item) throw new Error('channel not found');
    const st = item.statistics || {};
    const uploads = item.contentDetails && item.contentDetails.relatedPlaylists && item.contentDetails.relatedPlaylists.uploads;
    const DAY = 86400000;
    const since14 = Date.now() - 14 * DAY;
    const since28 = Date.now() - 28 * DAY;
    let vids = [];
    let pageToken = '';
    for (let i = 0; i < 2 && uploads; i++) {
      const params = { part: 'snippet,contentDetails', playlistId: uploads, maxResults: '50' };
      if (pageToken) params.pageToken = pageToken;
      const pl = await api('playlistItems', params);
      (pl.items || []).forEach((v) => vids.push({
        id: v.contentDetails && v.contentDetails.videoId,
        at: (v.snippet && v.snippet.publishedAt) || '',
        title: (v.snippet && v.snippet.title) || '',
      }));
      pageToken = pl.nextPageToken || '';
      const oldest = vids.length ? Date.parse(vids[vids.length - 1].at) : 0;
      if (!pageToken || (oldest && oldest < since28)) break;
    }
    const in14 = vids.filter((v) => Date.parse(v.at) >= since14);
    const in28 = vids.filter((v) => Date.parse(v.at) >= since28 && v.id);
    let eng28 = 0;
    for (let i = 0; i < in28.length; i += 50) {
      const vs = await api('videos', { part: 'statistics', id: in28.slice(i, i + 50).map((v) => v.id).join(',') });
      (vs.items || []).forEach((v) => {
        const st2 = v.statistics || {};
        eng28 += (Number(st2.likeCount) || 0) + (Number(st2.commentCount) || 0);
      });
    }
    const last = vids[0] || null;
    await env.DB.prepare(
      `UPDATE assets SET followers = ?, views28 = ?, eng28 = ?, posts14 = ?, last_post_at = ?, last_post_text = ?, last_post_url = ?,
         checked_at = ?, health = 'ok', note = 'YouTube Data API v3' WHERE kind = 'youtube'`
    ).bind(Number(st.subscriberCount) || 0, Number(st.viewCount) || 0, eng28, in14.length,
      last && last.at ? last.at : null, last && last.title ? last.title : null,
      last && last.id ? 'https://www.youtube.com/watch?v=' + last.id : null, at).run();
    return { ok: true, subscribers: Number(st.subscriberCount) || 0, views: Number(st.viewCount) || 0,
      videos: vids.length, posts14: in14.length, eng28, last_post_at: last && last.at };
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 200);
    await env.DB.prepare("UPDATE assets SET health = 'error', note = ?, checked_at = ? WHERE kind = 'youtube'").bind(msg, at).run().catch(() => {});
    return { ok: false, reason: msg };
  }
}

async function noteCheck(env, r) {
  try {
    await env.DB.prepare(
      `INSERT INTO check_latest (scope, ref, page, item_id, platform, followers, views, reactions, comments, shares, checked_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(scope, ref) DO UPDATE SET
         prev_followers = CASE WHEN excluded.followers IS NOT NULL THEN check_latest.followers ELSE check_latest.prev_followers END,
         prev_views = CASE WHEN excluded.views IS NOT NULL THEN check_latest.views ELSE check_latest.prev_views END,
         prev_reactions = CASE WHEN excluded.reactions IS NOT NULL THEN check_latest.reactions ELSE check_latest.prev_reactions END,
         prev_comments = CASE WHEN excluded.comments IS NOT NULL THEN check_latest.comments ELSE check_latest.prev_comments END,
         prev_shares = CASE WHEN excluded.shares IS NOT NULL THEN check_latest.shares ELSE check_latest.prev_shares END,
         prev_at = CASE WHEN excluded.checked_at IS NOT NULL THEN check_latest.checked_at ELSE check_latest.prev_at END,
         page = COALESCE(excluded.page, check_latest.page),
         item_id = COALESCE(excluded.item_id, check_latest.item_id),
         platform = COALESCE(excluded.platform, check_latest.platform),
         followers = COALESCE(excluded.followers, check_latest.followers),
         views = COALESCE(excluded.views, check_latest.views),
         reactions = COALESCE(excluded.reactions, check_latest.reactions),
         comments = COALESCE(excluded.comments, check_latest.comments),
         shares = COALESCE(excluded.shares, check_latest.shares),
         checked_at = excluded.checked_at`
    ).bind(r.scope, r.ref, r.page == null ? null : r.page, r.item_id == null ? null : r.item_id, r.platform == null ? null : r.platform,
           r.followers == null ? null : r.followers, r.views == null ? null : r.views, r.reactions == null ? null : r.reactions,
           r.comments == null ? null : r.comments, r.shares == null ? null : r.shares, r.checked_at).run();
  } catch (e) { /* الفحص مايقفش لو الجدول لسه مش جاهز */ }
}
async function ensureCheckLatest(env) {
  if (CHECK_LATEST_READY) return;
  CHECK_LATEST_READY = true;
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS check_latest_meta (one INTEGER PRIMARY KEY, filled_at TEXT)').run();
    const done = await env.DB.prepare('SELECT filled_at FROM check_latest_meta WHERE one = 1').first();
    if (done && done.filled_at) return;
    // آخر قيمة غير فاضية لكل عمود على حدة — مش آخر صف، لأن الفحص الفاشل بيكتب NULL.
    const sub = (col) => `(SELECT i.${col} FROM item_checks i WHERE i.scope = t.scope AND i.ref = t.ref AND i.${col} IS NOT NULL ORDER BY i.checked_at DESC LIMIT 1)`;
    await env.DB.prepare(
      `INSERT OR REPLACE INTO check_latest (scope, ref, page, item_id, platform, followers, views, reactions, comments, shares, checked_at)
       SELECT t.scope, t.ref, ${sub('page')}, ${sub('item_id')}, ${sub('platform')}, ${sub('followers')}, ${sub('views')},
              ${sub('reactions')}, ${sub('comments')}, ${sub('shares')},
              (SELECT MAX(i.checked_at) FROM item_checks i WHERE i.scope = t.scope AND i.ref = t.ref)
         FROM (SELECT DISTINCT scope, ref FROM item_checks) t`).run();
    await env.DB.prepare(
      `UPDATE check_latest SET
         prev_followers = (SELECT i.followers FROM item_checks i WHERE i.scope = check_latest.scope AND i.ref = check_latest.ref AND i.followers IS NOT NULL AND i.checked_at < check_latest.checked_at ORDER BY i.checked_at DESC LIMIT 1),
         prev_views = (SELECT i.views FROM item_checks i WHERE i.scope = check_latest.scope AND i.ref = check_latest.ref AND i.views IS NOT NULL AND i.checked_at < check_latest.checked_at ORDER BY i.checked_at DESC LIMIT 1),
         prev_reactions = (SELECT i.reactions FROM item_checks i WHERE i.scope = check_latest.scope AND i.ref = check_latest.ref AND i.reactions IS NOT NULL AND i.checked_at < check_latest.checked_at ORDER BY i.checked_at DESC LIMIT 1),
         prev_comments = (SELECT i.comments FROM item_checks i WHERE i.scope = check_latest.scope AND i.ref = check_latest.ref AND i.comments IS NOT NULL AND i.checked_at < check_latest.checked_at ORDER BY i.checked_at DESC LIMIT 1),
         prev_shares = (SELECT i.shares FROM item_checks i WHERE i.scope = check_latest.scope AND i.ref = check_latest.ref AND i.shares IS NOT NULL AND i.checked_at < check_latest.checked_at ORDER BY i.checked_at DESC LIMIT 1),
         prev_at = (SELECT MAX(i.checked_at) FROM item_checks i WHERE i.scope = check_latest.scope AND i.ref = check_latest.ref AND i.checked_at < check_latest.checked_at)`).run();
    await env.DB.prepare('INSERT INTO check_latest_meta (one, filled_at) VALUES (1, ?) ON CONFLICT(one) DO UPDATE SET filled_at = excluded.filled_at').bind(now()).run();
  } catch (e) { CHECK_LATEST_READY = false; }
}

// ---------- استوديو المونتاج: المشاريع تُحفظ في D1 ----------
let STUDIO_READY = false;
function base64Of(buf) {
  const bytes = new Uint8Array(buf);
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(out);
}

async function ensureStudio(env) {
  if (STUDIO_READY) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS studio_projects (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       name TEXT NOT NULL,
       owner_id INTEGER,
       preview_name TEXT,
       status TEXT NOT NULL DEFAULT 'draft',
       created_at TEXT NOT NULL,
       updated_at TEXT NOT NULL)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS studio_scenes (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       project_id INTEGER NOT NULL,
       position INTEGER NOT NULL,
       title TEXT,
       text TEXT,
       created_at TEXT NOT NULL)`
  ).run();
  // مقطع المشهد من الفيديو المحمّل: بداية ونهاية بالثواني (اختياري).
  for (const col of ['clip_start REAL', 'clip_end REAL']) {
    try { await env.DB.prepare('ALTER TABLE studio_scenes ADD COLUMN ' + col).run(); } catch (e) { /* موجود بالفعل */ }
  }
  // إعدادات الإخراج واللوجو بتتحفظ مع المشروع نفسه، مش في المتصفح.
  for (const col of ['size TEXT', 'audio TEXT', 'logo TEXT', 'page_id TEXT', 'page_name TEXT', 'watermark INTEGER', 'subtitles INTEGER']) {
    try { await env.DB.prepare('ALTER TABLE studio_projects ADD COLUMN ' + col).run(); } catch (e) { /* موجود بالفعل */ }
  }
  // لوجو لكل صفحة: الافتراضي صورتها الحقيقية من فيسبوك، واللي يرفعه المستخدم يغلبها.
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS page_logos (
       page_id TEXT PRIMARY KEY, logo TEXT, updated_at TEXT NOT NULL)`
  ).run();
  STUDIO_READY = true;
}
async function createStudioProject(env, me, name) {
  const t = now();
  const r = await env.DB.prepare(
    'INSERT INTO studio_projects (name, owner_id, status, created_at, updated_at) VALUES (?,?,?,?,?)'
  ).bind(name, me.id, 'draft', t, t).run();
  const id = r.meta.last_row_id;
  const def = [['مقدمة', ''], ['المشهد الرئيسي', ''], ['الخاتمة', '']];
  for (let i = 0; i < def.length; i++) {
    await env.DB.prepare('INSERT INTO studio_scenes (project_id, position, title, text, created_at) VALUES (?,?,?,?,?)')
      .bind(id, i, def[i][0], def[i][1], t).run();
  }
  await audit(env, me.email, 'studio.create', 'studio_projects', id, name);
  return id;
}

// ---------- فيسبوك: رمز المستخدم على الخادم فقط، وتوكنات الصفحات في الذاكرة ----------
const FB_API = 'https://graph.facebook.com/v21.0';
const FB_TTL_MS = 60000;
let FB_CACHE = { at: 0, data: null };
// يجيب صفحات المستخدم بصلاحياتها من /me/accounts. توكنات الصفحات تفضل في الذاكرة
// لمدة دقيقة ولا تُحفظ في D1 ولا تُرجَّع للمتصفح.
async function fbAccounts(env, force) {
  const token = env.FB_USER_TOKEN || '';
  if (!token) return { ok: false, reason: 'مفيش رمز فيسبوك مضبوط على الخادم (FB_USER_TOKEN)', pages: [] };
  if (!force && FB_CACHE.data && Date.now() - FB_CACHE.at < FB_TTL_MS) return FB_CACHE.data;
  try {
    const r = await fetch(FB_API + '/me/accounts?fields=id,name,access_token,tasks,verification_status,picture.type(large){url},cover{source}&limit=100&access_token=' + encodeURIComponent(token));
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      const res = { ok: false, reason: 'فيسبوك رفض الطلب: ' + String((j.error && j.error.message) || r.status), pages: [] };
      FB_CACHE = { at: Date.now(), data: res };
      return res;
    }
    const pages = (j.data || []).map((p) => ({
      id: String(p.id), name: String(p.name || ''), tasks: p.tasks || [],
      can_post: (p.tasks || []).includes('CREATE_CONTENT'), access_token: p.access_token || null,
      picture: (p.picture && p.picture.data && p.picture.data.url) || null,
      cover: (p.cover && p.cover.source) || null,
      verified: String(p.verification_status || '') === 'blue_verified',
      verification_status: p.verification_status || null,
    }));
    const res = { ok: true, reason: null, pages };
    FB_CACHE = { at: Date.now(), data: res };
    return res;
  } catch (e) {
    return { ok: false, reason: 'تعذّر الوصول لفيسبوك: ' + String((e && e.message) || e), pages: [] };
  }
}

// ---------- اقتراحات مجانية من النص نفسه: بلا مفتاح وبلا تكلفة ----------
const AR_STOP = new Set(['من','في','على','عن','إلى','الي','ان','أن','إن','كان','كانت','يكون','هذا','هذه','ذلك','تلك','التي','الذي','اللي','اللى','مع','بعد','قبل','بين','حتى','كل','بعض','ما','لا','لم','لن','قد','هو','هي','هم','هن','انا','أنا','انت','أنت','نحن','كما','لكن','او','أو','ثم','عند','منذ','خلال','حول','ضد','دون','فوق','تحت','امام','أمام','خلف','ايضا','أيضا','فقط','جدا','غير','سوف','تم','يتم','وقد','وكان','وقال','قال','وأضاف','أضاف','دي','ده','دى','عشان','بس','كمان','بردو','النهاردة','النهارده','امبارح','إمبارح','دلوقتي','انه','إنه','عليه','عليها','فيه','فيها','منه','منها','بيه','بيها','لحد','لما','واحد','اتنين','اول','أول','اخر','آخر','جديد','جديدة','تانية','تاني','قراءة','سجل','سجلت','أعلن','اعلن','أعلنت','قال','قالت','أكد','اكد','أكدت','كشف','كشفت','أشار','اشار','أوضح','اوضح','شهد','بلغ','بلغت','وصل','وصلت','أضاف','اضاف','بحسب','حسب','وفق','وفقا','وفقاً','مصادر','مصدر','صورة','صور','فيديو','تفاصيل','بيان','تصريح','تصريحات']);
const AR_CATS = [
  { key: 'اقتصاد', words: ['سعر','أسعار','اسعار','دولار','جنيه','ذهب','فضة','بورصة','تضخم','بنك','البنوك','استيراد','تصدير','طن','سلعة','السوق','تجار','الجملة','القطاعي','كيلو','شيكارة','العملة','الدولار','الذهب'] },
  { key: 'رياضة', words: ['مباراة','فريق','هدف','أهداف','الدوري','لاعب','الأهلي','الزمالك','بيراميدز','الاتحاد','كأس','منتخب','مدرب','تدريب','ملعب','بطولة'] },
  { key: 'سياسة', words: ['الحكومة','البرلمان','النواب','قرار','وزير','الوزراء','رئيس','محافظ','انتخابات','حزب','أمن','شرطة','مجلس'] },
  { key: 'محليات', words: ['المحلة','الغربية','طنطا','الحي','مجلس المدينة','كوبري','شارع','مياه','صرف','كهرباء','المحافظة'] },
  { key: 'صحة', words: ['مستشفى','صحة','مرض','دواء','لقاح','إصابة','وفاة','علاج','أطباء','وباء'] },
  { key: 'تعليم', words: ['مدرسة','جامعة','طلاب','امتحان','تعليم','الثانوية','نتيجة','الترم'] },
  { key: 'تكنولوجيا', words: ['تطبيق','إنترنت','هاتف','ذكاء','تقنية','منصة','موقع'] },
];
function arNorm(x) {
  return String(x || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه');
}
function freeSuggest(rawText, pageName) {
  const text = String(rawText || '').replace(/\r/g, '').trim();
  const clean = text.replace(/https?:\/\/\S+/g, ' ').replace(/[#@]\S+/g, ' ');
  const norm = arNorm(clean);
  const sentences = clean.split(/[.!؟?\n]+/).map((x) => x.trim()).filter((x) => x.length > 1);
  const head = clean.slice(0, 140);
  const freq = new Map();
  const display = new Map();
  const firstSentence = sentences[0] || '';
  (clean.match(/[\u0621-\u064A]{3,}/g) || []).forEach((w0) => {
    if (AR_STOP.has(w0)) return;
    const w = w0.replace(/^[وف]/, '');
    if (AR_STOP.has(w)) return;
    const bare = w.replace(/^ال/, '');
    const n = arNorm(bare);
    if (n.length < 3 || AR_STOP.has(n)) return;
    let weight = 1;
    if (firstSentence.includes(w0)) weight += 1.2;
    if (clean.slice(0, 60).includes(w0)) weight += 1.5;
    if (/^[لبك]/.test(w0) && w0.length > 4) weight *= 0.55;
    freq.set(n, (freq.get(n) || 0) + weight);
    if (!display.has(n) || w0.length > display.get(n).length) display.set(n, w);
  });
  const keywords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 10)
    .map(([n]) => display.get(n));
  let cat = null;
  let catHits = 0;
  AR_CATS.forEach((c) => {
    const hits = c.words.filter((w) => norm.includes(arNorm(w))).length;
    if (hits > catHits) { catHits = hits; cat = c.key; }
  });
  const cut = (str, n) => {
    const t = String(str || '').trim().replace(/[،,;؛:\s]+$/, '');
    if (t.length <= n) return t;
    const h = t.slice(0, n);
    const k = h.lastIndexOf(' ');
    return (k > 20 ? h.slice(0, k) : h).trim() + '…';
  };
  const score = (str) => keywords.reduce((n, k) => n + (arNorm(str).includes(arNorm(k)) ? 1 : 0), 0);
  const best = sentences.slice().sort((a, b) => score(b) - score(a))[0] || '';
  const numSentence = sentences.find((x) => /[0-9٠-٩]/.test(x)) || '';
  const titles = [];
  const base = (t) => String(t || '').replace(/…$/, '').trim();
  const pushTitle = (t) => {
    const v = cut(t, 62);
    if (v.length < 13) return;
    if (titles.some((x) => base(x) === base(v) || base(x).indexOf(base(v)) === 0 || base(v).indexOf(base(x)) === 0)) return;
    titles.push(v);
  };
  pushTitle(sentences[0] || '');
  pushTitle(best);
  if (numSentence) pushTitle(numSentence);
  const headKw = keywords.filter((k) => firstSentence.indexOf(k) >= 0);
  const pick = headKw.length >= 2 ? headKw : keywords;
  if (cat && pick.length >= 2) pushTitle(cat + ': ' + pick.slice(0, 3).join(' و '));
  if (pick.length >= 2) pushTitle(pick[0] + ' و' + pick[1] + (cat ? ' — ' + cat : ''));
  if (pick.length >= 1 && numSentence) pushTitle(pick[0] + ' النهاردة — ' + (cat || 'خبر'));
  const tags = [];
  const addTag = (t) => {
    const v = '#' + String(t).replace(/[\s#]+/g, '_').replace(/[^\u0621-\u064A0-9A-Za-z_]/g, '');
    if (v.length > 3 && !tags.includes(v)) tags.push(v);
  };
  if (cat) addTag(cat);
  keywords.slice(0, 8).forEach(addTag);
  if (pageName) addTag(String(pageName).trim().split(/\s+/).slice(0, 2).join('_'));
  ['المحلة', 'الغربية', 'طنطا', 'القاهرة', 'الجيزة', 'مصر'].forEach((pl) => { if (clean.includes(pl)) addTag(pl); });
  const warnings = [];
  if (text.length > 500) warnings.push('النص ' + text.length + ' حرف: فيسبوك هيخفي الباقي ورا «شوف المزيد».');
  if (!/https?:\/\//.test(text)) warnings.push('مفيش رابط مصدر في النص.');
  if ((text.match(/#/g) || []).length > 5) warnings.push('أكتر من ٥ هاشتاجات بيقلل الوصول.');
  if (!/[0-9٠-٩]/.test(text) && /سعر|أسعار|اسعار|جنيه/.test(text)) warnings.push('الكلام عن أسعار من غير أرقام.');
  if (/!{2,}/.test(text)) warnings.push('علامات تعجب مكررة بتخلي النص شكله إعلاني.');
  return {
    titles: titles.slice(0, 6),
    hashtags: tags.slice(0, 12),
    summary: cut(sentences.slice(0, 2).join('. '), 220),
    category: cat,
    keywords: keywords.slice(0, 8),
    warnings,
  };
}

// ---------- إنشاء منشور مباشر من الصفحة: نص / صور / فيديو ----------
// عمودان جديدان لجدولة فيسبوك. بنضيفهم بهدوء عشان الجداول القديمة تكمل.
async function ensureQueueCols(env) {
  for (const sql of ['ALTER TABLE publish_queue ADD COLUMN fb_post_id TEXT', 'ALTER TABLE publish_queue ADD COLUMN mode TEXT']) {
    try { await env.DB.prepare(sql).run(); } catch (_) { /* موجود بالفعل */ }
  }
}

// «موعد القاهرة» (سنة-شهر-يومTساعة:دقيقة) -> ثواني يونكس. بنسأل Intl عن فرق القاهرة في اللحظة دي
// بدل ما نفترض +٢، عشان التوقيت الصيفي المصري بيتغيّر.
function cairoToUnix(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(local || '').trim());
  if (!m) return null;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  let guess = naive;
  for (let i = 0; i < 3; i++) {
    const g = {};
    for (const part of fmt.formatToParts(new Date(guess))) g[part.type] = part.value;
    const asUtc = Date.UTC(+g.year, +g.month - 1, +g.day, (+g.hour) % 24, +g.minute, +g.second);
    guess += naive - asUtc;
  }
  return Math.floor(guess / 1000);
}

async function fbTarget(env, dest) {
  const a = await safeFirst(env, 'SELECT url FROM assets WHERE key = ?', ASSET_LINK[dest.key] || '');
  const pid = pageIdOf(a && a.url) || pageIdOf(dest.url);
  if (!pid) return { error: 'الصفحة مالهاش معرّف في D1، فمش ممكن النشر عليها', status: 409 };
  const acct = await fbAccounts(env);
  if (!acct.ok) return { error: acct.reason || 'تعذّر قراءة صفحات فيسبوك', status: 503 };
  const page = acct.pages.find((p) => p.id === pid) || null;
  if (!page) return { error: 'الصفحة مش ظاهرة في /me/accounts بالرمز الحالي، فمش ممكن النشر عليها', status: 409 };
  if (!page.can_post || !page.access_token) return { error: 'الرمز مالوش صلاحية CREATE_CONTENT على الصفحة دي', status: 409 };
  return { page, pid };
}

// أثر تشخيصي قصير: كل خطوة في النشر تتسجل عشان لو الطلب اتقطع نعرف وقف فين.
async function fbTrace(env, email, step, detail) {
  try { await audit(env, email, 'compose.trace', 'platform', null, step + (detail ? ' ' + detail : '')); } catch (e) {}
}

async function composeItem(env, me, dest, kind, title, text, ck) {
  const cols = 'destination_id, kind, title, body, status, current_version, created_by, created_at, updated_at';
  try {
    const r = await env.DB.prepare('INSERT INTO content_items (' + cols + ', client_key) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(dest.id, kind, title, text, 'draft', 1, me.id, now(), now(), ck || null).run();
    return r.meta.last_row_id;
  } catch (e) {
    const r = await env.DB.prepare('INSERT INTO content_items (' + cols + ') VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(dest.id, kind, title, text, 'draft', 1, me.id, now(), now()).run();
    return r.meta.last_row_id;
  }
}

// النشر المباشر: ضغطة المالك على منشوره هي الموافقة نفسها. أي دور تاني (محرر) ممنوع من
// النشر المباشر على وجهة بتتطلب موافقة، ويمر بمسار المحتوى والموافقة العادي.
function composeBlocked(me, dest) {
  if (me.role === 'owner') return null;
  if (Number(dest.approval_required) === 0) return null;
  return 'الوجهة دي بتتطلب موافقة المالك. النشر المباشر للمالك بس، والمحرر يرسل المحتوى للموافقة.';
}

// ضغطة النشر من المالك على منشوره هي الموافقة نفسها: بنسجّلها مع النشر.
async function composeDone(env, me, dest, itemId, extId, fbUrl, via) {
  await env.DB.prepare('INSERT INTO approvals (item_id, version, decision, reason, decided_by) VALUES (?,?,?,?,?)')
    .bind(itemId, 1, 'approved', 'نشر مباشر من ' + (me.role === 'owner' ? 'المالك' : 'دور ' + me.role) + ' (' + via + ')', me.id).run();
  await env.DB.prepare('UPDATE content_items SET status = ?, updated_at = ? WHERE id = ?').bind('published', now(), itemId).run();
  const r = await env.DB.prepare('INSERT INTO posts (item_id, destination_id, version, external_id, url, published_by) VALUES (?,?,?,?,?,?)')
    .bind(itemId, dest.id, 1, String(extId), fbUrl, me.id).run();
  await audit(env, me.email, 'content.compose_publish', 'content_items', itemId, dest.key + ' ' + via + ' ' + extId);
  return r.meta.last_row_id;
}

async function composeFailed(env, me, dest, itemId, reason, via) {
  await env.DB.prepare('UPDATE content_items SET status = ?, updated_at = ? WHERE id = ?').bind('rejected', now(), itemId).run();
  await env.DB.prepare('INSERT INTO posts (item_id, destination_id, version, published_by, status) VALUES (?,?,?,?,?)')
    .bind(itemId, dest.id, 1, me.id, 'failed').run();
  await audit(env, me.email, 'content.compose_failed', 'content_items', itemId, via + ': ' + String(reason).slice(0, 180));
}

async function userFromRequest(env, request) {
  const header = request.headers.get('authorization') || '';
  const m = header.match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (!m) return null;
  const hash = await sha256hex(m[1]);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.active, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
  )
    .bind(hash)
    .first();
  if (!row || !row.active) return null;
  const expiresAt = new Date(row.expires_at).getTime();
  if (expiresAt < Date.now()) return null;
  // تجديد انزلاقي: ما دام يستخدم المنصة تبقى الجلسة ممتدة، فلا يعود إلى شاشة الدخول.
  if (expiresAt - Date.now() < SESSION_MS / 2) {
    const next = new Date(Date.now() + SESSION_MS).toISOString();
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(next, hash).run();
    row.expires_at = next;
  }
  return { user: row, tokenHash: hash };
}

const now = () => new Date().toISOString();
// now() بيرجّع ISO فيه T وZ، وبعض الصفوف القديمة فيها مسافة. الدالة دي بتفهم الشكلين،
// وأي حساب وقت بيعتمد عليها بدل ما نفترض شكل واحد (الافتراض الغلط كان بيخلي المقارنات ترجع NaN).
function parseTs(x) {
  const v = String(x || '').trim();
  if (!v) return NaN;
  if (/[zZ]$/.test(v) || /[+-]\d{2}:?\d{2}$/.test(v)) return Date.parse(v);
  return Date.parse(v.replace(' ', 'T') + 'Z');
}

// سجل الوحدات الخمس والثلاثين من توجيه المالك (٢:١٥ ص). كل وحدة: شغالة بسطح حقيقي،
// أو «غير مفعّل» مع الشيء الواحد المطلوب لتشغيلها. لا عدّاد بلا سطح.
const INTEL_MODULES = [
  { n: 1, ar: 'لوحة مرصد', state: 'live', surface: '#/assets' },
  { n: 2, ar: 'الاستخبارات الإعلامية', state: 'live', surface: '#/intel' },
  { n: 3, ar: 'التنبيهات', state: 'off', need: 'قناة إشعار مربوطة بالعامل (بريد أو تيليجرام)؛ دلوقتي التنبيهات بتتجمّع في ملف خارجي بس.' },
  { n: 4, ar: 'غرفة الأخبار', state: 'live', surface: '#/content' },
  { n: 5, ar: 'المساعد الذكي ومساعد التحرير', state: 'live', surface: '#/content' },
  { n: 6, ar: 'مركز الإبداع', state: 'off', need: 'حساب Canva أو CapCut، أو رفع ملفات جاهزة يدويًا.' },
  { n: 7, ar: 'التواصل الاجتماعي', state: 'live', surface: '#/assets' },
  { n: 8, ar: 'التحليلات وتحليلات المنشورات', state: 'live', surface: '#/numbers' },
  { n: 9, ar: 'مركز الحسابات', state: 'off', need: 'صلاحية نشر (Graph API) لكل صفحة؛ القراءة شغالة، النشر لأ.' },
  { n: 10, ar: 'الأرشيف', state: 'live', surface: '#/content' },
  { n: 11, ar: 'المهام والإجراءات', state: 'live', surface: '#/tasks' },
  { n: 12, ar: 'إدارة الهوية', state: 'off', need: 'ملفات الهوية (شعار وألوان وخطوط) معتمدة منك.' },
  { n: 13, ar: 'العلامة المائية الآلية', state: 'off', need: 'ffmpeg على سيرفر دائم؛ العامل مابيشغّلش ffmpeg.' },
  { n: 14, ar: 'الأجندة التحريرية', state: 'off', need: 'موافقتك على جدول نشر ثابت (أيام وساعات لكل صفحة).' },
  { n: 15, ar: 'رادار الترند', state: 'live', surface: '#/intel' },
  { n: 16, ar: 'إدارة سير العمل', state: 'off', need: 'أدوار تانية (محرر ومراجع)؛ مفيش غير حساب المالك.' },
  { n: 17, ar: 'مكتبة الوسائط', state: 'off', need: 'تخزين دائم للملفات (R2)؛ الملفات دلوقتي على جهاز واحد بس.' },
  { n: 18, ar: 'إدارة المجتمع', state: 'live', surface: '#/intel' },
  { n: 19, ar: 'مركز التقارير', state: 'off', need: 'تحديد التقارير المطلوبة ودوريتها منك.' },
  { n: 20, ar: 'مركز الموافقات', state: 'live', surface: '#/agenda' },
  { n: 21, ar: 'جهات الاتصال', state: 'off', need: 'دفتر جهات؛ مفيش بيانات جهات محفوظة.' },
  { n: 22, ar: 'قاعدة المعرفة والرسم المعرفي', state: 'live', surface: '#/intel' },
  { n: 23, ar: 'مركز الأمان ومفاتيح المرور', state: 'live', surface: '#/settings' },
  { n: 24, ar: 'التكاملات', state: 'off', need: 'مفاتيح كل خدمة عايز توصلها (بتتخزن في الخزنة، مش في الكود).' },
  { n: 25, ar: 'مراقبة المنافسين', state: 'off', need: 'تحديد المنافسين ومصادرهم.' },
  { n: 26, ar: 'إدارة SEO', state: 'off', need: 'بيانات الموقع والكلمات المفتاحية.' },
  { n: 27, ar: 'طابور النشر', state: 'live', surface: '#/agenda' },
  { n: 28, ar: 'مراقبة الأزمات', state: 'off', need: 'تعريف الأزمة والعتبات اللي تنبّه عليها.' },
  { n: 29, ar: 'النسخ الاحتياطي', state: 'off', need: 'مساحة نسخ احتياطي معتمدة.' },
  { n: 30, ar: 'صحة النظام', state: 'live', surface: '#/settings' },
  { n: 31, ar: 'ملف القصة', state: 'off', need: 'تجميع القصص المتشابهة في قصة واحدة بدل الخيوط الحالية.' },
  { n: 32, ar: 'محرك العلامات المتعددة', state: 'off', need: 'تخصيص لكل علامة (مرصد، بتوقيت المحلة، By The Way).' },
  { n: 33, ar: 'الاتفاقيات والسياسات', state: 'off', need: 'نصوص الاتفاقيات والسياسات اللي تعتمدها.' },
  { n: 34, ar: 'مكتب التحقيقات', state: 'live', surface: '#/intel' },
  { n: 35, ar: 'فحص الوسائط والبصمات الرقمية', state: 'live', surface: '#/intel' },
  { n: 36, ar: 'فجوات التغطية والمتابعات', state: 'live', surface: '#/intel' },
  { n: 37, ar: 'البحث الموحد المتقدم', state: 'live', surface: '#/search' },
];


// ===== جداول الوحدات =====
// D1 لا يدعم CREATE TRIGGER، والقواعد الحقيقية في الشيفرة. هذه الجداول تُنشأ عند أول
// طلب في كل نسخة من العامل، فلا تحتاج خطوة نشر يدوية.
let INTEL_WARNINGS_READY = false;
async function ensureIntelWarnings(env) {
  if (INTEL_WARNINGS_READY) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
      keywords TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_topic_items (
      topic_id INTEGER NOT NULL REFERENCES intel_topics(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
      linked_by TEXT NOT NULL, linked_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY(topic_id,item_id)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS early_warnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT, topic_id INTEGER NOT NULL REFERENCES intel_topics(id),
      level TEXT NOT NULL CHECK(level IN ('LOW','MEDIUM','HIGH','CRITICAL')),
      score REAL NOT NULL, confidence REAL NOT NULL, headline TEXT NOT NULL,
      dedupe_key TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review','confirmed','dismissed')),
      reviewed_by TEXT, reviewed_at TEXT, review_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS warning_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT, warning_id INTEGER NOT NULL REFERENCES early_warnings(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, ref TEXT, detail TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_topic_items_item ON intel_topic_items(item_id)'),
    // عدّاد المواد لكل موضوع بيتحسب لكل صف في /api/intel/topics؛ الفهرس ده بيخلي العدّاد
    // يقرا مدخلات الموضوع بس بدل مسح الجدول كله.
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_topic_items_topic ON intel_topic_items(topic_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS early_warnings_status ON early_warnings(status,created_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS warning_evidence_warning ON warning_evidence(warning_id)')
  ]);
  INTEL_WARNINGS_READY = true;
}

let INTEL_GRAPH_READY = false;
async function ensureIntelGraph(env) {
  if (INTEL_GRAPH_READY) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_graph_entities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK(kind IN ('person','organization','location','event','story','source')),
      name TEXT NOT NULL, aliases TEXT NOT NULL DEFAULT '', notes TEXT,
      merged_into INTEGER REFERENCES intel_graph_entities(id),
      created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(kind,name)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_graph_entity_review (
      entity_id INTEGER PRIMARY KEY REFERENCES intel_graph_entities(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review','accepted','rejected')),
      reviewed_by TEXT, reviewed_at TEXT, review_note TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_graph_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_id INTEGER NOT NULL REFERENCES intel_graph_entities(id) ON DELETE CASCADE,
      item_id INTEGER REFERENCES content_items(id) ON DELETE SET NULL,
      source_url TEXT, excerpt TEXT, created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK(item_id IS NOT NULL OR source_url IS NOT NULL)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_graph_mentions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_id INTEGER NOT NULL REFERENCES intel_graph_entities(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
      surface TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(entity_id,item_id,surface)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_graph_relationships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_id INTEGER NOT NULL REFERENCES intel_graph_entities(id),
      to_id INTEGER NOT NULL REFERENCES intel_graph_entities(id),
      kind TEXT NOT NULL, evidence_url TEXT, evidence_item_id INTEGER REFERENCES content_items(id),
      evidence_note TEXT, status TEXT NOT NULL DEFAULT 'pending_review'
        CHECK(status IN ('pending_review','accepted','rejected')),
      created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_by TEXT, reviewed_at TEXT, review_note TEXT,
      CHECK(evidence_url IS NOT NULL OR evidence_item_id IS NOT NULL)
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_graph_entities_kind ON intel_graph_entities(kind,merged_into)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_graph_rel_from ON intel_graph_relationships(from_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_graph_rel_to ON intel_graph_relationships(to_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_graph_mentions_item ON intel_graph_mentions(item_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_graph_evidence_entity ON intel_graph_evidence(entity_id)')
  ]);
  INTEL_GRAPH_READY = true;
}

let INTEL_CASES_READY = false;
async function ensureIntelCases(env) {
  if (INTEL_CASES_READY) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS investigation_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL, summary TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','active','dormant','closed')),
      sensitivity TEXT NOT NULL DEFAULT 'restricted' CHECK(sensitivity IN ('internal','restricted','confidential')),
      owner INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')), closed_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS investigation_members (
      case_id INTEGER NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id), role TEXT NOT NULL DEFAULT 'collaborator'
        CHECK(role IN ('owner','collaborator','viewer')),
      added_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(case_id,user_id)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS investigation_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('document','link','photo','video','note','interview')),
      ref TEXT, description TEXT NOT NULL, protected_source INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT, added_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS investigation_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
      body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','answered','dropped')),
      answer TEXT, answered_by INTEGER REFERENCES users(id), answered_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS investigation_timeline (
      id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL REFERENCES investigation_cases(id) ON DELETE CASCADE,
      at_time TEXT NOT NULL, body TEXT NOT NULL, evidence_id INTEGER REFERENCES investigation_evidence(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS investigation_access_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL, user_id INTEGER,
      action TEXT NOT NULL, allowed INTEGER NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_case_members_user ON investigation_members(user_id,case_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_case_evidence_case ON investigation_evidence(case_id,protected_source)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_case_access_log ON investigation_access_log(case_id,at)')
  ]);
  INTEL_CASES_READY = true;
}

let INTEL_FORENSICS_READY = false;
async function ensureIntelForensics(env) {
  if (INTEL_FORENSICS_READY) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS media_forensic_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER REFERENCES content_items(id) ON DELETE SET NULL,
      source_path TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('image','video','other')),
      sha256 TEXT NOT NULL, byte_size INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'done'
        CHECK(status IN ('queued','done','failed')), failure TEXT, created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')), completed_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS media_analysis_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL REFERENCES media_forensic_jobs(id) ON DELETE CASCADE,
      method TEXT NOT NULL, result TEXT NOT NULL, confidence REAL, limitations TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS media_forensic_reviews (
      job_id INTEGER PRIMARY KEY REFERENCES media_forensic_jobs(id) ON DELETE CASCADE,
      note TEXT NOT NULL, reviewed_by INTEGER REFERENCES users(id),
      reviewed_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_forensic_jobs_item ON media_forensic_jobs(item_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_forensic_jobs_hash ON media_forensic_jobs(sha256)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_forensic_results_job ON media_analysis_results(job_id)')
  ]);
  INTEL_FORENSICS_READY = true;
}

let INTEL_COVERAGE_READY = false;
async function ensureIntelCoverage(env) {
  if (INTEL_COVERAGE_READY) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_coverage_gaps (
      id INTEGER PRIMARY KEY AUTOINCREMENT, topic_id INTEGER NOT NULL REFERENCES intel_topics(id),
      window_hours INTEGER NOT NULL, external_items INTEGER NOT NULL, external_sources INTEGER NOT NULL,
      our_items INTEGER NOT NULL DEFAULT 0, score REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','converted','dismissed')),
      dedupe_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now')), converted_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intel_followup_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER REFERENCES content_items(id) ON DELETE CASCADE,
      gap_id INTEGER REFERENCES intel_coverage_gaps(id) ON DELETE SET NULL,
      kind TEXT NOT NULL CHECK(kind IN ('question','missing_info','comment_request','assignment')),
      body TEXT NOT NULL, reason TEXT NOT NULL, assignee INTEGER REFERENCES users(id), due_on TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','sent','answered','closed')),
      response TEXT, created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')), closed_at TEXT,
      UNIQUE(item_id,kind,body)
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_coverage_status ON intel_coverage_gaps(status,score DESC)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS intel_followup_status ON intel_followup_tasks(status,due_on)')
  ]);
  INTEL_COVERAGE_READY = true;
}
let MODULES_READY = false;
async function ensureModules(env) {
  if (MODULES_READY) return;
  const t = [
    `CREATE TABLE IF NOT EXISTS intake (
       id INTEGER PRIMARY KEY, item_id INTEGER, url TEXT NOT NULL, platform TEXT NOT NULL, state TEXT NOT NULL,
       title TEXT, caption TEXT, publisher TEXT, published_at TEXT, thumbnail_url TEXT, media_path TEXT,
       media_bytes INTEGER, duration_seconds REAL, fetched_at TEXT, detail TEXT)`,
    `CREATE TABLE IF NOT EXISTS claims (
       id INTEGER PRIMARY KEY, item_id INTEGER, text TEXT NOT NULL, subject TEXT, predicate TEXT, object TEXT,
       status TEXT NOT NULL DEFAULT 'unverified', origin TEXT NOT NULL DEFAULT 'manual', confidence REAL,
       extracted_at TEXT, reviewed_by INTEGER, reviewed_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS claim_evidence (
       id INTEGER PRIMARY KEY, claim_id INTEGER NOT NULL, source_url TEXT NOT NULL, excerpt TEXT,
       stance TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'manual', added_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS claim_reviews (
       id INTEGER PRIMARY KEY AUTOINCREMENT, claim_id INTEGER NOT NULL, reviewer INTEGER,
       decision TEXT NOT NULL, note TEXT, at TEXT NOT NULL DEFAULT (datetime('now')))`,
    `CREATE TABLE IF NOT EXISTS rights (
       id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL, media_sha256 TEXT UNIQUE, item_id INTEGER,
       holder TEXT, basis TEXT, status TEXT NOT NULL DEFAULT 'pending', evidence_url TEXT, note TEXT,
       updated_at TEXT, updated_by INTEGER)`,
    `CREATE TABLE IF NOT EXISTS assets (
       id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, kind TEXT NOT NULL,
       url TEXT, followers INTEGER, eng28 INTEGER, views28 INTEGER, posts14 INTEGER, last_post_at TEXT,
       last_post_text TEXT, last_post_url TEXT, checked_at TEXT, health TEXT, note TEXT)`,
    `CREATE TABLE IF NOT EXISTS modules (
       id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, last_run_at TEXT,
       detail TEXT, count INTEGER, status TEXT, note TEXT)`,
    `CREATE TABLE IF NOT EXISTS tasks (
       id INTEGER PRIMARY KEY, item_id INTEGER, kind TEXT, body TEXT NOT NULL, reason TEXT, assignee INTEGER,
       due_on TEXT, status TEXT NOT NULL DEFAULT 'open', response TEXT, created_at TEXT, closed_at TEXT)`,
    `CREATE INDEX IF NOT EXISTS claims_item ON claims (item_id)`,
    `CREATE INDEX IF NOT EXISTS evidence_claim ON claim_evidence (claim_id)`,
    `CREATE INDEX IF NOT EXISTS intake_url ON intake (url)`,
    `CREATE TABLE IF NOT EXISTS intel_comments (
       id INTEGER PRIMARY KEY, page_key TEXT, message TEXT, likes INTEGER, replies INTEGER,
       created_at TEXT, hour INTEGER, polarity TEXT, category TEXT)`,
    `CREATE TABLE IF NOT EXISTS intel_stats (key TEXT PRIMARY KEY, payload TEXT, at TEXT)`,
    `CREATE TABLE IF NOT EXISTS price_points (
       kind TEXT NOT NULL, day TEXT NOT NULL, value REAL, unit TEXT, source TEXT, url TEXT, at TEXT,
       PRIMARY KEY (kind, day))`,
    `CREATE TABLE IF NOT EXISTS source_overrides (
       id INTEGER PRIMARY KEY AUTOINCREMENT, op TEXT NOT NULL, source_id INTEGER, payload TEXT, at TEXT, applied_at TEXT)`,
    // عدّاد قراءات D1 اليومي: صف واحد في اليوم، بيتكتب مرة كل دورة وما بيتقرأش كتير.
    `CREATE TABLE IF NOT EXISTS ops_meter (day TEXT PRIMARY KEY, rows_read INTEGER NOT NULL DEFAULT 0, updated_at TEXT)`,
    // عدّاد كلاودفلير لكل قاعدة: صف لكل (يوم، قاعدة) + صف مجموع الحساب. rows_read بيتسيب
    // NULL لما العدّاد ما يتقريش، عشان الغياب ما يتقريش كإنه صفر.
    `CREATE TABLE IF NOT EXISTS read_budget_daily (
       day TEXT NOT NULL, db TEXT NOT NULL, rows_read INTEGER, measured_at TEXT,
       window_start TEXT, window_end TEXT, source TEXT, state TEXT, note TEXT,
       PRIMARY KEY (day, db))`,
  ];
  await env.DB.batch(t.map((x) => env.DB.prepare(x)));
  try { await env.DB.prepare('ALTER TABLE posts ADD COLUMN deleted_at TEXT').run(); } catch (e) {}
  try { await env.DB.prepare('ALTER TABLE content_items ADD COLUMN client_key TEXT').run(); } catch (e) {}
  try { await env.DB.prepare('ALTER TABLE track_runs ADD COLUMN error TEXT').run(); } catch (e) {}
  // طابور المراجعة: إنشاؤه متسامح زي الأعمدة الجديدة، فلو حصة الكتابة مقفولة
  // ما بيوقفش تهيئة باقي المسارات، وبيتعاد في أول طلب بعد ما الحصة ترجع.
  try {
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS review_queue (
      id TEXT PRIMARY KEY, payload TEXT NOT NULL, state TEXT, source TEXT,
      created_at TEXT, updated_at TEXT)`).run();
  } catch (e) { console.error('review_queue init skipped: ' + String((e && e.message) || e)); }
  // تعبئة رجعية للتشغيلات القديمة اللي فشلت: النص موجود أصلاً في detail، فمنخترعش حاجة
  try { await env.DB.prepare("UPDATE track_runs SET error = detail WHERE error IS NULL AND ok = 0 AND detail IS NOT NULL AND detail <> ''").run(); } catch (e) {}
  MODULES_READY = true;
}



// ---------- التهيئة الأولى (self-init) ----------
// لا نطلب من المالك إعداد أسرار إضافية من الهاتف: إذا كانت القاعدة فارغة تماماً
// نطبّق المخطط والبذرة مرة واحدة عند أول طلب، ثم نتوقف. لا يُعاد أي شيء بعد ذلك.
// المخطط والبذرة بقوا جوه الحزمة (src/sql-bundle.js): مفيش أي طلب شبكة وقت التشغيل،
// ومفيش اعتماد على برانش متغيّر. أي ملف ناقص بيفشل بخطأ واضح بدل ما ينزّل من الإنترنت.
const grabSql = async (env, f) => {
  const text = SQL_FILES[f];
  if (typeof text !== 'string' || !text) throw new Error('missing bundled sql: ' + f);
  return text;
};
// التعليقات في المخطط عربية وفيها علامات اقتباس مفردة، فكانت تخلط عدّاد النصوص
// ويقسّم العبارات في منتصفها (فيصل «BEGIN» وحده إلى D1). نحذف التعليقات أولاً
// مع احترام النصوص، ثم نقسّم على الفواصل المنقوطة خارج النصوص.
const stripComments = (sql) => {
  let out = ''; let q = false; let i = 0;
  while (i < sql.length) {
    const ch = sql[i]; const nx = sql[i + 1];
    if (q) {
      out += ch;
      if (ch === "'") { if (nx === "'") { out += nx; i += 2; continue; } q = false; }
      i += 1; continue;
    }
    if (ch === "'") { q = true; out += ch; i += 1; continue; }
    if (ch === '-' && nx === '-') { while (i < sql.length && sql[i] !== '\n') i += 1; out += '\n'; continue; }
    if (ch === '/' && nx === '*') { i += 2; while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1; i += 2; continue; }
    out += ch; i += 1;
  }
  return out;
};
const splitSql = (sql) => {
  const src = stripComments(sql);
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      cur += ch;
      if (ch === "'") { if (src[i + 1] === "'") { cur += src[++i]; } else { q = false; } }
      continue;
    }
    if (ch === "'") { q = true; cur += ch; continue; }
    if (ch === ';') {
      const t = cur.trim();
      const isTrigger = /^create\s+trigger/i.test(t);
      if (t && (!isTrigger || /\bend$/i.test(t))) { out.push(t); cur = ''; } else { cur += ch; }
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};
// تنفيذ المخطط على دفعات، ولو دفعة فيها عبارة واحدة قديمة (زي ALTER TABLE لعمود موجود)
// ما نفشّلش التهيئة كلها: بنرجع ننفّذها واحدة واحدة ونتجاهل «الموجود بالفعل» بس.
const runSchemaTolerant = async (env, stmts) => {
  const skipped = [];
  for (let i = 0; i < stmts.length; i += 40) {
    const chunk = stmts.slice(i, i + 40);
    try {
      await env.DB.batch(chunk.map((s) => env.DB.prepare(s)));
      continue;
    } catch (_) { /* الدفعة فيها عبارة قديمة: نعيدها واحدة واحدة */ }
    for (const st of chunk) {
      try { await env.DB.prepare(st).run(); }
      catch (e) {
        const m = String((e && e.message) || e);
        if (/duplicate column name|already exists/i.test(m)) { skipped.push(m); continue; }
        throw e;
      }
    }
  }
  return skipped.length;
};
const applySchemaAndSeed = async (env) => {
  // D1 does not support CREATE TRIGGER (its parser reads the trigger body's BEGIN as a
  // transaction statement and refuses). The invariants those triggers express are enforced
  // in the service layer; here we skip them and report how many were skipped.
  const all = splitSql(await grabSql(env, '001_schema.sql'));
  const triggers = all.filter((s) => /^create\s+trigger/i.test(s));
  const schema = all.filter((s) => !/^create\s+trigger/i.test(s));
  await runSchemaTolerant(env, schema);
  const have = await env.DB.prepare('SELECT count(*) AS n FROM content_items').first();
  let seeded = 0;
  if (!have || !have.n) {
    const seed = splitSql(await grabSql(env, '002_seed.sql'));
    await runSchemaTolerant(env, seed);
    seeded = seed.length;
  }
  return { schema: schema.length, triggers_skipped: triggers.length, seeded };
};
let INIT_DONE = false;
async function ensureInit(env) {
  if (INIT_DONE) return null;
  try {
    await env.DB.prepare('SELECT 1 AS ok FROM users LIMIT 1').first();
    INIT_DONE = true;
    return null;
  } catch (e) {
    const m = String((e && e.message) || e);
    // «مفيش جدول» معناها قاعدة فاضية ونطبق المخطط. أي عطل تاني (حصة القراءة خلصت، شبكة، عمود)
    // مش معناه إن المخطط ناقص: ما نعيدش تطبيقه، وبنرجع خطأ واضح بدل ما نلف في حلقة فشل.
    if (!/no such table|no such column/i.test(m)) {
      const err = new Error(m);
      err.db_unavailable = true;
      throw err;
    }
    const r = await applySchemaAndSeed(env);
    INIT_DONE = true;
    return r;
  }
}

/* =========================================================================
   التتبع ورصد الأخبار والتنبؤ: الشغل كله من العامل نفسه ويتحفظ في D1.
   كل رقم في الجداول دي جاي من استدعاء حقيقي؛ اللي مابقاش متاح بيتسجل سببه.
   ========================================================================= */
const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const NEWS_PER_RUN = 10;
// ميزانية مرحلة الأخبار: لو خلصت، الدورة تكمل بمراحلها التانية والمصادر الباقية تتأجل
const NEWS_BUDGET_MS = 60000;
// ميزانية التجميع: المقارنة بين كل مادة وكل خيط هي اللي بتاكل الوقت، فبنقف ونسيب الباقي للدورة الجاية
const CLUSTER_BUDGET_MS = 20000;
const POSTS_PER_RUN = 15;

let TRACK_READY = false;
async function ensureTrack(env) {
  if (TRACK_READY) return;
  const ddl = [
    `CREATE TABLE IF NOT EXISTS item_checks (
       id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, ref TEXT NOT NULL, item_id INTEGER,
       page TEXT, platform TEXT, reactions INTEGER, likes INTEGER, comments INTEGER, shares INTEGER,
       clicks INTEGER, views INTEGER, engagements INTEGER, followers INTEGER, price REAL, price_unit TEXT,
       ok INTEGER NOT NULL DEFAULT 1, reason TEXT, source TEXT NOT NULL, checked_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS item_checks_ref ON item_checks (ref, checked_at)`,
    `CREATE INDEX IF NOT EXISTS item_checks_item ON item_checks (item_id, checked_at)`,
    `CREATE INDEX IF NOT EXISTS item_checks_scope_page ON item_checks (scope, page, ref, checked_at)`,
    `CREATE INDEX IF NOT EXISTS item_checks_scope_ref ON item_checks (scope, ref, checked_at)`,
    `CREATE INDEX IF NOT EXISTS news_items_source ON news_items (source_id, fetched_at)`,
    // /api/forecast بيسأل لكل خيط: فيه تنبؤ مفتوح ولا لأ؟ من غير الفهرس ده السؤال بيمسح
    // جدول forecasts كله لكل صف.
    `CREATE INDEX IF NOT EXISTS forecasts_thread_status ON forecasts (thread_id, status)`,
    // عدّاد «أخبار النهاردة» بيلف على مدى زمني، والفهرس ده بيخليه يقرا اليوم بس.
    `CREATE INDEX IF NOT EXISTS news_items_fetched ON news_items (fetched_at)`,
    `CREATE TABLE IF NOT EXISTS check_latest (
       scope TEXT NOT NULL, ref TEXT NOT NULL, page TEXT, item_id INTEGER, platform TEXT,
       followers INTEGER, views INTEGER, reactions INTEGER, comments INTEGER, shares INTEGER,
       prev_followers INTEGER, prev_views INTEGER, prev_reactions INTEGER, prev_comments INTEGER, prev_shares INTEGER,
       checked_at TEXT NOT NULL, prev_at TEXT, PRIMARY KEY (scope, ref))`,
    `CREATE TABLE IF NOT EXISTS check_daily (
       day TEXT NOT NULL, scope TEXT NOT NULL, ref TEXT NOT NULL, page TEXT,
       followers INTEGER, views INTEGER, reactions INTEGER, comments INTEGER, shares INTEGER,
       taken_at TEXT, PRIMARY KEY (day, scope, ref))`,
    `CREATE INDEX IF NOT EXISTS check_daily_scope_day ON check_daily (scope, day)`,
    `CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS track_runs (
       id INTEGER PRIMARY KEY AUTOINCREMENT, reason TEXT NOT NULL, started_at TEXT NOT NULL,
       finished_at TEXT, ok INTEGER, checked INTEGER, failed INTEGER, detail TEXT)`,
    `CREATE TABLE IF NOT EXISTS news_sources (
       feed_url TEXT PRIMARY KEY, source_id INTEGER, name TEXT, last_fetch_at TEXT, last_ok_at TEXT,
       last_count INTEGER, last_error TEXT)`,
    `CREATE TABLE IF NOT EXISTS news_items (
       id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, source_id INTEGER, source_name TEXT,
       title TEXT NOT NULL, link TEXT, published_at TEXT, fetched_at TEXT NOT NULL, thread_id INTEGER, body TEXT)`,
    `CREATE TABLE IF NOT EXISTS threads (
       id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, tokens TEXT, title TEXT, kind TEXT,
       first_seen TEXT, last_seen TEXT, item_count INTEGER DEFAULT 0, source_count INTEGER DEFAULT 0,
       importance INTEGER DEFAULT 0, importance_reason TEXT, created_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS thread_items (
       id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id INTEGER NOT NULL, ref TEXT NOT NULL,
       source_name TEXT, source_url TEXT, title TEXT, published_at TEXT, added_at TEXT,
       UNIQUE (thread_id, ref))`,
    `CREATE TABLE IF NOT EXISTS forecasts (
       id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id INTEGER, scenario_ar TEXT NOT NULL,
       horizon_days INTEGER NOT NULL, horizon_at TEXT NOT NULL, evidence TEXT, indicators_ar TEXT,
       refute_ar TEXT, model TEXT, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
       verdict TEXT, scored_at TEXT, score_note TEXT)`,
  ];
  for (const s of ddl) { try { await env.DB.prepare(s).run(); } catch (_) { /* موجود بالفعل */ } }
  // عمود النص الكامل للأخبار: الجدول القديم اتعمل من غير ما، فلازم يتضاف صراحة
  try { await env.DB.prepare('ALTER TABLE news_items ADD COLUMN body TEXT').run(); } catch (_) { /* موجود بالفعل */ }
  for (const c of [['track_state', 'TEXT'], ['track_reason', 'TEXT'], ['track_updated_at', 'TEXT'],
    ['material_kind', 'TEXT'], ['track_due_at', 'TEXT'], ['track_owner', 'TEXT'],
    ['source_audio_at', 'TEXT'], ['audio_reused', 'INTEGER']]) {
    try { await env.DB.prepare('ALTER TABLE intake ADD COLUMN ' + c[0] + ' ' + c[1]).run(); } catch (_) { /* العمود موجود */ }
  }
  TRACK_READY = true;
}

function decodeXml(s) {
  return String(s == null ? '' : s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'").replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

function stripHtml(h) {
  return String(h || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function parseFeed(xml) {
  const out = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const raw of blocks.slice(0, 25)) {
    const tag = (name) => {
      const m = raw.match(new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>', 'i'));
      return m ? decodeXml(m[1]) : '';
    };
    let link = tag('link');
    if (!link) { const lm = raw.match(/<link[^>]*href=["']([^"']+)["']/i); if (lm) link = lm[1]; }
    const title = tag('title');
    const when = tag('pubDate') || tag('published') || tag('updated') || tag('dc:date');
    let iso = null;
    if (when) { const d = new Date(when); if (!isNaN(d.getTime())) iso = d.toISOString(); }
    // النص: الخلاصات بتحطّه في description أو summary أو content:encoded، وبييجي HTML فبنشيل الوسوم
    const rawBody = tag('content:encoded') || tag('description') || tag('summary') || tag('content') || '';
    const body = stripHtml(rawBody).slice(0, 4000);
    if (title) out.push({ title: title.slice(0, 300), link: link || null, published_at: iso, body: body || null });
  }
  return out;
}

// أسماء النائب اللي بنبحث بيها في أرشيف المواقع اللي مالهاش تصنيف ولا تاج
const AR_MP_TERMS = ['أحمد بلال', 'بلال البرلسي', 'البرلسي'];

const NEWS_STOP = new Set(['من','في','على','عن','إلى','الي','أن','ان','إن','التي','الذي','مع','بعد','قبل','بين','حتى','كل','ما','لا','هو','هي','هذا','هذه','ذلك','قال','وقال','أعلن','اعلن','كشف','أنه','انه','كما','لكن','أو','او','ثم','عند','خلال','حول','ضد','دون','فوق','تحت','قد','تم','يتم','وقد','كان','كانت','فى','دى','ده','بس','كمان','عشان','اللي','اللى','ولا','يوم','اليوم','أمس','امبارح','غدا','الآن','الان','جديد','جديدة','أخبار','اخبار','تفاصيل','صور','فيديو']);

const AR_DIAC = /[\u064B-\u0652\u0670\u0640]/g;
function normAr(w) {
  return String(w)
    .replace(AR_DIAC, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0626/g, '\u064A')
    .replace(/\u0629/g, '\u0647');
}
function tokensOf(title) {
  const raw = normAr(String(title || '')).replace(/[^\u0621-\u064A0-9\s]/g, ' ').split(/\s+/);
  const out = [];
  for (let w of raw) {
    if (!w) continue;
    const n = w.replace(/^(وال|بال|فال|كال|لل|ال)/, '');
    if (n.length >= 3) w = n;
    if (/^\u0648/.test(w) && w.length >= 5) w = w.slice(1);
    if (w.length > 2 && !NEWS_STOP.has(w) && out.indexOf(w) < 0) out.push(w);
  }
  return out;
}

function jaccard(a, b) {
  if (!a || !b || !a.length || !b.length) return 0;
  const set = new Set(b);
  let hit = 0;
  for (const x of a) if (set.has(x)) hit++;
  return hit / (a.length + b.length - hit);
}

const IMPORTANCE_RULES = [
  { re: /(ذهب|دولار|أسعار|اسعار|سعر|تضخم|جنيه|بورصة|الجملة|كيلو|طن|الدولار|الذهب)/, w: 3, why: 'اقتصاد وأسعار' },
  { re: /(المحلة|الغربية|طنطا|المنصورة|الدقهلية|كفر الزيات|زفتى|بسيون|سمنود|المحلة الكبرى)/, w: 3, why: 'محافظات بتغطيها' },
  { re: /(البرلمان|النواب|البرلسي|لجنة|مجلس النواب)/, w: 3, why: 'البرلمان والنائب' },
  { re: /(قرار|وزير|الحكومة|محافظ|وزارة|رسمي)/, w: 2, why: 'قرار رسمي' },
  { re: /(وفاة|مصرع|حادث|انفجار|حريق|إصابة|اصابة|أزمة|ازمة|إضراب|اضراب)/, w: 2, why: 'حدث جسيم' },
  { re: /(تموين|بطاقة|دعم|معاش|مرتب|راتب|وظيفة|تعيين)/, w: 2, why: 'معيشة الناس' },
];

function importanceOf(text, sourceCount) {
  const s = String(text || '');
  let score = 0;
  const why = [];
  for (const r of IMPORTANCE_RULES) { if (r.re.test(s)) { score += r.w; why.push(r.why); } }
  score += Math.min(Number(sourceCount) || 0, 5);
  if ((Number(sourceCount) || 0) >= 2) why.push('ظهر في ' + sourceCount + ' مصدر');
  return { score, reason: why.length ? why.join(' · ') : 'مفيش تطابق مع اهتماماته — الترتيب بعدد المصادر بس' };
}

// ---------- فيسبوك: قراءة أرقام الصفحات والمنشورات ----------
async function fbPageDaily(env, page) {
  const t = page.access_token;
  if (!t) return { ok: false, reason: 'مفيش توكن للصفحة دي' };
  try {
    const u = FB_API + '/' + page.id + '/insights?metric=page_post_engagements,page_views_total,page_follows&period=day&date_preset=last_2d&access_token=' + encodeURIComponent(t);
    const r = await cfetch(u);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) return { ok: false, reason: String((j.error && j.error.message) || ('HTTP ' + r.status)) };
    const pick = (name) => {
      const row = (j.data || []).find((d) => d.name === name);
      const vals = (row && row.values) || [];
      const last = vals.length ? vals[vals.length - 1].value : null;
      return last == null ? null : Number(last);
    };
    return { ok: true, engagements: pick('page_post_engagements'), views: pick('page_views_total'), followers: pick('page_follows') };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e) };
  }
}

// هل الوجهة دي تنفع تنشر فعلاً دلوقتي؟ الحكم بيتحسب من حساب فيسبوك نفسه، مش من إعدادات محفوظة
async function publishability(env) {
  const acct = await fbAccounts(env, false);
  const byId = {};
  (acct.pages || []).forEach((p) => { byId[String(p.id)] = p; });
  const dests = await safeAll(env, 'SELECT id, key, name, kind FROM destinations');
  const assets = await safeAll(env, 'SELECT key, url FROM assets');
  const aByKey = {};
  assets.forEach((a) => { aByKey[String(a.key)] = a; });
  const out = {};
  dests.forEach((d) => {
    const ak = (typeof ASSET_LINK !== 'undefined' && ASSET_LINK[d.key]) || null;
    const a = ak ? aByKey[String(ak)] : null;
    let pid = null;
    try { pid = pageIdOf((a && a.url) || '') || null; } catch (e) { pid = null; }
    const pg = pid ? byId[String(pid)] : null;
    let can = false, why = null, needs = false;
    if (d.kind !== 'facebook_page') { why = 'النشر على النوع ده مش متاح من الـ API'; }
    else if (!pid) { why = 'الصفحة مش مربوطة بمعرّف — محتاج منك تربطها'; needs = true; }
    else if (!acct.ok) { why = 'تعذّر قراءة حساب فيسبوك: ' + String(acct.reason || '') ; }
    else if (!pg) { why = 'فيسبوك مش بيرجّع الصفحة دي في حسابك — محتاجة ربط منك'; needs = true; }
    else if (!pg.access_token) { why = 'فيسبوك مرجّعش توكن للصفحة دي'; }
    else if (!pg.can_post) { why = 'الصلاحية الحالية مش بتسمح بالنشر (CREATE_CONTENT مش موجودة)'; }
    else { can = true; }
    out[d.key] = { can_publish: can, publish_why: why, needs_action: needs, page_id: pid, page_found: !!pg };
  });
  return out;
}

async function fbPostCounts(env, page, postId) {
  const t = page.access_token;
  if (!t) return { ok: false, reason: 'مفيش توكن للصفحة دي' };
  try {
    const u = FB_API + '/' + encodeURIComponent(postId) +
      '?fields=reactions.summary(total_count).limit(0),comments.summary(true).limit(0),shares,insights.metric(post_clicks)&access_token=' + encodeURIComponent(t);
    const r = await cfetch(u);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) return { ok: false, reason: String((j.error && j.error.message) || ('HTTP ' + r.status)) };
    const ins = (j.insights && j.insights.data) || [];
    const clicksRow = ins.find((x) => x.name === 'post_clicks');
    const clicks = clicksRow && clicksRow.values && clicksRow.values[0] ? Number(clicksRow.values[0].value || 0) : null;
    return {
      ok: true,
      reactions: Number((j.reactions && j.reactions.summary && j.reactions.summary.total_count) || 0),
      comments: Number((j.comments && j.comments.summary && j.comments.summary.total_count) || 0),
      shares: Number((j.shares && j.shares.count) || 0),
      clicks,
    };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e) };
  }
}

// ---------- الأسعار: نفس تحليل العناوين اللي في /api/home ----------
const PRICE_FAMS = [
  { key: 'gold21', name: 'ذهب عيار ٢١', unit: 'جنيه/جرام', like: '%عيار 21%', karat: 21, min: 100, max: 100000 },
  { key: 'gold24', name: 'ذهب عيار ٢٤', unit: 'جنيه/جرام', like: '%عيار 24%', karat: 24, min: 100, max: 100000 },
  { key: 'usd', name: 'الدولار الأمريكي', unit: 'جنيه', like: '%الدولار%', karat: null, min: 1, max: 1000 },
  { key: 'egx', name: 'بورصة مصر', unit: 'نقطة', like: '%بورصة%', karat: null, min: 500, max: 500000 },
];

function priceFrom(text, f) {
  const s = String(text || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\u066B/g, '.')
    .replace(/[\u066C,]/g, '');
  if (f.karat) {
    const i = s.indexOf('عيار ' + f.karat);
    if (i >= 0) {
      const seg = s.slice(i, i + 80);
      const m = seg.match(/(\d{3,6}(?:\.\d{1,2})?)/);
      if (m) return Number(m[1]);
    }
  }
  const cands = [];
  const re = /(\d{1,7}(?:\.\d{1,2})?)\s*(?:جنيه|جنية|جنيها|نقطة|نقطه)/g;
  let mm;
  while ((mm = re.exec(s))) cands.push(Number(mm[1]));
  const ok = cands.filter((v) => v >= f.min && v <= f.max);
  if (ok.length) return ok[0];
  return cands.length ? cands[0] : null;
}

async function storePrices(env) {
  let stored = 0;
  const today = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
  for (const f of PRICE_FAMS) {
    const row = await env.DB.prepare(
      'SELECT id, title, source_name, source_url, COALESCE(observed_at, updated_at, created_at) AS at FROM content_items WHERE title LIKE ? ORDER BY at DESC LIMIT 1'
    ).bind(f.like).first();
    if (!row) continue;
    const v = priceFrom(row.title, f);
    if (v == null) continue;
    // لو نفس السعر مسجّل في آخر ٥٠ دقيقة، مفيش داعي نكتب صف جديد.
    const prev = await env.DB.prepare(
      "SELECT price, checked_at FROM item_checks WHERE scope = 'price' AND ref = ? ORDER BY checked_at DESC LIMIT 1"
    ).bind(f.key).first();
    if (prev && Number(prev.price) === Number(v)) {
      const at = prev.checked_at ? Date.parse(String(prev.checked_at).replace(' ', 'T') + 'Z') : 0;
      if (at && Date.now() - at < 50 * 60000) { if (env.skip) env.skip.prices++; continue; }
    }
    try {
      await env.DB.prepare(
        'INSERT INTO price_points (kind, day, value, unit, source, url, at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(kind, day) DO UPDATE SET value=excluded.value, unit=excluded.unit, source=excluded.source, url=excluded.url, at=excluded.at'
      ).bind(f.key, today, v, f.unit, row.source_name || null, row.source_url || null, now()).run();
      await env.DB.prepare(
        'INSERT INTO item_checks (scope, ref, item_id, platform, price, price_unit, ok, reason, source, checked_at) VALUES (?,?,?,?,?,?,1,?,?,?)'
      ).bind('price', f.key, row.id, 'news', v, f.unit, null, 'price_points', now()).run();
      stored++;
    } catch (_) { /* سطر سعر مكرر في نفس اللحظة */ }
  }
  return { stored };
}

// ---------- الحالة: جديد ← قيد التفريغ ← قيد الفحص ← مكتمل، والفشل ظاهر ----------
async function refreshTrackStates(env) {
  const rows = await safeAll(env, 'SELECT id, item_id, detail, track_state, fetched_at FROM intake');
  for (const r of rows) {
    let det = {};
    try { det = r.detail ? JSON.parse(r.detail) : {}; } catch (_) { det = {}; }
    const hasTranscript = !!(det && det.transcript_ar);
    const cl = await env.DB.prepare("SELECT count(*) AS n, sum(CASE WHEN status = 'unverified' THEN 1 ELSE 0 END) AS open FROM claims WHERE item_id = ?").bind(r.item_id == null ? -1 : r.item_id).first();
    const n = Number((cl && cl.n) || 0);
    const open = Number((cl && cl.open) || 0);
    let st = 'new';
    let why = null;
    if (hasTranscript) {
      st = n > 0 && open > 0 ? 'checking' : 'complete';
    } else {
      st = 'transcribing';
      const at = r.fetched_at ? Date.parse(String(r.fetched_at).replace(' ', 'T') + 'Z') : 0;
      if (at && Date.now() - at > 24 * 3600 * 1000) {
        st = 'failed';
        why = 'النص ماجاش من المُجمِّع الخارجي خلال ٢٤ ساعة';
      }
    }
    if (st !== r.track_state || (why && why !== null)) {
      await env.DB.prepare('UPDATE intake SET track_state = ?, track_reason = ?, track_updated_at = ? WHERE id = ?').bind(st, why, now(), r.id).run();
    }
  }
}

// ---------- الفحص الدوري: فيسبوك + الأسعار ----------
// الصفحات اللي فيسبوك حدّ قراءة أرقامها في دورتين ورا بعض: بنقراها كل دورة تانية بس
const INSIGHT_ALTERNATE = ['أحمد بلال البرلسي - عضو مجلس النواب المصري', 'By the way'];
let INSIGHT_ALT_READY = false;
async function ensureInsightSkip(env) {
  if (INSIGHT_ALT_READY) return;
  try { await env.DB.prepare('CREATE TABLE IF NOT EXISTS insight_skip (page TEXT PRIMARY KEY, skip_next INTEGER, updated_at TEXT)').run(); } catch (_) { /* موجود */ }
  INSIGHT_ALT_READY = true;
}

// خريطة «آخر فحص» لكل مرجع. المصدر الافتراضي check_latest (صف واحد لكل ref) بدل مسح
// item_checks لآخر يومين، والمسح القديم باقي كاحتياطي لو الجدول لسه مش موجود.
async function lastCheckMap(env, scope) {
  const has = await safeFirst(env, "SELECT name FROM sqlite_master WHERE type='table' AND name='check_latest'");
  const rows = has
    ? await safeAll(env, 'SELECT ref, checked_at AS at FROM check_latest WHERE scope = ?', scope)
    : await safeAll(env, "SELECT ref, max(checked_at) AS at FROM item_checks WHERE scope = ? AND checked_at >= datetime('now','-2 days') GROUP BY ref", scope);
  const map = {};
  for (const r of rows) map[r.ref] = r.at;
  return map;
}

async function runTrack(env, reason) {
  await ensureTrack(env);
  await ensureInsightSkip(env);
  const started = now();
  let runId = null;
  // بداية الدورة لازم تتسجل. لو الكتابة فشلت (حد D1 أو القاعدة مش متاحة) بنفشل الدورة
  // بصوت عالي بدل ما تموت من غير أثر: دورة بتموت بصمت أخطر من العطل نفسه.
  try {
    const ins = await env.DB.prepare('INSERT INTO track_runs (reason, started_at) VALUES (?,?)').bind(String(reason || 'manual'), started).run();
    runId = (ins.meta && ins.meta.last_row_id) || null;
  } catch (e) {
    try {
      await ensureTrack(env);
      const ins2 = await env.DB.prepare('INSERT INTO track_runs (reason, started_at) VALUES (?,?)').bind(String(reason || 'manual'), started).run();
      runId = (ins2.meta && ins2.meta.last_row_id) || null;
    } catch (e2) {
      const why = String((e2 && e2.message) || e || e2).slice(0, 200);
      console.error('track_start_failed: ' + why);
      const err = new Error('track_start_failed: ' + why);
      err.track_start_failed = true;
      throw err;
    }
  }
  let checked = 0;
  let failed = 0;
  let altSkipped = 0;
  const notes = [];
  try {
    const acct = await fbAccounts(env, true);
    if (!acct.ok) {
      failed++;
      notes.push('فيسبوك: ' + acct.reason);
    } else {
      const seen = await lastCheckMap(env, 'page');
      for (const p of acct.pages) {
        // parseTs بتفهم الشكلين (ISO بـZ أو مسافة)؛ الطريقة القديمة كانت بتطلع NaN على ISO فتلغي قاعدة الـ٥٠ دقيقة
        const at = seen[p.id] ? (parseTs(seen[p.id]) || 0) : 0;
        if (at && Date.now() - at < 50 * 60000) continue;
        const pName = String(p.name || '').trim();
        if (INSIGHT_ALTERNATE.indexOf(pName) >= 0) {
          const sk = await safeFirst(env, 'SELECT skip_next FROM insight_skip WHERE page = ?', pName);
          const skipNow = sk && Number(sk.skip_next) === 1;
          try {
            await env.DB.prepare("INSERT INTO insight_skip (page, skip_next, updated_at) VALUES (?,?,?) ON CONFLICT(page) DO UPDATE SET skip_next = excluded.skip_next, updated_at = excluded.updated_at")
              .bind(pName, skipNow ? 0 : 1, now()).run();
          } catch (_) { /* لو الجدول مش جاهز منوقفش الرصد */ }
          if (skipNow) { altSkipped++; continue; }
        }
        const d = await fbPageDaily(env, p);
        await env.DB.prepare('INSERT INTO item_checks (scope, ref, page, platform, engagements, views, followers, ok, reason, source, checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
          .bind('page', p.id, p.name, 'facebook', d.engagements == null ? null : d.engagements, d.views == null ? null : d.views, d.followers == null ? null : d.followers, d.ok ? 1 : 0, d.reason || null, 'facebook_insights', now()).run();
        await noteCheck(env, { scope: 'page', ref: p.id, page: p.name, platform: 'facebook', followers: d.followers, views: d.views, checked_at: now() });
        if (d.ok) checked++; else { failed++; notes.push(p.name + ': ' + d.reason); }
      }

      const posts = await safeAll(env,
        "SELECT p.id, p.external_id, p.item_id, p.published_at, d.name AS page_name FROM posts p LEFT JOIN destinations d ON d.id = p.destination_id WHERE p.external_id IS NOT NULL AND p.deleted_at IS NULL AND p.published_at >= datetime('now','-14 days') ORDER BY p.published_at DESC LIMIT ?", POSTS_PER_RUN);
      // توفير في الكتابة: المنشور اللي اتفحص في آخر ٥٠ دقيقة ما بيتفحصش تاني في نفس الدورة،
      // لأن أرقامه مش بتتغير في نص ساعة، وكل صف فحص بيتحسب على حصة الكتابة اليومية.
      const seenPost = await lastCheckMap(env, 'post');
      for (const po of posts) {
        const pid = String(po.external_id || '');
        const pat = seenPost[pid] ? (parseTs(seenPost[pid]) || 0) : 0;
        if (pat && Date.now() - pat < 50 * 60000) { if (env.skip) env.skip.posts++; continue; }
        const page = acct.pages.find((x) => pid.indexOf(x.id + '_') === 0);
        if (!page) {
          await env.DB.prepare('INSERT INTO item_checks (scope, ref, item_id, page, platform, ok, reason, source, checked_at) VALUES (?,?,?,?,?,0,?,?,?)')
            .bind('post', pid, po.item_id == null ? null : Number(po.item_id), po.page_name || null, 'facebook', 'المنشور مش على صفحة من صفحات الحساب، مفيش توكن يقرأ أرقامه', 'facebook_insights', now()).run();
          await noteCheck(env, { scope: 'post', ref: pid, page: po.page_name || null, item_id: po.item_id == null ? null : Number(po.item_id), platform: 'facebook', checked_at: now() });
          failed++;
          continue;
        }
        const d = await fbPostCounts(env, page, pid);
        await env.DB.prepare('INSERT INTO item_checks (scope, ref, item_id, page, platform, reactions, comments, shares, clicks, ok, reason, source, checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind('post', pid, po.item_id == null ? null : Number(po.item_id), page.name, 'facebook', d.reactions == null ? null : d.reactions, d.comments == null ? null : d.comments, d.shares == null ? null : d.shares, d.clicks == null ? null : d.clicks, d.ok ? 1 : 0, d.reason || null, 'facebook_insights', now()).run();
        await noteCheck(env, { scope: 'post', ref: pid, page: page.name, item_id: po.item_id == null ? null : Number(po.item_id), platform: 'facebook', reactions: d.reactions, comments: d.comments, shares: d.shares, checked_at: now() });
        if (d.ok) checked++; else { failed++; notes.push('منشور ' + pid + ': ' + d.reason); }
      }
    }

    const pr = await storePrices(env);
    checked += pr.stored || 0;
    await refreshTrackStates(env);
  } catch (e) {
    failed++;
    notes.push(String((e && e.message) || e));
  }
  if (runId) {
    const errTxt = notes.length ? notes.slice(0, 3).join(' | ').slice(0, 400) : null;
    try {
      await env.DB.prepare('UPDATE track_runs SET finished_at = ?, ok = ?, checked = ?, failed = ?, detail = ?, error = ? WHERE id = ?')
        .bind(now(), failed ? 0 : 1, checked, failed, notes.slice(0, 8).join(' | '), errTxt, runId).run();
    } catch (_) {
      // لو العمود لسه مش موجود، نسجّل من غير نص الخطأ بدل ما نوقف الدورة
      await env.DB.prepare('UPDATE track_runs SET finished_at = ?, ok = ?, checked = ?, failed = ?, detail = ? WHERE id = ?')
        .bind(now(), failed ? 0 : 1, checked, failed, notes.slice(0, 8).join(' | '), runId).run();
    }
  }
  return { ok: failed === 0, checked, failed, notes, run_id: runId, alt: altSkipped };
}

// ---------- رصد الأخبار من برّه: خلاصات حقيقية من قائمة المصادر ----------
let NEWS_COLS_READY = false;
// عمود وسم «مستبعد» للأخبار: بنحتفظ بالصفوف بس مش بنحسبها في القاعدة الحقيقية.
async function ensureNewsCols(env) {
  if (NEWS_COLS_READY) return;
  try { await env.DB.prepare('ALTER TABLE news_items ADD COLUMN excluded TEXT').run(); } catch (_) { /* موجود */ }
  NEWS_COLS_READY = true;
}

// سقف طلبات الشبكة في التشغيلة الواحدة عند Cloudflare هو ٥٠، وده القيد الحقيقي مش الـ٦٠ ثانية.
// بنحجز جزء للمراحل اللي بعد الأخبار، وبنسجّل اللي اتصرف فعلاً كل دورة.
const SUBREQ_CAP = 50;
const SUBREQ_RESERVE = 10;
const SUBREQ_TRACK_LIMIT = SUBREQ_CAP - SUBREQ_RESERVE - 10; // ٣٠: سقف مرحلة الرصد، والباقي للأخبار
const SUB = { n: 0, limit: SUBREQ_CAP, skipped: 0 };
// كل طلب شبكة في الدورة بيعدي من هنا، فلما نوصل للسقف بنرجع رد فاشل بدل ما نكسر التشغيلة
async function cfetch(u, o) {
  if (SUB.n >= SUB.limit) { SUB.skipped++; return new Response('{"error":"subreq_limit"}', { status: 599, headers: { 'content-type': 'application/json' } }); }
  SUB.n++;
  return fetch(u, o);
}

// وكيل متصفح: بعض المواقع بترفض الوكلاء الغريبة (الشرق للأعمال ردّت 403 على MersadBot)
const NEWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// بنحوّل أي مصدر مش RSS (API أو صفحة HTML) لخلاصة مؤقتة، عشان مسار الحفظ والتجميع يفضل واحد لكل المصادر
function toRssXml(name, rows) {
  const c = (t) => '<![CDATA[' + String(t == null ? '' : t).replace(/]]>/g, ']]]]><![CDATA[>') + ']]>';
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>' + c(name) + '</title>' +
    rows.map((r) => '<item><title>' + c(r.t) + '</title><link>' + c(r.l) + '</link><pubDate>' + c(r.d) + '</pubDate><description>' + c(r.b) + '</description></item>').join('') +
    '</channel></rss>';
}
// نص الخبر الكامل من JSON-LD في صفحة المقال (مواقع مش ووردبريس بتحط articleBody هناك)
function jsonLdBody(html) {
  const m = String(html || '').match(/"articleBody"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (!m) return null;
  try { return stripHtml(JSON.parse('"' + m[1] + '"')).slice(0, 4000) || null; } catch (_) { return null; }
}
// الحد ده مش تحكّم: دورة العامل ليها سقف طلبات (٥٠)، فالمال بتاخد ٣ مقالات جديدة كل دورة كحد أقصى
const ALMAL_MAX_NEW = 3;
async function runNews(env, maxSources) {
  await ensureTrack(env);
  const lim = Number(maxSources) || NEWS_PER_RUN;
  const sources = await safeAll(env,
    `SELECT s.id, s.name, s.url, s.kind FROM sources s LEFT JOIN news_sources n ON n.feed_url = s.url
      WHERE s.active = 1 ORDER BY COALESCE(n.last_fetch_at, '') ASC, s.id LIMIT ?`, lim);
  let added = 0;
  let okCount = 0;
  let failCount = 0;
  const failures = [];
  const cut = [];
  const deadline = Date.now() + NEWS_BUDGET_MS;
  for (const s of sources) {
    if (Date.now() > deadline || SUB.n >= SUB.limit) { cut.push({ name: s.name, feed: String(s.url || ''), id: s.id }); continue; }
    const feed = String(s.url || '');
    let xml = '';
    let err = null;
    let okNoNew = false;
    let handled = false;
    // مصدر من نوع بحث ووردبريس: بنقرأ الـ REST API بدل الخلاصة، لأن خلاصة الموقع العام بتشيل حاجات مالهاش علاقة
    // جدول المصادر بيقبل أنواع محددة بس، فبنعرف مصدر بحث ووردبريس من رابطه بدل ما نغيّر قيد الجدول
    if (String(s.kind || '') === 'wp_search' || /\/wp-json\/wp\/v2\/posts/.test(feed)) {
      let got = [];
      try {
        for (const term of AR_MP_TERMS) {
          const u = feed + (feed.indexOf('?') < 0 ? '?' : '&') + 'search=' + encodeURIComponent(term) + '&per_page=20&orderby=date&_fields=id,link,title,date,content';
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 8000);
          const r = await cfetch(u, { signal: ctl.signal, headers: { 'user-agent': 'MersadBot/1.0', accept: 'application/json' } });
          clearTimeout(timer);
          if (!r.ok) { err = 'HTTP ' + r.status; continue; }
          const arr = await r.json().catch(() => null);
          if (!Array.isArray(arr)) { err = 'الرد مش قائمة منشورات'; continue; }
          for (const po of arr) {
            const title = stripHtml((po.title && po.title.rendered) || '');
            if (!title) continue;
            got.push({
              title: title.slice(0, 300),
              link: po.link || null,
              published_at: po.date ? new Date(po.date).toISOString() : null,
              body: stripHtml((po.content && po.content.rendered) || '').slice(0, 4000) || null,
              key: String(po.id || ''),
            });
          }
        }
      } catch (e) {
        err = String((e && e.message) || e);
      }
      const seenWp = {};
      const wpItems = got.filter((it) => { const k = it.key || it.link; if (seenWp[k]) return false; seenWp[k] = 1; return true; });
      const stmtsWp = [];
      for (const it of wpItems) {
        const ref = s.id + ':wp:' + String(it.key || it.link).slice(0, 120);
        stmtsWp.push(env.DB.prepare('INSERT INTO news_items (ref, source_id, source_name, title, link, published_at, fetched_at, body) VALUES (?,?,?,?,?,?,?,?) ' +
          'ON CONFLICT(ref) DO UPDATE SET body = CASE WHEN news_items.body IS NULL OR news_items.body = \'\' THEN excluded.body ELSE news_items.body END WHERE (news_items.body IS NULL OR news_items.body = \'\') AND excluded.body IS NOT NULL AND excluded.body <> \'\'')
          .bind(ref, s.id, s.name, it.title, it.link, it.published_at, now(), it.body || null));
      }
      let insWp = 0;
      for (let i = 0; i < stmtsWp.length; i += 25) {
        const res = await env.DB.batch(stmtsWp.slice(i, i + 25));
        for (const r of res) insWp += (r.meta && r.meta.changes) || 0;
      }
      added += insWp;
      if (!wpItems.length && !err) err = 'البحث رجع من غير نتائج';
      if (err) { failCount++; failures.push(s.name + ': ' + err); } else okCount++;
      await env.DB.prepare(
        `INSERT INTO news_sources (feed_url, source_id, name, last_fetch_at, last_ok_at, last_count, last_error)
         VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(feed_url) DO UPDATE SET source_id=excluded.source_id, name=excluded.name,
           last_fetch_at=excluded.last_fetch_at, last_ok_at=excluded.last_ok_at,
           last_count=excluded.last_count, last_error=excluded.last_error`)
        .bind(feed, s.id, s.name, now(), err ? null : now(), wpItems.length, err || null).run();
      continue;
    }
    // الشرق للأعمال: خلاصتهم واقفة ورا تحدي Cloudflare، والـ API العام بيرد من المنصة، فبنقرا الـ API
    if (/api-business\.asharqbusiness\.com/.test(feed)) {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 15000);
        const r = await cfetch(feed, { signal: ctl.signal, headers: { 'user-agent': NEWS_UA, accept: 'application/json' } });
        clearTimeout(timer);
        if (!r.ok) err = 'HTTP ' + r.status;
        else {
          const j = await r.json().catch(() => null);
          const arr = (j && j.data && j.data.articles) || [];
          const rr = arr.map((a) => ({
            t: String(a.title || '').trim(),
            l: a.slug ? 'https://www.asharqbusiness.com' + String(a.slug) : '',
            d: a.publishedAt || '',
            b: String(a.description || '').trim(),
          })).filter((x) => x.t);
          if (!rr.length) err = 'الـ API رجع من غير مقالات';
          else { xml = toRssXml(s.name, rr); handled = true; }
        }
      } catch (e) { err = String((e && e.message) || e); }
    } else if (/^https?:\/\/(www\.)?almalnews\.com\/?$/.test(feed)) {
      // المال: مفيش خلاصة خالص، فبنقرا الرئيسية مرة كل دورة، وبناخد الروابط الجديدة بس، والنص الكامل من JSON-LD
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 15000);
        const r = await cfetch(feed, { signal: ctl.signal, headers: { 'user-agent': NEWS_UA, accept: 'text/html' } });
        clearTimeout(timer);
        if (!r.ok) err = 'HTTP ' + r.status;
        else {
          const html = await r.text();
          const cand = [];
          const seenLink = {};
          const re = /href="\/(\d{6,8})\/([^"#?]*)"/g;
          let m;
          while ((m = re.exec(html))) {
            const id = m[1];
            if (seenLink[id]) continue;
            seenLink[id] = 1;
            cand.push({ id: id, link: 'https://www.almalnews.com/' + id + '/' });
          }
          // آخر ٣٠ يوم بس: الأقدم مش بيرجع في الصفحة الرئيسية، والإدراج نفسه محمي بـUNIQUE(ref).
          const known = await safeAll(env, "SELECT link FROM news_items WHERE source_id = ? AND fetched_at >= datetime('now','-30 days')", s.id);
          const have = {};
          known.forEach((k) => { have[String(k.link || '')] = 1; });
          const fresh = cand.filter((c) => !have[c.link]).slice(0, ALMAL_MAX_NEW);
          const rr = [];
          for (const c of fresh) {
            if (Date.now() > deadline || SUB.n >= SUB.limit) break;
            try {
              const c2 = new AbortController();
              const t2 = setTimeout(() => c2.abort(), 12000);
              const r2 = await cfetch(c.link, { signal: c2.signal, headers: { 'user-agent': NEWS_UA, accept: 'text/html' } });
              clearTimeout(t2);
              if (!r2.ok) continue;
              const page = await r2.text();
              const tm = page.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/) || page.match(/<title>([^<]*)<\/title>/);
              const dm = page.match(/"(?:datePublished|dateCreated)"\s*:\s*"([^"]+)"/);
              const title = stripHtml(tm ? tm[1] : '').trim();
              if (!title) continue;
              rr.push({ t: title, l: c.link, d: dm ? dm[1] : '', b: jsonLdBody(page) || '' });
            } catch (_) { /* مقال واحد فشل مش بيوقف المصدر */ }
          }
          if (!rr.length && !fresh.length) okNoNew = true;
          else if (!rr.length) err = 'الروابط الجديدة ما اتقريتش';
          else { xml = toRssXml(s.name, rr); handled = true; }
        }
      } catch (e) { err = String((e && e.message) || e); }
    }
    if (handled) {
      // المصدر ده اتقرا فوق من مسار مخصص (API أو صفحة)، مش محتاج جلب RSS تاني
    } else if (!/^https?:\/\//.test(feed)) {
      err = 'المصدر مالوش رابط خلاصة';
    } else {
      // مهلة أطول ومحاولة تانية: خلاصات جوجل نيوز كانت بتتقطع عند ٦ ثواني
      for (let attempt = 1; attempt <= 2; attempt++) {
        err = null;
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 15000);
          const r = await cfetch(feed, {
            signal: ctl.signal,
            // بعض الخلاصات بترفض أي وكيل مش متصفح وترجع 403 (زي الشرق للأعمال)، فبنبعت وكيل متصفح
            headers: { 'user-agent': NEWS_UA, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
          });
          clearTimeout(timer);
          if (!r.ok) err = 'HTTP ' + r.status;
          else { xml = await r.text(); err = null; break; }
        } catch (e) {
          err = String((e && e.message) || e);
          // المصدر اللي بيعدي المهلة مالناش محاولة تانية: المحاولة بتاكل ١٥ ثانية كمان وتقطع الدورة
          if (/abort|timeout/i.test(err)) break;
        }
      }
    }
    const items = xml ? parseFeed(xml) : [];
    if (!err && !items.length && !okNoNew) err = 'الخلاصة رجعت من غير أي مادة';
    const stmts = [];
    for (const it of items) {
      const ref = s.id + ':' + String(it.link || it.title).slice(0, 180);
      stmts.push(env.DB.prepare('INSERT INTO news_items (ref, source_id, source_name, title, link, published_at, fetched_at, body) VALUES (?,?,?,?,?,?,?,?) ' +
        'ON CONFLICT(ref) DO UPDATE SET body = CASE WHEN news_items.body IS NULL OR news_items.body = \'\' THEN excluded.body ELSE news_items.body END WHERE (news_items.body IS NULL OR news_items.body = \'\') AND excluded.body IS NOT NULL AND excluded.body <> \'\'')
        .bind(ref, s.id, s.name, it.title, it.link, it.published_at, now(), it.body || null));
    }
    let ins = 0;
    for (let i = 0; i < stmts.length; i += 25) {
      const res = await env.DB.batch(stmts.slice(i, i + 25));
      for (const r of res) ins += (r.meta && r.meta.changes) || 0;
    }
    added += ins;
    if (err) { failCount++; failures.push(s.name + ': ' + err); } else okCount++;
    await env.DB.prepare(
      `INSERT INTO news_sources (feed_url, source_id, name, last_fetch_at, last_ok_at, last_count, last_error)
       VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(feed_url) DO UPDATE SET source_id=excluded.source_id, name=excluded.name,
         last_fetch_at=excluded.last_fetch_at, last_ok_at=excluded.last_ok_at,
         last_count=excluded.last_count, last_error=excluded.last_error`
    ).bind(feed, s.id, s.name, now(), err ? null : now(), items.length, err).run();
  }
  // اللي الوقت خلص قبلهم: بنأجلهم للدورة الجاية وبنكتب السبب، عشان ما نفضلش نضرب نفس المصادر في كل مرة
  for (const c of cut) {
    try {
      await env.DB.prepare(
        `INSERT INTO news_sources (feed_url, source_id, name, last_fetch_at, last_error) VALUES (?,?,?,?,?)
         ON CONFLICT(feed_url) DO UPDATE SET last_fetch_at=excluded.last_fetch_at, last_error=excluded.last_error`
      ).bind(c.feed, c.id, c.name, now(), 'متخطى: وقت الدورة خلص قبل ما نوصل له').run();
    } catch (_) { /* التسجيل مش هيوقف الدورة */ }
  }
  return {
    sources: sources.length, ok: okCount, failed: failCount, added, failures: failures.slice(0, 10),
    cut: cut.length, cut_names: cut.slice(0, 8).map((c) => c.name),
  };
}

// ---------- تجميع المواد المتشابهة في خيوط ----------
// ===== تقييم التجميع: بيقيس الخيوط المخلوطة والمكررة على نفس النافذة، بالمنطق القديم والجديد =====
// الخيط «مخلوط» لو فيه مادة مالهاش ولا كلمة مميزة مشتركة مع أي مادة تانية في نفس الخيط.
// «مكرر» لو فيه مادتين بنفس العنوان بعد التطبيع.
const CLUSTER_BOILER = new Set(['طلب', 'اطلاع', 'إحاطة', 'بشأن', 'استمرار', 'أزمة', 'مطالب', 'تنفيذ', 'قرارات', 'جديد', 'اليوم', 'الثلاثاء', 'الاثنين', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد', 'ديسمبر', 'نوفمبر', 'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'مصر', 'المصرية', 'عاجل', 'فيديو', 'صور', 'تفاصيل', 'بيان', 'وزير', 'وزارة', 'المحلة', 'الكبرى', 'الغربية', 'القاهرة', 'الإسكندرية', 'الجيزة', 'الدلتا', 'الصعيد', 'مدينة', 'محافظة', 'مركز', 'أهالي']);
function clusterTokens(title) {
  // الأرقام (زي 2026) مش موضوع، وكانت بتلزق عناوين مالهاش علاقة ببعض
  return tokensOf(title).filter((w) => !CLUSTER_BOILER.has(w) && !/^[0-9\u0660-\u0669]+$/.test(w));
}
function normTitleKey(title) {
  return normAr(String(title || '')).replace(/[^\u0621-\u064A0-9]+/g, ' ').trim().slice(0, 120);
}
function clusterEval(items, mode) {
  const clusters = [];
  for (const it of items) {
    // القديم كان بيستخدم tokensOf زي ما هي؛ الجديد بيشيل كلمات الحشو
    const tk = mode === 'old' ? tokensOf(it.title) : clusterTokens(it.title);
    if (tk.length < 2) { continue; }
    const at = parseTs(it.published_at || it.fetched_at) || 0;
    let best = null;
    let bestScore = 0;
    for (const c of clusters) {
      const other = c.tokens;
      const shared = other.filter((x) => tk.indexOf(x) >= 0).length;
      if (!shared) continue;
      const sc = jaccard(tk, other);
      const ratio = shared / Math.min(tk.length, other.length || 1);
      let score = 0;
      if (mode === 'old') {
        score = sc >= 0.4 || (shared >= 3 && ratio >= 0.4) || (shared >= 2 && ratio >= 0.6) ? Math.max(sc, ratio) : 0;
      } else {
        // الجديد: عتبة أعلى + شرط قرب زمني (٣ أيام) عشان مادة قديمة ما تدخلش خيط الأسبوع
        const near = Math.abs(at - c.lastAt) <= 3 * 86400000;
        score = near && (sc >= 0.35 || (shared >= 3 && ratio >= 0.5)) ? Math.max(sc, ratio) : 0;
      }
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (best) {
      if (mode !== 'old' && best.items.some((x) => normTitleKey(x.title) === normTitleKey(it.title))) continue;
      best.items.push(it);
      if (at > best.lastAt) best.lastAt = at;
      if (mode !== 'old') best.tokens = best.tokens.concat(tk.filter((x) => best.tokens.indexOf(x) < 0)).slice(0, 24);
    } else {
      clusters.push({ tokens: tk.slice(0, 14), items: [it], lastAt: at });
    }
  }
  const multiList = clusters.filter((c) => c.items.length >= 2);
  const scored = multiList.map((c) => scoreCluster(c.items));
  const multi = multiList.length;
  const mixed = scored.filter((x) => x.mixed).length;
  const stale = scored.filter((x) => x.stale).length;
  const dup = scored.filter((x) => x.dup).length;
  const samples = scored.filter((x) => x.mixed).slice(0, 5).map((x) => ({ why: x.why, title: x.titles[0], outlier: x.outlier }));
  return {
    clusters: clusters.length, multi: multi,
    mixed: mixed, mixed_rate: multi ? Math.round((mixed / multi) * 1000) / 10 : null,
    stale: stale, stale_rate: multi ? Math.round((stale / multi) * 1000) / 10 : null,
    dup_clusters: dup, dup_rate: multi ? Math.round((dup / multi) * 1000) / 10 : null,
    samples: samples,
  };
}

// قياس الخيط: مختلط = فيه مادة أقرب حاجة ليها في الخيط أقل من ٠٫٢ تشابه،
// قديم = فرق أكتر من ٧ أيام بين أقدم مادة وأحدثها، مكرر = نفس العنوان مرتين
function scoreCluster(items) {
  const toks = items.map((x) => clusterTokens(x.title));
  let outlier = null;
  for (let i = 0; i < toks.length; i++) {
    let mx = 0;
    for (let j = 0; j < toks.length; j++) {
      if (i === j) continue;
      const sc = jaccard(toks[i], toks[j]);
      if (sc > mx) mx = sc;
    }
    if (mx < 0.2) { outlier = items[i].title; break; }
  }
  const ts = items.map((x) => parseTs(x.published_at || x.fetched_at) || 0).filter((x) => x > 0);
  const span = ts.length ? Math.max(...ts) - Math.min(...ts) : 0;
  const keys = items.map((x) => normTitleKey(x.title));
  return {
    mixed: !!outlier, outlier: outlier, why: outlier ? 'أقرب مادة في الخيط أقل من ٠٫٢ تشابه' : null,
    stale: span > 7 * 86400000, span_days: Math.round(span / 86400000),
    dup: new Set(keys).size < keys.length, titles: items.map((x) => x.title),
  };
}

// تنضيف الخيوط القديمة: نفس العنوان ما يتكررش جوّه الخيط، والمادة الأقدم من أسبوع تتفصل في خيط لوحدها
// (ما بنحذفش مادة: الصف المكرر بيتشال من الخيط والأصل بيفضل في الأخبار)
async function repairThreads(env, dry) {
  const rows = await safeAll(env,
    "SELECT t.id AS thread_id, ti.id AS item_id, ti.ref AS ref, ti.title AS title, ti.published_at AS published_at, ti.added_at AS added_at, ti.source_name AS source_name FROM threads t JOIN thread_items ti ON ti.thread_id = t.id WHERE t.last_seen >= datetime('now','-7 days') ORDER BY ti.thread_id, ti.id LIMIT 6000");
  const byT = {};
  for (const r of rows) (byT[r.thread_id] = byT[r.thread_id] || []).push(r);
  const del = [];
  const moves = [];
  for (const tid of Object.keys(byT)) {
    const items = byT[tid];
    if (items.length < 2) continue;
    const seen = {};
    const keep = [];
    for (const r of items) {
      const k = normTitleKey(r.title);
      if (seen[k]) { del.push(r.item_id); continue; }
      seen[k] = 1; keep.push(r);
    }
    if (keep.length < 2) continue;
    // (أ) المادة اللي مالها علاقة بباقي الخيط: تتشال لوحدها. بنسيب أي زوج ممكن يتفك
    const pool = keep.slice();
    const mixedOut = [];
    for (let guard = 0; guard < keep.length && pool.length > 2; guard++) {
      const toks = pool.map((r) => clusterTokens(r.title));
      let found = -1;
      for (let i = 0; i < pool.length; i++) {
        let mx = 0;
        for (let j = 0; j < pool.length; j++) {
          if (i === j) continue;
          const sc = jaccard(toks[i], toks[j]);
          if (sc > mx) mx = sc;
        }
        if (mx < 0.2) { found = i; break; }
      }
      if (found < 0) break;
      mixedOut.push(pool.splice(found, 1)[0]);
    }
    const tsOf = (r) => parseTs(r.published_at || r.added_at) || 0;
    // خيوط المادتين مابنلمسهاش: قلة الكلمات المشتركة مش دليل كافي على إنهم موضوعين (قرار المالك)
    const maxTs = pool.length ? Math.max.apply(null, pool.map(tsOf)) : 0;
    // (ب) مادة قديمة في خيط هذا الأسبوع. الخيط اللي كله قديم ما بيتفكش تاني (مافيش تكرار لا نهائي)
    const recent = maxTs >= Date.now() - 7 * 86400000;
    const oldOnes = recent ? pool.filter((r) => tsOf(r) < maxTs - 7 * 86400000) : [];
    if (oldOnes.length && oldOnes.length < pool.length) moves.push({ reason: 'قديم', from: Number(tid), items: oldOnes });
    for (const r of mixedOut) moves.push({ reason: 'مالهاش علاقة', from: Number(tid), items: [r] });
  }
  const out = {
    dry: !!dry, threads: Object.keys(byT).length, dup_rows: del.length,
    split_threads: moves.length, split_rows: moves.reduce((a, m) => a + m.items.length, 0),
    reasons: { old: moves.filter((m) => m.reason === 'قديم').length, mixed: moves.filter((m) => m.reason === 'مالهاش علاقة').length },
    samples: moves.slice(0, 6).map((m) => ({ thread: m.from, reason: m.reason, moved: m.items.length, oldest: m.items[0].title })),
  };
  if (dry) return out;
  const touched = {};
  for (let i = 0; i < del.length; i += 30) {
    const chunk = del.slice(i, i + 30);
    await env.DB.batch(chunk.map((id) => env.DB.prepare('DELETE FROM thread_items WHERE id = ?').bind(id)));
  }
  let split = 0;
  for (const m of moves) {
    const first = m.items[0];
    const tsList = m.items.map((r) => parseTs(r.published_at || r.added_at) || 0);
    const key = 'th:sp:' + Date.now().toString(36) + ':' + m.from + ':' + split;
    const tk = clusterTokens(first.title).slice(0, 14);
    const r = await env.DB.prepare('INSERT INTO threads (key, tokens, title, kind, first_seen, last_seen, item_count, source_count, importance, importance_reason, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(key, JSON.stringify(tk), first.title, 'news', new Date(Math.min.apply(null, tsList)).toISOString(), new Date(Math.max.apply(null, tsList)).toISOString(), m.items.length, new Set(m.items.map((x) => x.source_name)).size, null, null, now()).run();
    const nid = (r.meta && r.meta.last_row_id) || null;
    if (!nid) continue;
    const ids = m.items.map((x) => x.item_id);
    const ph = ids.map(() => '?').join(',');
    await env.DB.prepare('UPDATE thread_items SET thread_id = ? WHERE id IN (' + ph + ')').bind(nid, ...ids).run();
    for (const x of m.items) {
      const ref = String(x.ref || '');
      if (ref.indexOf('news:') === 0) {
        await env.DB.prepare('UPDATE news_items SET thread_id = ? WHERE id = ?').bind(nid, Number(ref.slice(5))).run();
      }
    }
    touched[nid] = 1;
    touched[m.from] = 1;
    split++;
  }
  // إعادة حساب أعداد الخيوط اللي اتلمست
  for (const tid of Object.keys(touched)) {
    const a = await env.DB.prepare("SELECT count(*) AS n, count(DISTINCT source_name) AS src, max(added_at) AS last, min(COALESCE(published_at, added_at)) AS first FROM thread_items WHERE thread_id = ?").bind(Number(tid)).first();
    if (!a) continue;
    await env.DB.prepare('UPDATE threads SET item_count = ?, source_count = ?, last_seen = ?, first_seen = ? WHERE id = ?')
      .bind(Number(a.n) || 0, Number(a.src) || 0, a.last || null, a.first || null, Number(tid)).run();
  }
  out.split_created = split;
  out.threads_touched = Object.keys(touched).length;
  return out;
}

async function runClusters(env) {
  await ensureTrack(env);
  const items = await safeAll(env,
    "SELECT id, source_name, title, link, published_at, fetched_at, thread_id FROM news_items WHERE fetched_at >= datetime('now','-2 days') ORDER BY id DESC LIMIT 300");
  const threads = await safeAll(env,
    "SELECT id, tokens, title, last_seen FROM threads WHERE last_seen >= datetime('now','-7 days') ORDER BY id DESC LIMIT 250");
  // عناوين موجودة في الخيوط، عشان الصف المكرر لنفس الحدث ما يتسجلش مرتين
  const seenTitles = {};
  try {
    const rows = await safeAll(env, "SELECT thread_id, title FROM thread_items WHERE added_at >= datetime('now','-10 days') LIMIT 3000");
    for (const r of rows) { (seenTitles[r.thread_id] = seenTitles[r.thread_id] || {})[normTitleKey(r.title)] = 1; }
  } catch (_) { /* القياس مش هيوقف الدورة */ }
  const tok = {};
  for (const t of threads) {
    try { tok[t.id] = JSON.parse(t.tokens || '[]'); } catch (_) { tok[t.id] = []; }
  }
  const stmts = [];
  let created = 0;
  let linked = 0;
  let skippedTime = 0;
  const deadline = Date.now() + CLUSTER_BUDGET_MS;
  for (const it of items) {
    if (it.thread_id) continue;
    // لو الميزانية خلصت: المادة تتسيب من غير خيط وتتجمّع في الدورة الجاية، أحسن من إن الدورة كلها تتقطع
    if (Date.now() > deadline) { skippedTime++; continue; }
    const tk = clusterTokens(it.title);
    if (tk.length < 2) continue;
    let best = null;
    let bestScore = 0;
    for (const t of threads) {
      const other = tok[t.id] || [];
      const sc = jaccard(tk, other);
      const shared = other.filter((x) => tk.indexOf(x) >= 0).length;
      const ratio = shared / Math.min(tk.length, other.length || 1);
      // عتبة أعلى من الأول + شرط إن المادة قريبة زمنيًا من آخر مادة في الخيط (٣ أيام)
      const at = parseTs(it.published_at || it.fetched_at) || 0;
      const near = Math.abs(at - (parseTs(t.last_seen) || at)) <= 3 * 86400000;
      const score = near && (sc >= 0.35 || (shared >= 3 && ratio >= 0.5)) ? Math.max(sc, ratio) : 0;
      if (score > bestScore) { bestScore = score; best = t; }
    }
    let tid = null;
    if (best) {
      tid = best.id;
      linked++;
    } else {
      tid = -Date.now() - it.id;
      created++;
      threads.push({ id: tid, tokens: JSON.stringify(tk.slice(0, 14)), title: it.title });
      tok[tid] = tk.slice(0, 14);
    }
    it.thread_id = tid;
    if (tid > 0) {
      const tkey = normTitleKey(it.title);
      const have = seenTitles[tid] || (seenTitles[tid] = {});
      if (have[tkey]) { stmts.push(env.DB.prepare('UPDATE news_items SET thread_id = ? WHERE id = ?').bind(tid, it.id)); continue; }
      have[tkey] = 1;
      stmts.push(env.DB.prepare('INSERT OR IGNORE INTO thread_items (thread_id, ref, source_name, source_url, title, published_at, added_at) VALUES (?,?,?,?,?,?,?)')
        .bind(tid, 'news:' + it.id, it.source_name, it.link, it.title, it.published_at, now()));
      stmts.push(env.DB.prepare('UPDATE news_items SET thread_id = ? WHERE id = ?').bind(tid, it.id));
    }
  }
  for (let i = 0; i < stmts.length; i += 30) await env.DB.batch(stmts.slice(i, i + 30));

  // الخيوط الجديدة: تتكتب مرة واحدة، وبعدها بنعرف معرّفها الحقيقي
  const newOnes = items.filter((x) => x.thread_id < 0);
  for (const it of newOnes) {
    const tk = tok[it.thread_id] || [];
    const r = await env.DB.prepare('INSERT INTO threads (key, tokens, title, kind, first_seen, last_seen, item_count, source_count, importance, importance_reason, created_at) VALUES (?,?,?,?,?,?,0,0,0,?,?)')
      .bind('th:' + Date.now().toString(36) + ':' + it.id, JSON.stringify(tk), it.title, 'news', it.published_at || it.fetched_at, it.fetched_at, null, now()).run();
    const real = (r.meta && r.meta.last_row_id) || null;
    if (real) {
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO thread_items (thread_id, ref, source_name, source_url, title, published_at, added_at) VALUES (?,?,?,?,?,?,?)')
          .bind(real, 'news:' + it.id, it.source_name, it.link, it.title, it.published_at, now()),
        env.DB.prepare('UPDATE news_items SET thread_id = ? WHERE id = ?').bind(real, it.id),
      ]);
      threads.push({ id: real, title: it.title });
    }
  }

  // تحديث أعداد الخيوط في استعلامين مجمّعين بدل استعلام لكل خيط
  const aggs = await safeAll(env,
    "SELECT thread_id, count(*) AS n, count(DISTINCT source_name) AS src, max(added_at) AS last, min(COALESCE(published_at, added_at)) AS first FROM thread_items WHERE added_at >= datetime('now','-7 days') GROUP BY thread_id");
  const titles = {};
  for (const t of threads) titles[t.id] = t.title;
  // بنقارن بقيم الخيوط الحالية، وبنكتب بس اللي اتغيّر فعلاً — كل صف تحديث بيتحسب على حصة الكتابة.
  const cur = await safeAll(env, 'SELECT id, item_count, source_count, last_seen, first_seen, importance FROM threads');
  const curById = {};
  for (const t of cur) curById[t.id] = t;
  const upd = [];
  for (const a of aggs) {
    const ttl = titles[a.thread_id];
    if (!ttl) continue;
    const imp = importanceOf(ttl, Number(a.src) || 0);
    const c = curById[a.thread_id];
    const n = Number(a.n) || 0, src = Number(a.src) || 0;
    if (c && Number(c.item_count) === n && Number(c.source_count) === src && String(c.last_seen || '') === String(a.last || '') && String(c.first_seen || '') === String(a.first || '') && Number(c.importance) === Number(imp.score)) { if (env.skip) env.skip.threads++; continue; }
    upd.push(env.DB.prepare('UPDATE threads SET item_count = ?, source_count = ?, last_seen = ?, first_seen = ?, importance = ?, importance_reason = ? WHERE id = ?')
      .bind(n, src, a.last || null, a.first || null, imp.score, imp.reason, a.thread_id));
  }
  for (let i = 0; i < upd.length; i += 30) await env.DB.batch(upd.slice(i, i + 30));
  return { items: items.length, threads: threads.length, created, linked, skipped_time: skippedTime };
}

// ---------- Workers AI ----------
async function aiJson(env, prompt, maxTokens) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    return { ok: false, reason: 'مفيش Workers AI binding على العامل ([ai] في wrangler.toml)' };
  }
  try {
    const r = await env.AI.run(AI_MODEL, {
      messages: [
        { role: 'system', content: 'انت محلل أخبار مصري. بترد بـ JSON صحيح بس، من غير أي كلام حواليه ومن غير تنسيق ماركداون.' },
        { role: 'user', content: prompt },
      ],
      max_tokens: maxTokens || 700,
    });
    let txt = '';
    if (typeof r === 'string') txt = r;
    else if (r && typeof r.response === 'string') txt = r.response;
    else if (r && typeof r.text === 'string') txt = r.text;
    else if (r && r.choices && r.choices[0] && r.choices[0].message && typeof r.choices[0].message.content === 'string') txt = r.choices[0].message.content;
    txt = String(txt).replace(/```json/gi, '').replace(/```/g, '').trim();
    const i = txt.indexOf('{');
    const j = txt.lastIndexOf('}');
    if (i < 0 || j <= i) return { ok: false, reason: 'رد الموديل مش JSON', raw: txt.slice(0, 300) };
    return { ok: true, json: JSON.parse(txt.slice(i, j + 1)), model: AI_MODEL };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e) };
  }
}

// ---------- توليد التوقعات من الخيوط ----------
// علامات إن الجملة بتقول حدث هيحصل، مش وصف عام
const EVENT_VERB = /((^|\s)(هي|هت|هن)[\u0621-\u064A]{2,})|(هيعلن|هيتم|هيتحسم|هيرفض|هيوافق|هيتقدم|هيصدر|هيبدأ|هيوقف|هينتهي|هيتعاقد|هيتقرر|هيقرر|هيزور|هيتوجه|هيفتتح|هيستقيل|هيتعين|هيحسم|هيرد|هيدخل|هيخرج|هيمدد|هيلغي|هيطرح|هيتحول|هيتغير|هينخفض|هيرتفع|هيغلق|هيفتح|هيوصل|هيتوقف|هيستأنف|هيعقد|هيشمل|هيستهدف)/;

function arDigitsToAscii(t) {
  return String(t || '').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

// كلام مطاط: لو موجود، التوقع مش قابل للفحص
const VAGUE = /(بشكل كبير|بشكل واضح|بشكل ملحوظ|بشكل عام|الموضوع ده|الموضوع دا|بعد كدا|بعد كده|فترة قصيرة|فترة قريبة|الأيام الجاية|الفترة الجاية|الأسابيع الجاية|قد يشهد|ربما|ممكن يحصل|متوقع بشكل)/;
// لازم ميعاد مكتوب: مدة أو يوم أو شهر أو حد زمني
const DATE_RE = /(خلال\s*[0-9\u0660-\u0669]+\s*(يوم|أيام|أسبوع|أسابيع|شهر|شهور)|خلال\s*(يوم|يومين|أسبوع|أسبوعين|شهر|شهرين)|قبل\s*(نهاية|بداية|آخر|أول|يوم|منتصف)|بحلول|حتى\s*(نهاية|يوم)|يوم\s*(الأحد|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت)|(الأحد|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت)\s*(الجاي|القادم|المقبل)|(نهاية|بداية|أول|منتصف)\s*(الشهر|الأسبوع|ديسمبر|يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر)|[0-9\u0660-\u0669]+\s*(ديسمبر|يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر))/;

// بيرجّع سبب الرفض، أو null لو التوقع مقبول
function validateForecast(t, items, lines, scenario, indicators, refute) {
  if (!scenario || !indicators || !refute) return 'سيناريو أو علامات أو شرط إبطال فاضي';
  if (jaccard(clusterTokens(scenario), clusterTokens(t.title)) >= 0.6) return 'السيناريو ده إعادة صياغة لعنوان الخبر، مش توقع';
  if (!EVENT_VERB.test(scenario)) return 'السيناريو كلام عام من غير حدث واضح هيحصل';
  if (VAGUE.test(scenario)) return 'في كلام مطاط مش قابل للفحص: ' + (scenario.match(VAGUE) || [''])[0];
  if (!DATE_RE.test(scenario)) return 'السيناريو مش محدد بميعاد (لازم: خلال ٧ أيام / قبل نهاية الشهر / يوم الأحد الجاي)';
  // العلامات: إيه اللي لو ظهر يبقى التوقع حصل، بميعاد
  if (clusterTokens(indicators).length < 4) return 'العلامات قصيرة وعامة، لازم تفاصيل تتشاف';
  if (!DATE_RE.test(indicators)) return 'العلامات مش محددة بميعاد';
  // الإبطال: إيه اللي لو حصل يبقى التوقع غلط، بميعاد
  if (clusterTokens(refute).length < 4) return 'شرط الإبطال قصير وعام، لازم حادثة تتشاف';
  if (!DATE_RE.test(refute)) return 'شرط الإبطال مش محدد بميعاد';
  // أي رقم في السيناريو لازم يكون في المواد. مدة التوقع نفسها (خلال ٧ أيام) مش رقم خبر
  const srcText = items.map((x) => String(x.title || '')).join(' ') + ' ' + lines;
  const nums = arDigitsToAscii(scenario).replace(/(خلال|بعد|في)\s*[0-9]+\s*(يوم|أيام|أسبوع|أسابيع)/g, ' ').match(/[0-9]+/g) || [];
  const badNum = nums.find((n) => srcText.indexOf(n) < 0);
  if (badNum) return 'رقم مش موجود في المواد: ' + badNum;
  return null;
}

async function runForecasts(env, limit, opts) {
  const o = opts || {};
  await ensureTrack(env);
  if (!env.AI) return { ok: false, reason: 'مفيش Workers AI binding على العامل', created: 0 };
  const lim = Number(limit) || 3;
  const skipOpen = o.ignoreOpen ? '' : "AND NOT EXISTS (SELECT 1 FROM forecasts f WHERE f.thread_id = t.id AND f.status = 'open')";
  const cands = await safeAll(env,
    `SELECT t.id, t.title, t.item_count, t.source_count, t.importance FROM threads t
      WHERE t.item_count >= 2 AND t.source_count >= 2 ` + skipOpen + `
      ORDER BY t.importance DESC, t.last_seen DESC LIMIT ?`, lim);
  const made = [];
  const rejectedList = [];
  const tried = [];
  for (const t of cands) {
    const items = await safeAll(env, 'SELECT title, source_name, source_url, published_at FROM thread_items WHERE thread_id = ? ORDER BY added_at DESC LIMIT 8', t.id);
    if (items.length < 2) continue;
    const lines = items.map((x, i) => (i + 1) + ') «' + String(x.title).slice(0, 160) + '» — ' + (x.source_name || 'مصدر') + ' — ' + String(x.published_at || '').slice(0, 10)).join('\n');
    const prompt = 'المواد دي كلها من مصادر مختلفة وبتتكلم عن نفس الموضوع:\n' + lines +
      '\n\nاكتب توقع واحد قابل للفحص عن اللي ممكن يحصل في الموضوع ده، بحيث يتحسم من الأخبار نفسها بعد مدة.\n' +
      'قواعد إلزامية: (١) السيناريو يقول حاجة لسه ما حصلتش ومكتوب فيه ميعاد صريح (زي: خلال ٧ أيام / قبل نهاية الشهر / يوم الأحد الجاي)، ومش إعادة صياغة لعنوان موجود. ' +
      '(٢) العلامات: حاجات تتشاف في الأخبار، ومكتوب فيها ميعاد. (٣) شرط الإبطال: حادثة قابلة للرصد ومكتوب فيها ميعاد. ' +
      '(٤) ممنوع أي رقم مش مكتوب في المواد اللي فوق. (٥) ممنوع كلام مطاط زي «بشكل كبير» أو «بعد كدا» أو «الموضوع ده». ' +
      'لو مش قادر تكتب الميعاد في التلاتة، رد بـ {} بدل ما تخترع.\n' +
      'رد بـ JSON بالشكل ده بالظبط:\n' +
      '{"scenario_ar":"جملة أو جملتين بالعامية المصرية","horizon_days":7,"indicators_ar":"العلامات اللي تتراقب","refute_ar":"اللي لو حصل يبقى التوقع غلط"}\n' +
      'شروط: horizon_days رقم صحيح من 3 لـ 14. ممنوع أي نسبة ثقة. ممنوع أي رقم مش موجود في المواد. متكتبش أي كلام بره الـJSON.';
    let scenario = '';
    let indicators = '';
    let refute = '';
    let horizon = 7;
    let rejected = null;
    let aiModel = '';
    const attempts = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      const ai = await aiJson(env, attempt === 1 ? prompt : prompt + '\n\nالمحاولة اللي فاتت اترفضت بسبب: ' + rejected + '. اكتب توقع مختلف فعلاً.', 600);
      if (!ai.ok) return { ok: false, reason: ai.reason, created: made.length, raw: ai.raw || null };
      aiModel = ai.model || '';
      const j = ai.json || {};
      scenario = String(j.scenario_ar || '').trim();
      indicators = String(j.indicators_ar || '').trim();
      refute = String(j.refute_ar || '').trim();
      horizon = Number(j.horizon_days);
      if (!isFinite(horizon)) horizon = 7;
      horizon = Math.max(3, Math.min(14, Math.round(horizon)));
      rejected = validateForecast(t, items, lines, scenario, indicators, refute);
      attempts.push({ attempt: attempt, scenario: scenario.slice(0, 140), verdict: rejected || 'مقبول' });
      if (!rejected) break;
    }
    tried.push({ thread: t.title, accepted: !rejected, scenario: scenario.slice(0, 160), attempts: attempts });
    if (rejected) { rejectedList.push({ thread: t.title, why: rejected }); continue; }
    if (o.dry) continue;
    const horizonAt = new Date(Date.now() + horizon * 86400000).toISOString();
    const evidence = items.map((x) => ({ title: String(x.title).slice(0, 160), source: x.source_name || null, url: x.source_url || null, at: x.published_at || null }));
    const ins = await env.DB.prepare('INSERT INTO forecasts (thread_id, scenario_ar, horizon_days, horizon_at, evidence, indicators_ar, refute_ar, model, created_at, status) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(t.id, scenario, horizon, horizonAt, JSON.stringify(evidence), indicators, refute, aiModel, now(), 'open').run();
    made.push({ id: (ins.meta && ins.meta.last_row_id) || null, thread: t.title, scenario, horizon });
  }
  const out = { ok: true, created: made.length, forecasts: made, candidates: cands.length, rejected: rejectedList };
  if (o.dry) out.tried = tried;
  return out;
}

// ---------- تصحيح التوقعات عند ميعادها ----------
async function runForecastScore(env, limit, opts) {
  const o = opts || {};
  await ensureTrack(env);
  // وضع التجربة: توقع محدد بالرقم، من غير أي كتابة — عشان نثبت إن الفحص شغال قبل ما يحين ميعاد أي توقع
  const due = o.id
    ? await safeAll(env, 'SELECT * FROM forecasts WHERE id = ?', Number(o.id))
    : await safeAll(env,
      "SELECT * FROM forecasts WHERE status = 'open' AND horizon_at <= ? ORDER BY horizon_at LIMIT ?", now(), Number(limit) || 5);
  const out = [];
  for (const f of due) {
    const newItems = await safeAll(env,
      "SELECT title, source_name, source_url, published_at, added_at FROM thread_items WHERE thread_id = ? AND added_at > ? ORDER BY added_at DESC LIMIT 10",
      f.thread_id, f.created_at);
    if (!newItems.length) {
      if (!o.dry) await env.DB.prepare("UPDATE forecasts SET status = 'scored', verdict = 'unresolved', scored_at = ?, score_note = ? WHERE id = ?")
        .bind(now(), 'مفيش أي مادة جديدة في الخيط خلال المهلة، فمفيش دليل يحسم التوقع', f.id).run();
      out.push({ id: f.id, verdict: 'unresolved' });
      continue;
    }
    if (!env.AI) {
      out.push({ id: f.id, verdict: null, reason: 'مفيش Workers AI binding' });
      continue;
    }
    const lines = newItems.map((x, i) => (i + 1) + ') «' + String(x.title).slice(0, 160) + '» — ' + (x.source_name || 'مصدر') + ' — ' + String(x.published_at || '').slice(0, 10)).join('\n');
    const prompt = 'التوقع اللي اتكتب:\n«' + f.scenario_ar + '»\n\nعلامات المتابعة: ' + f.indicators_ar +
      '\nاللي يبطله: ' + f.refute_ar + '\n\nالأدلة الجديدة اللي ظهرت بعده:\n' + lines +
      '\n\nقرارك في التوقع ده بناءً على الأدلة الجديدة بس. رد بـ JSON:\n' +
      '{"verdict":"right|wrong|partial|unresolved","note_ar":"سبب القرار في جملة أو اتنين، مع ذكر رقم المادة اللي استندت عليها"}\n' +
      'استخدم unresolved لو الأدلة الجديدة مالهاش علاقة بموضوع التوقع. متكتبش أي كلام بره الـJSON.';
    const ai = await aiJson(env, prompt, 400);
    if (!ai.ok) { out.push({ id: f.id, verdict: null, reason: ai.reason }); continue; }
    const v = String((ai.json && ai.json.verdict) || '').toLowerCase();
    const verdict = ['right', 'wrong', 'partial', 'unresolved'].includes(v) ? v : 'unresolved';
    const note = String((ai.json && ai.json.note_ar) || '').slice(0, 600);
    if (!o.dry) await env.DB.prepare("UPDATE forecasts SET status = 'scored', verdict = ?, scored_at = ?, score_note = ? WHERE id = ?")
      .bind(verdict, now(), note, f.id).run();
    out.push({ id: f.id, verdict, note });
  }
  return { due: due.length, scored: out.length, dry: !!o.dry, results: out };
}

// ---------- المشغّل الواحد اللي الكرون بينداه ----------
// عدّاد كتابة حقيقي: D1 بيرجّع meta.rows_written مع كل استعلام، وكل صف مكتوب
// بيتحسب على الحصة اليومية (والفهارس بتزود العدد). بنلف env.DB عشان نقيس الدورة كلها.
// اسم مختصر للاستعلام عشان نعرف مين اللي بيكتب: «VERB table» مع علامة ^ لو upsert.
function sqlWriteKey(sql) {
  const s = String(sql || '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^(insert|update|delete|replace)\s+(?:or\s+\w+\s+)?(?:into\s+)?([a-z_][a-z0-9_]*)/i);
  if (!m) return 'other';
  let k = m[1].toUpperCase() + '_' + m[2];
  if (/on conflict/i.test(s)) k += '^';
  return k;
}

function meteredDb(db) {
  const acc = { writes: 0, queries: 0, rows: 0, by: {} };
  // تفكيك الكتابة لكل استعلام: مين بيكتب كام صف في الدورة.
  const addW = (key, n) => {
    const v = Number(n) || 0;
    if (!v) return;
    acc.writes += v;
    acc.by[key] = (acc.by[key] || 0) + v;
  };
  // rows_read من D1 هو اللي بيتحاسب على الحصة المجانية، فبنقيسه هو مش عدد الاستعلامات بس.
  const note = (r) => { acc.rows += Number((r && r.meta && r.meta.rows_read) || 0); return r; };
  const wrap = (st, sql) => ({
    bind: function () { return wrap(st.bind.apply(st, arguments), sql); },
    run: async function () {
      const r = await st.run();
      addW(sqlWriteKey(sql), (r && r.meta && r.meta.rows_written) || 0);
      acc.queries++;
      return note(r);
    },
    first: async function () { return note(await st.first.apply(st, arguments)); },
    all: async function () { return note(await st.all.apply(st, arguments)); },
    _st: st,
    _sql: sql,
  });
  return {
    prepare: (sql) => { acc.queries++; return wrap(db.prepare(sql), sql); },
    batch: async (stmts) => {
      const list = stmts || [];
      const raw = list.map((x) => (x && x._st) || x);
      const res = await db.batch(raw);
      acc.queries++;
      (res || []).forEach((r, i) => {
        addW(sqlWriteKey(list[i] && list[i]._sql), (r && r.meta && r.meta.rows_written) || 0);
        acc.rows += Number((r && r.meta && r.meta.rows_read) || 0);
      });
      return res;
    },
    exec: (q) => db.exec(q),
    _acc: acc,
  };
}

// طلبات تشغيل الدورة: الزرار بيسجل طلب، وكرون الخمس دقايق هو اللي بينفذه.
let JOB_REQUESTS_READY = false;
async function ensureJobRequests(env) {
  if (JOB_REQUESTS_READY) return;
  JOB_REQUESTS_READY = true;
  try {
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS job_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, requested_by TEXT, requested_at TEXT, status TEXT,
      started_at TEXT, finished_at TEXT, wait_s INTEGER, run_s INTEGER, note TEXT)`).run();
  } catch (_) { JOB_REQUESTS_READY = false; /* موجودة أو القاعدة مش متاحة */ }
}

// بيفرغ الطابور: دورة واحدة بس في المرة، ومش بيبدأ لو فيه دورة شغالة.
async function drainJobRequests(env) {
  await ensureJobRequests(env);
  const req = await env.DB.prepare("SELECT * FROM job_requests WHERE status = 'queued' ORDER BY id LIMIT 1").first();
  if (!req) return { drained: false, reason: 'مفيش طلبات' };
  const last = await env.DB.prepare('SELECT id, started_at, detail FROM track_runs ORDER BY id DESC LIMIT 1').first();
  if (last && last.started_at) {
    const at = parseTs(last.started_at);
    const unfinished = String(last.detail || '').indexOf('ms_total=') < 0;
    if (at && unfinished && Date.now() - at < 6 * 60000) return { drained: false, reason: 'فيه دورة شغالة' };
  }
  const startedAt = now();
  await env.DB.prepare("UPDATE job_requests SET status = 'running', started_at = ? WHERE id = ?").bind(startedAt, req.id).run();
  const waitS = Math.max(0, Math.round((parseTs(startedAt) - parseTs(req.requested_at)) / 1000));
  const t0 = Date.now();
  let ok = false;
  let err = null;
  let out = null;
  try { out = await runAllJobs(env, 'manual-queued:' + String(req.requested_by || '')); ok = true; } catch (e) { err = String((e && e.message) || e); }
  const runS = Math.round((Date.now() - t0) / 1000);
  await env.DB.prepare("UPDATE job_requests SET status = ?, finished_at = ?, wait_s = ?, run_s = ?, note = ? WHERE id = ?")
    .bind(ok ? 'done' : 'failed', now(), waitS, runS, err ? err.slice(0, 200) : null, req.id).run();
  // بنلحق وقت الانتظار ووقت التنفيذ على سجل الدورة نفسه عشان يبانوا منفصلين
  try {
    const id = (out && out.run_id) || null;
    const lastRun = id ? await env.DB.prepare('SELECT id, detail FROM track_runs WHERE id = ?').bind(id).first() : null;
    if (lastRun) {
      const det = String(lastRun.detail || '') + ' queue_wait_s=' + waitS + ' drain_run_s=' + runS;
      await env.DB.prepare('UPDATE track_runs SET detail = ? WHERE id = ?').bind(det.slice(-900), lastRun.id).run();
    }
  } catch (_) { /* التسجيل مش هيوقف الطابور */ }
  return { drained: true, waitS, runS, ok };
}

async function runAllJobs(env, reason, opts = {}) {
  // المراحل التقيلة (تجميع الخيوط + التنبؤ + التقييم) مش لازم تشتغل كل نص ساعة:
  // الكرون بينداها على دورة من كل دورتين (كل ساعة). الرصد والأخبار تفضل كل نص ساعة.
  const heavy = opts.heavy !== false;
  await ensureTrack(env);
  const last = await env.DB.prepare('SELECT id, started_at FROM track_runs ORDER BY id DESC LIMIT 1').first();
  if (last && last.started_at) {
    const at = parseTs(last.started_at);
    if (String(reason || '').indexOf('cron:') === 0 && at && Date.now() - at < 20 * 60000) {
      // بنسجل إن الكرون اتخطى الدورة عشان يبان لو القاعدة دي بتكلفنا دورة.
      try {
        const row = await env.DB.prepare('SELECT id, detail FROM track_runs ORDER BY id DESC LIMIT 1').first();
        if (row) {
          const note = 'cron_skipped=' + new Date().toISOString() + ' prev_run=' + String(last.started_at);
          const det = row.detail ? String(row.detail) + ' | ' + note : note;
          await env.DB.prepare('UPDATE track_runs SET detail = ? WHERE id = ?').bind(det.slice(-500), row.id).run();
        }
      } catch (_) { /* التسجيل مش هيوقف الدورة */ }
      return { skipped: 'لسه فيه فحص شغال أو خلص قبل أقل من ٢٠ دقيقة' };
    }
  }
  SUB.n = 0; SUB.skipped = 0; SUB.limit = SUBREQ_TRACK_LIMIT;
  const meter = meteredDb(env.DB);
  const env2 = Object.assign({}, env, { DB: meter });
  env2.skip = { posts: 0, prices: 0, threads: 0 };
  // نقيس كل مرحلة لوحدها عشان نعرف مين اللي بياكل حصة الكتابة.
  const wOf = () => meter._acc.writes;
  // ونفس الحاجة للقراءة: صفوف D1 المقروءة في كل مرحلة، لأن دي اللي بتضرب السقف اليومي.
  const rOf = () => meter._acc.rows;
  // بنقيس الوقت لكل مرحلة لوحدها، مش بس الكتابة.
  const ms = {};
  const tOf = (k, t) => { ms[k] = Date.now() - t; };
  const b0 = wOf();
  const q0 = rOf();
  let t = Date.now();
  const track = await runTrack(env2, reason);
  tOf('track', t);
  const b1 = wOf();
  const q1 = rOf();
  const sTrack = SUB.n;
  SUB.limit = SUBREQ_CAP - SUBREQ_RESERVE;
  t = Date.now();
  const news = await runNews(env2);
  tOf('news', t);
  const b2 = wOf();
  const q2 = rOf();
  const sNews = SUB.n;
  SUB.limit = SUBREQ_CAP;
  t = Date.now();
  const clusters = heavy ? await runClusters(env2) : { skipped_heavy: true };
  tOf('clusters', t);
  const b3 = wOf();
  const q3 = rOf();
  t = Date.now();
  const forecasts = heavy ? await runForecasts(env2, 2) : { skipped_heavy: true };
  tOf('forecasts', t);
  const b4 = wOf();
  const q4 = rOf();
  t = Date.now();
  const scoring = heavy ? await runForecastScore(env2, 5) : { skipped_heavy: true };
  tOf('scoring', t);
  const b5 = wOf();
  const q5 = rOf();
  const sAll = SUB.n;
  const parts = { track: b1 - b0, news: b2 - b1, clusters: b3 - b2, forecasts: b4 - b3, scoring: b5 - b4 };
  const rparts = { track: q1 - q0, news: q2 - q1, clusters: q3 - q2, forecasts: q4 - q3, scoring: q5 - q4 };
  // نسجّل المقاس على صف الدورة نفسه عشان يبان من غير أدوات Cloudflare.
  try {
    // الصف بتاع الدورة دي تحديداً: لو فيه دورة تانية بدأت في نفس الوقت، «الأحدث» ممكن يكون بتاعها.
    const mine = (track && track.run_id) ? { id: track.run_id } : await env.DB.prepare('SELECT id FROM track_runs ORDER BY id DESC LIMIT 1').first();
    const lastRun = (mine && mine.id) ? await env.DB.prepare('SELECT id, detail FROM track_runs WHERE id = ?').bind(mine.id).first() : null;
    if (lastRun) {
      const sk = env2.skip || { posts: 0, prices: 0, threads: 0 };
      const saved = Number(sk.posts) + Number(sk.prices) * 2 + Number(sk.threads);
      const note = 'writes=' + meter._acc.writes + ' queries=' + meter._acc.queries + ' reads=' + meter._acc.rows +
        ' skipped_posts=' + sk.posts + ' skipped_prices=' + sk.prices + ' skipped_threads=' + sk.threads +
        ' saved_rows=' + saved + ' before_rows=' + (meter._acc.writes + saved) +
        ' w_track=' + parts.track + ' w_news=' + parts.news + ' w_clusters=' + parts.clusters +
        ' w_forecasts=' + parts.forecasts + ' w_scoring=' + parts.scoring +
        ' r_track=' + rparts.track + ' r_news=' + rparts.news + ' r_clusters=' + rparts.clusters +
        ' r_forecasts=' + rparts.forecasts + ' r_scoring=' + rparts.scoring + ' heavy=' + (heavy ? 1 : 0) +
        ' ms_track=' + ms.track + ' ms_news=' + ms.news + ' ms_clusters=' + ms.clusters +
        ' ms_forecasts=' + ms.forecasts + ' ms_scoring=' + ms.scoring + ' ms_total=' + (ms.track + ms.news + ms.clusters + ms.forecasts + ms.scoring) +
        ' news_ok=' + ((news && news.ok) || 0) + ' news_failed=' + ((news && news.failed) || 0) +
        ' news_cut=' + ((news && news.cut) || 0) + ' cut_names=' + (((news && news.cut_names) || []).join(',') || '-') +
        ' clusters_skipped=' + ((clusters && clusters.skipped_time) || 0) + ' clusters_created=' + ((clusters && clusters.created) || 0) +
        ' pages_alt=' + ((track && track.alt) || 0) + ' subreq_track=' + sTrack + ' subreq_news=' + (sNews - sTrack) + ' subreq_total=' + sAll + ' subreq_cap=' + SUBREQ_CAP + ' subreq_skipped=' + SUB.skipped +
        // تفكيك الكتابة: أعلى ٦ استعلامات بالصفوف المكتوبة في الدورة دي
        ' w_by=' + Object.keys(meter._acc.by || {}).sort((a, b) => meter._acc.by[b] - meter._acc.by[a]).slice(0, 6).map((k) => k + ':' + meter._acc.by[k]).join(',');
      const det = lastRun.detail ? String(lastRun.detail) + ' | ' + note : note;
      await env.DB.prepare('UPDATE track_runs SET detail = ? WHERE id = ?').bind(det.slice(-900), lastRun.id).run();
    }
  } catch (_) { /* لو القياس فشل مش هنوقف الدورة */ }
  // عدّاد قراءات اليوم: بنسجل اللي الدورة قرأته فعلاً (مرة واحدة في نهاية الدورة).
  try { await addReadRows(env, meter._acc.rows, { force: true }); } catch (_) { /* العدّاد مش هيوقف الدورة */ }
  return { track, news, clusters, forecasts, scoring, writes: meter._acc.writes, queries: meter._acc.queries, reads: meter._acc.rows, rparts, heavy, skip: env2.skip, parts, ms, run_id: (track && track.run_id) || null };
}

export default {
  async fetch(request, env, ctx) {
    __d1rows = 0;
    const u0 = new URL(request.url);
    // كاش على الحافة لطلبات القراءة المتكررة: نفس المستخدم ونفس الرابط خلال المدة = صفر قراءة من D1.
    const HAS_CACHE = (typeof caches !== 'undefined' && caches && caches.default) ? true : false;
    // مسارات الأدمن والدخول وكود الاسترجاع مش بتتكاشّى أبدًا، لأنها حساسة ومرتبطة بالجلسة.
    const p0 = u0.pathname;
    const cacheable = HAS_CACHE && request.method === 'GET' && p0.indexOf('/api/') === 0 && p0 !== '/api/me'
      && p0.indexOf('/api/admin/') !== 0 && p0.indexOf('/api/auth/') !== 0 && p0 !== '/api/health';
    // مسارات قراءة ثقيلة: لو عدّاد اليوم وصل ٩٠٪ من حد D1 المجاني، بنوقفها عن لمس القاعدة
    // بدل ما المنصة كلها ترجع 503 لباقي اليوم. بترجع لحلها أوتوماتيك بعد منتصف الليل UTC.
    const HEAVY_READ = ['/api/dashboard', '/api/console', '/api/news', '/api/forecast', '/api/items', '/api/intel', '/api/search'];
    if (request.method === 'GET' && HEAVY_READ.indexOf(p0) >= 0) {
      const b = await readBudget(env);
      if (b.level === 'critical') {
        return json({
          ok: false,
          code: 'd1_read_budget',
          error: 'حصة قراءة قاعدة البيانات قربت تخلص النهاردة، فالقراءة الثقيلة متوقفة مؤقتًا. الأرقام ترجع بعد منتصف الليل UTC.',
          read_budget: b,
        }, 503);
      }
    }
    let ck = null;
    if (cacheable) {
      // مفتاح الكاش من SHA-256 كامل لهيدر Authorization: هاش ضعيف 32-bit كان يسمح بتصنيع هيدر
      // مزيّف بنفس الهاش وقراءة رد محفوظ لمستخدم تاني، لأن البحث في الكاش بيحصل قبل فحص الجلسة.
      const auth = request.headers.get('authorization') || '';
      const h = await sha256hex(auth);
      ck = new Request('https://d1cache.internal' + u0.pathname + u0.search + (u0.search ? '&' : '?') + 'k=' + h, { method: 'GET' });
      const hit = await caches.default.match(ck);
      if (hit) {
        const out = new Response(hit.body, hit);
        out.headers.set('x-cache', 'HIT');
        out.headers.set('x-d1-rows', '0');
        out.headers.set('cache-control', 'private, no-store');
        return out;
      }
    }
    const res = await this.__route(request, env, ctx);
    // ميزانية القراءات: بنسجّل اللي الطلب ده قرأه فعلاً، والكتابة نفسها مقيّدة مرة كل ٦٠ ثانية.
    if (__d1rows > 0) {
      const flush = addReadRows(env, __d1rows).catch(() => null);
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(flush);
      else await flush;
    }
    if (ck && res && res.status === 200) {
      const copy = res.clone();
      const hd = new Headers(copy.headers);
      // المدد اتطوّلت: ٤٥ ثانية كانت بتخلي الداشبورد يقرا من القاعدة كل دقيقة تقريبًا.
      const HEAVY = ['/api/dashboard', '/api/news', '/api/forecast', '/api/items', '/api/intel', '/api/console'];
      let ttl = 90;
      if (HEAVY.indexOf(u0.pathname) >= 0) ttl = 300;
      else if (u0.pathname === '/api/ops') ttl = 120;
      else if (u0.pathname === '/api/ops/read-budget') ttl = 120;
      else if (u0.pathname === '/api/health') ttl = 60;
      hd.set('cache-control', 'public, max-age=' + ttl);
      hd.delete('x-d1-rows');
      hd.set('x-cache', 'MISS');
      ctx.waitUntil(caches.default.put(ck, new Response(copy.body, { status: 200, headers: hd })));
    }
    return res;
  },

  async __route(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      // فحص الصحة قبل أي تهيئة أو استعلام: ما بيعملش CREATE TABLE ولا بيقرا من D1 خالص.
      // الحالة بتيجي من لقطة كتبها آخر دورة كرون؛ الفحص الحقيقي للقاعدة في /api/ops.
      if (path === '/api/health') {
        // ربط القاعدة نفسه بيتشاف من غير أي استعلام.
        if (!env.DB) return json({ ok: false, error: 'd1_binding_missing', fix: 'add a D1 binding named DB pointing to mirsad_db, then reload' }, 500);
        // الفحص بيقيس عمر آخر دورة فعلية من القاعدة نفسها، مش من لقطة.
        // السبب: وقت انقطاع الكتابة الدورة بتموت قبل ما تكتب اللقطة، فاللقطة بتفضل قديمة
        // وبتقول ok — والفحص بيسكت بالظبط في العطل اللي المفروض ينبه له.
        // القراءة شغالة وقت انقطاع الكتابة، فالعمر بيبان صح.
        let lastAge = null;
        let lastId = null;
        let readFailed = false;
        try {
          const row = await env.DB.prepare('SELECT id, started_at FROM track_runs ORDER BY id DESC LIMIT 1').first();
          if (row && row.started_at) {
            lastId = row.id;
            const at = Date.parse(row.started_at);
            if (Number.isFinite(at)) lastAge = Math.max(0, Math.round((Date.now() - at) / 60000));
          }
        } catch (e) {
          readFailed = true;
        }
        const snap = readFailed ? await readHealthSnapshot(env) : null;
        const snapOk = snap && typeof snap.db_ok === 'boolean' ? snap.db_ok : null;
        const STALE_MIN = 45; // ١.٥× تردد الدورة (نص ساعة)
        const stale = lastAge != null && lastAge > STALE_MIN;
        const ok = !readFailed && snapOk !== false && !stale;
        const body = { ok };
        if (!ok) {
          body.reason = readFailed ? 'db_read_failed' : (snapOk === false ? 'last_cycle_failed' : 'stale_cycle');
          if (lastAge != null) body.last_run_age_minutes = lastAge;
          if (lastId != null) body.last_run_id = lastId;
        } else if (lastAge != null) {
          body.last_run_age_minutes = lastAge;
        }
        const out = json(body, ok ? 200 : 503);
        out.headers.set('cache-control', 'public, max-age=60');
        return out;
      }

      if (path.startsWith('/api/') && env.DB) {
        try { await ensureInit(env); await ensureModules(env); }
        catch (e) {
          const m = String((e && e.message) || e);
          // تفاصيل الخطأ الداخلية بتتسجل في سجلات العامل بس، وما بترجعش لغير المسجلين:
          // نص خطأ D1 كان بيوضح حد الحصة واسم الحساب ورابط دعم Cloudflare لأي زائر.
          const quota = /exceeded D1|daily row read limit/i.test(m);
          const code = quota ? 'd1_read_limit' : (e && e.db_unavailable ? 'd1_unavailable' : 'init_failed');
          console.error('route init failed [' + code + ']: ' + m);
          if (e && e.db_unavailable) return json({ error: 'قاعدة البيانات مش متاحة دلوقتي، جرّب بعد شوية', code }, 503);
          if (!/duplicate column name/i.test(m)) return json({ error: 'init failed', code }, 500);
        }
      }

      if (path === '/' || path === '/index.html') return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });

      // صفحات قانونية عامة (شرط تحقق Google OAuth): من غير جلسة، ومن غير أي بيانات.
      if (path === '/privacy' || path === '/privacy/')
        return new Response(PRIVACY_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
      if (path === '/terms' || path === '/terms/')
        return new Response(TERMS_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });

      // لوحة القيادة: التخطيط المعتمد من المالك. صفحة عامة، وبياناتها من /api/console بجلسة.
      if (path === '/console') return new Response(CONSOLE_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

      // صفحة الرابط المباشر: لا تفعل شيئاً بنفسها، فقط تبدّل الرمز بجلسة ثم تدخل.
      if (path === '/login')
        return new Response(LOGIN_PAGE, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
          },
        });

      // البصمة/Passkey اتلغت بقرار المالك (19 ديسمبر 2026). الصفحة مش موجودة خلاص،
      // وكل مساراتها مقفولة تحت في أول التوجيه. البيانات القديمة باقية في الجداول بلا استخدام.
      if (path === '/passkey')
        return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

      // ===== طابور مراجعة مِرصد =====
      // المسودات ما بقتش تتحفظ في المستودع العام (كانت بتتكشف لأي زائر على GitHub Pages).
      // المخزن الدائم هنا: جدول review_queue في D1. الكتابة لسيرفر الاستيراد بتوكن،
      // والقراءة والاعتماد للمالك بجلسة. لو IMPORT_TOKEN مش متظبط، الكتابة بترجع 503
      // وسيرفر الاستيراد بيكمل على الكاش زي ما هو، من غير ما يفشل.
      if (path === '/api/review-queue' || path === '/api/review-queue/resolve') {
        const origin = String(request.headers.get('origin') || '');
        const allowed = ['https://elsayedabosama1-cmyk.github.io', 'https://media-command-center.elsayedabosama1.workers.dev'];
        const cors = allowed.indexOf(origin) >= 0 ? {
          'access-control-allow-origin': origin,
          'access-control-allow-headers': 'authorization, content-type, x-import-token',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-max-age': '86400',
          vary: 'origin',
        } : {};
        const qjson = (data, status = 200) => new Response(JSON.stringify(data), {
          status,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors },
        });
        if (method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
        if (method === 'POST' && path === '/api/review-queue') {
          const expected = String(env.IMPORT_TOKEN || '');
          if (!expected) return qjson({ error: 'import token not configured', code: 'import_token_missing' }, 503);
          const got = String(request.headers.get('x-import-token') || '');
          let by = '';
          if (got && (await sha256hex(got)) === (await sha256hex(expected))) by = 'import';
          else {
            const auth = await userFromRequest(env, request);
            if (auth && auth.user.role === 'owner') by = 'owner';
          }
          if (!by) return qjson({ error: 'authentication required' }, 401);
          const payload = await request.json().catch(() => null);
          const items = payload && Array.isArray(payload.items) ? payload.items : null;
          if (!items || !items.length) return qjson({ error: 'items required' }, 400);
          let stored = 0;
          let written = 0;
          for (const item of items.slice(0, 500)) {
            const id = String((item && item.id) || '').slice(0, 80);
            if (!id) continue;
            // نفس حارس الأخبار: الصف بيتكتب بس لو فيه تغيير حقيقي. الطابور ٥٠٠ صف ثابت
            // والاستيراد بيعيد بعتهم كل ٣٠ دقيقة، فكل إعادة كتابة من غير تغيير بتتصرف من حصة الكتابة.
            const r = await env.DB.prepare(
              'INSERT INTO review_queue (id,payload,state,source,created_at,updated_at) VALUES (?,?,?,?,?,?) ' +
              'ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, state=excluded.state, source=excluded.source, updated_at=excluded.updated_at ' +
              "WHERE review_queue.payload <> excluded.payload OR COALESCE(review_queue.state,'') <> COALESCE(excluded.state,'') OR COALESCE(review_queue.source,'') <> COALESCE(excluded.source,'')"
            ).bind(id, JSON.stringify(item), String(item.st || ''), String(item.src || ''), now(), now()).run();
            stored += 1;
            written += Number((r && r.meta && r.meta.changes) || 0);
          }
          return qjson({ ok: true, stored, written, by });
        }
        if (method === 'POST' && path === '/api/review-queue/resolve') {
          const auth = await userFromRequest(env, request);
          if (!auth || auth.user.role !== 'owner') return qjson({ error: 'authentication required' }, 401);
          const payload = await request.json().catch(() => null);
          const id = String((payload && payload.id) || '').slice(0, 80);
          const state = String((payload && payload.state) || '').slice(0, 20);
          if (!id) return qjson({ error: 'id required' }, 400);
          if (!state) return qjson({ error: 'state required' }, 400);
          // published = اتاخد للملف العام خلاص، فبيتشال من الطابور. غيره بيتسجل حالته.
          if (state === 'published') {
            const r = await env.DB.prepare('DELETE FROM review_queue WHERE id = ?').bind(id).run();
            await audit(env, auth.user.email, 'review_queue.published', 'review_queue', null, id).catch(() => {});
            return qjson({ ok: true, removed: Number(r.meta.changes) || 0, state });
          }
          await env.DB.prepare('UPDATE review_queue SET state = ?, updated_at = ? WHERE id = ?').bind(state, now(), id).run();
          await audit(env, auth.user.email, 'review_queue.' + state, 'review_queue', null, id).catch(() => {});
          return qjson({ ok: true, state });
        }
        if (method === 'GET') {
          const auth = await userFromRequest(env, request);
          if (!auth || auth.user.role !== 'owner') return qjson({ error: 'authentication required' }, 401);
          const lim = Math.min(Math.max(Number(url.searchParams.get('limit') || 300) || 300, 1), 500);
          const rows = await env.DB.prepare('SELECT id,payload,state,source,created_at,updated_at FROM review_queue ORDER BY created_at DESC LIMIT ' + lim).all();
          const items = rows.results.map((r) => {
            try { return JSON.parse(r.payload); } catch (e) { return { id: r.id, st: r.state }; }
          });
          return qjson({ ok: true, count: items.length, items });
        }
        return qjson({ error: 'method not allowed' }, 405);
      }

      // عام: قائمة فيديوهات قناة مرصد بصيغة JSON ثابتة — بيانات عامة، بدون أي بيانات مستخدم.
      if ((path === '/api/youtube.json' || path === '/api/youtube') && method === 'GET') {
        // حد لكل عنوان شبكة: المسار عام وبينادي جوجل، فما ينفعش يبقى باب خلفي لحرق الحصة.
        const ytGate = await authThrottle(env, request, 'yt_feed');
        if (ytGate.blocked) {
          const limited = json({ ok: false, error: 'too many requests, try later', code: 'rate_limited', retry_after: ytGate.retry_after }, 429);
          limited.headers.set('access-control-allow-origin', '*');
          return limited;
        }
        const buildYt = async () => {
          // خلاصة القناة بقت من فيد videos.json اللي GitHub Actions بيحدّثه كل ٦ ساعات
          // من فيد القناة نفسه. السبب: مفتاح YouTube Data API اتشال (app_settings.youtube_key
          // فاضي)، فالمسار كان بيرجع لقطة ١٩ ديسمبر القديمة كل مرة. الفيد ده من غير أي مفتاح.
          const feedUrl = 'https://elsayedabosama3.github.io/mirsad-news/data/videos.json';
          const r = await fetch(feedUrl, { headers: { accept: 'application/json' }, cf: { cacheTtl: 600, cacheEverything: true } });
          if (!r.ok) throw new Error('feed HTTP ' + r.status);
          const j = await r.json().catch(() => ({}));
          const list = Array.isArray(j.videos) ? j.videos : [];
          const videos = list.map((v) => {
            const id = v && v.id ? String(v.id) : null;
            const at = v && v.at ? Number(v.at) : 0;
            return {
              id,
              title: (v && (v.t || v.title)) || '',
              published_at: at ? new Date(at).toISOString() : '',
              url: id ? 'https://www.youtube.com/watch?v=' + id : '',
            };
          }).filter((v) => v.id);
          if (!videos.length) throw new Error('feed empty');
          // الفيد فيه أسماء وعناوين بس، مفيش أرقام مشتركين/مشاهدات. بنحتفظ بآخر أرقام
          // معروفة من اللقطة المحفوظة بدل ما نعرض صفر، وبنحدّث عدد الفيديوهات بالعدد الحقيقي.
          const prevRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'youtube_json'").first().catch(() => null);
          let prevCh = {};
          try { const pv = prevRow && prevRow.value ? JSON.parse(prevRow.value) : null; prevCh = (pv && pv.channel) || {}; } catch (_) { prevCh = {}; }
          return {
            ok: true, generated_at: now(), source: 'mirsad-news videos.json',
            channel: {
              id: prevCh.id || YT_CHANNEL_ID,
              title: (j.channel && String(j.channel)) || prevCh.title || 'مرصد',
              url: (j.url && String(j.url)) || prevCh.url || ('https://www.youtube.com/channel/' + YT_CHANNEL_ID),
              subscribers: Number(prevCh.subscribers) || 0,
              views: Number(prevCh.views) || 0,
              video_count: videos.length,
            },
            count: videos.length, videos,
          };
        };
        try {
          const payload = await buildYt();
          ctx.waitUntil(env.DB.prepare('INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?,?,?)')
            .bind('youtube_json', JSON.stringify(payload), now()).run().catch(() => {}));
          const okRes = json(payload);
          okRes.headers.set('access-control-allow-origin', '*');
          return okRes;
        } catch (e) {
          const reason = String((e && e.message) || e).slice(0, 160);
          // سبب التعطل بيتسجل في لوجز العامل بس: نصه (no_key أو رسالة جوجل) بيوصف
          // حالة داخلية، والمسارج العام ما بيرجّعش حالة داخلية.
          console.error('youtube feed failed: ' + reason);
          const row = await env.DB.prepare("SELECT value, updated_at FROM app_settings WHERE key = 'youtube_json'").first().catch(() => null);
          if (row && row.value) {
            let cached = {};
            try { cached = JSON.parse(row.value); } catch (_) { cached = {}; }
            const cachedRes = json(Object.assign({}, cached, { ok: true, stale: true, cached_at: row.updated_at }));
            cachedRes.headers.set('access-control-allow-origin', '*');
            return cachedRes;
          }
          const failed = json({ ok: false, error: 'feed_unavailable', videos: [] }, 503);
          failed.headers.set('access-control-allow-origin', '*');
          return failed;
        }
      }

      let body = {};
      const ctype = (request.headers.get('content-type') || '').toLowerCase();
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && (ctype === '' || ctype.indexOf('application/json') >= 0)) {
        body = await request.json().catch(() => ({}));
      }

      // التهيئة بقت بتعمل لينك دخول للمالك بدل ما تحط باسورد. لازم SETUP_KEY يكون متظبط
      // في العامل، وإلا المسار ده يبقى مقفول (ماينفعش أي حد يعمل لينك مالك لنفسه).
      if (path === '/api/setup' && method === 'POST') {
        const flag = String(env.SETUP_ENABLED || '').toLowerCase();
        if (flag !== 'true' && flag !== '1') return json({ error: 'setup مقفول. بيتفتح بس لما SETUP_ENABLED=true على العامل.' }, 403);
        const expected = String(env.SETUP_KEY || '');
        if (!expected) return json({ error: 'setup مقفول: ظبط SETUP_KEY في العامل الأول' }, 403);
        if (String(body.key || '') !== expected) return json({ error: 'invalid setup key' }, 403);
        const owner = await env.DB.prepare("SELECT id, email, name, role FROM users WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1").first();
        if (!owner) return json({ error: 'owner not found' }, 404);
        await ensureLinksTable(env);
        const raw = 'ml_' + randHex(24);
        const ins = await env.DB.prepare('INSERT INTO login_links (token_hash, user_id, label, created_at) VALUES (?,?,?,?)')
          .bind(await sha256hex(raw), owner.id, 'setup link', now()).run();
        await audit(env, owner.email, 'auth.link_create', 'login_links', ins.meta.last_row_id, 'setup');
        return json({ ok: true, id: ins.meta.last_row_id, url: `${url.origin}/login#t=${raw}` }, 201);
      }

      // تبديل رمز الرابط بجلسة. آمن للتكرار: كل فتح يفتح جلسة سليمة، ولا يُستهلك الرمز.
      if (path === '/api/auth/login-link' && method === 'POST') {
        await ensureLinksTable(env);
        const gate = await authThrottle(env, request, 'login-link');
        if (gate.blocked) return tooManyAttempts(gate);
        const raw = String(body.t || '').trim();
        if (!LINK_RE.test(raw)) return json({ error: 'invalid or revoked link' }, 401);
        const link = await env.DB.prepare('SELECT * FROM login_links WHERE token_hash = ?')
          .bind(await sha256hex(raw))
          .first();
        if (!link || link.revoked_at) return json({ error: 'invalid or revoked link' }, 401);
        // الاستخدام الواحد وصلاحية ٧ أيام مفروضان هنا كمان، مش في entry.js بس.
        // entry.js بيحجز الرابط قبل ما يوصل هنا (use_count=1 وlast_used_at دلوقتي)،
        // فأي طلب تاني بالرابط ده بيترفض، وأي رابط أقدم من ٧ أيام بيترفض برضه.
        const linkAge = (() => {
          const raw = String(link.created_at || '').replace(' ', 'T');
          const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw + 'Z');
          return Number.isFinite(t) ? Date.now() - t : Infinity;
        })();
        if (linkAge > 7 * 24 * 60 * 60 * 1000) return json({ error: 'invalid or revoked link' }, 401);
        const usedAt = (() => {
          const raw = String(link.last_used_at || '').replace(' ', 'T');
          const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw + 'Z');
          return Number.isFinite(t) ? t : 0;
        })();
        if (Number(link.use_count || 0) !== 1 || !usedAt || Date.now() - usedAt > 120000) {
          return json({ error: 'invalid or revoked link' }, 401);
        }
        const user = await env.DB.prepare('SELECT id, email, name, role, active FROM users WHERE id = ?')
          .bind(link.user_id)
          .first();
        if (!user || !user.active || user.role !== 'owner') return json({ error: 'invalid or revoked link' }, 401);
        const s = await openSession(env, user, 'auth.login_link');
        await env.DB.prepare('UPDATE login_links SET use_count = use_count + 1, last_used_at = ? WHERE id = ?')
          .bind(now(), link.id)
          .run();
        return json({ token: s.token, expires_at: s.expires_at, session_days: SESSION_DAYS, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
      }

      // الباسورد اتشال من المنصة نهائي (قرار صاحبها، 8 ديسمبر): الدخول بلينك مباشر بس.
      if (path === '/api/sessions' && method === 'POST') {
        return json({ error: 'الدخول على مركز القيادة الإعلامي بلينك مباشر بس. اطلب رابط جديد من المالك.' }, 410);
      }


      // ===== Passkey اتلغت نهائيًا بقرار المالك (19 ديسمبر 2026) =====
      // كل مسارات التسجيل والدخول والإدارة بترجع 410 من هنا، فمفيش route يقدر يعيد
      // تفعيلها حتى لو الكود القديم لسه موجود تحت. صفوف passkey_credentials
      // وpasskey_challenges ما بتتحذفش، وبتفضل غير قابلة للاستخدام.
      if (path.indexOf('/api/auth/passkeys') === 0 || path === '/api/admin/passkeys/reset') {
        return json({ error: 'الدخول بالبصمة اتلغى. استخدم رابط الدخول المباشر أو كود الاسترجاع.' }, 410);
      }

      // ===== دخول Passkey (معطّل): discoverable credential بلا كلمة مرور أو بريد =====
      if(path==='/api/auth/passkeys/login/options'&&method==='POST'){
        await ensurePasskeys(env);
        await env.DB.prepare('DELETE FROM passkey_challenges WHERE expires_at < ?').bind(now()).run();
        const challenge=b64url(crypto.getRandomValues(new Uint8Array(32)));
        const expires=new Date(Date.now()+5*60*1000).toISOString();
        await env.DB.prepare("INSERT INTO passkey_challenges (challenge,user_id,purpose,expires_at) VALUES (?,NULL,'login',?)").bind(challenge,expires).run();
        return json({challenge,rpId:url.hostname,timeout:60000,userVerification:'required'});
      }
      if(path==='/api/auth/passkeys/login/verify'&&method==='POST'){
        await ensurePasskeys(env);
        const gate = await authThrottle(env, request, 'passkey');
        if (gate.blocked) return tooManyAttempts(gate);
        try{
          const credential=body.credential||{},response=credential.response||{};
          if(credential.type!=='public-key')return json({error:'invalid credential type'},401);
          const clientRaw=fromB64url(response.clientDataJSON),client=JSON.parse(new TextDecoder().decode(clientRaw));
          const challenge=await env.DB.prepare("SELECT * FROM passkey_challenges WHERE challenge=? AND purpose='login' AND consumed_at IS NULL").bind(client.challenge||'').first();
          if(!challenge||new Date(challenge.expires_at).getTime()<Date.now())return json({error:'challenge expired or invalid'},401);
          await verifyWebAuthnClient(clientRaw,'webauthn.get',challenge.challenge,url.origin);
          const credentialId=String(credential.rawId||credential.id||'');
          if(!credentialId||credentialId.length>2048)return json({error:'invalid credential id'},401);
          const stored=await env.DB.prepare('SELECT * FROM passkey_credentials WHERE credential_id=? AND revoked_at IS NULL').bind(credentialId).first();
          if(!stored)return json({error:'passkey not found or revoked'},401);
          if(response.userHandle){const handle=b64url(fromB64url(response.userHandle)),want=stored.user_handle||b64url(enc.encode(String(stored.user_id)));if(handle!==want)return json({error:'passkey user handle mismatch'},401)}
          const authData=fromB64url(response.authenticatorData),sig=fromB64url(response.signature);
          const rp=await verifyRpHash(authData,url.hostname);
          const clientHash=new Uint8Array(await crypto.subtle.digest('SHA-256',clientRaw));
          const signed=new Uint8Array(authData.length+clientHash.length);signed.set(authData);signed.set(clientHash,authData.length);
          const jwk=JSON.parse(stored.public_key);
          let publicKey,signature=sig,valid=false;
          if(stored.algorithm===-7){
            publicKey=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
            signature=derEcdsaToRaw(sig);
            valid=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,signature,signed);
          }else if(stored.algorithm===-257){
            publicKey=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
            valid=await crypto.subtle.verify({name:'RSASSA-PKCS1-v1_5'},publicKey,signature,signed);
          }
          if(!valid)return json({error:'passkey signature invalid'},401);
          if(stored.sign_count>0&&rp.signCount>0&&rp.signCount<=stored.sign_count)return json({error:'passkey counter did not advance'},401);
          await env.DB.prepare('UPDATE passkey_credentials SET sign_count=?,last_used_at=? WHERE credential_id=?')
            .bind(Math.max(rp.signCount,stored.sign_count),now(),credentialId).run();
          const consumed=await env.DB.prepare("UPDATE passkey_challenges SET consumed_at=datetime('now') WHERE challenge=? AND consumed_at IS NULL").bind(challenge.challenge).run();
          if(Number(consumed.meta.changes)!==1)return json({error:'challenge already consumed'},401);
          const user=await env.DB.prepare('SELECT id,email,name,role,active FROM users WHERE id=?').bind(stored.user_id).first();
          if(!user||!user.active)return json({error:'user disabled'},401);
          const s=await openSession(env,user,'auth.passkey_login');
          return json({token:s.token,expires_at:s.expires_at,session_days:SESSION_DAYS,user:{id:user.id,email:user.email,name:user.name,role:user.role}});
        }catch(e){return json({error:'Passkey verification failed: '+String(e.message||e)},401)}
      }

      // رجوع جوجل بعد الموافقة على ربط يوتيوب. عام عن قصد: جوجل بترجّع المتصفح هنا من غير ترويسة جلسة.
      if (path === '/api/youtube/callback' && method === 'GET') {
        const q = url.searchParams;
        const gErr = q.get('error');
        if (gErr) return ytDonePage('ما تمّش الربط', 'جوجل رجّعت: ' + String(gErr), false);
        if (!(await ytStateValid(env, q.get('state')))) return ytDonePage('الرابط انتهت صلاحيته', 'افتح صفحة الربط من اللوحة تاني ووافق من جديد.', false);
        const code = String(q.get('code') || '');
        if (!code) return ytDonePage('ما تمّش الربط', 'جوجل ما رجّعتش كود الموافقة.', false);
        const cid = await getSetting(env, 'youtube_client_id');
        const csec = await getSetting(env, 'youtube_client_secret');
        if (!cid || !csec) return ytDonePage('إعداد ناقص', 'مفاتيح العميل مش متسجّلة على العامل.', false);
        try {
          const r = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ code, client_id: cid, client_secret: csec, redirect_uri: url.origin + '/api/youtube/callback', grant_type: 'authorization_code' }).toString(),
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.refresh_token) return ytDonePage('ما تمّش الربط', 'جوجل ما رجّعتش تصريح دائم: ' + String(j.error || r.status), false);
          // لو فيه سر YOUTUBE_REFRESH_TOKEN على العامل، التوكن ما بيتكتبش في القاعدة خالص.
          // الهدف: قاعدة البيانات ما تبقاش نسخة من مفتاح القناة (أي وصول للقاعدة = وصول للقناة).
          if (env.YOUTUBE_REFRESH_TOKEN) {
            await audit(env, 'youtube-oauth', 'youtube.connected', 'app_settings', null, 'refresh token kept in worker secret (not stored in D1)');
            return ytDonePage('تم ربط القناة', 'مرصد بقى قادر ينشر على قناة يوتيوب. التوكن محفوظ كسرّ على العامل، مش في القاعدة.', true);
          }
          await setSetting(env, 'youtube_refresh_token', String(j.refresh_token));
          await setSetting(env, 'youtube_refresh_at', now());
          await audit(env, 'youtube-oauth', 'youtube.connected', 'app_settings', null, 'refresh token stored');
          return ytDonePage('تم ربط القناة', 'مرصد بقى قادر ينشر على قناة يوتيوب. تقدر تقفل الصفحة وترجع للوحة.', true);
        } catch (e) {
          return ytDonePage('ما تمّش الربط', String((e && e.message) || e), false);
        }
      }

      // دخول بكود الاسترجاع (لما الموبايل يضيع أو البصمة تتقفل). الكود نفسه مش متخزّن، المتخزن hash بس.
      if (path === '/api/auth/recovery' && method === 'POST') {
        const gate = await authThrottle(env, request, 'recovery');
        if (gate.blocked) return tooManyAttempts(gate);
        const raw = String(body.code || '').replace(/[\s-]/g, '').toUpperCase();
        const fail = (why) => json({ error: why }, 401);
        if (!/^[A-Z0-9]{12,64}$/.test(raw)) return fail('invalid recovery code');
        const hashRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'recovery_code_hash'").first().catch(() => null);
        const usedRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'recovery_code_used_at'").first().catch(() => null);
        if (!hashRow || !hashRow.value) return fail('no recovery code set');
        if (usedRow && usedRow.value) return fail('recovery code already used');
        // حد أقصى ١٠ محاولات فاشلة في الساعة، عشان مفيش تخمين.
        const tries = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'recovery_fails'").first().catch(() => null);
        let fails = 0, since = 0;
        try { const j = JSON.parse((tries && tries.value) || '{}'); fails = Number(j.n) || 0; since = Number(j.at) || 0; } catch (e) {}
        if (Date.now() - since > 3600 * 1000) { fails = 0; since = Date.now(); }
        if (fails >= 10) return json({ error: 'too many attempts, try later' }, 429);
        const got = await sha256hex(raw);
        if (got !== String(hashRow.value)) {
          await setSetting(env, 'recovery_fails', JSON.stringify({ n: fails + 1, at: since }));
          await audit(env, 'anonymous', 'auth.recovery_fail', 'app_settings', null, null).catch(() => {});
          return fail('invalid recovery code');
        }
        const owner = await env.DB.prepare("SELECT id, email, name, role FROM users WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1").first();
        if (!owner) return json({ error: 'owner not found' }, 404);
        await setSetting(env, 'recovery_code_used_at', now());
        await setSetting(env, 'recovery_fails', '{}');
        const s = await openSession(env, owner, 'auth.recovery_code');
        return json({ token: s.token, expires_at: s.expires_at, session_days: SESSION_DAYS, user: { id: owner.id, email: owner.email, name: owner.name, role: owner.role }, note: 'الكود اتحرق. بعد الدخول سجّل بصمة جديدة وكود استرجاع جديد.' });
      }

      // كل ما يلي يتطلب جلسة
      const auth = await userFromRequest(env, request);
      if (!auth) return json({ error: 'authentication required' }, 401);
      const me = auth.user;

      // حد موحّد للعمليات المكلّفة: مسار واحد بيرجع 429 بدل ما كل مسار ينسى يحمي نفسه.
      if (method === 'POST') {
        const opRule = opLimitFor(path);
        if (opRule) {
          const gate = await opThrottle(env, me.id, opRule);
          if (gate.blocked) {
            return json({ error: 'العمليات من النوع ده كتير في وقت قصير. جرّب بعد شوية.', code: 'rate_limited', retry_after: gate.retry_after }, 429);
          }
        }
      }

      if(path==='/api/auth/passkeys'&&method==='GET'){
        await ensurePasskeys(env);
        const rows=await env.DB.prepare('SELECT credential_id,label,transports,created_at,last_used_at FROM passkey_credentials WHERE user_id=? AND revoked_at IS NULL ORDER BY created_at DESC').bind(me.id).all();
        return json({passkeys:rows.results.map(x=>({id:x.credential_id.slice(0,14),credential_id:x.credential_id,label:x.label,transports:x.transports,created_at:x.created_at,last_used_at:x.last_used_at}))});
      }
      if(path==='/api/auth/passkeys/register/options'&&method==='POST'){
        await ensurePasskeys(env);
        await env.DB.prepare('DELETE FROM passkey_challenges WHERE expires_at < ?').bind(now()).run();
        const challenge=b64url(crypto.getRandomValues(new Uint8Array(32))),expires=new Date(Date.now()+5*60*1000).toISOString();
        // مقبض المستخدم عشوائي لكل محاولة: مفتاح يتيمه على الجهاز لنفس الحساب ما يمنعش التسجيل الجديد
        // (خطأ InvalidStateError كان بيحصل لأن المقبض كان ثابت = رقم المستخدم).
        const userHandle=b64url(crypto.getRandomValues(new Uint8Array(16)));
        await env.DB.prepare("INSERT INTO passkey_challenges (challenge,user_id,purpose,expires_at,user_handle) VALUES (?,?,'register',?,?)").bind(challenge,me.id,expires,userHandle).run();
        const existing=await env.DB.prepare('SELECT credential_id,transports FROM passkey_credentials WHERE user_id=? AND revoked_at IS NULL').bind(me.id).all();
        return json({challenge,rp:{id:url.hostname,name:'MIRṢAD — مرصد'},user:{id:userHandle,name:me.email,displayName:me.name},
          pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],timeout:60000,attestation:'none',
          authenticatorSelection:{residentKey:'required',requireResidentKey:true,userVerification:'required'},
          excludeCredentials:existing.results.map(x=>({type:'public-key',id:x.credential_id,transports:String(x.transports||'').split(',').filter(Boolean)}))});
      }
      if(path==='/api/auth/passkeys/register/verify'&&method==='POST'){
        await ensurePasskeys(env);
        try{
          const credential=body.credential||{},response=credential.response||{};
          if(credential.type!=='public-key')return json({error:'invalid credential type'},400);
          const clientRaw=fromB64url(response.clientDataJSON);
          const client=JSON.parse(new TextDecoder().decode(clientRaw));
          const challenge=await env.DB.prepare("SELECT * FROM passkey_challenges WHERE challenge=? AND user_id=? AND purpose='register' AND consumed_at IS NULL").bind(client.challenge||'',me.id).first();
          if(!challenge||new Date(challenge.expires_at).getTime()<Date.now())return json({error:'registration challenge expired'},401);
          await verifyWebAuthnClient(clientRaw,'webauthn.create',challenge.challenge,url.origin);
          const att=decodeCbor(fromB64url(response.attestationObject)).value;
          if(!(att instanceof Map)||att.get('fmt')!=='none'||!(att.get('attStmt') instanceof Map)||att.get('attStmt').size!==0)return json({error:'only empty none attestation is accepted'},400);
          const authData=att.get('authData'),rp=await verifyRpHash(authData,url.hostname);
          if(!(rp.flags&0x40))return json({error:'attested credential data is missing'},400);
          const idLength=(authData[53]<<8)|authData[54],credentialBytes=authData.slice(55,55+idLength);
          if(!idLength||idLength>1024)return json({error:'invalid credential id'},400);
          const credentialId=b64url(credentialBytes);
          if(credential.rawId&&String(credential.rawId)!==credentialId)return json({error:'credential id mismatch'},400);
          const cose=decodeCbor(authData.slice(55+idLength)).value,{algorithm,jwk}=coseToJwk(cose);
          const label=String(body.label||'جهاز جديد').trim().slice(0,80)||'جهاز جديد';
          const transports=Array.isArray(response.transports)?response.transports.filter(x=>['usb','nfc','ble','internal','hybrid'].includes(x)).join(','):'';
          const consumed=await env.DB.prepare("UPDATE passkey_challenges SET consumed_at=datetime('now') WHERE challenge=? AND consumed_at IS NULL").bind(challenge.challenge).run();
          if(Number(consumed.meta.changes)!==1)return json({error:'challenge already consumed'},401);
          const storedHandle=challenge.user_handle||b64url(enc.encode(String(me.id)));
          await env.DB.prepare('INSERT INTO passkey_credentials (credential_id,user_id,public_key,algorithm,sign_count,transports,label,user_handle) VALUES (?,?,?,?,?,?,?,?)')
            .bind(credentialId,me.id,JSON.stringify(jwk),algorithm,rp.signCount,transports,label,storedHandle).run();
          await audit(env,me.email,'auth.passkey_register','passkey_credentials',credentialId.slice(0,14),label);
          return json({ok:true,label,credential_id:credentialId.slice(0,14)},201);
        }catch(e){return json({error:'Passkey registration failed: '+String(e.message||e)},400)}
      }
      let pk=path.match(/^\/api\/auth\/passkeys\/([A-Za-z0-9_-]+)\/(label|revoke)$/);
      if(pk&&method==='POST'){
        await ensurePasskeys(env);
        const credentialId=pk[1],action=pk[2],row=await env.DB.prepare('SELECT credential_id FROM passkey_credentials WHERE credential_id=? AND user_id=? AND revoked_at IS NULL').bind(credentialId,me.id).first();
        if(!row)return json({error:'passkey not found'},404);
        if(action==='label'){
          const label=String(body.label||'').trim().slice(0,80);if(!label)return json({error:'label required'},400);
          await env.DB.prepare('UPDATE passkey_credentials SET label=? WHERE credential_id=? AND user_id=?').bind(label,credentialId,me.id).run();
          await audit(env,me.email,'auth.passkey_rename','passkey_credentials',credentialId.slice(0,14),label);
          return json({ok:true});
        }
        await env.DB.prepare("UPDATE passkey_credentials SET revoked_at=datetime('now') WHERE credential_id=? AND user_id=?").bind(credentialId,me.id).run();
        await audit(env,me.email,'auth.passkey_revoke','passkey_credentials',credentialId.slice(0,14));
        return json({ok:true});
      }
      if(path==='/api/auth/sessions'&&method==='GET'){
        const rows=await env.DB.prepare('SELECT token_hash,created_at,expires_at FROM sessions WHERE user_id=? ORDER BY created_at DESC').bind(me.id).all();
        return json({sessions:rows.results.map(x=>({id:x.token_hash,created_at:x.created_at,expires_at:x.expires_at,current:x.token_hash===auth.tokenHash}))});
      }
      if(path==='/api/auth/sessions/revoke'&&method==='POST'){
        const target=String(body.id||'');
        if(!target||target===auth.tokenHash)return json({error:'choose another session'},400);
        const result=await env.DB.prepare('DELETE FROM sessions WHERE token_hash=? AND user_id=?').bind(target,me.id).run();
        if(!result.meta.changes)return json({error:'session not found'},404);
        await audit(env,me.email,'auth.session_revoke','sessions',target.slice(0,14));
        return json({ok:true});
      }


      if (path === '/api/me' && method === 'GET') return json({ user: me, session_expires_at: me.expires_at, session_days: SESSION_DAYS });

      // ===== التوسيم الجغرافي للأخبار =====
      // بيضيف أعمدة الموقع مرة واحدة، وبعدين بيوسّم دفعة من الأخبار اللي لسه من غير موقع.
      // اللي مافيهوش اسم مكان معروف بيتسجّل geo_at بلا إحداثيات: مش بيتحط على الخريطة ولا بيتحوّل للقاهرة.
      if (path === '/api/news/geo' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        for (const col of ['geo_name TEXT', 'geo_kind TEXT', 'geo_lat REAL', 'geo_lon REAL', 'geo_at TEXT']) {
          try { await env.DB.prepare('ALTER TABLE news_items ADD COLUMN ' + col).run(); } catch (e) { /* موجود */ }
        }
        const lim = Math.max(1, Math.min(500, Number(body.limit) || 200));
        const rows = await env.DB.prepare(
          'SELECT id, title, body FROM news_items WHERE geo_at IS NULL ORDER BY id LIMIT ?'
        ).bind(lim).all();
        const list = rows.results || [];
        let hit = 0;
        const st = [];
        for (const r of list) {
          const g = locate((r.title || '') + ' ' + String(r.body || '').slice(0, 800));
          if (g) hit++;
          st.push(env.DB.prepare('UPDATE news_items SET geo_name=?, geo_kind=?, geo_lat=?, geo_lon=?, geo_at=? WHERE id=?')
            .bind(g ? g.name : null, g ? g.kind : null, g ? g.lat : null, g ? g.lon : null, now(), r.id));
        }
        for (let i = 0; i < st.length; i += 40) await env.DB.batch(st.slice(i, i + 40));
        const left = await env.DB.prepare('SELECT count(*) AS n FROM news_items WHERE geo_at IS NULL').first();
        return json({ ok: true, scanned: list.length, located: hit, remaining: Number(left && left.n) || 0 });
      }

      // ===== بيانات لوحة القيادة =====
      // كل رقم هنا مقروء من جدول حقيقي. أي قيمة مش موجودة بترجع null، والواجهة بتكتب «غير متاح».
      if (path === '/api/console' && method === 'GET') {
        await ensureTrack(env); await ensureModules(env);
        const one = async (sql, ...a) => { try { return (await env.DB.prepare(sql).bind(...a).first()) || null; } catch (e) { return null; } };
        const many = async (sql, ...a) => { try { return (await env.DB.prepare(sql).bind(...a).all()).results || []; } catch (e) { return []; } };
        const val = async (sql, ...a) => { const r = await one(sql, ...a); if (!r) return null; const k = Object.keys(r)[0]; return r[k] == null ? null : Number(r[k]); };

        const postNow = await one(`SELECT COALESCE(SUM(reactions),0) r, COALESCE(SUM(comments),0) c, COALESCE(SUM(shares),0) s, MAX(checked_at) at FROM check_latest WHERE scope='post'`);
        const postPrev = await one(`SELECT COALESCE(SUM(prev_reactions),0) r, COALESCE(SUM(prev_comments),0) c, COALESCE(SUM(prev_shares),0) s FROM check_latest WHERE scope='post' AND prev_at IS NOT NULL`);
        const iNow = postNow ? (Number(postNow.r) || 0) + (Number(postNow.c) || 0) + (Number(postNow.s) || 0) : null;
        const iPrev = postPrev ? (Number(postPrev.r) || 0) + (Number(postPrev.c) || 0) + (Number(postPrev.s) || 0) : null;
        const interDelta = iNow != null && iPrev ? Math.round(((iNow - iPrev) / iPrev) * 1000) / 10 : null;

        const views = await val(`SELECT COALESCE(SUM(views),0) v FROM check_latest WHERE scope='page'`);
        const viewsAt = await one(`SELECT MAX(checked_at) at FROM check_latest WHERE scope='page'`);
        const cApproved = await val(`SELECT count(*) n FROM content_items WHERE status IN ('approved','published','scheduled')`);
        const cAll = await val(`SELECT count(*) n FROM content_items`);
        const cPub = await val(`SELECT count(*) n FROM content_items WHERE status='published'`);
        const cDraft = await val(`SELECT count(*) n FROM content_items WHERE status='draft'`);
        const cPend = await val(`SELECT count(*) n FROM content_items WHERE status='pending_approval'`);
        const nNews = await val(`SELECT count(*) n FROM news_items`);
        const nSrc = await val(`SELECT count(*) n FROM sources WHERE active=1`);
        const nThr = await val(`SELECT count(*) n FROM threads`);
        const nClm = await val(`SELECT count(*) n FROM claims`);
        const nAlerts = await val(`SELECT count(*) n FROM alerts WHERE severity='urgent' AND read_at IS NULL`);
        const alertRows = await many(`SELECT severity, title, created_at FROM alerts ORDER BY CASE severity WHEN 'urgent' THEN 0 WHEN 'important' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, created_at DESC LIMIT 5`);
        const dayRows = await many(`SELECT day, COALESCE(SUM(views),0) v, COALESCE(SUM(COALESCE(reactions,0)+COALESCE(comments,0)+COALESCE(shares,0)),0) i, COALESCE(SUM(comments),0) c FROM check_daily WHERE day >= date('now','-13 day') GROUP BY day ORDER BY day`);
        const thrRows = await many(`SELECT title, item_count FROM threads WHERE title IS NOT NULL AND COALESCE(item_count,0) > 0 ORDER BY item_count DESC LIMIT 3`);
        const thrTotal = await val(`SELECT COALESCE(SUM(item_count),0) n FROM threads`);

        const topics = (thrRows || []).map((t) => ({
          title: String(t.title || '').slice(0, 40),
          n: Number(t.item_count) || 0,
          pct: thrTotal ? (Number(t.item_count) || 0) / thrTotal * 100 : 0,
        }));

        return json({
          ok: true,
          at: now(),
          user: { name: me.name, role: me.role },
          kpis: [
            { key: 'inter', label: 'نمو التفاعل', icon: '↗', value: iNow, sub: interDelta == null ? 'مفيش فحص سابق للمقارنة' : 'مقارنة بآخر فحص سابق: ' + interDelta + '%', d: interDelta },
            { key: 'approved', label: 'خبر معتمد', icon: '✓', value: cApproved, sub: cAll == null ? 'إجمالي المحتوى غير متاح' : 'من إجمالي ' + cAll },
            { key: 'urgent', label: 'تنبيه عاجل', icon: '!', value: nAlerts, sub: nAlerts === 0 ? 'مفيش تنبيهات عاجلة غير مقروءة' : 'أحداث محتاجة متابعة' },
            { key: 'reach', label: 'إجمالي الوصول', icon: '◍', value: views, sub: viewsAt && viewsAt.at ? 'مشاهدات آخر فحص · ' + String(viewsAt.at).slice(0, 10) : 'مفيش قياس مشاهدات' },
          ],
          alerts: {
            count: nAlerts,
            items: (alertRows || []).map((a) => ({ sev: a.severity === 'urgent' ? 'urgent' : a.severity === 'important' ? 'imp' : a.severity === 'normal' ? 'norm' : 'low', title: a.title, at: a.created_at })),
            note: 'جدول التنبيهات فاضي: مفيش أي تنبيه اتسجل. المنصة مش بتولّد تنبيهات تلقائيًا لسه.',
          },
          map: await (async () => {
            const pts = await many(`SELECT geo_name AS name, geo_kind AS kind, geo_lat AS lat, geo_lon AS lon, count(*) AS n
                                      FROM news_items WHERE geo_lat IS NOT NULL AND geo_lon IS NOT NULL
                                      GROUP BY geo_name, geo_kind, geo_lat, geo_lon ORDER BY n DESC LIMIT 40`);
            const tagged = await val('SELECT count(*) n FROM news_items WHERE geo_lat IS NOT NULL');
            const total = await val('SELECT count(*) n FROM news_items');
            const seen = await val('SELECT count(*) n FROM news_items WHERE geo_at IS NOT NULL');
            const points = (pts || []).map((p) => ({ name: p.name, kind: p.kind, lat: Number(p.lat), lon: Number(p.lon), n: Number(p.n) || 0 }));
            return {
              available: points.length > 0,
              points,
              tagged: tagged == null ? null : Number(tagged),
              total: total == null ? null : Number(total),
              scanned: seen == null ? null : Number(seen),
              reason: points.length ? null : (seen ? 'التوسيم اشتغل بس مفيش ولا خبر فيه اسم مكان معروف لحد دلوقتي.' : 'التوسيم الجغرافي لسه ما اشتغلش على الأخبار.'),
            };
          })(),
          trends: {
            available: (dayRows || []).length > 1,
            series: (dayRows || []).map((d) => ({ day: d.day, views: Number(d.v) || 0, inter: Number(d.i) || 0, comments: Number(d.c) || 0 })),
            delta_pct: interDelta,
            note: 'غير متاح: مفيش سلسلة يومية كفاية في check_daily.',
          },
          topics,
          tools: [
            { k: 'analyze', label: 'تحليل الخبر', icon: '✦', mode: 'rewrite', off: 'يحتاج مفتاح' },
            { k: 'rumor', label: 'كشف الشائعات', icon: '⚑', mode: 'rewrite', off: 'يحتاج مفتاح' },
            { k: 'reports', label: 'مولد التقارير', icon: '▤', mode: 'rewrite', off: 'يحتاج مفتاح' },
            { k: 'titles', label: 'اقتراح العناوين', icon: '✎', mode: 'titles' },
            { k: 'kw', label: 'استخراج الكلمات', icon: '⌗', mode: 'hashtags' },
            { k: 'inter', label: 'تحليل التفاعلات', icon: '◔', href: '/#/numbers' },
          ],
          report: {
            ready: cAll ? Math.round(((cPub || 0) / cAll) * 1000) / 10 : null,
            label: 'نسبة المحتوى المنشور من إجمالي المحتوى',
            levels: [
              { label: 'أخبار مرصودة', value: nNews },
              { label: 'موضوعات متجمّعة', value: nThr },
              { label: 'مسودات بانتظار الاعتماد', value: cPend },
              { label: 'محتوى منشور', value: cPub },
            ],
          },
          knowledge: [
            { label: 'مصدر موثوق', value: nSrc },
            { label: 'خبر في الأرشيف', value: nNews },
            { label: 'ادعاء مسجّل', value: nClm },
          ],
          modules: [
            { k: 'home', label: 'الرئيسية', icon: '⌂', href: '/console' },
            { k: 'intel', label: 'وحدة الاستخبارات', icon: '◉', href: '/#/intel' },
            { k: 'content', label: 'الأخبار والمحتوى', icon: '▤', href: '/#/content' },
            { k: 'assets', label: 'المصادر والصفحات', icon: '▦', href: '/#/assets' },
            { k: 'tasks', label: 'المهام والمشروعات', icon: '☑', href: '/#/tasks' },
            { k: 'claims', label: 'الشكاوى والمتابعات', icon: '☎', href: '/#/claims' },
            { k: 'campaigns', label: 'الحملات الإعلامية', icon: '♫', soon: true },
            { k: 'reports', label: 'التقارير والتحليلات', icon: '▥', href: '/#/numbers' },
            { k: 'ads', label: 'الإعلانات والعملاء', icon: '◈', soon: true },
            { k: 'users', label: 'المستخدمون والصلاحيات', icon: '⚇', href: '/#/settings' },
            { k: 'settings', label: 'الإعدادات العامة', icon: '⚙', href: '/#/settings' },
          ],
        });
      }

      // تخزين إعداد (زي مفتاح يوتيوب) من غير ما يرجع في الرد.
      if (path === '/api/admin/settings' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureTrack(env);
        const sk = String(body.key || '').trim();
        const sv = String(body.value == null ? '' : body.value);
        if (!sk) return json({ error: 'key required' }, 400);
        await env.DB.prepare('INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?,?,?)').bind(sk, sv, now()).run();
        await audit(env, me.email, 'settings.set', 'app_settings', null, sk);
        return json({ ok: true, key: sk, value_set: !!sv });
      }

      // حالة ربط يوتيوب (للمالك): متصل ولا لأ، ومن إمتى. مفيش أي سر بيرجع في الرد.
      if (path === '/api/youtube/oauth/status' && method === 'GET') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const rt = await getSetting(env, 'youtube_refresh_token');
        const at = await getSetting(env, 'youtube_refresh_at');
        let token = null;
        try { token = JSON.parse((await getSetting(env, 'youtube_token_state')) || 'null'); } catch (e) {}
        const ageDays = at ? Math.floor((Date.now() - new Date(at).getTime()) / 86400000) : null;
        // مصدر التوكن: سرّ العامل (الأفضل) أو صف في D1 (لسه محتاج ترحيل).
        const source = env.YOUTUBE_REFRESH_TOKEN ? 'worker_secret' : (rt ? 'd1_app_settings' : null);
        let inDb = false;
        try {
          const row = await env.DB.prepare("SELECT 1 AS x FROM app_settings WHERE key = 'youtube_refresh_token'").first();
          inDb = !!(row && row.x);
        } catch (_) { inDb = null; }
        return json({
          connected: !!rt, connected_at: at || null, refresh_age_days: ageDays, token_state: token,
          refresh_source: source, refresh_also_in_db: inDb,
          note: inDb ? 'فيه نسخة من التوكن جوه القاعدة. بعد ضبط سر YOUTUBE_REFRESH_TOKEN استخدم /api/admin/youtube/purge-db-token لمسحها.' : undefined,
        });
      }

      // فصل حساب جوجل: بيمسح التوكن وكل الحالة المرتبطة بيه من app_settings فورًا.
      // ده المسار اللي سياسة الخصوصية بتوعد بيه، فبيتنفذ مش مجرد كلام.
      if (path === '/api/youtube/disconnect' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const KEYS = ['youtube_refresh_token', 'youtube_access_token', 'youtube_access_exp', 'youtube_token_state', 'youtube_refresh_at'];
        const marks = KEYS.map(() => '?').join(',');
        const del = await env.DB.prepare('DELETE FROM app_settings WHERE key IN (' + marks + ')').bind(...KEYS).run();
        const changes = (del && del.meta && del.meta.changes) || 0;
        await audit(env, me.email, 'youtube.disconnected', 'app_settings', null, 'deleted_keys=' + changes);
        return json({ ok: true, deleted_keys: KEYS, changes });
      }

      // مسح نسخة توكن يوتيوب من القاعدة بعد ما يتحول لسرّ على العامل (للمالك).
      // ما بيمسحش أي حاجة تانية، ولو السر مش مضبوط بيرفض عشان ما نكسرش الربط.
      if (path === '/api/admin/youtube/purge-db-token' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        if (!env.YOUTUBE_REFRESH_TOKEN) {
          return json({ error: 'لازم تضبط سر YOUTUBE_REFRESH_TOKEN على العامل الأول، وإلا الربط هيتكسر.', code: 'secret_missing' }, 409);
        }
        // قبل أي مسح: لازم السر يثبت إنه شغال فعلاً (تحديث توكن حقيقي من جوجل).
        const pre = await ytAccessToken(env, { force: true });
        if (!pre || !pre.ok) {
          return json({
            error: 'السر مش شغال دلوقتي، فمش همسح نسخة القاعدة.',
            code: 'secret_not_working',
            detail: String((pre && (pre.error || pre.status)) || '').slice(0, 120),
          }, 409);
        }
        // بنقرا الصف قبل المسح عشان نقدر نرجّعه لو الفحص اللي بعد المسح فشل.
        // لو القراءة نفسها فشلت، ما بنكملش: مسح من غير نسخة احتياطية معناه إننا ممكن
        // نخسر التوكن للأبد لو الفحص اللي بعد كده فشل.
        let backup = null;
        try {
          const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'youtube_refresh_token'").first();
          backup = row && row.value ? String(row.value) : null;
        } catch (e) {
          console.error('youtube_purge_backup_read_failed', String((e && e.message) || e));
          return json({
            error: 'مش قادر أقرا نسخة التوكن من القاعدة، فمش هبدأ مسح. جرّب تاني لما القاعدة ترجع.',
            code: 'backup_unreadable',
          }, 500);
        }
        // مفيش صف أصلًا: مفيش حاجة تتمسح. بنقول كده بدل ما نسجّل عملية مسح ما حصلتش.
        if (!backup) {
          return json({ ok: true, changes: 0, refresh_source: 'worker_secret', nothing_to_purge: true });
        }
        const del = await env.DB.prepare("DELETE FROM app_settings WHERE key = 'youtube_refresh_token'").run();
        const changes = (del && del.meta && del.meta.changes) || 0;
        // بعد المسح: لازم القراءة تفضل شغالة من السر. لو لا، بنرجّع الصف فورًا.
        const post = await ytAccessToken(env, { force: true });
        if (!post || !post.ok) {
          let restored = false;
          if (backup) {
            try {
              await env.DB.prepare('INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?,?,?)')
                .bind('youtube_refresh_token', backup, now()).run();
              restored = true;
            } catch (_) { restored = false; }
          }
          await audit(env, me.email, 'youtube.db_token_purge_failed', 'app_settings', null, 'restored=' + restored).catch(() => {});
          return json({
            error: restored
              ? 'القراءة وقفت بعد المسح، فرجّعت التوكن للقاعدة. الربط سليم زي ما كان.'
              : 'القراءة وقفت بعد المسح، وتعذّرت إعادة التوكن للقاعدة. محتاج ضبط السر يدويًا فورًا.',
            code: 'post_check_failed',
            restored,
          }, 500);
        }
        await audit(env, me.email, 'youtube.db_token_purged', 'app_settings', null, 'changes=' + changes + ' verified=secret');
        return json({ ok: true, changes, refresh_source: 'worker_secret', verified_after_purge: true, pre_check: 'google_refresh_ok', forced: true });
      }

      // رابط الموافقة الواحد على يوتيوب (للمالك). POST عشان الكاش على الحافة ما يخزّنش الحالة.
      if (path === '/api/youtube/oauth/url' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const cid = await getSetting(env, 'youtube_client_id');
        const csec = await getSetting(env, 'youtube_client_secret');
        if (!cid || !csec) return json({ error: 'youtube client id/secret missing' }, 400);
        const state = await ytStateNew(env);
        if (!state) return json({ error: 'youtube client secret missing' }, 400);
        const p = new URLSearchParams({
          client_id: cid,
          redirect_uri: url.origin + '/api/youtube/callback',
          response_type: 'code',
          scope: 'https://www.googleapis.com/auth/youtube.upload',
          access_type: 'offline',
          prompt: 'consent',
          include_granted_scopes: 'true',
          state,
        });
        return json({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString(), connected: !!(await getSetting(env, 'youtube_refresh_token')) });
      }

      // إعادة ضبط مفاتيح المرور للمالك: يلغي كل المفاتيح المسجلة ويمسح التحديات العالقة.
      if (path === '/api/admin/passkeys/reset' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensurePasskeys(env);
        const r = await env.DB.prepare("UPDATE passkey_credentials SET revoked_at=datetime('now') WHERE user_id=? AND revoked_at IS NULL").bind(me.id).run();
        await env.DB.prepare('DELETE FROM passkey_challenges WHERE user_id=?').bind(me.id).run();
        await audit(env, me.email, 'auth.passkey_reset', 'passkey_credentials', null, String(Number(r.meta.changes) || 0));
        return json({ ok: true, revoked: Number(r.meta.changes) || 0 });
      }

      // تسجيل كود استرجاع (للمالك): الصفحة بتولّد الكود في المتصفح وتبعت الـhash بس، فالسر ما بيمشيش في الشبكة.
      if (path === '/api/admin/recovery-code' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        // يقبل hash جاهز، أو الكود نفسه ويتحول لـhash هنا (عشان الخزنة تقدر تولّده من غير ما السر يتحفظ عند حد).
        let h = String(body.hash || '').toLowerCase();
        const plain = String(body.code || '').replace(/[\s-]/g, '').toUpperCase();
        if (!h && plain) {
          if (!/^[A-Z0-9]{12,64}$/.test(plain)) return json({ error: 'code must be 12-64 letters/digits' }, 400);
          h = await sha256hex(plain);
        }
        if (!/^[0-9a-f]{64}$/.test(h)) return json({ error: 'hash must be sha256 hex' }, 400);
        await setSetting(env, 'recovery_code_hash', h);
        await env.DB.prepare("DELETE FROM app_settings WHERE key IN ('recovery_code_used_at','recovery_fails')").run();
        await audit(env, me.email, 'auth.recovery_code_set', 'app_settings', null, null);
        return json({ ok: true });
      }

      // حالة كود الاسترجاع (للمالك): موجود؟ اتحرق؟ مفيش أي سر بيرجع.
      if (path === '/api/admin/recovery-code' && method === 'GET') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const h = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'recovery_code_hash'").first().catch(() => null);
        const u = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'recovery_code_used_at'").first().catch(() => null);
        return json({ set: !!(h && h.value), used_at: (u && u.value) || null });
      }

      // فحص توكن يوتيوب الآن (للمالك): بيحاول يجيب توكن جديد ويقول النتيجة من غير ما يطبع أي سر.
      if (path === '/api/admin/youtube/token-check' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const r = await ytAccessToken(env, { force: true });
        return json({ ok: !!r.ok, error: r.error || null, status: r.status || null, checked_at: now() }, r.ok ? 200 : 409);
      }

      // رفع فيديو تجريبي (للمالك). الخصوصية private ثابتة في الكود، مفيش أي طريق يرفع public من هنا.
      if (path === '/api/admin/youtube/upload-test' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const src = String(body.url || '').trim();
        if (!/^https:\/\//.test(src)) return json({ error: 'url required (https)' }, 400);
        const srcWhy = blockedUrlReason(src);
        if (srcWhy) return json({ error: 'الرابط مرفوض: ' + srcWhy, code: 'blocked_url' }, 400);
        const title = String(body.title || 'اختبار مرصد').slice(0, 90);
        const tok = await ytAccessToken(env);
        if (!tok.ok) return json({ error: 'youtube token: ' + tok.error, token_state: 'fail' }, 409);
        let media;
        try { media = await safeFetch(src); } catch (e) { return json({ error: 'الرابط مرفوض: ' + (e.code || 'fetch_failed'), code: 'blocked_url' }, 400); }
        if (!media.ok) return json({ error: 'source fetch failed HTTP ' + media.status }, 400);
        const buf = new Uint8Array(await media.arrayBuffer());
        if (!buf.length) return json({ error: 'empty source file' }, 400);
        if (buf.length > 50 * 1024 * 1024) return json({ error: 'file too big for this route (max 50MB)' }, 413);
        const sniffed = sniffMedia(buf);
        if (sniffed.kind !== 'video') return json({ error: 'المحتوى مش فيديو حقيقي (اتفحص من البايتات)', code: 'bad_media_type' }, 415);
        const mime = sniffed.mime;
        const PRIVACY = 'private';
        const start = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + tok.token, 'content-type': 'application/json', 'x-upload-content-type': mime, 'x-upload-content-length': String(buf.length) },
          body: JSON.stringify({ snippet: { title, description: '' }, status: { privacyStatus: PRIVACY } }),
        });
        if (!start.ok) {
          const detail = (await start.text().catch(() => '')).slice(0, 300);
          await audit(env, me.email, 'youtube.upload_fail', 'youtube', null, 'init HTTP ' + start.status).catch(() => {});
          return json({ error: 'upload init failed HTTP ' + start.status, detail }, 502);
        }
        const upUrl = start.headers.get('location');
        if (!upUrl) return json({ error: 'no upload url returned' }, 502);
        const put = await fetch(upUrl, { method: 'PUT', headers: { 'content-type': mime, 'content-length': String(buf.length) }, body: buf });
        const vj = await put.json().catch(() => ({}));
        if (!put.ok) {
          await audit(env, me.email, 'youtube.upload_fail', 'youtube', null, 'put HTTP ' + put.status).catch(() => {});
          return json({ error: 'upload failed HTTP ' + put.status, detail: JSON.stringify(vj).slice(0, 300) }, 502);
        }
        await audit(env, me.email, 'youtube.upload_private', 'youtube', vj.id || null, PRIVACY).catch(() => {});
        return json({ ok: true, id: vj.id || null, url: vj.id ? 'https://www.youtube.com/watch?v=' + vj.id : null, privacy: PRIVACY }, 201);
      }

      // تحديث أرقام قناة يوتيوب من الـAPI (للمالك).
      if (path === '/api/admin/refresh-youtube' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureTrack(env);
        return json(await refreshYouTubeAsset(env));
      }

      // تشغيل يدوي للقطة اليومية (للمالك): بيبني المخزون من تاريخ الفحوص لو لسه ما اتبناش، وبياخد لقطة النهارده.
      if (path === '/api/admin/snapshot-daily' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureTrack(env);
        let snapErr = null;
        try { await ensureDailySnapshots(env); await snapshotDaily(env); } catch (e) { snapErr = String((e && e.message) || e); }
        const tot = await safeFirst(env, 'SELECT count(*) AS n, count(DISTINCT day) AS days FROM check_daily');
        const yest = await safeFirst(env, `SELECT count(*) AS n FROM check_daily WHERE day = date('now','-1 day')`);
        return json({ ok: true, snap_error: snapErr, daily_rows: Number(tot && tot.n) || 0, days: Number(tot && tot.days) || 0, yesterday_rows: Number(yest && yest.n) || 0 });
      }


      // إدارة روابط الدخول: إنشاء، عرض، إبطال. للمالك فقط، والرمز الخام يظهر مرة واحدة.
      if (path === '/api/admin/login-links' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureLinksTable(env);
        const raw = 'ml_' + randHex(24);
        const label = body.label ? String(body.label).slice(0, 80) : null;
        const r = await env.DB.prepare('INSERT INTO login_links (token_hash, user_id, label, created_at) VALUES (?,?,?,?)')
          .bind(await sha256hex(raw), me.id, label, now())
          .run();
        const id = r.meta.last_row_id;
        await audit(env, me.email, 'auth.link_create', 'login_links', id, label);
        return json({ ok: true, id, url: `${url.origin}/login#t=${raw}`, label, expires: '7 days', revoke_with: `POST /api/admin/login-links/${id}/revoke` }, 201);
      }

      if (path === '/api/admin/login-links' && method === 'GET') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureLinksTable(env);
        const { results } = await env.DB.prepare(
          'SELECT id, label, created_at, revoked_at, use_count, last_used_at FROM login_links ORDER BY id'
        ).all();
        return json({ links: results });
      }

      const linkRevoke = path.match(/^\/api\/admin\/login-links\/(\d+)\/revoke$/);
      if (linkRevoke && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureLinksTable(env);
        const id = Number(linkRevoke[1]);
        const link = await env.DB.prepare('SELECT id, revoked_at FROM login_links WHERE id = ?').bind(id).first();
        if (!link) return json({ error: 'link not found' }, 404);
        if (!link.revoked_at) {
          await env.DB.prepare('UPDATE login_links SET revoked_at = ? WHERE id = ?').bind(now(), id).run();
          await audit(env, me.email, 'auth.link_revoke', 'login_links', id);
        }
        return json({ ok: true, id, revoked: true });
      }

      if (path === '/api/me/password' && method === 'POST') {
        return json({ error: 'مركز القيادة مابقالوش باسورد. الدخول برابط مباشر بس.' }, 410);
      }

      if (path === '/api/sessions' && method === 'DELETE') {
        await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(auth.tokenHash).run();
        await audit(env, me.email, 'auth.logout', 'users', me.id);
        return json({ ok: true });
      }

      // سجل الوجهات: نفس الحقول السابقة + الرابط + آخر نشر + آخر خطأ + طابور + مؤشرات الأداء.
      // المؤشرات في جدول assets بمفتاح مختلف أحيانًا، فبيربطها ASSET_LINK هنا مش في SQL.
      if (path === '/api/destinations' && method === 'GET') {
        await ensureDestRegistry(env);
        const { results } = await env.DB.prepare(
          `SELECT d.id, d.key, d.name, d.kind, d.url, d.publish_mode, d.approval_required, d.content_review,
              d.notifications, d.scheduling, d.active,
              (SELECT MAX(p.published_at) FROM posts p WHERE p.destination_id = d.id AND p.status = 'published') AS last_published_at,
              (SELECT p.url FROM posts p WHERE p.destination_id = d.id AND p.status = 'published' ORDER BY p.published_at DESC LIMIT 1) AS last_published_url,
              (SELECT COUNT(*) FROM posts p WHERE p.destination_id = d.id AND p.status = 'published' AND p.published_at >= datetime('now','-14 days')) AS published_14d,
              (SELECT COUNT(*) FROM posts p WHERE p.destination_id = d.id AND p.status = 'failed' AND p.published_at >= datetime('now','-14 days')) AS failed_14d,
              (SELECT COUNT(*) FROM publish_queue q WHERE q.destination_id = d.id AND q.status IN ('queued','blocked')) AS queued,
              (SELECT q.reason FROM publish_queue q WHERE q.destination_id = d.id AND q.status = 'failed' ORDER BY q.run_at DESC LIMIT 1) AS last_error,
              (SELECT q.run_at FROM publish_queue q WHERE q.destination_id = d.id AND q.status = 'failed' ORDER BY q.run_at DESC LIMIT 1) AS last_error_at,
              d.project, d.connection_status, d.permission_status, d.status_note, d.status_checked_at
         FROM destinations d ORDER BY d.id`
        ).all();
        const assets = await safeAll(env, 'SELECT key, followers, eng28, views28, posts14, health, checked_at FROM assets');
        const byKey = {};
        for (const a of assets) byKey[a.key] = a;
        const out = results.map((d) => {
          const a = byKey[ASSET_LINK[d.key] || d.key] || null;
          return Object.assign({}, d, {
            metrics: a ? { followers: a.followers, eng28: a.eng28, views28: a.views28, posts14: a.posts14, health: a.health, checked_at: a.checked_at } : null,
          });
        });
        return json({ destinations: out });
      }

      // تحديث حالة الاتصال/الصلاحيات لوجهة — يدوي دلوقتي لأن توكنات المنصات واقفة.
      if (path === '/api/destinations/status' && method === 'POST') {
        await ensureDestRegistry(env);
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const key = String(body.key || '').trim();
        const okConn = ['unknown', 'connected', 'expired', 'error'];
        const okPerm = ['unknown', 'granted', 'partial', 'missing'];
        if (!key) return json({ error: 'key required' }, 400);
        if (body.connection_status && okConn.indexOf(String(body.connection_status)) < 0) return json({ error: 'bad connection_status' }, 400);
        if (body.permission_status && okPerm.indexOf(String(body.permission_status)) < 0) return json({ error: 'bad permission_status' }, 400);
        const row = await env.DB.prepare('SELECT id FROM destinations WHERE key = ?').bind(key).first();
        if (!row) return json({ error: 'destination not found' }, 404);
        await env.DB.prepare(
          `UPDATE destinations SET
             project = COALESCE(?, project),
             connection_status = COALESCE(?, connection_status),
             permission_status = COALESCE(?, permission_status),
             status_note = COALESCE(?, status_note),
             status_checked_at = datetime('now')
           WHERE id = ?`
        ).bind(body.project == null ? null : String(body.project),
               body.connection_status == null ? null : String(body.connection_status),
               body.permission_status == null ? null : String(body.permission_status),
               body.status_note == null ? null : String(body.status_note),
               row.id).run();
        await audit(env, me.email, 'destination.status', 'destination', String(row.id), key);
        return json({ ok: true, key: key });
      }

      // الوجهات اللي مالهاش API (جروبات فيسبوك، الموقع، التطبيق): النشر بيحصل بره المنصة.
      // المنصة بتسجّله عشان يبان في السجل وما يتكررش — ومفيش أي ادعاء بتكامل مش موجود.
      const MANUAL_KINDS = ['facebook_group', 'website', 'android'];

      // نص المحتوى اللي هيتنقل يدويًا. القراءة للمالك بس، ومفيش أي كتابة هنا.
      if (path === '/api/destinations/manual-preview' && method === 'GET') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const itemId = Number(url.searchParams.get('item_id') || 0);
        if (!itemId) return json({ error: 'item_id required' }, 400);
        const it = await env.DB.prepare('SELECT id, title, body, status, current_version FROM content_items WHERE id = ?').bind(itemId).first();
        if (!it) return json({ error: 'item not found' }, 404);
        // هل فيه موافقة على الإصدار الحالي؟ قاعدة posts_require_approval بترفض التسجيل من غيرها،
        // فالواجهة بتعرض زرار الاعتماد قبل التسجيل بدل ما المستخدم ياخد 409 ويقف.
        const ap = await env.DB.prepare("SELECT id FROM approvals WHERE item_id = ? AND version = ? AND decision = 'approved' ORDER BY id DESC LIMIT 1")
          .bind(itemId, Number(it.current_version) || 1).first();
        return json({ item: it, approved: !!ap });
      }

      // تسجيل نشر يدوي حصل بره المنصة: صف في posts بالحالة published وبدون external_id.
      if (path === '/api/destinations/manual-publish' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const key = String(body.key || '').trim();
        const itemId = Number(body.item_id || 0);
        const link = body.url ? String(body.url).trim() : null;
        if (!key) return json({ error: 'key required' }, 400);
        if (!itemId) return json({ error: 'item_id required' }, 400);
        if (link && !/^https:\/\//i.test(link)) return json({ error: 'الرابط لازم يبدأ بـhttps://' }, 400);
        const dest = await env.DB.prepare('SELECT id, key, kind, name FROM destinations WHERE key = ?').bind(key).first();
        if (!dest) return json({ error: 'destination not found' }, 404);
        if (MANUAL_KINDS.indexOf(dest.kind) < 0) return json({ error: 'الوجهة دي ليها مسار نشر آلي — استخدم مسار النشر العادي' }, 400);
        const it = await env.DB.prepare('SELECT id, current_version FROM content_items WHERE id = ?').bind(itemId).first();
        if (!it) return json({ error: 'item not found' }, 404);
        let r;
        try {
          r = await env.DB.prepare('INSERT INTO posts (item_id, destination_id, version, external_id, url, published_by, status) VALUES (?,?,?,?,?,?,?)')
            .bind(itemId, dest.id, Number(it.current_version) || 1, null, link, me.id, 'published').run();
        } catch (e) {
          // قواعد قاعدة البيانات (موافقة على نفس الإصدار، المحتوى المجمّد) بترفض هنا: نرجّعها 409 واضحة مش 500.
          const m = String((e && e.message) || e);
          if (/requires approval|frozen/i.test(m)) return json({ error: /frozen/i.test(m) ? 'المحتوى مجمّد ومينفعش يتسجّل له نشر' : 'الوجهة دي بتتطلب موافقة على نفس إصدار المحتوى قبل تسجيل النشر' }, 409);
          throw e;
        }
        await audit(env, me.email, 'content.manual_publish', 'content_items', itemId, dest.key + (link ? ' ' + link : ' بدون رابط'));
        return json({ ok: true, id: r.meta.last_row_id, key: dest.key, url: link, at: now() });
      }

      // مزامنة المحتوى الحقيقي من قاعدة المنصة المحلية ولقطات الصفحات إلى D1.
      // للمالك فقط. replace=true يستبدل كل المحتوى (التحميل الحقيقي الأول بدل بيانات البذرة)،
      // وprune=true يحذف ما ليس في الحمولة (يُستخدم لإزالة عناصر الاختبار).
      if (path === '/api/sync' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const items = Array.isArray(body.items) ? body.items : [];
        const sources = Array.isArray(body.sources) ? body.sources : [];
        const dests = Array.isArray(body.destinations) ? body.destinations : [];
        const stmts = [];
        if (body.replace === true) stmts.push({ sql: 'DELETE FROM content_items', args: [] });
        else if (body.prune === true) {
          const ids = items.map((x) => Number(x.id)).filter((n) => Number.isFinite(n));
          stmts.push({ sql: ids.length ? `DELETE FROM content_items WHERE id NOT IN (${ids.join(',')})` : 'DELETE FROM content_items', args: [] });
        }
        if (body.prune_destinations === true) {
          const dids = dests.map((x) => Number(x.id)).filter((n) => Number.isFinite(n));
          stmts.push({ sql: dids.length ? `DELETE FROM destinations WHERE id NOT IN (${dids.join(',')})` : 'DELETE FROM destinations', args: [] });
        }
        for (const s of sources) {
          stmts.push({
            sql: 'INSERT OR REPLACE INTO sources (id,name,url,kind,trust_score,active,created_at) VALUES (?,?,?,?,?,?,?)',
            args: [Number(s.id), String(s.name), String(s.url), String(s.kind), s.trust_score == null ? null : Number(s.trust_score), s.active == null ? 1 : Number(s.active), String(s.created_at || now())],
          });
        }
        for (const d of dests) {
          stmts.push({
            sql: `INSERT INTO destinations (id,key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling,active)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET key=excluded.key,name=excluded.name,kind=excluded.kind,url=excluded.url,
                  publish_mode=excluded.publish_mode,approval_required=excluded.approval_required,content_review=excluded.content_review,
                  notifications=excluded.notifications,scheduling=excluded.scheduling,active=excluded.active`,
            args: [Number(d.id), String(d.key), String(d.name), String(d.kind), d.url == null ? null : String(d.url), String(d.publish_mode), Number(d.approval_required) ? 1 : 0, Number(d.content_review) ? 1 : 0, Number(d.notifications) ? 1 : 0, Number(d.scheduling) ? 1 : 0, Number(d.active) ? 1 : 0],
          });
        }
        for (const it of items) {
          stmts.push({
            sql: `INSERT INTO content_items (id,story_id,destination_id,kind,title,body,status,current_version,created_by,created_at,updated_at,source_url,source_name,observed_at,verification,story_ref)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET story_id=excluded.story_id,destination_id=excluded.destination_id,
                  kind=excluded.kind,title=excluded.title,body=excluded.body,status=excluded.status,current_version=excluded.current_version,
                  created_at=excluded.created_at,updated_at=excluded.updated_at,source_url=excluded.source_url,source_name=excluded.source_name,
                  observed_at=excluded.observed_at,verification=excluded.verification,story_ref=excluded.story_ref`,
            args: [Number(it.id), it.story_id == null ? null : Number(it.story_id), it.destination_id == null ? null : Number(it.destination_id), String(it.kind), String(it.title), String(it.body || ''), String(it.status || 'draft'), Number(it.current_version || 1), it.created_by == null ? null : Number(it.created_by), String(it.created_at || now()), String(it.updated_at || it.created_at || now()), it.source_url == null ? null : String(it.source_url), it.source_name == null ? null : String(it.source_name), it.observed_at == null ? null : String(it.observed_at), String(it.verification || 'checking'), it.story_ref == null ? null : String(it.story_ref)],
          });
        }
        const skipped = [];
        for (let i = 0; i < stmts.length; i += 40) {
          const chunk = stmts.slice(i, i + 40);
          try {
            await env.DB.batch(chunk.map((s) => env.DB.prepare(s.sql).bind(...s.args)));
          } catch (e) {
            // دفعة فشلت (قيد فريد على رابط المصدر مثلاً): نعيدها سطراً سطراً
            // ونسجّل ما فشل بدل إسقاط الحمولة كلها بصمت.
            for (const st of chunk) {
              try { await env.DB.prepare(st.sql).bind(...st.args).run(); }
              catch (e2) { skipped.push(String(st.args[0])); }
            }
          }
        }
        await audit(env, me.email, 'content.sync', 'content_items', items.length, `sources ${sources.length} destinations ${dests.length} skipped ${skipped.length}`);
        const t = async (sql) => (await env.DB.prepare(sql).first()).n;
        return json({
          ok: true,
          statements: stmts.length,
          skipped,
          payload: { items: items.length, sources: sources.length, destinations: dests.length },
          totals: { items: await t('SELECT count(*) AS n FROM content_items'), sources: await t('SELECT count(*) AS n FROM sources'), destinations: await t('SELECT count(*) AS n FROM destinations') },
        });
      }

      // مزامنة وحدات الرصد والادعاءات والمهام والحقوق من قاعدة المنصة المحلية.
      if (path === '/api/sync/modules' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureModules(env);
        await ensureTrack(env);
        const stmts = [];
        const s0 = (v) => (v == null ? null : String(v));
        for (const x of body.intake || []) {
          stmts.push({
            sql: `INSERT INTO intake (id,item_id,url,platform,state,title,caption,publisher,published_at,thumbnail_url,media_path,media_bytes,duration_seconds,fetched_at,detail,track_state,track_updated_at)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET item_id=excluded.item_id,url=excluded.url,platform=excluded.platform,state=excluded.state,
                    title=excluded.title,caption=excluded.caption,publisher=excluded.publisher,published_at=excluded.published_at,
                    thumbnail_url=COALESCE(excluded.thumbnail_url, intake.thumbnail_url),
                    media_path=excluded.media_path,media_bytes=excluded.media_bytes,duration_seconds=excluded.duration_seconds,
                    fetched_at=COALESCE(excluded.fetched_at, intake.fetched_at),detail=excluded.detail,
                    track_state=excluded.track_state,track_updated_at=excluded.track_updated_at`,
            args: [Number(x.id), x.item_id == null ? null : Number(x.item_id), String(x.url), String(x.platform), String(x.state), s0(x.title), s0(x.caption), s0(x.publisher), s0(x.published_at), s0(x.thumbnail_url), s0(x.media_path), x.media_bytes == null ? null : Number(x.media_bytes), x.duration_seconds == null ? null : Number(x.duration_seconds), s0(x.fetched_at), s0(x.detail), (/transcript_ar/.test(String(x.detail || '')) ? 'checking' : 'transcribing'), now()],
          });
        }
        for (const x of body.claims || []) {
          stmts.push({
            sql: `INSERT INTO claims (id,item_id,text,subject,predicate,object,status,origin,confidence,extracted_at,reviewed_at)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET text=excluded.text,status=excluded.status,confidence=excluded.confidence,
                    reviewed_at=excluded.reviewed_at,item_id=excluded.item_id`,
            args: [Number(x.id), x.item_id == null ? null : Number(x.item_id), String(x.text), s0(x.subject), s0(x.predicate), s0(x.object), String(x.status || 'unverified'), String(x.origin || 'manual'), x.confidence == null ? null : Number(x.confidence), s0(x.extracted_at), s0(x.reviewed_at)],
          });
        }
        for (const x of body.evidence || []) {
          stmts.push({
            sql: `INSERT INTO claim_evidence (id,claim_id,source_url,excerpt,stance,origin,added_at) VALUES (?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET source_url=excluded.source_url,excerpt=excluded.excerpt,stance=excluded.stance`,
            args: [Number(x.id), Number(x.claim_id), String(x.source_url), s0(x.excerpt), String(x.stance || 'neutral'), String(x.origin || 'manual'), s0(x.added_at)],
          });
        }
        for (const x of body.reviews || []) {
          stmts.push({
            sql: `INSERT INTO claim_reviews (id,claim_id,reviewer,decision,note,at) VALUES (?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET decision=excluded.decision,note=excluded.note,at=excluded.at`,
            args: [Number(x.id), Number(x.claim_id), x.reviewer == null ? null : Number(x.reviewer), String(x.decision), s0(x.note), s0(x.at)],
          });
        }
        for (const x of body.tasks || []) {
          stmts.push({
            sql: `INSERT INTO tasks (id,item_id,kind,body,reason,assignee,due_on,status,response,created_at,closed_at)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET status=excluded.status,body=excluded.body,reason=excluded.reason,due_on=excluded.due_on,closed_at=excluded.closed_at`,
            args: [Number(x.id), x.item_id == null ? null : Number(x.item_id), s0(x.kind), String(x.body), s0(x.reason), x.assignee == null ? null : Number(x.assignee), s0(x.due_on), String(x.status || 'open'), s0(x.response), s0(x.created_at), s0(x.closed_at)],
          });
        }
        for (const x of body.rights || []) {
          stmts.push({
            sql: `INSERT INTO rights (ref,media_sha256,item_id,holder,basis,status,note,updated_at)
                  SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM rights WHERE ref = ?)`,
            args: [String(x.ref), s0(x.media_sha256), x.item_id == null ? null : Number(x.item_id), s0(x.holder), s0(x.basis), String(x.status || 'pending'), s0(x.note), s0(x.updated_at || now()), String(x.ref)],
          });
        }
        for (let i = 0; i < stmts.length; i += 40) {
          await env.DB.batch(stmts.slice(i, i + 40).map((x) => env.DB.prepare(x.sql).bind(...x.args)));
        }
        await audit(env, me.email, 'modules.sync', 'platform', null, `intake ${(body.intake || []).length} claims ${(body.claims || []).length}`);
        const t = async (sql) => (await env.DB.prepare(sql).first()).n;
        return json({
          ok: true,
          statements: stmts.length,
          totals: {
            intake: await t('SELECT count(*) AS n FROM intake'),
            claims: await t('SELECT count(*) AS n FROM claims'),
            evidence: await t('SELECT count(*) AS n FROM claim_evidence'),
            tasks: await t('SELECT count(*) AS n FROM tasks'),
            rights: await t('SELECT count(*) AS n FROM rights'),
          },
        });
      }

      if (path === '/api/items' && method === 'GET') {
        const qq = (url.searchParams.get('q') || '').trim();
        const limit = Math.min(Number(url.searchParams.get('limit') || 100) || 100, 500);
        const offset = Math.max(Number(url.searchParams.get('offset') || 0) || 0, 0);
        const cols = 'id, kind, title, status, current_version, source_name, source_url, observed_at, updated_at';
        const where = qq ? 'WHERE title LIKE ? OR body LIKE ? OR source_name LIKE ?' : '';
        const args = qq ? [`%${qq}%`, `%${qq}%`, `%${qq}%`] : [];
        const { results } = await env.DB.prepare(`SELECT ${cols} FROM content_items ${where} ORDER BY COALESCE(updated_at, created_at) DESC, id DESC LIMIT ? OFFSET ?`)
          .bind(...args, limit, offset)
          .all();
        const total = (await env.DB.prepare(`SELECT count(*) AS n FROM content_items ${where}`).bind(...args).first()).n;
        const drafts = (await env.DB.prepare("SELECT count(*) AS n FROM content_items WHERE status = 'draft'").first()).n;
        return json({ items: results, query: qq || null, limit, offset, total, drafts });
      }

      if (path === '/api/items' && method === 'POST') {
        const r = await env.DB.prepare(
          `INSERT INTO content_items (kind, title, body, destination_id, created_by) VALUES (?,?,?,?,?)`
        )
          .bind(body.kind || 'post', String(body.title || 'بلا عنوان'), String(body.body || ''), body.destinationId ?? null, me.id)
          .run();
        const id = r.meta.last_row_id;
        const hash = await sha256hex(`${body.title || ''}\u0000${body.body || ''}`);
        await env.DB.prepare('INSERT INTO content_versions (item_id, version, title, body, hash, created_by) VALUES (?,1,?,?,?,?)')
          .bind(id, String(body.title || ''), String(body.body || ''), hash, me.id)
          .run();
        await audit(env, me.email, 'content.create', 'content_items', id);
        return json({ id }, 201);
      }

      let m;
      // ===== مركز القيادة =====
      if (path === '/api/platform' && method === 'GET') {
        const c = async (sql) => (await env.DB.prepare(sql).first()).n;
        const counts = {
          items: await c('SELECT count(*) AS n FROM content_items'),
          drafts: await c("SELECT count(*) AS n FROM content_items WHERE status = 'draft'"),
          approved: await c("SELECT count(*) AS n FROM content_items WHERE status = 'approved'"),
          published: await c("SELECT count(*) AS n FROM content_items WHERE status = 'published'"),
          sources: await c('SELECT count(*) AS n FROM sources'),
          destinations: await c('SELECT count(*) AS n FROM destinations'),
          audit: await c('SELECT count(*) AS n FROM audit_log'),
          claims: await c('SELECT count(*) AS n FROM claims'),
          open_tasks: await c("SELECT count(*) AS n FROM tasks WHERE status = 'open'"),
        };
        const { results: destinations } = await env.DB.prepare(
          'SELECT id, key, name, kind, publish_mode, approval_required, active FROM destinations ORDER BY id'
        ).all();
        const { results: sources } = await env.DB.prepare(
          'SELECT id, name, kind, trust_score, active FROM sources ORDER BY id LIMIT 40'
        ).all();
        // كل وجهة بتيجي ومعاها حكم حقيقي: تنفع تنشر دلوقتي ولا لأ، وليه، ومحتاجة حاجة منه ولا لأ
        const pub = await publishability(env);
        const destinationsOut = destinations.map((d) => Object.assign({}, d, { publish: pub[d.key] || null }));
        return json({ counts, destinations: destinationsOut, sources });
      }

      if ((m = path.match(/^\/api\/destinations\/(\d+)$/)) && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const id = Number(m[1]);
        const d = await env.DB.prepare('SELECT * FROM destinations WHERE id = ?').bind(id).first();
        if (!d) return json({ error: 'الوجهة غير موجودة' }, 404);
        const ap = body.approval_required == null ? d.approval_required : (Number(body.approval_required) ? 1 : 0);
        const ac = body.active == null ? d.active : (Number(body.active) ? 1 : 0);
        const modes = ['auto', 'manual', 'conditional', 'draft_only', 'contextual'];
        const pm = body.publish_mode && modes.includes(String(body.publish_mode)) ? String(body.publish_mode) : d.publish_mode;
        await env.DB.prepare('UPDATE destinations SET approval_required = ?, active = ?, publish_mode = ? WHERE id = ?')
          .bind(ap, ac, pm, id)
          .run();
        await audit(env, me.email, 'destination.update', 'destinations', id, 'approval ' + ap + ' active ' + ac + ' ' + pm);
        return json({ ok: true, id, approval_required: ap, active: ac, publish_mode: pm });
      }

      // أسعار حقيقية من عناوين أخباره: آخر خبر يحمل الرقم، ومعه تاريخه ومصدره،
      // والفرق عن الخبر السابق. لا رقم بلا خبر.
      if (path === '/api/prices' && method === 'GET') {
        const fams = [
          { key: 'gold21', name: 'ذهب عيار ٢١', unit: 'جنيه/جرام', like: '%عيار 21%', karat: 21, min: 100, max: 100000 },
          { key: 'gold24', name: 'ذهب عيار ٢٤', unit: 'جنيه/جرام', like: '%عيار 24%', karat: 24, min: 100, max: 100000 },
          { key: 'usd', name: 'الدولار الأمريكي', unit: 'جنيه', like: '%الدولار%', karat: null, min: 1, max: 1000 },
          { key: 'egx', name: 'بورصة مصر', unit: 'نقطة', like: '%بورصة%', karat: null, min: 500, max: 500000 },
        ];
        const num = (t, f) => {
          const s = String(t || '')
            .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
            .replace(/[\u066B]/g, '.')
            .replace(/[\u066C,]/g, '');
          if (f.karat) {
            const i = s.indexOf('عيار ' + f.karat);
            if (i >= 0) {
              const seg = s.slice(i, i + 80);
              const m3 = seg.match(/(\d{3,6}(?:\.\d{1,2})?)/);
              if (m3) return Number(m3[1]);
            }
          }
          const cands = [];
          const re = /(\d{1,7}(?:\.\d{1,2})?)\s*(?:جنيه|جنية|جنيها|نقطة|نقطه)/g;
          let mm;
          while ((mm = re.exec(s))) cands.push(Number(mm[1]));
          const ok = cands.filter((v) => v >= f.min && v <= f.max);
          if (ok.length) return ok[0];
          return cands.length ? cands[0] : null;
        };
        const out = [];
        for (const f of fams) {
          const { results } = await env.DB.prepare(
            `SELECT id, title, source_name, source_url, COALESCE(observed_at, updated_at, created_at) AS at
               FROM content_items WHERE title LIKE ? ORDER BY at DESC LIMIT 2`
          ).bind(f.like).all();
          const cur = results[0] || null;
          const prev = results[1] || null;
          const v = cur ? num(cur.title, f) : null;
          const pv = prev ? num(prev.title, f) : null;
          out.push({
            key: f.key, name: f.name, unit: f.unit, value: v, prev: pv,
            delta: v != null && pv != null ? v - pv : null,
            title: cur ? cur.title : null, at: cur ? cur.at : null,
            source_name: cur ? cur.source_name : null, source_url: cur ? cur.source_url : null,
            item_id: cur ? cur.id : null,
          });
        }
        return json({ prices: out });
      }

      if (path === '/api/videos' && method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT c.id, c.title, c.kind, c.status, c.source_name, c.source_url,
                  COALESCE(c.observed_at, c.updated_at, c.created_at) AS at,
                  (SELECT i.platform FROM intake i WHERE i.item_id = c.id) AS platform,
                  (SELECT i.media_path FROM intake i WHERE i.item_id = c.id) AS media_path,
                  (SELECT i.duration_seconds FROM intake i WHERE i.item_id = c.id) AS duration
             FROM content_items c WHERE c.kind IN ('video','reel') ORDER BY at DESC LIMIT 60`
        ).all();
        return json({ items: results });
      }

      if (path === '/api/audit' && method === 'GET') {
        const limit = Math.min(Number(url.searchParams.get('limit') || 60) || 60, 200);
        const { results } = await env.DB.prepare(
          'SELECT id, at, actor, action, entity, entity_id, detail FROM audit_log ORDER BY id DESC LIMIT ?'
        ).bind(limit).all();
        return json({ items: results });
      }

      if (path === '/api/settings' && method === 'GET') {
        await ensureLinksTable(env);
        const { results: links } = await env.DB.prepare(
          'SELECT id, label, created_at, revoked_at, use_count, last_used_at FROM login_links ORDER BY id'
        ).all();
        const last = await env.DB.prepare(
          "SELECT at, action FROM audit_log WHERE action IN ('content.sync','modules.sync') ORDER BY id DESC LIMIT 1"
        ).first();
        const sess = await env.DB.prepare('SELECT count(*) AS n FROM sessions WHERE user_id = ?').bind(me.id).first();
        return json({
          user: { email: me.email, name: me.name, role: me.role },
          session_expires_at: me.expires_at, session_days: SESSION_DAYS,
          links, last_sync: last || null, sessions: sess.n,
        });
      }

      // ===== الأصول والذكاء الصناعي والأجندة =====
      if (path === '/api/assets' && method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT key, name, kind, url, followers, eng28, views28, posts14, last_post_at, last_post_text, last_post_url, checked_at, health, note FROM assets ORDER BY id'
        ).all();
        const checked = await env.DB.prepare('SELECT max(checked_at) AS at FROM assets').first();
        return json({ assets: results, checked_at: checked ? checked.at : null });
      }

      if (path === '/api/ai' && method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT key, name, last_run_at, detail, count, status, note FROM modules ORDER BY id'
        ).all();
        return json({ modules: results });
      }

      // ما يخرج اليوم وغداً على كل أصل، وحالته، وما ينتظر الموافقة بلا موعد.
      if (path === '/api/agenda' && method === 'GET') {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        const end = new Date(start.getTime() + 48 * 3600 * 1000);
        const { results: queue } = await env.DB.prepare(
          `SELECT q.id, q.item_id, q.run_at, q.status, q.reason,
                  (SELECT title FROM content_items c WHERE c.id = q.item_id) AS title,
                  (SELECT name FROM destinations d WHERE d.id = q.destination_id) AS destination,
                  EXISTS(SELECT 1 FROM approvals a JOIN content_items c2 ON c2.id = a.item_id
                          WHERE a.item_id = q.item_id AND a.version = c2.current_version AND a.decision = 'approved') AS approved,
                  NOT EXISTS(SELECT 1 FROM rights r WHERE r.item_id = q.item_id AND r.status <> 'cleared') AS rights_ok
             FROM publish_queue q WHERE q.run_at >= ? AND q.run_at < ? ORDER BY q.run_at`
        ).bind(start.toISOString(), end.toISOString()).all();
        const { results: waiting } = await env.DB.prepare(
          `SELECT id, title, status, updated_at FROM content_items
            WHERE status IN ('pending_approval','approved') ORDER BY updated_at DESC LIMIT 30`
        ).all();
        const { results: byStatus } = await env.DB.prepare(
          'SELECT status, count(*) AS n FROM content_items GROUP BY status'
        ).all();
        const { results: dests } = await env.DB.prepare(
          'SELECT id, name, approval_required FROM destinations WHERE active = 1 ORDER BY id'
        ).all();
        return json({ queue, waiting, byStatus, dests, window: { from: start.toISOString(), to: end.toISOString() } });
      }

      // مزامنة الأصول ووحدات الذكاء الصناعي من لقطة الصفحات وقاعدة المنصة.
      if (path === '/api/sync/command' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const stmts = [];
        const s0 = (v) => (v == null ? null : String(v));
        for (const x of body.assets || []) {
          stmts.push({
            sql: `INSERT INTO assets (key,name,kind,url,followers,eng28,views28,posts14,last_post_at,last_post_text,last_post_url,checked_at,health,note)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                  ON CONFLICT(key) DO UPDATE SET name=excluded.name,kind=excluded.kind,url=excluded.url,followers=excluded.followers,
                    eng28=excluded.eng28,views28=excluded.views28,posts14=excluded.posts14,last_post_at=excluded.last_post_at,
                    last_post_text=excluded.last_post_text,last_post_url=excluded.last_post_url,checked_at=excluded.checked_at,
                    health=excluded.health,note=excluded.note`,
            args: [String(x.key), String(x.name), String(x.kind), s0(x.url), x.followers == null ? null : Number(x.followers), x.eng28 == null ? null : Number(x.eng28), x.views28 == null ? null : Number(x.views28), x.posts14 == null ? null : Number(x.posts14), s0(x.last_post_at), s0(x.last_post_text), s0(x.last_post_url), s0(x.checked_at), s0(x.health), s0(x.note)],
          });
        }
        for (const x of body.modules || []) {
          stmts.push({
            sql: `INSERT INTO modules (key,name,last_run_at,detail,count,status,note)
                  VALUES (?,?,?,?,?,?,?)
                  ON CONFLICT(key) DO UPDATE SET name=excluded.name,last_run_at=excluded.last_run_at,detail=excluded.detail,
                    count=excluded.count,status=excluded.status,note=excluded.note`,
            args: [String(x.key), String(x.name), s0(x.last_run_at), s0(x.detail), x.count == null ? null : Number(x.count), s0(x.status), s0(x.note)],
          });
        }
        for (let i = 0; i < stmts.length; i += 40) {
          await env.DB.batch(stmts.slice(i, i + 40).map((x) => env.DB.prepare(x.sql).bind(...x.args)));
        }
        await audit(env, me.email, 'command.sync', 'platform', null, 'assets ' + (body.assets || []).length + ' modules ' + (body.modules || []).length);
        const t = async (sql) => (await env.DB.prepare(sql).first()).n;
        return json({ ok: true, statements: stmts.length, totals: { assets: await t('SELECT count(*) AS n FROM assets'), modules: await t('SELECT count(*) AS n FROM modules') } });
      }

      // ===== الرصد =====
      if (path === '/api/radar' && method === 'GET') {
        await ensureTrack(env);
        const counts = await env.DB.prepare(
          'SELECT (SELECT count(*) FROM intake) AS intake, (SELECT count(*) FROM claims) AS claims'
        ).first();
        // آخر فحص لكل مادة من check_latest (صف لكل ref) بدل تجميع item_checks كله في كل نداء.
        // لو الجدول لسه مش موجود في القاعدة، بنرجع للاستعلام القديم بدل ما النداء يفشل.
        const radarSql = (fromCheckLatest) =>
          `SELECT i.id, i.item_id, i.platform, i.state, i.publisher, i.title, i.published_at, i.url,
                  i.fetched_at, i.track_state, i.track_reason, i.material_kind, i.track_due_at, i.track_owner,
                  i.source_audio_at, i.audio_reused,
                  COALESCE(c.n, 0) AS claims, COALESCE(e.n, 0) AS evidence, k.last_check AS last_check
             FROM intake i
             LEFT JOIN (SELECT item_id, count(*) AS n FROM claims GROUP BY item_id) c ON c.item_id = i.item_id
             LEFT JOIN (SELECT c2.item_id AS item_id, count(*) AS n
                          FROM claim_evidence ev JOIN claims c2 ON c2.id = ev.claim_id
                         GROUP BY c2.item_id) e ON e.item_id = i.item_id
             LEFT JOIN (SELECT item_id, max(checked_at) AS last_check FROM ${fromCheckLatest ? 'check_latest' : 'item_checks'} WHERE item_id IS NOT NULL GROUP BY item_id) k ON k.item_id = i.item_id
            ORDER BY i.id DESC LIMIT 100`;
        let results;
        try {
          results = (await env.DB.prepare(radarSql(true)).all()).results;
        } catch (_) {
          results = (await env.DB.prepare(radarSql(false)).all()).results;
        }
        return json({ counts, items: results });
      }

      // إدخال مادة واحدة في الرصد مع ادعاءاتها وأدلتها: استدعاء واحد بدل مزامنة كاملة.
      if (path === '/api/radar/intake' && method === 'POST') {
        if (!['owner', 'editor', 'reviewer'].includes(me.role)) return json({ error: 'role cannot add material' }, 403);
        await ensureModules(env);
        await ensureTrack(env);
        const cleanUrl = (u) => {
          try {
            const x = new URL(String(u));
            for (const k of [...x.searchParams.keys()]) {
              if (/^(fbclid|mibextid|utm_.*|si|igsh.*|ref|_r|_t|is_from_webapp|is_copy_url|share_app_id|_d)$/.test(k)) x.searchParams.delete(k);
            }
            return x.toString();
          } catch (_) { return ''; }
        };
        const srcUrl = cleanUrl(body.url);
        if (!srcUrl) return json({ error: 'رابط المادة مطلوب' }, 400);
        const title = String(body.title || '').trim();
        if (!title) return json({ error: 'عنوان المادة مطلوب' }, 400);
        const platformOf = (u) => (/tiktok\.com/.test(u) ? 'tiktok'
          : /(facebook\.com|fb\.watch)/.test(u) ? 'facebook'
          : /(youtube\.com|youtu\.be)/.test(u) ? 'youtube'
          : /instagram\.com/.test(u) ? 'instagram'
          : /(^https?:\/\/(www\.)?(x|twitter)\.com)/.test(u) ? 'x' : 'other');
        const platform = String(body.platform || platformOf(srcUrl));
        const MATERIAL = ['testimony', 'news', 'evidence'];
        const materialKind = MATERIAL.includes(String(body.material_kind)) ? String(body.material_kind) : 'news';
        const STATES = ['new', 'transcribing', 'checking', 'tracking', 'complete', 'failed'];
        const trackState = STATES.includes(String(body.track_state)) ? String(body.track_state) : 'checking';
        const prior = await env.DB.prepare('SELECT id, item_id FROM intake WHERE url = ? ORDER BY id DESC LIMIT 1').bind(srcUrl).first();
        if (prior && body.replace !== true) {
          return json({ error: 'المادة موجودة بالفعل', id: prior.id, item_id: prior.item_id, hint: 'مرّر replace=true للتحديث' }, 409);
        }
        const caption = String(body.caption || '');
        const publisher = body.publisher == null ? null : String(body.publisher);
        const publishedAt = body.published_at == null ? null : String(body.published_at);
        let itemId = body.item_id == null ? null : Number(body.item_id);
        if (!itemId) {
          const ins = await env.DB.prepare(
            `INSERT INTO content_items (kind, title, body, status, current_version, source_url, source_name, observed_at, verification, story_ref)
             VALUES (?,?,?,'draft',1,?,?,?,'checking',?)`
          ).bind(String(body.item_kind || 'video'), title, caption, srcUrl, publisher, publishedAt, 'manual:' + platform).run();
          itemId = ins.meta.last_row_id;
          await env.DB.prepare('INSERT INTO content_versions (item_id, version, title, body, hash, created_by) VALUES (?,1,?,?,?,?)')
            .bind(itemId, title, caption, await sha256hex(title + '\u0000' + caption), me.id).run();
        }
        const detail = body.detail == null ? null : (typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail));
        const trackDue = body.track_due_at == null ? null : String(body.track_due_at);
        const trackOwner = body.track_owner == null ? null : String(body.track_owner);
        const audioAt = body.source_audio_at == null ? null : String(body.source_audio_at);
        const reused = body.audio_reused ? 1 : 0;
        const num = (v) => (v == null ? null : Number(v));
        const str = (v) => (v == null ? null : String(v));
        let intakeId = prior ? prior.id : null;
        if (prior) {
          await env.DB.prepare(
            `UPDATE intake SET item_id=?, platform=?, state=?, title=?, caption=?, publisher=?, published_at=?,
                    thumbnail_url=COALESCE(?, thumbnail_url), media_path=?, media_bytes=?, duration_seconds=?,
                    fetched_at=COALESCE(?, fetched_at), detail=?, track_state=?, track_updated_at=?,
                    material_kind=?, track_due_at=?, track_owner=?, source_audio_at=?, audio_reused=?
              WHERE id=?`
          ).bind(itemId, platform, String(body.state || 'fetched'), title, caption, publisher, publishedAt,
            str(body.thumbnail_url), str(body.media_path), num(body.media_bytes), num(body.duration_seconds),
            str(body.fetched_at), detail, trackState, now(), materialKind, trackDue, trackOwner, audioAt, reused,
            intakeId).run();
        } else {
          const ins = await env.DB.prepare(
            `INSERT INTO intake (item_id, url, platform, state, title, caption, publisher, published_at, thumbnail_url,
                                 media_path, media_bytes, duration_seconds, fetched_at, detail, track_state, track_updated_at,
                                 material_kind, track_due_at, track_owner, source_audio_at, audio_reused)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
          ).bind(itemId, srcUrl, platform, String(body.state || 'fetched'), title, caption, publisher, publishedAt,
            str(body.thumbnail_url), str(body.media_path), num(body.media_bytes), num(body.duration_seconds),
            body.fetched_at == null ? now() : String(body.fetched_at), detail, trackState, now(),
            materialKind, trackDue, trackOwner, audioAt, reused).run();
          intakeId = ins.meta.last_row_id;
        }
        const CLAIM_STATUS = ['verified', 'supported', 'disputed', 'refuted', 'unverified'];
        const STANCES = ['supports', 'refutes', 'neutral'];
        let claimCount = 0;
        let evidenceCount = 0;
        const claimIds = [];
        for (const c of (Array.isArray(body.claims) ? body.claims : [])) {
          const text = String((c && c.text) || '').trim();
          if (!text) continue;
          const status = CLAIM_STATUS.includes(String(c.status)) ? String(c.status) : 'unverified';
          const cr = await env.DB.prepare(
            `INSERT INTO claims (item_id, text, subject, predicate, object, status, origin, confidence, extracted_at)
             VALUES (?,?,?,?,?,?,?,?,?)`
          ).bind(itemId, text, str(c.subject), str(c.predicate), str(c.object), status, 'manual',
            num(c.confidence), now()).run();
          claimCount += 1;
          claimIds.push(cr.meta.last_row_id);
          for (const e of (Array.isArray(c.evidence) ? c.evidence : [])) {
            const sourceUrl = String((e && e.source_url) || '').trim();
            if (!sourceUrl) continue;
            await env.DB.prepare(
              'INSERT INTO claim_evidence (claim_id, source_url, excerpt, stance, origin, added_at) VALUES (?,?,?,?,?,?)'
            ).bind(cr.meta.last_row_id, sourceUrl, str(e.excerpt),
              STANCES.includes(String(e.stance)) ? String(e.stance) : 'neutral', 'manual', now()).run();
            evidenceCount += 1;
          }
        }
        await audit(env, me.email, 'radar.intake', 'intake', intakeId, `${materialKind} claims ${claimCount} evidence ${evidenceCount}`);
        return json({ ok: true, id: intakeId, item_id: itemId, replaced: Boolean(prior), claims: claimCount, evidence: evidenceCount, claim_ids: claimIds }, prior ? 200 : 201);
      }

      if ((m = path.match(/^\/api\/radar\/(\d+)$/)) && method === 'GET') {
        await ensureTrack(env);
        const id = Number(m[1]);
        const intake = await env.DB.prepare('SELECT * FROM intake WHERE id = ?').bind(id).first();
        if (!intake) return json({ error: 'المادة غير موجودة' }, 404);
        let detail = {};
        try { detail = intake.detail ? JSON.parse(intake.detail) : {}; } catch (_) { detail = { transcript_ar: String(intake.detail || '') }; }
        // ادعاءات المادة وأدلتها في استعلام واحد بدل استعلام لكل ادعاء (حصة D1)
        const { results: rows } = await env.DB.prepare(
          `SELECT c.id, c.item_id, c.text, c.status, c.subject, c.predicate, c.object, c.confidence,
                  c.origin, c.extracted_at, c.reviewed_at,
                  e.id AS ev_id, e.source_url AS ev_url, e.excerpt AS ev_excerpt,
                  e.stance AS ev_stance, e.added_at AS ev_added
             FROM claims c LEFT JOIN claim_evidence e ON e.claim_id = c.id
            WHERE c.item_id = ? ORDER BY c.id, e.id`
        ).bind(intake.item_id == null ? -1 : intake.item_id).all();
        const claims = [];
        const claimById = new Map();
        for (const r of rows) {
          let c = claimById.get(r.id);
          if (!c) {
            c = { id: r.id, item_id: r.item_id, text: r.text, status: r.status, subject: r.subject,
                  predicate: r.predicate, object: r.object, confidence: r.confidence, origin: r.origin,
                  extracted_at: r.extracted_at, reviewed_at: r.reviewed_at, evidence: [] };
            claimById.set(r.id, c);
            claims.push(c);
          }
          if (r.ev_id != null) {
            c.evidence.push({ id: r.ev_id, source_url: r.ev_url, excerpt: r.ev_excerpt, stance: r.ev_stance, added_at: r.ev_added });
          }
        }
        const checks = await safeAll(env, 'SELECT scope, ref, page, reactions, comments, shares, clicks, views, engagements, followers, price, price_unit, ok, reason, source, checked_at FROM item_checks WHERE item_id = ? ORDER BY checked_at DESC LIMIT 30', intake.item_id == null ? -1 : intake.item_id);
        return json({ intake, detail, claims, checks });
      }

      // ===== فحص الادعاءات =====
      if (path === '/api/claims' && method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT c.item_id, count(*) AS n,
                  sum(CASE WHEN c.status IN ('verified','supported') THEN 1 ELSE 0 END) AS ok,
                  sum(CASE WHEN c.status = 'disputed' THEN 1 ELSE 0 END) AS dis,
                  sum(CASE WHEN c.status = 'refuted' THEN 1 ELSE 0 END) AS bad,
                  sum(CASE WHEN c.status = 'unverified' THEN 1 ELSE 0 END) AS unk,
                  (SELECT title FROM content_items ci WHERE ci.id = c.item_id) AS title
             FROM claims c GROUP BY c.item_id ORDER BY n DESC`
        ).all();
        return json({ items: results });
      }

      if ((m = path.match(/^\/api\/claims\/(\d+)$/)) && method === 'GET') {
        const itemId = Number(m[1]);
        const item = await env.DB.prepare('SELECT id, title, status FROM content_items WHERE id = ?').bind(itemId).first();
        const { results: claims } = await env.DB.prepare('SELECT * FROM claims WHERE item_id = ? ORDER BY id').bind(itemId).all();
        for (const c of claims) {
          c.evidence = (await env.DB.prepare('SELECT id, source_url, excerpt, stance, added_at FROM claim_evidence WHERE claim_id = ? ORDER BY id').bind(c.id).all()).results;
        }
        return json({ item: item || { id: itemId, title: '#' + itemId, status: null }, claims });
      }

      if ((m = path.match(/^\/api\/claims\/(\d+)\/review$/)) && method === 'POST') {
        if (!['owner', 'reviewer', 'editor'].includes(me.role)) return json({ error: 'role cannot review' }, 403);
        const id = Number(m[1]);
        const decision = String(body.decision || '');
        const map = { verify: 'verified', dispute: 'disputed', refute: 'refuted', reopen: 'unverified' };
        if (!map[decision]) return json({ error: 'قرار مراجعة غير معروف' }, 400);
        const c = await env.DB.prepare('SELECT id FROM claims WHERE id = ?').bind(id).first();
        if (!c) return json({ error: 'الادعاء غير موجود' }, 404);
        await env.DB.batch([
          env.DB.prepare('INSERT INTO claim_reviews (claim_id, reviewer, decision, note) VALUES (?,?,?,?)').bind(id, me.id, decision, body.note ? String(body.note) : null),
          env.DB.prepare('UPDATE claims SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?').bind(map[decision], me.id, now(), id),
        ]);
        await audit(env, me.email, 'claim.review', 'claims', id, decision);
        return json({ ok: true, id, status: map[decision] });
      }

      // ===== المحرر =====
      if ((m = path.match(/^\/api\/items\/(\d+)$/)) && method === 'GET') {
        const id = Number(m[1]);
        const item = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(id).first();
        if (!item) return json({ error: 'العنصر غير موجود' }, 404);
        const { results: versions } = await env.DB.prepare(
          'SELECT version, title, created_at FROM content_versions WHERE item_id = ? ORDER BY version DESC LIMIT 8'
        ).bind(id).all();
        const ap = await env.DB.prepare("SELECT 1 AS ok FROM approvals WHERE item_id = ? AND version = ? AND decision = 'approved'")
          .bind(id, item.current_version)
          .first();
        return json({ item: { ...item, approved: !!ap }, versions });
      }

      if ((m = path.match(/^\/api\/items\/(\d+)\/save$/)) && method === 'POST') {
        if (!['owner', 'editor', 'reviewer'].includes(me.role)) return json({ error: 'role cannot edit' }, 403);
        const id = Number(m[1]);
        const item = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(id).first();
        if (!item) return json({ error: 'العنصر غير موجود' }, 404);
        if (item.status === 'frozen') return json({ error: 'العنصر مجمّد ولا يمكن تعديله' }, 409);
        const title = String(body.title || '').trim();
        const text = String(body.body || '');
        if (!title) return json({ error: 'العنوان مطلوب' }, 400);
        // إن لم يكن للعنصر إصدار محفوظ بعد، نحفظ نصه الحالي كإصدار أول حتى لا يضيع
        // سياق المراجعة، ثم نسجّل الإصدار الجديد فوقه.
        const vmax = await env.DB.prepare('SELECT coalesce(max(version),0) AS v FROM content_versions WHERE item_id = ?').bind(id).first();
        if (!vmax || !Number(vmax.v)) {
          await env.DB.prepare('INSERT INTO content_versions (item_id, version, title, body, hash, created_by) VALUES (?,?,?,?,?,?)')
            .bind(id, Number(item.current_version) || 1, item.title, item.body || '', await sha256hex(item.title + '\u0000' + (item.body || '')), me.id)
            .run();
        }
        const next = Math.max(Number(item.current_version) || 1, Number(vmax && vmax.v) || 0) + 1;
        const hash = await sha256hex(title + '\u0000' + text);
        await env.DB.batch([
          env.DB.prepare('INSERT INTO content_versions (item_id, version, title, body, hash, created_by) VALUES (?,?,?,?,?,?)').bind(id, next, title, text, hash, me.id),
          env.DB.prepare('UPDATE content_items SET title = ?, body = ?, current_version = ?, status = ?, updated_at = ? WHERE id = ?').bind(title, text, next, 'draft', now(), id),
        ]);
        await audit(env, me.email, 'content.save', 'content_items', id, 'v' + next);
        return json({ ok: true, version: next, status: 'draft' });
      }

      if ((m = path.match(/^\/api\/items\/(\d+)\/submit$/)) && method === 'POST') {
        const id = Number(m[1]);
        const item = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(id).first();
        if (!item) return json({ error: 'العنصر غير موجود' }, 404);
        if (!String(item.body || '').trim()) return json({ error: 'لا يمكن الإرسال للموافقة قبل كتابة النص' }, 400);
        await env.DB.prepare("UPDATE content_items SET status = 'pending_approval', updated_at = ? WHERE id = ?").bind(now(), id).run();
        await audit(env, me.email, 'content.submit', 'content_items', id);
        return json({ ok: true, status: 'pending_approval' });
      }

      if ((m = path.match(/^\/api\/items\/(\d+)\/draft$/)) && method === 'POST') {
        const id = Number(m[1]);
        const src = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(id).first();
        if (!src) return json({ error: 'العنصر غير موجود' }, 404);
        const title = String(body.title || src.title || '').trim();
        const text = String(body.body || src.body || '');
        if (!title) return json({ error: 'العنوان مطلوب لإنشاء المسودة' }, 400);
        const r = await env.DB.prepare("INSERT INTO content_items (kind, title, body, status, created_by, story_ref) VALUES ('news',?,?, 'draft', ?, ?)")
          .bind(title, text, me.id, src.story_ref || src.source_url || null)
          .run();
        const newId = r.meta.last_row_id;
        await env.DB.prepare('INSERT INTO content_versions (item_id, version, title, body, hash, created_by) VALUES (?,1,?,?,?,?)')
          .bind(newId, title, text, await sha256hex(title + '\u0000' + text), me.id)
          .run();
        await audit(env, me.email, 'content.draft_from', 'content_items', newId, 'from ' + id);
        return json({ ok: true, id: newId }, 201);
      }

      // ===== الحقوق =====
      if (path === '/api/rights' && method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT r.*, (SELECT title FROM content_items c WHERE c.id = r.item_id) AS item_title FROM rights r ORDER BY r.id'
        ).all();
        return json({ items: results });
      }

      if (path === '/api/rights' && method === 'POST') {
        const ref = String(body.ref || '').trim();
        if (!ref) return json({ error: 'اسم المقطع مطلوب' }, 400);
        const st = ['cleared', 'pending', 'denied'].includes(String(body.status)) ? String(body.status) : 'pending';
        const r = await env.DB.prepare(
          'INSERT INTO rights (ref, media_sha256, item_id, holder, basis, status, evidence_url, note, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)'
        )
          .bind(ref, body.media_sha256 || null, body.item_id == null ? null : Number(body.item_id), body.holder || null, body.basis || null, st, body.evidence_url || null, body.note || null, now(), me.id)
          .run();
        await audit(env, me.email, 'rights.create', 'rights', r.meta.last_row_id, ref);
        return json({ ok: true, id: r.meta.last_row_id, status: st }, 201);
      }

      if ((m = path.match(/^\/api\/rights\/(\d+)\/status$/)) && method === 'POST') {
        const id = Number(m[1]);
        const st = String(body.status || '');
        if (!['cleared', 'pending', 'denied'].includes(st)) return json({ error: 'حالة حقوق غير معروفة' }, 400);
        const row = await env.DB.prepare('SELECT id, ref FROM rights WHERE id = ?').bind(id).first();
        if (!row) return json({ error: 'سطر الحقوق غير موجود' }, 404);
        await env.DB.prepare('UPDATE rights SET status = ?, updated_at = ?, updated_by = ? WHERE id = ?').bind(st, now(), me.id, id).run();
        await audit(env, me.email, 'rights.status', 'rights', id, st);
        return json({ ok: true, id, status: st });
      }

      // ===== المهام =====
      if (path === '/api/tasks' && method === 'GET') {
        const { results } = await env.DB.prepare(
          "SELECT t.*, (SELECT title FROM content_items c WHERE c.id = t.item_id) AS item_title FROM tasks t ORDER BY CASE t.status WHEN 'open' THEN 0 ELSE 1 END, t.id DESC LIMIT 200"
        ).all();
        return json({ items: results });
      }

      if ((m = path.match(/^\/api\/tasks\/(\d+)\/status$/)) && method === 'POST') {
        const id = Number(m[1]);
        const st = String(body.status || '');
        if (!['open', 'sent', 'answered', 'closed'].includes(st)) return json({ error: 'حالة مهمة غير معروفة' }, 400);
        const row = await env.DB.prepare('SELECT id FROM tasks WHERE id = ?').bind(id).first();
        if (!row) return json({ error: 'المهمة غير موجودة' }, 404);
        await env.DB.prepare('UPDATE tasks SET status = ?, closed_at = ? WHERE id = ?').bind(st, st === 'closed' ? now() : null, id).run();
        await audit(env, me.email, 'task.status', 'tasks', id, st);
        return json({ ok: true, id, status: st });
      }

      // ===== النشر =====
      if (path === '/api/publish' && method === 'GET') {
        await ensureQueueCols(env);
        const { results: queue } = await env.DB.prepare(
          `SELECT q.id, q.item_id, q.destination_id, q.run_at, q.status, q.reason, q.mode, q.fb_post_id,
                  (SELECT title FROM content_items c WHERE c.id = q.item_id) AS title,
                  (SELECT name FROM destinations d WHERE d.id = q.destination_id) AS destination,
                  EXISTS(SELECT 1 FROM approvals a JOIN content_items c2 ON c2.id = a.item_id
                          WHERE a.item_id = q.item_id AND a.version = c2.current_version AND a.decision = 'approved') AS approved,
                  NOT EXISTS(SELECT 1 FROM rights r WHERE r.item_id = q.item_id AND r.status <> 'cleared') AS rights_ok
             FROM publish_queue q ORDER BY q.run_at LIMIT 100`
        ).all();
        const { results: candidates } = await env.DB.prepare(
          "SELECT id, title, status FROM content_items WHERE status IN ('approved','pending_approval','scheduled','draft') ORDER BY updated_at DESC LIMIT 40"
        ).all();
        const { results: destinations } = await env.DB.prepare(
          'SELECT id, name, approval_required, active FROM destinations WHERE active = 1 ORDER BY id'
        ).all();
        return json({ queue, candidates, destinations });
      }

      if (path === '/api/publish/schedule' && method === 'POST') {
        const itemId = Number(body.item_id);
        const destId = Number(body.destination_id);
        const runAt = String(body.run_at || '');
        const item = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(itemId).first();
        if (!item) return json({ error: 'العنصر غير موجود' }, 404);
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE id = ?').bind(destId).first();
        if (!dest) return json({ error: 'الوجهة غير موجودة' }, 404);
        if (!dest.active) return json({ error: 'الوجهة غير مفعّلة' }, 409);
        if (!runAt || isNaN(new Date(runAt).getTime())) return json({ error: 'الموعد غير صالح' }, 400);
        if (item.status === 'frozen') return json({ error: 'العنصر مجمّد ولا يمكن جدولته' }, 409);
        let status = 'queued';
        let reason = null;
        const badRights = await env.DB.prepare("SELECT count(*) AS n FROM rights WHERE item_id = ? AND status <> 'cleared'").bind(itemId).first();
        const ap = await env.DB.prepare("SELECT 1 AS ok FROM approvals WHERE item_id = ? AND version = ? AND decision = 'approved'")
          .bind(itemId, item.current_version)
          .first();
        if (badRights && badRights.n > 0) { status = 'blocked'; reason = 'الحقوق غير مبرأة: يوجد مقطع غير مبرأ مرتبط بهذا العنصر'; }
        else if (dest.approval_required === 1 && !ap) { status = 'blocked'; reason = 'بانتظار الموافقة على الإصدار الحالي'; }
        else if (dest.publish_mode === 'draft_only') { status = 'blocked'; reason = 'الوجهة للمسودات فقط'; }
        const r = await env.DB.prepare('INSERT INTO publish_queue (item_id, destination_id, run_at, status, reason) VALUES (?,?,?,?,?)')
          .bind(itemId, destId, runAt, status, reason)
          .run();
        if (status === 'queued') {
          await env.DB.prepare("UPDATE content_items SET status = 'scheduled', updated_at = ? WHERE id = ?").bind(now(), itemId).run();
        }
        await audit(env, me.email, 'publish.schedule', 'content_items', itemId, dest.key + ' ' + status);
        return json({ ok: true, id: r.meta.last_row_id, status, reason }, status === 'queued' ? 201 : 200);
      }

      // تشخيص: المنشورات المجدولة على الصفحة نفسها — للعرض والحذف لما نلغي جدولة اتعملت غلط
      // تشخيص للمالك: آخر منشورات صفحة فيسبوك بالنص والتاريخ (قراءة فقط، بدون أي كتابة).
      if (path === '/api/diag/fb-page-posts' && method === 'GET') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const pid = String(url.searchParams.get('page') || '').trim();
        const lim = Math.min(Number(url.searchParams.get('limit') || 15) || 15, 50);
        if (!/^\d{5,25}$/.test(pid)) return json({ error: 'page id مطلوب' }, 400);
        const acct = await fbAccounts(env);
        if (!acct.ok) return json({ error: acct.reason || 'تعذّر قراءة صفحات فيسبوك' }, 503);
        const page = acct.pages.find((x) => x.id === pid);
        if (!page || !page.access_token) return json({ error: 'الصفحة مش متاحة بالرمز الحالي', pages: acct.pages.map((x) => ({ id: x.id, name: x.name })) }, 409);
        const r = await fetch(FB_API + '/' + pid + '/posts?fields=id,message,created_time,permalink_url,is_published&limit=' + lim + '&access_token=' + encodeURIComponent(page.access_token));
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.error) return json({ error: 'فيسبوك رفض الطلب: ' + String((j.error && j.error.message) || ('HTTP ' + r.status)) }, 502);
        return json({ page: page.name, count: (j.data || []).length, posts: (j.data || []).map((x) => ({ id: x.id, message: x.message || '', created_at: x.created_time, url: x.permalink_url || null })) });
      }

      if (path === '/api/diag/fb-scheduled' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE id = ?').bind(Number(body.destination_id)).first();
        if (!dest) return json({ error: 'الوجهة غير موجودة' }, 404);
        const target = await fbTarget(env, dest);
        if (target.error) return json({ error: target.error }, target.status || 409);
        const tok = target.page.access_token;
        if (String(body.action || 'list') === 'delete') {
          const pid = String(body.post_id || '');
          if (!pid) return json({ error: 'post_id مطلوب' }, 400);
          const dr = await fetch(FB_API + '/' + pid + '?access_token=' + encodeURIComponent(tok), { method: 'DELETE' });
          const dj = await dr.json().catch(() => ({}));
          await audit(env, me.email, 'diag.fb_unschedule', 'platform', dest.id, pid + ' ' + (dr.ok ? 'ok' : 'fail'));
          return json({ ok: dr.ok && !(dj && dj.error), result: dj, status: dr.status });
        }
        // فيسبوك غيّر أسماء الحواف عبر الإصدارات، فبنجرب أكتر من حافة ونرجّع اللي بتشتغل
        const edges = [
          'posts?is_published=false&fields=id,message,scheduled_publish_time,is_published',
          'scheduled_posts?fields=id,message,scheduled_publish_time',
          'feed?fields=id,message,is_published,scheduled_publish_time',
        ];
        const out = [];
        for (const e of edges) {
          const lr = await fetch(FB_API + '/' + target.pid + '/' + e + '&limit=50&access_token=' + encodeURIComponent(tok));
          const lj = await lr.json().catch(() => ({}));
          if (!lr.ok || lj.error) { out.push({ edge: e.split('?')[0], error: String((lj.error && lj.error.message) || ('HTTP ' + lr.status)) }); continue; }
          const rows = (lj.data || []).map((x) => ({
            id: x.id, published: x.is_published,
            at: x.scheduled_publish_time ? new Date(x.scheduled_publish_time * 1000).toISOString() : null,
            message: String(x.message || '').slice(0, 60),
          }));
          out.push({ edge: e.split('?')[0], n: rows.length, unpublished: rows.filter((r) => r.published === false || r.at), rows: rows.slice(0, 10) });
        }
        return json({ ok: true, pid: target.pid, edges: out });
      }

      if (path === '/api/publish/schedule-fb' && method === 'POST') {
        await ensureQueueCols(env);
        const itemId = Number(body.item_id);
        const destId = Number(body.destination_id);
        const whenLocal = String(body.when_local || '');
        const item = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(itemId).first();
        if (!item) return json({ error: 'العنصر غير موجود' }, 404);
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE id = ?').bind(destId).first();
        if (!dest) return json({ error: 'الوجهة غير موجودة' }, 404);
        if (!dest.active) return json({ error: 'الوجهة غير مفعّلة' }, 409);
        if (item.status === 'frozen') return json({ error: 'العنصر مجمّد ولا يمكن جدولته' }, 409);
        const ts = cairoToUnix(whenLocal);
        if (!ts) return json({ error: 'الموعد غير صالح: اكتب التاريخ والوقت.' }, 400);
        const diffMin = (ts * 1000 - Date.now()) / 60000;
        if (diffMin < 10) return json({ error: 'فيسبوك بيطلب إن الموعد يبقى بعد ١٠ دقايق على الأقل من دلوقتي.' }, 400);
        // فيسبوك في التوثيق بيقول ٧٥ يوم، لكن على الصفحة دي رفض ٣٠ يوم وقبل ٢٩ (اتجرّب فعلاً)، فالسقف ٣٠.
        if (diffMin > 30 * 24 * 60) return json({ error: 'فيسبوك بيرفض أي موعد أبعد من ٣٠ يوم من دلوقتي.' }, 400);
        // نفس حارس النشر: حقوق مبرأة، وموافقة لو الوجهة بتحتاجها
        const badRights = await env.DB.prepare("SELECT count(*) AS n FROM rights WHERE item_id = ? AND status <> 'cleared'").bind(itemId).first();
        if (badRights && badRights.n > 0) return json({ error: 'الحقوق غير مبرأة: فيه مقطع غير مبرأ مرتبط بالعنصر ده' }, 409);
        const ap = await env.DB.prepare("SELECT 1 AS ok FROM approvals WHERE item_id = ? AND version = ? AND decision = 'approved'")
          .bind(itemId, item.current_version).first();
        if (dest.approval_required === 1 && !ap) return json({ error: 'بانتظار الموافقة على الإصدار الحالي' }, 409);
        if (dest.publish_mode === 'draft_only') return json({ error: 'الوجهة للمسودات فقط' }, 409);
        const target = await fbTarget(env, dest);
        if (target.error) return json({ error: target.error }, target.status || 409);
        const text = String(item.body || item.title || '').trim();
        if (!text) return json({ error: 'العنصر مفيش فيه نص ينشر' }, 400);
        const fr = await fetch(FB_API + '/' + target.pid + '/feed', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            message: text, published: 'false', scheduled_publish_time: ts,
            access_token: target.page.access_token,
          }),
        });
        const fj = await fr.json().catch(() => ({}));
        if (!fr.ok || fj.error || !fj.id) {
          const why = String((fj.error && fj.error.message) || ('HTTP ' + fr.status));
          await audit(env, me.email, 'publish.schedule_fb_failed', 'content_items', itemId, why.slice(0, 300));
          return json({ error: 'فيسبوك رفض الجدولة: ' + why }, 502);
        }
        const at = new Date(ts * 1000).toISOString();
        let r = null;
        try {
          r = await env.DB.prepare('INSERT INTO publish_queue (item_id, destination_id, run_at, status, reason, fb_post_id, mode) VALUES (?,?,?,?,?,?,?)')
            .bind(itemId, destId, at, 'queued', 'مجدول على فيسبوك — النشر من عند فيسبوك', String(fj.id), 'fb').run();
          await env.DB.prepare("UPDATE content_items SET status = 'scheduled', updated_at = ? WHERE id = ?").bind(now(), itemId).run();
        } catch (e) {
          // فيسبوك قبل الجدولة والكتابة عندنا فشلت: بنلغيها على فيسبوك في نفس الطلب
          // بدل ما نسيب منشور مجدول معلّق محدش يعرف بيه.
          let undone = false;
          try {
            const dr = await fetch(FB_API + '/' + String(fj.id) + '?access_token=' + encodeURIComponent(target.page.access_token), { method: 'DELETE' });
            const dj = await dr.json().catch(() => ({}));
            undone = dr.ok && !(dj && dj.error);
          } catch (_) { /* لو الإلغاء نفسه فشل بنقولها صريحة تحت */ }
          await audit(env, me.email, 'publish.schedule_fb_orphan', 'content_items', itemId, String(fj.id) + (undone ? ' cancelled_on_fb' : ' STILL_SCHEDULED'));
          return json({
            error: undone
              ? 'فيسبوك قبل الجدولة لكن الحفظ عندنا فشل، فألغيناها على فيسبوك. جرّب تاني.'
              : 'فيسبوك قبل الجدولة والحفظ عندنا فشل، ومعرفناش نلغيها. المنشور لسه مجدول على فيسبوك بمعرّف ' + String(fj.id) + ' ولازم يتشال من أداة التشخيص.',
            fb_post_id: String(fj.id), cancelled: undone, db_error: String((e && e.message) || e).slice(0, 200),
          }, 500);
        }
        await audit(env, me.email, 'publish.schedule_fb', 'content_items', itemId, dest.key + ' ' + at);
        return json({ ok: true, id: r.meta.last_row_id, fb_post_id: String(fj.id), at, when_local: whenLocal }, 201);
      }

      if (path === '/api/publish/cancel' && method === 'POST') {
        await ensureQueueCols(env);
        const id = Number(body.id);
        const row = await env.DB.prepare('SELECT * FROM publish_queue WHERE id = ?').bind(id).first();
        if (!row) return json({ error: 'الجدولة غير موجودة' }, 404);
        // لو الجدولة على فيسبوك: لازم تتلغي هناك الأول، وإلا الصف يتمسك عشان ما نكدبش على المستخدم
        if (row.fb_post_id) {
          const dest = await env.DB.prepare('SELECT * FROM destinations WHERE id = ?').bind(row.destination_id).first();
          const target = dest ? await fbTarget(env, dest) : { error: 'الوجهة مش موجودة', status: 409 };
          if (target.error) return json({ error: 'مش ممكن نلغي على فيسبوك: ' + target.error + ' — الجدولة لسه قايمة على فيسبوك.' }, 409);
          const dr = await fetch(FB_API + '/' + row.fb_post_id + '?access_token=' + encodeURIComponent(target.page.access_token), { method: 'DELETE' });
          const dj = await dr.json().catch(() => ({}));
          if (!dr.ok || (dj && dj.error)) {
            const why = String((dj && dj.error && dj.error.message) || ('HTTP ' + dr.status));
            await audit(env, me.email, 'publish.cancel_fb_failed', 'content_items', row.item_id, why.slice(0, 300));
            return json({ error: 'فيسبوك رفض إلغاء الجدولة: ' + why + ' — الجدولة لسه قايمة.' }, 502);
          }
          await audit(env, me.email, 'publish.cancel_fb', 'content_items', row.item_id, String(row.fb_post_id));
        }
        await env.DB.prepare('DELETE FROM publish_queue WHERE id = ?').bind(id).run();
        const still = await env.DB.prepare('SELECT count(*) AS n FROM publish_queue WHERE item_id = ?').bind(row.item_id).first();
        if (still && !still.n) {
          await env.DB.prepare("UPDATE content_items SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'scheduled'").bind(now(), row.item_id).run();
        }
        await audit(env, me.email, 'publish.cancel', 'content_items', row.item_id, 'queue ' + id);
        return json({ ok: true });
      }

      if ((m = path.match(/^\/api\/items\/(\d+)\/decisions$/)) && method === 'POST') {
        if (!['owner', 'reviewer'].includes(me.role)) return json({ error: `role ${me.role} cannot approve` }, 403);
        const id = Number(m[1]);
        const item = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(id).first();
        if (!item) return json({ error: 'item not found' }, 404);
        const decision = body.decision === 'rejected' ? 'rejected' : 'approved';
        const reason = body.reason ? String(body.reason) : null;
        if (decision === 'rejected' && !(reason && reason.trim())) return json({ error: 'rejection requires a reason' }, 400);
        await env.DB.prepare('INSERT INTO approvals (item_id, version, decision, reason, decided_by) VALUES (?,?,?,?,?)')
          .bind(id, item.current_version, decision, reason, me.id)
          .run();
        await env.DB.prepare('UPDATE content_items SET status = ?, updated_at = ? WHERE id = ?')
          .bind(decision === 'approved' ? 'approved' : 'rejected', now(), id)
          .run();
        await audit(env, me.email, `content.${decision}`, 'content_items', id, reason);
        return json({ ok: true });
      }

      
      // ===== مساعد التحرير: كل المخرجات اقتراحات لا تغيّر النص الأصلي تلقائيًا =====
      if (path === '/api/ai/assist' && method === 'POST') {
        const mode=String(body.mode||''),text=String(body.text||'').trim().slice(0,6000),pageName=String(body.page||'').slice(0,100);
        const simple=['titles','hashtags','keywords','summary'];
        const advanced=['rewrite','shorten','seo','entities','reel','infographic'];
        const lookup=['duplicates','previous_coverage'];
        if(![...simple,...advanced,...lookup].includes(mode))return json({ok:false,error:'نوع الطلب غير معروف'},400);
        if(!text)return json({ok:false,error:'اكتب النص الأول وبعدين اطلب المساعدة.'},400);
        if(simple.includes(mode)){
          const f=freeSuggest(text,pageName);
          const items=mode==='titles'?f.titles:mode==='hashtags'?f.hashtags:mode==='keywords'?f.keywords:[f.summary];
          await audit(env,me.email,'ai.assist.suggestion','platform',null,mode+' rules');
          return json({ok:true,configured:false,source:'rules',items,summary:f.summary,category:f.category,keywords:f.keywords,warnings:f.warnings,
            note:'اقتراحات مستخرجة من النص نفسه بقواعد محلية؛ راجعها قبل استخدامها.'});
        }
        if(lookup.includes(mode)){
          const f=freeSuggest(text,pageName),terms=(f.keywords||[]).slice(0,4).filter(x=>x.length>2);
          if(!terms.length)return json({ok:true,items:[],note:'لم أستخرج كلمات بحث كافية من النص.'});
          const where=terms.map(()=>'(title LIKE ? OR body LIKE ?)').join(' OR '),args=[];
          terms.forEach(x=>{args.push('%'+x+'%','%'+x+'%')});
          const rows=await safeAll(env,`SELECT id,title,status,created_at FROM content_items WHERE ${where} ORDER BY updated_at DESC LIMIT 12`,...args);
          await audit(env,me.email,'ai.assist.lookup','content_items',rows.length,mode);
          return json({ok:true,source:'database',items:rows.map(x=>'#'+x.id+' — '+x.title+' ('+x.status+')'),
            note:mode==='duplicates'?'مواد مشابهة محتملة من قاعدة البيانات؛ التشابه لا يثبت التكرار.':'تغطيات سابقة مرشحة من قاعدة البيانات؛ افتح كل مادة وتحقق من صلتها.'});
        }
        const PROMPTS={
          rewrite:'أعد صياغة النص بالعربية المصرية الطبيعية مع الحفاظ على كل الوقائع والأرقام والأسماء دون إضافة أي معلومة. أخرج النص المقترح فقط.',
          shorten:'اختصر النص بالعربية المصرية مع الحفاظ على الوقائع والأرقام والأسماء الأساسية. لا تضف معلومة جديدة. أخرج نسخة واحدة مقترحة.',
          seo:'اقترح عنوان SEO ووصفًا تعريفيًا وكلمات مفتاحية للنص. لا تخترع وقائع. أخرج كل عنصر في سطر واضح.',
          entities:'استخرج فقط الأسماء والأماكن والمؤسسات والأحداث المذكورة حرفيًا في النص. صنّف كل عنصر، ولا تستنتج علاقات أو اتهامات. إذا لم تجد عنصرًا فقل ذلك.',
          reel:'حوّل النص إلى تصور ريل قصير: افتتاحية، مشاهد، تعليق صوتي، وخاتمة. التزم بالمعلومات الموجودة ولا تخترع مشاهد توثيقية.',
          infographic:'اقترح هيكل إنفوجراف من النص: عنوان، نقاط رئيسية، أرقام موجودة بالنص، ومصدرها إن ذُكر. لا تخترع أرقامًا.'
        };
        const key=env.ANTHROPIC_API_KEY||'',hasAI=!!(env.AI&&typeof env.AI.run==='function');
        let out='';
        try{
          if(key){
            const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',
              headers:{'x-api-key':key,'anthropic-version':'2023-06-01','content-type':'application/json'},
              body:JSON.stringify({model:env.ANTHROPIC_MODEL||'claude-sonnet-4-5',max_tokens:1200,
                messages:[{role:'user',content:(pageName?'الصفحة: '+pageName+'\n':'')+PROMPTS[mode]+'\n\nالنص:\n'+text}]})});
            const j=await r.json().catch(()=>({}));
            if(!r.ok)return json({ok:false,configured:true,reason:'خدمة الذكاء الاصطناعي رفضت الطلب: '+String((j.error&&j.error.message)||r.status)});
            out=(j.content||[]).map(x=>x.text||'').join('').trim();
          }else if(hasAI){
            const r=await env.AI.run(AI_MODEL,{messages:[
              {role:'system',content:'أنت مساعد تحرير صحفي. لا تختلق معلومات. أخرج اقتراحات فقط ولا تعتبرها حقائق معتمدة.'},
              {role:'user',content:(pageName?'الصفحة: '+pageName+'\n':'')+PROMPTS[mode]+'\n\nالنص:\n'+text}
            ],max_tokens:1200});
            if(typeof r==='string')out=r;else if(r&&typeof r.response==='string')out=r.response;else if(r&&typeof r.text==='string')out=r.text;else if(r&&r.choices&&r.choices[0]&&r.choices[0].message)out=r.choices[0].message.content||'';
            out=String(out||'').trim();
          }else return json({ok:false,configured:false,reason:'Workers AI غير متاح على هذا العامل؛ الاقتراحات المحلية للعناوين والهاشتاجات والكلمات والملخص ما زالت تعمل.'});
          if(!out)return json({ok:false,configured:true,reason:'المساعد رجّع اقتراحًا فارغًا.'});
          await audit(env,me.email,'ai.assist.suggestion','platform',null,mode+' chars '+out.length);
          if(mode==='rewrite'||mode==='shorten')return json({ok:true,configured:true,source:key?'anthropic':'workers-ai',text:out,note:'هذه مسودة مقترحة. النص الأصلي لم يتغير.'});
          const items=out.split('\n').map(x=>x.replace(/^[-*•\d.)\s]+/,'').trim()).filter(Boolean).slice(0,16);
          return json({ok:true,configured:true,source:key?'anthropic':'workers-ai',items,note:'مخرجات مقترحة تحتاج مراجعة بشرية قبل اعتمادها.'});
        }catch(e){return json({ok:false,configured:true,reason:'تعذّر توليد الاقتراح: '+String(e.message||e)})}
      }

function composeMeta(request, url) {
  const h = request.headers;
  let text = '';
  const b64 = h.get('x-post-text-b64');
  if (b64) {
    try { text = new TextDecoder().decode(unb64(b64)); } catch (_) { text = ''; }
  }
  let name = '';
  const rawName = h.get('x-file-name') || '';
  if (rawName) { try { name = decodeURIComponent(rawName); } catch (_) { name = ''; } }
  if (!text) text = String(url.searchParams.get('text') || '');
  if (!name) name = String(url.searchParams.get('name') || '');
  return { key: h.get('x-dest-key') || url.searchParams.get('key') || '', text: String(text || ''), name };
}

// ===== إنشاء منشور من الصفحة: نص أو صور =====
      if (path === '/api/compose/publish' && method === 'POST') {
        if (!['owner', 'editor'].includes(me.role)) return json({ error: 'الدور ده مش مسموح له بالنشر' }, 403);
        await fbTrace(env, me.email, 'enter', 'clen=' + String(request.headers.get('content-length') || '?'));
        let form;
        try { form = await request.formData(); } catch (e) { return json({ error: 'تعذّر قراءة الرفع: ' + String((e && e.message) || e) }, 400); }
        await fbTrace(env, me.email, 'parsed', 'images=' + form.getAll('images').length + ' textlen=' + String(form.get('text') || '').length);
        const destKey = String(form.get('key') || '');
        const text = String(form.get('text') || '').trim().slice(0, 6000);
        const link = String(form.get('link') || '').trim().slice(0, 2000);
        if (link && !/^https?:\/\/\S+$/i.test(link)) return json({ error: 'الرابط لازم يبدأ بـ https://' }, 400);
        const firstComment = String(form.get('first_comment') || '').trim().slice(0, 8000);
        const images = form.getAll('images').filter((f) => f && typeof f === 'object' && f.size > 0);
        // نوع الصور من محتواها مش من اسمها: فيسبوك بيقبل صيغ معينة بس، وملف نصي
        // اسمه صورة كان بيروح لفيسبوك ويترفض هناك بعد ما يكون اتحسب ونشر جزء من المنشور.
        for (const img of images) {
          let s = null;
          try { s = sniffImage(new Uint8Array(await img.arrayBuffer())); } catch (_) { s = null; }
          if (!s) return json({ error: 'الملف المرفوع مش صورة معتمدة (PNG/JPEG/WebP/GIF) — النوع بيتأكد من المحتوى', code: 'bad_media_type' }, 415);
        }
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE key = ?').bind(destKey).first();
        if (!dest) return json({ error: 'الوجهة غير موجودة' }, 404);
        if (dest.kind !== 'facebook_page') return json({ error: 'الإنشاء المباشر متاح لصفحات فيسبوك بس' }, 409);
        { const blocked = composeBlocked(me, dest); if (blocked) return json({ error: blocked }, 403); }
        if (!text && !images.length && !link) return json({ error: 'اكتب نص أو ضيف صورة الأول' }, 400);
        if (images.length > 10) return json({ error: 'فيسبوك بيقبل ١٠ صور كحد أقصى في المنشور الواحد' }, 400);
        const totalBytes = images.reduce((n, f) => n + (f.size || 0), 0);
        if (totalBytes > 40 * 1024 * 1024) return json({ error: 'مجموع الصور أكبر من ٤٠ ميجا. قلّل عدد الصور أو صغّرها.' }, 413);
        // مفتاح من المتصفح: لو الاتصال اتقطع بعد النشر وإعادة المحاولة وصلت، نرجّع نفس المنشور بدل ما ننشر تاني.
        const ck = String(form.get('ck') || '').slice(0, 64);
        if (ck) {
          const prev = await env.DB.prepare(
            'SELECT c.id, p.external_id, p.url FROM content_items c JOIN posts p ON p.item_id = c.id AND p.external_id IS NOT NULL WHERE c.client_key = ? ORDER BY p.id DESC LIMIT 1'
          ).bind(ck).first().catch(() => null);
          if (prev && prev.external_id) {
            await fbTrace(env, me.email, 'dedup', ck);
            return json({ ok: true, postId: prev.id, itemId: prev.id, fbPostId: prev.external_id, external: true, platform: 'facebook', url: prev.url, duplicate: true }, 200);
          }
        }
        const target = await fbTarget(env, dest);
        if (target.error) return json({ error: target.error }, target.status || 409);
        const page = target.page;
        const pid = target.pid;
        await fbTrace(env, me.email, 'target', pid);
        const title = (text.split('\n')[0] || 'صور من الصفحة').slice(0, 120);
        const itemId = await composeItem(env, me, dest, 'post', title, text, ck);
        await fbTrace(env, me.email, 'item', String(itemId));
        try {
          let extId = null;
          if (images.length) {
            const mediaIds = [];
            for (const f of images) {
              const fd = new FormData();
              fd.append('published', 'false');
              fd.append('access_token', page.access_token);
              fd.append('source', f, f.name || 'photo.jpg');
              const pr = await fetch(FB_API + '/' + pid + '/photos', { method: 'POST', body: fd });
              const pj = await pr.json().catch(() => ({}));
              if (!pr.ok || pj.error || !pj.id) {
                const why = String((pj.error && pj.error.message) || ('HTTP ' + pr.status));
                await composeFailed(env, me, dest, itemId, why, 'photos');
                return json({ error: 'فيسبوك رفض رفع الصورة: ' + why, itemId }, 502);
              }
              mediaIds.push(pj.id);
              await fbTrace(env, me.email, 'photo', String(mediaIds.length));
            }
            const fr = await fetch(FB_API + '/' + pid + '/feed', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                message: link ? (text ? text + '\n\n' + link : link) : text,
                attached_media: mediaIds.map((id) => ({ media_fbid: id })),
                access_token: page.access_token,
              }),
            });
            const fj = await fr.json().catch(() => ({}));
            if (!fr.ok || fj.error || !fj.id) {
              const why = String((fj.error && fj.error.message) || ('HTTP ' + fr.status));
              await composeFailed(env, me, dest, itemId, why, 'feed+photos');
              return json({ error: 'فيسبوك رفض المنشور: ' + why, itemId }, 502);
            }
            extId = fj.id;
            await fbTrace(env, me.email, 'feed', String(extId));
          } else {
            const fr = await fetch(FB_API + '/' + pid + '/feed', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(Object.assign({ message: text, access_token: page.access_token }, link ? { link } : {})),
            });
            const fj = await fr.json().catch(() => ({}));
            if (!fr.ok || fj.error || !fj.id) {
              const why = String((fj.error && fj.error.message) || ('HTTP ' + fr.status));
              await composeFailed(env, me, dest, itemId, why, 'feed');
              return json({ error: 'فيسبوك رفض المنشور: ' + why, itemId }, 502);
            }
            extId = fj.id;
          }
          const fbUrl = 'https://www.facebook.com/' + String(extId);
          const postId = await composeDone(env, me, dest, itemId, extId, fbUrl, images.length ? 'photos' : 'text');
          // التعليق الأول: لو فشل المنشور نفسه بيفضل منشور، وبنرجّع السبب بس.
          let firstCommentState = '';
          if (firstComment) {
            try {
              const cr = await fetch(FB_API + '/' + encodeURIComponent(String(extId)) + '/comments', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ message: firstComment, access_token: page.access_token }),
              });
              const cj = await cr.json().catch(() => ({}));
              firstCommentState = (cr.ok && cj.id) ? 'ok' : String((cj.error && cj.error.message) || ('HTTP ' + cr.status)).slice(0, 200);
            } catch (e) {
              firstCommentState = String((e && e.message) || e).slice(0, 200);
            }
            await fbTrace(env, me.email, 'first_comment', firstCommentState === 'ok' ? 'ok' : 'fail');
          }
          return json({ ok: true, postId, itemId, fbPostId: String(extId), external: true, platform: 'facebook', url: fbUrl, firstComment: firstCommentState }, 201);
        } catch (e) {
          const why = String((e && e.message) || e);
          await fbTrace(env, me.email, 'exception', why.slice(0, 150));
          await composeFailed(env, me, dest, itemId, why, 'exception');
          return json({ error: 'تعذّر النشر: ' + why, itemId }, 502);
        }
      }

      // ===== ريلز: نفس رفع الفيديو لكن على واجهة video_reels (٣ مراحل: start ثم رفع ثم finish) =====
      if (path === '/api/compose/reel' && method === 'POST') {
        if (!['owner', 'editor'].includes(me.role)) return json({ error: 'الدور ده مش مسموح له بالنشر' }, 403);
        const meta = composeMeta(request, url);
        const destKey = meta.key;
        const text = meta.text.slice(0, 2200);
        const fname = String(meta.name || 'reel.mp4').replace(/[\r\n"]/g, '');
        const ftype = request.headers.get('content-type') || 'video/mp4';
        const clen = Number(request.headers.get('content-length') || 0);
        if (!clen) return json({ error: 'الطلب جاله بدون حجم معروف، جرّب ترفع الريل تاني.' }, 400);
        if (clen > 95 * 1024 * 1024) return json({ error: 'الريل أكبر من ٩٥ ميجا. Cloudflare بيرفض أي طلب أكبر من ١٠٠ ميجا قبل ما يوصل للخادم.' }, 413);
        if (!/^video\//i.test(ftype)) return json({ error: 'الريل لازم يكون ملف فيديو.' }, 400);
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE key = ?').bind(destKey).first();
        if (!dest) return json({ error: 'الوجهة غير موجودة' }, 404);
        if (dest.kind !== 'facebook_page') return json({ error: 'الريلز متاحة لصفحات فيسبوك بس' }, 409);
        { const blocked = composeBlocked(me, dest); if (blocked) return json({ error: blocked }, 403); }
        const target = await fbTarget(env, dest);
        if (target.error) return json({ error: target.error }, target.status || 409);
        const page = target.page;
        const pid = target.pid;
        const title = (text.split('\n')[0] || 'ريل من الصفحة').slice(0, 120);
        const itemId = await composeItem(env, me, dest, 'reel', title, text);
        try {
          const st = await fetch(FB_API + '/' + pid + '/video_reels', {
            method: 'POST',
            body: new URLSearchParams({ upload_phase: 'start', access_token: page.access_token }),
          });
          const sj = await st.json().catch(() => ({}));
          if (!st.ok || sj.error || !sj.upload_url || !sj.video_id) {
            const why = String((sj.error && sj.error.message) || ('HTTP ' + st.status));
            await composeFailed(env, me, dest, itemId, why, 'reel-start');
            return json({ error: 'فيسبوك رفض بدء الريل: ' + why, itemId }, 502);
          }
          await fbTrace(env, me.email, 'reel-start', String(sj.video_id));
          const up = await fetch(sj.upload_url, {
            method: 'POST',
            headers: { authorization: 'OAuth ' + page.access_token, offset: '0', file_size: String(clen), 'content-type': ftype },
            body: request.body,
            duplex: 'half',
          });
          const uj = await up.json().catch(() => ({}));
          if (!up.ok || uj.success === false) {
            const why = String((uj.debug_info && uj.debug_info.message) || (uj.error && uj.error.message) || ('HTTP ' + up.status));
            await composeFailed(env, me, dest, itemId, why, 'reel-upload');
            return json({ error: 'فيسبوك رفض رفع الريل: ' + why, itemId }, 502);
          }
          await fbTrace(env, me.email, 'reel-upload', fname);
          const fin = await fetch(FB_API + '/' + pid + '/video_reels', {
            method: 'POST',
            body: new URLSearchParams({
              upload_phase: 'finish',
              video_id: String(sj.video_id),
              description: text,
              video_state: 'PUBLISHED',
              access_token: page.access_token,
            }),
          });
          const fj = await fin.json().catch(() => ({}));
          if (!fin.ok || fj.error || fj.success === false) {
            const why = String((fj.error && fj.error.message) || ('HTTP ' + fin.status));
            await composeFailed(env, me, dest, itemId, why, 'reel-finish');
            return json({ error: 'فيسبوك رفض نشر الريل: ' + why, itemId }, 502);
          }
          const fbUrl = 'https://www.facebook.com/reel/' + String(sj.video_id);
          const postId = await composeDone(env, me, dest, itemId, String(sj.video_id), fbUrl, 'reel');
          return json({ ok: true, postId, itemId, external: true, platform: 'facebook', kind: 'reel', url: fbUrl }, 201);
        } catch (e) {
          const why = String((e && e.message) || e);
          await composeFailed(env, me, dest, itemId, why, 'reel-exception');
          return json({ error: 'تعذّر نشر الريل: ' + why, itemId }, 502);
        }
      }

      // ===== حذف منشور اتنشر من المنصة (تراجع) =====
      if (path === '/api/compose/delete' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'حذف المنشورات للمالك بس' }, 403);
        const destKey = String(body.key || '');
        const postId = String(body.postId || '');
        if (!postId) return json({ error: 'مفيش معرّف منشور' }, 400);
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE key = ?').bind(destKey).first();
        if (!dest) return json({ error: 'الوجهة غير موجودة' }, 404);
        const target = await fbTarget(env, dest);
        if (target.error) return json({ error: target.error }, target.status || 409);
        try {
          const r = await fetch(FB_API + '/' + encodeURIComponent(postId) + '?access_token=' + encodeURIComponent(target.page.access_token), { method: 'DELETE' });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || j.error) return json({ error: 'فيسبوك رفض الحذف: ' + String((j.error && j.error.message) || ('HTTP ' + r.status)) }, 502);
          try { await env.DB.prepare('UPDATE posts SET deleted_at = ? WHERE external_id = ?').bind(now(), postId).run(); } catch (e) {}
          try { await env.DB.prepare("UPDATE content_items SET status = 'draft', updated_at = ? WHERE id = (SELECT item_id FROM posts WHERE external_id = ?)").bind(now(), postId).run(); } catch (e) {}
          await audit(env, me.email, 'content.compose_delete', 'posts', null, dest.key + ' ' + postId);
          return json({ ok: true, deleted: postId });
        } catch (e) {
          return json({ error: 'تعذّر الوصول لفيسبوك للحذف: ' + String((e && e.message) || e) }, 502);
        }
      }

      // ===== إنشاء منشور فيديو: الجسم نفسه هو ملف الفيديو، وبيتبعت لفيسبوك كتيار =====
      if (path === '/api/compose/video' && method === 'POST') {
        if (!['owner', 'editor'].includes(me.role)) return json({ error: 'الدور ده مش مسموح له بالنشر' }, 403);
        const meta = composeMeta(request, url);
        const destKey = meta.key;
        const text = meta.text.slice(0, 4000);
        const fname = String(meta.name || 'video.mp4').replace(/[\r\n"]/g, '');
        const ftype = request.headers.get('content-type') || 'video/mp4';
        const clen = Number(request.headers.get('content-length') || 0);
        if (!clen) return json({ error: 'الطلب جاله بدون حجم معروف، جرّب ترفع الفيديو تاني.' }, 400);
        if (clen > 95 * 1024 * 1024) return json({ error: 'الفيديو أكبر من ٩٥ ميجا. Cloudflare بيرفض أي طلب أكبر من ١٠٠ ميجا قبل ما يوصل للخادم، فالحد ده هو السقف.' }, 413);
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE key = ?').bind(destKey).first();
        if (!dest) return json({ error: 'الوجهة غير موجودة' }, 404);
        if (dest.kind !== 'facebook_page') return json({ error: 'الإنشاء المباشر متاح لصفحات فيسبوك بس' }, 409);
        { const blocked = composeBlocked(me, dest); if (blocked) return json({ error: blocked }, 403); }
        const target = await fbTarget(env, dest);
        if (target.error) return json({ error: target.error }, target.status || 409);
        const page = target.page;
        const pid = target.pid;
        const title = (text.split('\n')[0] || 'فيديو من الصفحة').slice(0, 120);
        const itemId = await composeItem(env, me, dest, 'video', title, text);
        const BOUND = '----mersad' + Math.random().toString(16).slice(2);
        const enc = new TextEncoder();
        const head = enc.encode(
          '--' + BOUND + '\r\nContent-Disposition: form-data; name="access_token"\r\n\r\n' + page.access_token +
          '\r\n--' + BOUND + '\r\nContent-Disposition: form-data; name="description"\r\n\r\n' + text +
          '\r\n--' + BOUND + '\r\nContent-Disposition: form-data; name="source"; filename="' + fname + '"\r\nContent-Type: ' + ftype + '\r\n\r\n'
        );
        const tail = enc.encode('\r\n--' + BOUND + '--\r\n');
        const total = head.byteLength + clen + tail.byteLength;
        try {
          const bodyStream = new ReadableStream({
            async start(controller) {
              controller.enqueue(head);
              const reader = request.body.getReader();
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                controller.enqueue(value);
              }
              controller.enqueue(tail);
              controller.close();
            },
          });
          const fr = await fetch(FB_API + '/' + pid + '/videos', {
            method: 'POST',
            headers: { 'content-type': 'multipart/form-data; boundary=' + BOUND, 'content-length': String(total) },
            body: bodyStream,
          });
          const fj = await fr.json().catch(() => ({}));
          if (!fr.ok || fj.error || !fj.id) {
            const why = String((fj.error && fj.error.message) || ('HTTP ' + fr.status));
            await composeFailed(env, me, dest, itemId, why, 'video');
            return json({ error: 'فيسبوك رفض الفيديو: ' + why, itemId }, 502);
          }
          const fbUrl = 'https://www.facebook.com/' + String(fj.id);
          const postId = await composeDone(env, me, dest, itemId, fj.id, fbUrl, 'video');
          return json({ ok: true, postId, itemId, external: true, platform: 'facebook', url: fbUrl }, 201);
        } catch (e) {
          const why = String((e && e.message) || e);
          await composeFailed(env, me, dest, itemId, why, 'video-exception');
          return json({ error: 'تعذّر نشر الفيديو: ' + why, itemId }, 502);
        }
      }

      if ((m = path.match(/^\/api\/items\/(\d+)\/publish$/)) && method === 'POST') {
        if (!['owner', 'editor'].includes(me.role)) return json({ error: `role ${me.role} cannot publish` }, 403);
        const id = Number(m[1]);
        const item = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(id).first();
        if (!item) return json({ error: 'العنصر غير موجود' }, 404);
        if (item.status === 'frozen') return json({ error: 'العنصر مجمّد: لا ينشر' }, 409);
        const badRights = await env.DB.prepare("SELECT count(*) AS n FROM rights WHERE item_id = ? AND status <> 'cleared'").bind(id).first();
        if (badRights && badRights.n > 0) return json({ error: 'الحقوق غير مبرأة: لا يمكن النشر قبل تبرئة حقوق المقطع' }, 409);
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE id = ?').bind(Number(body.destinationId)).first();
        if (!dest) return json({ error: 'الوجهة غير موجودة' }, 404);
        if (!dest.active) return json({ error: 'الوجهة غير مفعّلة' }, 409);
        if (dest.publish_mode === 'draft_only') return json({ error: 'الوجهة للمسودات فقط' }, 409);
        if (dest.approval_required === 1) {
          const ok = await env.DB.prepare("SELECT 1 AS ok FROM approvals WHERE item_id = ? AND version = ? AND decision = 'approved'")
            .bind(id, item.current_version).first();
          if (!ok) return json({ error: 'النشر مرفوض: الإصدار الحالي (' + item.current_version + ') مالوش موافقة. لازم موافقته على نفس الإصدار الأول.' }, 409);
        }
        if (dest.kind === 'facebook_page') {
          const a = await safeFirst(env, 'SELECT url FROM assets WHERE key = ?', ASSET_LINK[dest.key] || '');
          const pid = pageIdOf(a && a.url) || pageIdOf(dest.url);
          if (!pid) return json({ error: 'الوجهة مالهاش معرّف صفحة في D1، فمش ممكن النشر عليها' }, 409);
          const acct = await fbAccounts(env);
          if (!acct.ok) return json({ error: acct.reason || 'تعذّر قراءة صفحات فيسبوك' }, 503);
          const page = acct.pages.find((p) => p.id === pid) || null;
          if (!page) return json({ error: 'الصفحة مش ظاهرة في /me/accounts بالرمز الحالي، فمش ممكن النشر عليها' }, 409);
          if (!page.can_post || !page.access_token) return json({ error: 'الرمز مالوش صلاحية CREATE_CONTENT على الصفحة دي' }, 409);
          const message = String(item.body || item.title || '').trim();
          if (!message) return json({ error: 'النص فاضي: فيسبوك بيرفض منشور بلا نص' }, 409);
          const fr = await fetch(FB_API + '/' + pid + '/feed', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ message, access_token: page.access_token }),
          });
          const fj = await fr.json().catch(() => ({}));
          if (!fr.ok || fj.error || !fj.id) {
            await env.DB.prepare('INSERT INTO posts (item_id, destination_id, version, published_by, status) VALUES (?,?,?,?,?)')
              .bind(id, dest.id, item.current_version, me.id, 'failed').run();
            await audit(env, me.email, 'content.publish_failed', 'content_items', id, dest.key);
            return json({ error: 'فيسبوك رفض النشر: ' + String((fj.error && fj.error.message) || fr.status) }, 502);
          }
          const fbUrl = 'https://www.facebook.com/' + String(fj.id);
          const r = await env.DB.prepare('INSERT INTO posts (item_id, destination_id, version, external_id, url, published_by) VALUES (?,?,?,?,?,?)')
            .bind(id, dest.id, item.current_version, String(fj.id), fbUrl, me.id).run();
          await env.DB.prepare('UPDATE content_items SET status = ?, updated_at = ? WHERE id = ?').bind('published', now(), id).run();
          await audit(env, me.email, 'content.publish', 'content_items', id, dest.key + ' fb ' + fj.id);
          return json({ postId: r.meta.last_row_id, external: true, platform: 'facebook', url: fbUrl }, 201);
        }
        const r = await env.DB.prepare('INSERT INTO posts (item_id, destination_id, version, published_by) VALUES (?,?,?,?)')
          .bind(id, dest.id, item.current_version, me.id).run();
        await env.DB.prepare('UPDATE content_items SET status = ?, updated_at = ? WHERE id = ?').bind('published', now(), id).run();
        await audit(env, me.email, 'content.publish', 'content_items', id, dest.key);
        return json({ postId: r.meta.last_row_id, external: false, note: 'اتسجّل النشر جوه مركز القيادة بس: الوجهة دي مش صفحة فيسبوك، فمفيش نشر خارجي ليها.' }, 201);
      }

      if ((m = path.match(/^\/api\/items\/(\d+)$/)) && method === 'DELETE') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const id = Number(m[1]);
        const item = await env.DB.prepare('SELECT id, title FROM content_items WHERE id = ?').bind(id).first();
        if (!item) return json({ error: 'item not found' }, 404);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM posts WHERE item_id = ?').bind(id),
          env.DB.prepare('DELETE FROM approvals WHERE item_id = ?').bind(id),
          env.DB.prepare('DELETE FROM publish_queue WHERE item_id = ?').bind(id),
          env.DB.prepare('DELETE FROM content_versions WHERE item_id = ?').bind(id),
          env.DB.prepare('DELETE FROM content_items WHERE id = ?').bind(id),
        ]);
        await audit(env, me.email, 'content.delete', 'content_items', id, item.title);
        return json({ ok: true, deleted: id });
      }

      if ((m = path.match(/^\/api\/destinations\/(\d+)$/)) && method === 'DELETE') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const id = Number(m[1]);
        const dest = await env.DB.prepare('SELECT id, key FROM destinations WHERE id = ?').bind(id).first();
        if (!dest) return json({ error: 'destination not found' }, 404);
        const used = await env.DB.prepare('SELECT count(*) AS n FROM posts WHERE destination_id = ?').bind(id).first();
        if (used && used.n) return json({ error: 'destination has posts' }, 409);
        await env.DB.prepare('DELETE FROM destinations WHERE id = ?').bind(id).run();
        await audit(env, me.email, 'destination.delete', 'destinations', id, dest.key);
        return json({ ok: true, deleted: id });
      }

      // ===== الإنذار المبكر: موضوعات موثقة + خط أساس + أدلة + مراجعة بشرية =====
      if (path.startsWith('/api/intel/warnings') || path.startsWith('/api/intel/topics')) {
        await ensureIntelWarnings(env);
        if (path === '/api/intel/topics' && method === 'GET') {
          const { results } = await env.DB.prepare(`SELECT t.*,
            (SELECT count(*) FROM intel_topic_items ti WHERE ti.topic_id=t.id) AS item_count
            FROM intel_topics t ORDER BY t.id DESC`).all();
          return json({ topics: results });
        }
        if (path === '/api/intel/topics' && method === 'POST') {
          if (me.role !== 'owner' && me.role !== 'editor') return json({error:'editor permission required'},403);
          const title=String(body.title||'').trim(), slug=String(body.slug||'').trim().toLowerCase();
          if(!title||!slug||!/^[a-z0-9-]{2,80}$/.test(slug)) return json({error:'title and valid slug are required'},400);
          try {
            const r=await env.DB.prepare('INSERT INTO intel_topics (slug,title,keywords,created_by) VALUES (?,?,?,?)')
              .bind(slug,title.slice(0,180),String(body.keywords||'').slice(0,500),me.email).run();
            await audit(env,me.email,'intel.topic.create','intel_topics',r.meta.last_row_id,title);
            return json({ok:true,id:r.meta.last_row_id},201);
          } catch(e) { return json({error:'تعذر إنشاء الموضوع؛ ربما الاسم المختصر مستخدم بالفعل'},409); }
        }
        if ((m=path.match(/^\/api\/intel\/topics\/(\d+)\/items$/)) && method==='POST') {
          if(me.role!=='owner'&&me.role!=='editor') return json({error:'editor permission required'},403);
          const topicId=Number(m[1]), itemId=Number(body.item_id);
          const topic=await env.DB.prepare('SELECT id FROM intel_topics WHERE id=? AND active=1').bind(topicId).first();
          const item=await env.DB.prepare('SELECT id FROM content_items WHERE id=?').bind(itemId).first();
          if(!topic||!item) return json({error:'topic or content item not found'},404);
          await env.DB.prepare('INSERT OR IGNORE INTO intel_topic_items (topic_id,item_id,linked_by) VALUES (?,?,?)').bind(topicId,itemId,me.email).run();
          await audit(env,me.email,'intel.topic.link','intel_topic_items',topicId,'item '+itemId);
          return json({ok:true,topic_id:topicId,item_id:itemId});
        }
        if (path === '/api/intel/warnings' && method === 'GET') {
          const status=url.searchParams.get('status')||'pending_review';
          const valid=['pending_review','confirmed','dismissed','all'];
          if(!valid.includes(status)) return json({error:'invalid status'},400);
          const where=status==='all'?'':'WHERE w.status=?';
          const args=status==='all'?[]:[status];
          const {results}=await env.DB.prepare(`SELECT w.*,t.title AS topic_title,
            (SELECT count(*) FROM warning_evidence e WHERE e.warning_id=w.id) AS evidence_count
            FROM early_warnings w JOIN intel_topics t ON t.id=w.topic_id ${where}
            ORDER BY w.created_at DESC LIMIT 100`).bind(...args).all();
          const counts=await env.DB.prepare("SELECT status,count(*) AS n FROM early_warnings GROUP BY status").all();
          const reviewed=counts.results.filter(x=>x.status!=='pending_review').reduce((n,x)=>n+Number(x.n),0);
          const confirmed=Number((counts.results.find(x=>x.status==='confirmed')||{}).n||0);
          return json({warnings:results,counts:counts.results,accuracy:reviewed?Math.round(confirmed/reviewed*100):null,reviewed});
        }
        if ((m=path.match(/^\/api\/intel\/warnings\/(\d+)\/evidence$/)) && method==='GET') {
          const {results}=await env.DB.prepare('SELECT kind,ref,detail,created_at FROM warning_evidence WHERE warning_id=? ORDER BY id').bind(Number(m[1])).all();
          return json({evidence:results});
        }
        if (path === '/api/intel/warnings/scan' && method === 'POST') {
          if(me.role!=='owner'&&me.role!=='editor') return json({error:'editor permission required'},403);
          const topicId=Number(body.topic_id), hours=Math.min(168,Math.max(1,Number(body.window_hours)||24));
          const topic=await env.DB.prepare('SELECT * FROM intel_topics WHERE id=? AND active=1').bind(topicId).first();
          if(!topic) return json({error:'topic not found'},404);
          const recent=await env.DB.prepare(`SELECT count(DISTINCT ci.id) AS items,
            count(DISTINCT COALESCE(NULLIF(ci.source_name,''),ci.source_url)) AS sources
            FROM intel_topic_items ti JOIN content_items ci ON ci.id=ti.item_id
            WHERE ti.topic_id=? AND ci.observed_at>=datetime('now',?)`).bind(topicId,'-'+hours+' hours').first();
          const baseline=await env.DB.prepare(`SELECT count(DISTINCT ci.id) AS items
            FROM intel_topic_items ti JOIN content_items ci ON ci.id=ti.item_id
            WHERE ti.topic_id=? AND ci.observed_at>=datetime('now',?) AND ci.observed_at<datetime('now',?)`)
            .bind(topicId,'-'+(hours*8)+' hours','-'+hours+' hours').first();
          const baselineDaily=Math.round((Number(baseline.items||0)/7)*10)/10;
          const ratio=Math.round((Number(recent.items||0)/Math.max(baselineDaily,1))*10)/10;
          if(Number(recent.items||0)<5) return json({raised:false,reason:'insufficient_evidence',signals:{items:recent.items,sources:recent.sources,baseline_daily:baselineDaily}});
          if(baselineDaily<1) return json({raised:false,reason:'baseline_too_thin',signals:{items:recent.items,sources:recent.sources,baseline_daily:baselineDaily}});
          let level=null;
          if(ratio>=4&&Number(recent.sources)>=3) level='CRITICAL';
          else if(ratio>=3) level='HIGH'; else if(ratio>=2) level='MEDIUM'; else if(ratio>=1.5) level='LOW';
          if(!level) return json({raised:false,reason:'below_threshold',signals:{items:recent.items,sources:recent.sources,baseline_daily:baselineDaily,ratio}});
          const confidence=Math.round(Math.min(.9,.4+.1*Math.min(Number(recent.sources),3)+.05*Math.min(Math.floor(Number(recent.items)/2),4))*100)/100;
          const day=new Date().toISOString().slice(0,10), dedupe='topic:'+topicId+':'+day;
          const headline=topic.title+': '+recent.items+' مادة خلال '+hours+' ساعة ('+ratio+'× المعتاد) من '+recent.sources+' مصدر';
          try {
            const ins=await env.DB.prepare("INSERT INTO early_warnings (topic_id,level,score,confidence,headline,dedupe_key) VALUES (?,?,?,?,?,?)")
              .bind(topicId,level,ratio,confidence,headline,dedupe).run();
            const wid=ins.meta.last_row_id;
            await env.DB.batch([
              env.DB.prepare('INSERT INTO warning_evidence (warning_id,kind,ref,detail) VALUES (?,?,?,?)').bind(wid,'volume',String(topicId),recent.items+' مادة خلال '+hours+' ساعة؛ خط الأساس '+baselineDaily+' يومياً'),
              env.DB.prepare('INSERT INTO warning_evidence (warning_id,kind,ref,detail) VALUES (?,?,?,?)').bind(wid,'sources',String(topicId),recent.sources+' مصدر مختلف'),
              env.DB.prepare('INSERT INTO warning_evidence (warning_id,kind,ref,detail) VALUES (?,?,?,?)').bind(wid,'threshold','ratio',ratio+'× المعدل؛ المستوى '+level)
            ]);
            await audit(env,me.email,'intel.warning.created','early_warnings',wid,headline);
            return json({raised:true,warning:{id:wid,level,confidence,headline,score:ratio},signals:{items:recent.items,sources:recent.sources,baseline_daily:baselineDaily}});
          } catch(e) {
            if(String(e.message||e).toLowerCase().includes('unique')) return json({raised:false,reason:'already_raised_today'});
            throw e;
          }
        }
        if ((m=path.match(/^\/api\/intel\/warnings\/(\d+)\/review$/)) && method==='POST') {
          if(me.role!=='owner'&&me.role!=='editor') return json({error:'editor permission required'},403);
          const id=Number(m[1]), decision=String(body.decision||''), note=String(body.note||'').trim().slice(0,1000);
          if(!['confirmed','dismissed'].includes(decision)) return json({error:'decision must be confirmed or dismissed'},400);
          if(!note) return json({error:'ملاحظة المراجعة مطلوبة'},400);
          const row=await env.DB.prepare("SELECT id,status FROM early_warnings WHERE id=?").bind(id).first();
          if(!row) return json({error:'warning not found'},404);
          if(row.status!=='pending_review') return json({error:'warning already reviewed'},409);
          await env.DB.prepare("UPDATE early_warnings SET status=?,reviewed_by=?,reviewed_at=datetime('now'),review_note=? WHERE id=? AND status='pending_review'")
            .bind(decision,me.email,note,id).run();
          await audit(env,me.email,'intel.warning.review','early_warnings',id,decision+': '+note);
          return json({ok:true,id,status:decision,reviewed_by:me.email});
        }
      }


      // ===== الرسم المعرفي: كيانات وعلاقات بمصدر ومراجعة بشرية =====
      if (path.startsWith('/api/intel/graph')) {
        await ensureIntelGraph(env);
        const canEditGraph = me.role === 'owner' || me.role === 'editor';
        if (path === '/api/intel/graph' && method === 'GET') {
          const status = url.searchParams.get('status') || 'all';
          if (!['all','pending_review','accepted','rejected'].includes(status)) return json({error:'invalid status'},400);
          const filter = status === 'all' ? '' : 'WHERE COALESCE(r.status,\'pending_review\')=?';
          const args = status === 'all' ? [] : [status];
          const entities = await env.DB.prepare(`SELECT e.*,COALESCE(r.status,'pending_review') AS review_status,
            r.reviewed_by,r.reviewed_at,r.review_note,
            (SELECT count(*) FROM intel_graph_evidence ev WHERE ev.entity_id=e.id) AS evidence_count,
            (SELECT count(*) FROM intel_graph_mentions em WHERE em.entity_id=e.id) AS mention_count
            FROM intel_graph_entities e LEFT JOIN intel_graph_entity_review r ON r.entity_id=e.id
            ${filter} ORDER BY e.created_at DESC LIMIT 250`).bind(...args).all();
          const relFilter = status === 'all' ? '' : 'WHERE status=?';
          const relationships = await env.DB.prepare(`SELECT rel.*,
            a.name AS from_name,b.name AS to_name FROM intel_graph_relationships rel
            JOIN intel_graph_entities a ON a.id=rel.from_id JOIN intel_graph_entities b ON b.id=rel.to_id
            ${relFilter} ORDER BY rel.created_at DESC LIMIT 250`).bind(...args).all();
          const counts = await env.DB.prepare(`SELECT status,count(*) AS n FROM intel_graph_entity_review GROUP BY status`).all();
          const relCounts = await env.DB.prepare(`SELECT status,count(*) AS n FROM intel_graph_relationships GROUP BY status`).all();
          return json({entities:entities.results,relationships:relationships.results,entity_counts:counts.results,relationship_counts:relCounts.results,permissions:{merge_split:me.role==='owner',edit:me.role==='owner'||me.role==='editor'}});
        }
        if (path === '/api/intel/graph/entities' && method === 'POST') {
          if (!canEditGraph) return json({error:'editor permission required'},403);
          const kind=String(body.kind||''),name=String(body.name||'').trim();
          const aliases=String(body.aliases||'').trim().slice(0,1000),notes=String(body.notes||'').trim().slice(0,2000);
          const itemId=Number(body.item_id)||null, sourceUrl=String(body.source_url||'').trim();
          const excerpt=String(body.excerpt||'').trim().slice(0,2000);
          if (!['person','organization','location','event','story','source'].includes(kind)||!name||name.length>180) return json({error:'نوع الكيان والاسم مطلوبان'},400);
          if (!itemId&&!/^https?:\/\//i.test(sourceUrl)) return json({error:'أضف مادة مرجعية أو رابط مصدر http/https'},400);
          if (itemId && !await env.DB.prepare('SELECT id FROM content_items WHERE id=?').bind(itemId).first()) return json({error:'المادة المرجعية غير موجودة'},404);
          try {
            const ins=await env.DB.prepare('INSERT INTO intel_graph_entities (kind,name,aliases,notes,created_by) VALUES (?,?,?,?,?)')
              .bind(kind,name,aliases,notes,me.email).run();
            const entityId=ins.meta.last_row_id;
            await env.DB.batch([
              env.DB.prepare("INSERT INTO intel_graph_entity_review (entity_id,status) VALUES (?,'pending_review')").bind(entityId),
              env.DB.prepare('INSERT INTO intel_graph_evidence (entity_id,item_id,source_url,excerpt,created_by) VALUES (?,?,?,?,?)').bind(entityId,itemId,sourceUrl||null,excerpt||null,me.email)
            ]);
            await audit(env,me.email,'intel.graph.entity.create','intel_graph_entities',entityId,name);
            return json({ok:true,id:entityId,status:'pending_review'},201);
          } catch(e) { return json({error:'الكيان موجود بالفعل أو تعذر حفظه'},409); }
        }

        if(path==='/api/intel/graph/mentions/extract'&&method==='POST'){
          if(!canEditGraph)return json({error:'editor permission required'},403);
          const itemId=Number(body.item_id),item=await env.DB.prepare('SELECT id,title,body FROM content_items WHERE id=?').bind(itemId).first();
          if(!item)return json({error:'content item not found'},404);
          const textValue=String(item.title||'')+'\n'+String(item.body||'');
          const {results:entities}=await env.DB.prepare(`SELECT e.id,e.name,e.aliases FROM intel_graph_entities e
            JOIN intel_graph_entity_review r ON r.entity_id=e.id
            WHERE e.merged_into IS NULL AND r.status='accepted'`).all();
          const found=[];
          for(const entity of entities){
            const forms=[entity.name,...String(entity.aliases||'').split('|').map(x=>x.trim()).filter(Boolean)];
            const hit=forms.find(x=>x&&textValue.includes(x));
            if(!hit)continue;
            const ins=await env.DB.prepare('INSERT OR IGNORE INTO intel_graph_mentions (entity_id,item_id,surface) VALUES (?,?,?)').bind(entity.id,itemId,hit).run();
            if(Number(ins.meta.changes)===1)found.push({entity_id:entity.id,name:entity.name,surface:hit});
          }
          await audit(env,me.email,'intel.graph.mentions.extract','content_items',itemId,'matched '+found.length);
          return json({ok:true,item_id:itemId,mentions:found,note:'مطابقة حرفية للأسماء والأسماء البديلة فقط؛ لا تعني إثبات علاقة أو حقيقة.'});
        }
        if((m=path.match(/^\/api\/intel\/graph\/entities\/(\d+)\/merge$/))&&method==='POST'){
          if(me.role!=='owner')return json({error:'owner permission required'},403);
          const sourceId=Number(m[1]),targetId=Number(body.target_id),note=String(body.note||'').trim().slice(0,1000);
          if(!targetId||sourceId===targetId||!note)return json({error:'كيان مستهدف مختلف وملاحظة الدمج مطلوبان'},400);
          const rows=await env.DB.prepare(`SELECT e.*,COALESCE(r.status,'pending_review') AS review_status
            FROM intel_graph_entities e LEFT JOIN intel_graph_entity_review r ON r.entity_id=e.id WHERE e.id IN (?,?)`).bind(sourceId,targetId).all();
          const source=rows.results.find(x=>x.id===sourceId),target=rows.results.find(x=>x.id===targetId);
          if(!source||!target)return json({error:'entity not found'},404);
          if(source.kind!==target.kind||source.merged_into||target.merged_into||source.review_status!=='accepted'||target.review_status!=='accepted')
            return json({error:'لا يمكن الدمج إلا بين كيانين مقبولين من النوع نفسه وغير مدمجين'},409);
          const aliases=new Set([...String(target.aliases||'').split('|'),...String(source.aliases||'').split('|'),source.name].map(x=>x.trim()).filter(Boolean));
          aliases.delete(target.name);
          await env.DB.batch([
            env.DB.prepare('UPDATE intel_graph_entities SET aliases=? WHERE id=?').bind([...aliases].join('|'),targetId),
            env.DB.prepare(`UPDATE intel_graph_relationships SET status='rejected',reviewed_by=?,reviewed_at=datetime('now'),review_note=?
              WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)`).bind(me.email,'علاقة داخلية نتجت عن دمج الكيانين: '+note,sourceId,targetId,targetId,sourceId),
            env.DB.prepare('UPDATE intel_graph_relationships SET from_id=? WHERE from_id=? AND to_id<>?').bind(targetId,sourceId,targetId),
            env.DB.prepare('UPDATE intel_graph_relationships SET to_id=? WHERE to_id=? AND from_id<>?').bind(targetId,sourceId,targetId),
            env.DB.prepare('INSERT OR IGNORE INTO intel_graph_mentions (entity_id,item_id,surface) SELECT ?,item_id,surface FROM intel_graph_mentions WHERE entity_id=?').bind(targetId,sourceId),
            env.DB.prepare('DELETE FROM intel_graph_mentions WHERE entity_id=?').bind(sourceId),
            env.DB.prepare('UPDATE intel_graph_evidence SET entity_id=? WHERE entity_id=?').bind(targetId,sourceId),
            env.DB.prepare('UPDATE intel_graph_entities SET merged_into=? WHERE id=?').bind(targetId,sourceId)
          ]);
          await audit(env,me.email,'intel.graph.entity.merge','intel_graph_entities',sourceId,'into '+targetId+': '+note);
          return json({ok:true,merged:sourceId,into:targetId,aliases:[...aliases]});
        }
        if((m=path.match(/^\/api\/intel\/graph\/entities\/(\d+)\/split$/))&&method==='POST'){
          if(me.role!=='owner')return json({error:'owner permission required'},403);
          const sourceId=Number(m[1]),name=String(body.name||'').trim().slice(0,180),note=String(body.note||'').trim().slice(0,1000);
          const mentionIds=Array.isArray(body.mention_ids)?body.mention_ids.map(Number).filter(x=>Number.isInteger(x)&&x>0).slice(0,100):[];
          const itemId=Number(body.item_id)||null,urlRef=String(body.source_url||'').trim();
          const source=await env.DB.prepare(`SELECT e.*,COALESCE(r.status,'pending_review') AS review_status FROM intel_graph_entities e
            LEFT JOIN intel_graph_entity_review r ON r.entity_id=e.id WHERE e.id=? AND e.merged_into IS NULL`).bind(sourceId).first();
          if(!source)return json({error:'entity not found'},404);
          if(source.review_status!=='accepted'||!name||!note||!mentionIds.length||(!itemId&&!/^https?:\/\//i.test(urlRef)))
            return json({error:'كيان مقبول واسم جديد وسبب ومجموعة إشارات ودليل مطلوبون'},400);
          const marks=mentionIds.map(()=>'?').join(',');
          const count=await env.DB.prepare('SELECT count(*) AS n FROM intel_graph_mentions WHERE entity_id=? AND id IN ('+marks+')').bind(sourceId,...mentionIds).first();
          if(Number(count.n)!==mentionIds.length)return json({error:'بعض الإشارات لا تخص الكيان الأصلي'},400);
          if(itemId&&!await env.DB.prepare('SELECT id FROM content_items WHERE id=?').bind(itemId).first())return json({error:'evidence item not found'},404);
          try{
            const ins=await env.DB.prepare('INSERT INTO intel_graph_entities (kind,name,aliases,notes,created_by) VALUES (?,?,?,?,?)')
              .bind(source.kind,name,String(body.aliases||'').slice(0,1000),note,me.email).run();
            const newId=ins.meta.last_row_id;
            await env.DB.batch([
              env.DB.prepare("INSERT INTO intel_graph_entity_review (entity_id,status) VALUES (?,'pending_review')").bind(newId),
              env.DB.prepare('INSERT INTO intel_graph_evidence (entity_id,item_id,source_url,excerpt,created_by) VALUES (?,?,?,?,?)').bind(newId,itemId,urlRef||null,note,me.email),
              env.DB.prepare('UPDATE intel_graph_mentions SET entity_id=? WHERE entity_id=? AND id IN ('+marks+')').bind(newId,sourceId,...mentionIds)
            ]);
            await audit(env,me.email,'intel.graph.entity.split','intel_graph_entities',sourceId,'new '+newId+': '+note);
            return json({ok:true,id:newId,status:'pending_review',moved_mentions:mentionIds.length},201);
          }catch(e){return json({error:'تعذر إنشاء الكيان المنفصل؛ ربما الاسم مستخدم بالفعل'},409)}
        }
        if ((m=path.match(/^\/api\/intel\/graph\/entities\/(\d+)\/review$/)) && method==='POST') {
          if (!canEditGraph) return json({error:'editor permission required'},403);
          const id=Number(m[1]),decision=String(body.decision||''),note=String(body.note||'').trim().slice(0,1000);
          if (!['accepted','rejected'].includes(decision)||!note) return json({error:'قرار المراجعة وسببها مطلوبان'},400);
          const entity=await env.DB.prepare('SELECT id FROM intel_graph_entities WHERE id=? AND merged_into IS NULL').bind(id).first();
          if (!entity) return json({error:'entity not found'},404);
          const prior=await env.DB.prepare('SELECT status FROM intel_graph_entity_review WHERE entity_id=?').bind(id).first();
          if (prior && prior.status!=='pending_review') return json({error:'entity already reviewed'},409);
          await env.DB.prepare(`INSERT INTO intel_graph_entity_review (entity_id,status,reviewed_by,reviewed_at,review_note)
            VALUES (?,?,?,datetime('now'),?) ON CONFLICT(entity_id) DO UPDATE SET
            status=excluded.status,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,review_note=excluded.review_note`)
            .bind(id,decision,me.email,note).run();
          await audit(env,me.email,'intel.graph.entity.review','intel_graph_entities',id,decision+': '+note);
          return json({ok:true,id,status:decision});
        }
        if ((m=path.match(/^\/api\/intel\/graph\/entities\/(\d+)\/evidence$/)) && method==='GET') {
          const id=Number(m[1]);
          const exists=await env.DB.prepare('SELECT id FROM intel_graph_entities WHERE id=?').bind(id).first();
          if(!exists)return json({error:'entity not found'},404);
          const evidence=await env.DB.prepare('SELECT id,item_id,source_url,excerpt,created_by,created_at FROM intel_graph_evidence WHERE entity_id=? ORDER BY id').bind(id).all();
          const mentions=await env.DB.prepare('SELECT em.id,em.item_id,em.surface,ci.title FROM intel_graph_mentions em JOIN content_items ci ON ci.id=em.item_id WHERE em.entity_id=? ORDER BY em.id').bind(id).all();
          return json({evidence:evidence.results,mentions:mentions.results});
        }
        if (path === '/api/intel/graph/relationships' && method==='POST') {
          if (!canEditGraph) return json({error:'editor permission required'},403);
          const fromId=Number(body.from_id),toId=Number(body.to_id),kind=String(body.kind||'').trim().slice(0,100);
          const itemId=Number(body.evidence_item_id)||null,urlRef=String(body.evidence_url||'').trim();
          const note=String(body.evidence_note||'').trim().slice(0,1000);
          if(!fromId||!toId||fromId===toId||!kind)return json({error:'طرفا العلاقة ونوعها مطلوبون ويجب أن يكون الطرفان مختلفين'},400);
          if(!itemId&&!/^https?:\/\//i.test(urlRef))return json({error:'العلاقة تحتاج مادة أو رابط دليل'},400);
          const pair=await env.DB.prepare(`SELECT count(*) AS n FROM intel_graph_entities e
            JOIN intel_graph_entity_review r ON r.entity_id=e.id
            WHERE e.id IN (?,?) AND e.merged_into IS NULL AND r.status='accepted'`).bind(fromId,toId).first();
          if(Number(pair.n)!==2)return json({error:'يجب أن يكون الطرفان كيانين مقبولين في المراجعة'},409);
          if(itemId&&!await env.DB.prepare('SELECT id FROM content_items WHERE id=?').bind(itemId).first())return json({error:'المادة المرجعية غير موجودة'},404);
          const ins=await env.DB.prepare(`INSERT INTO intel_graph_relationships
            (from_id,to_id,kind,evidence_url,evidence_item_id,evidence_note,created_by)
            VALUES (?,?,?,?,?,?,?)`).bind(fromId,toId,kind,urlRef||null,itemId,note||null,me.email).run();
          await audit(env,me.email,'intel.graph.relationship.create','intel_graph_relationships',ins.meta.last_row_id,kind);
          return json({ok:true,id:ins.meta.last_row_id,status:'pending_review'},201);
        }
        if ((m=path.match(/^\/api\/intel\/graph\/relationships\/(\d+)\/review$/)) && method==='POST') {
          if(!canEditGraph)return json({error:'editor permission required'},403);
          const id=Number(m[1]),decision=String(body.decision||''),note=String(body.note||'').trim().slice(0,1000);
          if(!['accepted','rejected'].includes(decision)||!note)return json({error:'قرار المراجعة وسببها مطلوبان'},400);
          const row=await env.DB.prepare('SELECT id,status FROM intel_graph_relationships WHERE id=?').bind(id).first();
          if(!row)return json({error:'relationship not found'},404);
          if(row.status!=='pending_review')return json({error:'relationship already reviewed'},409);
          await env.DB.prepare(`UPDATE intel_graph_relationships SET status=?,reviewed_by=?,reviewed_at=datetime('now'),review_note=? WHERE id=? AND status='pending_review'`)
            .bind(decision,me.email,note,id).run();
          await audit(env,me.email,'intel.graph.relationship.review','intel_graph_relationships',id,decision+': '+note);
          return json({ok:true,id,status:decision});
        }
      }


      // ===== مكتب التحقيقات: العضوية على مستوى القضية، وليس امتياز المنصة =====
      if (path.startsWith('/api/intel/cases')) {
        await ensureIntelCases(env);
        const logCaseAccess = async (caseId, action, allowed) => env.DB.prepare(
          'INSERT INTO investigation_access_log (case_id,user_id,action,allowed) VALUES (?,?,?,?)'
        ).bind(caseId,me.id,action,allowed?1:0).run();
        const caseAccess = async (caseId, action) => {
          const row=await env.DB.prepare(`SELECT c.id,c.code,c.title,c.summary,c.status,c.sensitivity,c.owner,m.role
            FROM investigation_cases c JOIN investigation_members m ON m.case_id=c.id
            WHERE c.id=? AND m.user_id=?`).bind(caseId,me.id).first();
          await logCaseAccess(caseId,action,!!row);
          return row;
        };
        if(path==='/api/intel/cases'&&method==='GET'){
          const rows=await env.DB.prepare(`SELECT c.id,c.code,c.title,c.status,c.sensitivity,m.role,
            (SELECT count(*) FROM investigation_evidence e WHERE e.case_id=c.id AND (e.protected_source=0 OR m.role='owner')) AS evidence_count,
            (SELECT count(*) FROM investigation_questions q WHERE q.case_id=c.id AND q.status='open') AS open_questions
            FROM investigation_cases c JOIN investigation_members m ON m.case_id=c.id
            WHERE m.user_id=? ORDER BY c.status,c.id DESC`).bind(me.id).all();
          return json({cases:rows.results});
        }
        if(path==='/api/intel/cases'&&method==='POST'){
          if(!['owner','editor'].includes(me.role))return json({error:'editor permission required'},403);
          const code=String(body.code||'').trim().slice(0,60),title=String(body.title||'').trim().slice(0,180);
          const summary=String(body.summary||'').trim().slice(0,3000),sensitivity=String(body.sensitivity||'restricted');
          if(!code||!title||!['internal','restricted','confidential'].includes(sensitivity))return json({error:'code, title and valid sensitivity are required'},400);
          try{
            const ins=await env.DB.prepare('INSERT INTO investigation_cases (code,title,summary,sensitivity,owner) VALUES (?,?,?,?,?)')
              .bind(code,title,summary||null,sensitivity,me.id).run();
            const id=ins.meta.last_row_id;
            await env.DB.prepare("INSERT INTO investigation_members (case_id,user_id,role) VALUES (?,?,'owner')").bind(id,me.id).run();
            await audit(env,me.email,'intel.case.create','investigation_cases',id,code+' '+sensitivity);
            return json({ok:true,id},201);
          }catch(e){return json({error:'تعذر إنشاء القضية؛ ربما الكود مستخدم بالفعل'},409)}
        }
        let cm=path.match(/^\/api\/intel\/cases\/(\d+)$/);
        if(cm&&method==='GET'){
          const id=Number(cm[1]),access=await caseAccess(id,'read:detail');
          if(!access)return json({error:'case access denied'},403);
          const evidence=await env.DB.prepare(`SELECT id,kind,ref,description,protected_source,sha256,created_at
            FROM investigation_evidence WHERE case_id=? ${access.role==='owner'?'':'AND protected_source=0'} ORDER BY id`).bind(id).all();
          const questions=await env.DB.prepare('SELECT id,body,status,answer,answered_at,created_at FROM investigation_questions WHERE case_id=? ORDER BY id').bind(id).all();
          const timeline=await env.DB.prepare('SELECT id,at_time,body,evidence_id,created_at FROM investigation_timeline WHERE case_id=? ORDER BY at_time,id').bind(id).all();
          const members=await env.DB.prepare(`SELECT u.id,u.name,u.email,m.role FROM investigation_members m JOIN users u ON u.id=m.user_id WHERE m.case_id=? ORDER BY m.role,u.name`).bind(id).all();
          await audit(env,me.email,'intel.case.read','investigation_cases',id,'detail');
          return json({case:access,evidence:evidence.results,questions:questions.results,timeline:timeline.results,members:members.results});
        }
        cm=path.match(/^\/api\/intel\/cases\/(\d+)\/(evidence|questions|timeline|members|access-log)$/);
        if(cm){
          const id=Number(cm[1]),resource=cm[2],access=await caseAccess(id,resource+':'+method.toLowerCase());
          if(!access)return json({error:'case access denied'},403);
          if(resource==='access-log'&&method==='GET'){
            if(access.role!=='owner')return json({error:'case owner membership required'},403);
            const rows=await env.DB.prepare('SELECT user_id,action,allowed,at FROM investigation_access_log WHERE case_id=? ORDER BY id DESC LIMIT 100').bind(id).all();
            return json({entries:rows.results});
          }
          if(resource==='members'&&method==='POST'){
            if(access.role!=='owner')return json({error:'case owner membership required'},403);
            const userId=Number(body.user_id),role=String(body.role||'collaborator');
            if(!userId||!['collaborator','viewer'].includes(role))return json({error:'valid user and member role required'},400);
            if(!await env.DB.prepare('SELECT id FROM users WHERE id=? AND active=1').bind(userId).first())return json({error:'user not found'},404);
            await env.DB.prepare('INSERT INTO investigation_members (case_id,user_id,role) VALUES (?,?,?) ON CONFLICT(case_id,user_id) DO UPDATE SET role=excluded.role').bind(id,userId,role).run();
            await audit(env,me.email,'intel.case.member','investigation_members',id,'user '+userId+' '+role);
            return json({ok:true,case_id:id,user_id:userId,role});
          }
          if(resource==='evidence'&&method==='POST'){
            if(access.role==='viewer')return json({error:'viewer cannot add evidence'},403);
            const kind=String(body.kind||''),description=String(body.description||'').trim();
            const protectedSource=!!body.protected_source;
            if(!['document','link','photo','video','note','interview'].includes(kind)||!description)return json({error:'valid evidence kind and description required'},400);
            if(protectedSource&&access.role!=='owner')return json({error:'only the case owner member may register protected-source evidence'},403);
            const ins=await env.DB.prepare('INSERT INTO investigation_evidence (case_id,kind,ref,description,protected_source,sha256,added_by) VALUES (?,?,?,?,?,?,?)')
              .bind(id,kind,body.ref||null,description,protectedSource?1:0,body.sha256||null,me.id).run();
            await audit(env,me.email,'intel.case.evidence','investigation_evidence',ins.meta.last_row_id,'protected='+protectedSource);
            return json({ok:true,id:ins.meta.last_row_id},201);
          }
          if(resource==='questions'&&method==='POST'){
            if(access.role==='viewer')return json({error:'viewer cannot add questions'},403);
            const text=String(body.body||'').trim();if(!text)return json({error:'question body required'},400);
            const ins=await env.DB.prepare('INSERT INTO investigation_questions (case_id,body) VALUES (?,?)').bind(id,text.slice(0,2000)).run();
            await audit(env,me.email,'intel.case.question','investigation_questions',ins.meta.last_row_id,'created');
            return json({ok:true,id:ins.meta.last_row_id},201);
          }
          if(resource==='timeline'&&method==='POST'){
            if(access.role==='viewer')return json({error:'viewer cannot add timeline events'},403);
            const atTime=String(body.at_time||'').trim(),text=String(body.body||'').trim(),evidenceId=Number(body.evidence_id)||null;
            if(!atTime||!text)return json({error:'time and timeline text required'},400);
            if(evidenceId&&!await env.DB.prepare('SELECT id FROM investigation_evidence WHERE id=? AND case_id=?').bind(evidenceId,id).first())return json({error:'evidence not found in this case'},404);
            const ins=await env.DB.prepare('INSERT INTO investigation_timeline (case_id,at_time,body,evidence_id,created_by) VALUES (?,?,?,?,?)').bind(id,atTime,text.slice(0,2000),evidenceId,me.id).run();
            await audit(env,me.email,'intel.case.timeline','investigation_timeline',ins.meta.last_row_id,'created');
            return json({ok:true,id:ins.meta.last_row_id},201);
          }
        }
        cm=path.match(/^\/api\/intel\/cases\/(\d+)\/questions\/(\d+)\/answer$/);
        if(cm&&method==='POST'){
          const id=Number(cm[1]),questionId=Number(cm[2]),access=await caseAccess(id,'question:answer');
          if(!access)return json({error:'case access denied'},403);
          if(access.role==='viewer')return json({error:'viewer cannot answer questions'},403);
          const answer=String(body.answer||'').trim();if(!answer)return json({error:'answer required'},400);
          const qrow=await env.DB.prepare("SELECT id,status FROM investigation_questions WHERE id=? AND case_id=?").bind(questionId,id).first();
          if(!qrow)return json({error:'question not found'},404);
          if(qrow.status!=='open')return json({error:'question already closed'},409);
          await env.DB.prepare("UPDATE investigation_questions SET status='answered',answer=?,answered_by=?,answered_at=datetime('now') WHERE id=? AND case_id=?").bind(answer.slice(0,3000),me.id,questionId,id).run();
          await audit(env,me.email,'intel.case.answer','investigation_questions',questionId,'answered');
          return json({ok:true,id:questionId,status:'answered'});
        }
      }


      // ===== فحص الوسائط: بصمة وحجم ونوع فقط، بلا حكم آلي على الأصالة =====
      if(path.startsWith('/api/intel/forensics')){
        await ensureIntelForensics(env);
        if(path==='/api/intel/forensics/jobs'&&method==='GET'){
          const rows=await env.DB.prepare(`SELECT j.id,j.item_id,j.source_path,j.kind,j.sha256,j.byte_size,j.status,j.created_at,j.completed_at,
            u.name AS created_by_name,(SELECT count(*) FROM media_analysis_results r WHERE r.job_id=j.id) AS method_count,
            rv.note AS review_note,rv.reviewed_at FROM media_forensic_jobs j
            LEFT JOIN users u ON u.id=j.created_by LEFT JOIN media_forensic_reviews rv ON rv.job_id=j.id
            ORDER BY j.id DESC LIMIT 100`).all();
          return json({jobs:rows.results,capabilities:{sha256:true,byte_size:true,media_type:true,exif:false,perceptual_similarity:false,reverse_image_search:false},
            limitation:'الملف يُقرأ في الذاكرة لحساب البصمة ثم يُتلف من الطلب؛ لا تُخزّن نسخة منه ولا نستنتج الأصالة من البصمة.'});
        }
        if(path==='/api/intel/forensics/jobs'&&method==='POST'){
          if(!['owner','editor'].includes(me.role))return json({error:'editor permission required'},403);
          const form=await request.formData(),file=form.get('file');
          if(!file||typeof file.arrayBuffer!=='function')return json({error:'اختر ملف صورة أو فيديو أولاً'},400);
          if(file.size<1||file.size>10*1024*1024)return json({error:'حجم الملف يجب ألا يتجاوز 10 ميجابايت'},413);
          const name=String(file.name||'media').slice(0,240),type=String(file.type||'').toLowerCase();
          const ext=name.split('.').pop().toLowerCase();
          const kind=type.startsWith('image/')||['jpg','jpeg','png','webp','tif','tiff','heic'].includes(ext)?'image':
            type.startsWith('video/')||['mp4','mov','mkv','avi','webm','m4v'].includes(ext)?'video':'other';
          const bytes=await file.arrayBuffer(),digest=await crypto.subtle.digest('SHA-256',bytes);
          // النوع من البايتات: اسم الملف وcontent-type اللي جايين من المتصفح مش دليل.
          const sniffed=sniffMedia(new Uint8Array(bytes));
          if(sniffed.kind==='other')return json({error:'الملف مش صورة أو فيديو معروف من محتواه',code:'bad_media_type'},415);
          if(sniffed.kind!==kind)return json({error:'النوع المعلن ('+kind+') مش مطابق لمحتوى الملف ('+sniffed.kind+')',code:'bad_media_type'},415);
          const sha=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
          const itemId=Number(form.get('item_id'))||null;
          if(itemId&&!await env.DB.prepare('SELECT id FROM content_items WHERE id=?').bind(itemId).first())return json({error:'المادة المرتبطة غير موجودة'},404);
          const ins=await env.DB.prepare(`INSERT INTO media_forensic_jobs (item_id,source_path,kind,sha256,byte_size,status,created_by,completed_at)
            VALUES (?,?,?,?,?,'done',?,datetime('now'))`).bind(itemId,name,kind,sha,file.size,me.id).run();
          const id=ins.meta.last_row_id;
          await env.DB.prepare(`INSERT INTO media_analysis_results (job_id,method,result,confidence,limitations)
            VALUES (?,?,?,?,?)`).bind(id,'sha256',JSON.stringify({sha256:sha,byteSize:file.size,kind}),
            null,'البصمة تثبت تطابق البايتات عند المقارنة فقط؛ لا تثبت صحة المحتوى أو زمنه أو مصدره. لم تُخزّن نسخة الملف.').run();
          await audit(env,me.email,'intel.forensics.hash','media_forensic_jobs',id,kind+' '+file.size+' bytes');
          return json({ok:true,id,sha256:sha,byte_size:file.size,kind,stored_file:false},201);
        }
        let fm=path.match(/^\/api\/intel\/forensics\/jobs\/(\d+)$/);
        if(fm&&method==='GET'){
          const id=Number(fm[1]),job=await env.DB.prepare('SELECT * FROM media_forensic_jobs WHERE id=?').bind(id).first();
          if(!job)return json({error:'job not found'},404);
          const results=await env.DB.prepare('SELECT method,result,confidence,limitations,created_at FROM media_analysis_results WHERE job_id=? ORDER BY id').bind(id).all();
          const review=await env.DB.prepare('SELECT note,reviewed_by,reviewed_at FROM media_forensic_reviews WHERE job_id=?').bind(id).first();
          return json({job,results:results.results,review});
        }
        fm=path.match(/^\/api\/intel\/forensics\/jobs\/(\d+)\/review$/);
        if(fm&&method==='POST'){
          if(!['owner','editor'].includes(me.role))return json({error:'editor permission required'},403);
          const id=Number(fm[1]),note=String(body.note||'').trim().slice(0,2000);
          if(!note)return json({error:'ملاحظة المراجعة مطلوبة'},400);
          if(!await env.DB.prepare('SELECT id FROM media_forensic_jobs WHERE id=?').bind(id).first())return json({error:'job not found'},404);
          await env.DB.prepare(`INSERT INTO media_forensic_reviews (job_id,note,reviewed_by) VALUES (?,?,?)
            ON CONFLICT(job_id) DO UPDATE SET note=excluded.note,reviewed_by=excluded.reviewed_by,reviewed_at=datetime('now')`).bind(id,note,me.id).run();
          await audit(env,me.email,'intel.forensics.review','media_forensic_jobs',id,'human note saved; no authenticity verdict');
          return json({ok:true,id});
        }
      }


      // ===== فجوات التغطية والمتابعات: مقارنة مرصودة لا تُنتج مهامًا من تلقاء نفسها =====
      if(path.startsWith('/api/intel/gaps')||path.startsWith('/api/intel/followups')){
        await ensureIntelWarnings(env);
        await ensureIntelCoverage(env);
        const canManageIntel=me.role==='owner'||me.role==='editor';
        if(path==='/api/intel/gaps'&&method==='GET'){
          const status=url.searchParams.get('status')||'open';
          if(!['open','converted','dismissed','all'].includes(status))return json({error:'invalid status'},400);
          const where=status==='all'?'':'WHERE g.status=?',args=status==='all'?[]:[status];
          const rows=await env.DB.prepare(`SELECT g.*,t.title AS topic_title,
            (SELECT count(*) FROM intel_followup_tasks f WHERE f.gap_id=g.id) AS followup_count
            FROM intel_coverage_gaps g JOIN intel_topics t ON t.id=g.topic_id ${where}
            ORDER BY g.score DESC,g.id DESC LIMIT 100`).bind(...args).all();
          return json({gaps:rows.results});
        }
        if(path==='/api/intel/gaps/scan'&&method==='POST'){
          if(!canManageIntel)return json({error:'editor permission required'},403);
          const hours=Math.min(168,Math.max(1,Number(body.window_hours)||24));
          const topics=await env.DB.prepare('SELECT id,title FROM intel_topics WHERE active=1 ORDER BY id').all();
          const created=[],skipped=[];
          for(const topic of topics.results){
            const external=await env.DB.prepare(`SELECT count(DISTINCT ci.id) AS items,
              count(DISTINCT COALESCE(NULLIF(ci.source_name,''),ci.source_url)) AS sources
              FROM intel_topic_items ti JOIN content_items ci ON ci.id=ti.item_id
              WHERE ti.topic_id=? AND ci.source_url IS NOT NULL AND ci.source_url<>''
                AND ci.observed_at>=datetime('now',?)`).bind(topic.id,'-'+hours+' hours').first();
            const ours=await env.DB.prepare(`SELECT count(DISTINCT ci.id) AS items FROM intel_topic_items ti
              JOIN content_items ci ON ci.id=ti.item_id WHERE ti.topic_id=?
              AND ci.status IN ('approved','published') AND ci.observed_at>=datetime('now',?)`).bind(topic.id,'-'+hours+' hours').first();
            if(Number(external.items||0)<3){skipped.push({topic_id:topic.id,reason:'below_minimum_external'});continue}
            if(Number(ours.items||0)>0){skipped.push({topic_id:topic.id,reason:'we_covered_it'});continue}
            const score=Math.round(Number(external.items)*(1+Math.min(Number(external.sources||0)/5,1))*10)/10;
            const dedupe='topic:'+topic.id+':'+new Date().toISOString().slice(0,10)+':'+hours;
            try{
              const ins=await env.DB.prepare(`INSERT INTO intel_coverage_gaps
                (topic_id,window_hours,external_items,external_sources,our_items,score,dedupe_key)
                VALUES (?,?,?,?,?,?,?)`).bind(topic.id,hours,external.items,external.sources||0,ours.items||0,score,dedupe).run();
              created.push({id:ins.meta.last_row_id,topic_id:topic.id,title:topic.title,external_items:external.items,external_sources:external.sources||0,score});
              await audit(env,me.email,'intel.gap.detected','intel_coverage_gaps',ins.meta.last_row_id,topic.title);
            }catch(e){if(String(e.message||e).toLowerCase().includes('unique'))skipped.push({topic_id:topic.id,reason:'already_recorded'});else throw e}
          }
          return json({ok:true,window_hours:hours,created,skipped,baseline:'approved_or_published_content'});
        }

        let gm=path.match(/^\/api\/intel\/gaps\/(\d+)\/dismiss$/);
        if(gm&&method==='POST'){
          if(!canManageIntel)return json({error:'editor permission required'},403);
          const id=Number(gm[1]),gap=await env.DB.prepare("SELECT id,status FROM intel_coverage_gaps WHERE id=?").bind(id).first();
          if(!gap)return json({error:'gap not found'},404);
          if(gap.status!=='open')return json({error:'gap already closed'},409);
          await env.DB.prepare("UPDATE intel_coverage_gaps SET status='dismissed',converted_at=datetime('now') WHERE id=? AND status='open'").bind(id).run();
          await audit(env,me.email,'intel.gap.dismiss','intel_coverage_gaps',id,String(body.note||'dismissed').slice(0,300));
          return json({ok:true,id,status:'dismissed'});
        }
        gm=path.match(/^\/api\/intel\/gaps\/(\d+)\/convert$/);
        if(gm&&method==='POST'){
          if(!canManageIntel)return json({error:'editor permission required'},403);
          const gapId=Number(gm[1]),kind=String(body.kind||'question'),taskBody=String(body.body||'').trim();
          if(!['question','missing_info','comment_request','assignment'].includes(kind)||!taskBody)return json({error:'نوع المتابعة ونصها مطلوبان'},400);
          const gap=await env.DB.prepare("SELECT * FROM intel_coverage_gaps WHERE id=? AND status='open'").bind(gapId).first();
          if(!gap)return json({error:'gap not found or already closed'},409);
          const reason='coverage_gap:'+gapId;
          const prior=await env.DB.prepare('SELECT id FROM intel_followup_tasks WHERE gap_id=? AND kind=? AND body=?').bind(gapId,kind,taskBody).first();
          let taskId=prior?prior.id:null;
          if(!prior){const ins=await env.DB.prepare('INSERT INTO intel_followup_tasks (gap_id,kind,body,reason,created_by) VALUES (?,?,?,?,?)').bind(gapId,kind,taskBody,reason,me.id).run();taskId=ins.meta.last_row_id;}
          await env.DB.prepare("UPDATE intel_coverage_gaps SET status='converted',converted_at=datetime('now') WHERE id=? AND status='open'").bind(gapId).run();
          await audit(env,me.email,'intel.gap.convert','intel_coverage_gaps',gapId,kind+' task '+taskId);
          return json({ok:true,gap_id:gapId,task_id:taskId,duplicate:!!prior});
        }
        if(path==='/api/intel/followups'&&method==='GET'){
          const status=url.searchParams.get('status')||'open';
          if(!['open','sent','answered','closed','all'].includes(status))return json({error:'invalid status'},400);
          const where=status==='all'?'':'WHERE f.status=?',args=status==='all'?[]:[status];
          const rows=await env.DB.prepare(`SELECT f.*,u.name AS assignee_name,ci.title AS item_title,g.id AS gap_ref
            FROM intel_followup_tasks f LEFT JOIN users u ON u.id=f.assignee
            LEFT JOIN content_items ci ON ci.id=f.item_id LEFT JOIN intel_coverage_gaps g ON g.id=f.gap_id
            ${where} ORDER BY (f.due_on IS NULL),f.due_on,f.id DESC LIMIT 200`).bind(...args).all();
          return json({tasks:rows.results});
        }
        if(path==='/api/intel/followups'&&method==='POST'){
          if(!canManageIntel)return json({error:'editor permission required'},403);
          const itemId=Number(body.item_id)||null,gapId=Number(body.gap_id)||null;
          const event=String(body.event||''),kind=String(body.kind||'question'),taskBody=String(body.body||'').trim();
          if(!['external_comment','external_message','deadline','failure','decision'].includes(event))return json({error:'a real external event is required'},400);
          if(!['question','missing_info','comment_request','assignment'].includes(kind)||!taskBody)return json({error:'valid task kind and body required'},400);
          if(!itemId&&!gapId)return json({error:'link the task to an item or coverage gap'},400);
          if(itemId&&!await env.DB.prepare('SELECT id FROM content_items WHERE id=?').bind(itemId).first())return json({error:'item not found'},404);
          if(gapId&&!await env.DB.prepare('SELECT id FROM intel_coverage_gaps WHERE id=?').bind(gapId).first())return json({error:'gap not found'},404);
          const reason=event+':'+String(body.event_ref||'').slice(0,180);
          const prior=await env.DB.prepare('SELECT id FROM intel_followup_tasks WHERE COALESCE(item_id,0)=COALESCE(?,0) AND COALESCE(gap_id,0)=COALESCE(?,0) AND kind=? AND body=?').bind(itemId,gapId,kind,taskBody).first();
          let taskId=prior?prior.id:null;
          if(!prior){const ins=await env.DB.prepare('INSERT INTO intel_followup_tasks (item_id,gap_id,kind,body,reason,created_by) VALUES (?,?,?,?,?,?)').bind(itemId,gapId,kind,taskBody,reason,me.id).run();taskId=ins.meta.last_row_id;}
          await audit(env,me.email,'intel.followup.create','intel_followup_tasks',taskId,reason);
          return json({ok:true,id:taskId,duplicate:!!prior},201);
        }
        gm=path.match(/^\/api\/intel\/followups\/(\d+)\/(assign|advance)$/);
        if(gm&&method==='POST'){
          if(!canManageIntel)return json({error:'editor permission required'},403);
          const id=Number(gm[1]),action=gm[2],task=await env.DB.prepare('SELECT * FROM intel_followup_tasks WHERE id=?').bind(id).first();
          if(!task)return json({error:'task not found'},404);
          if(action==='assign'){
            const assignee=Number(body.assignee)||null,due=String(body.due_on||'').trim()||null;
            if(!assignee||!await env.DB.prepare('SELECT id FROM users WHERE id=? AND active=1').bind(assignee).first())return json({error:'active assignee required'},400);
            if(due&&!/^\d{4}-\d{2}-\d{2}$/.test(due))return json({error:'due_on must be YYYY-MM-DD'},400);
            await env.DB.prepare('UPDATE intel_followup_tasks SET assignee=?,due_on=? WHERE id=?').bind(assignee,due,id).run();
            await audit(env,me.email,'intel.followup.assign','intel_followup_tasks',id,'assignee '+assignee+' due '+(due||'none'));
            return json({ok:true,id,assignee,due_on:due});
          }
          const next=String(body.to||''),allowed={open:['sent'],sent:['answered'],answered:['closed']};
          if(!(allowed[task.status]||[]).includes(next))return json({error:'invalid follow-up status transition'},409);
          const response=String(body.response||'').trim();
          if(next==='answered'&&!response)return json({error:'response text required'},400);
          await env.DB.prepare(`UPDATE intel_followup_tasks SET status=?,response=COALESCE(?,response),
            closed_at=CASE WHEN ?='closed' THEN datetime('now') ELSE closed_at END WHERE id=?`)
            .bind(next,response||null,next,id).run();
          await audit(env,me.email,'intel.followup.advance','intel_followup_tasks',id,next);
          return json({ok:true,id,status:next});
        }
      }

      // ===== المركز الاستخباراتي =====
      // سطح لكل وحدة على البيانات الحقيقية: القصص، المصادر، الادعاءات، العقل التحريري،
      // التعليقات، الحقوق، وباقي الوحدات بحالتها الصادقة.
      if (path === '/api/intel' && method === 'GET') {
        await ensureModules(env);
        const one = async (sql, ...a) => await env.DB.prepare(sql).bind(...a).first();
        const all = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
        const cachedStats = await readStatCache(env);
        const stats = cachedStats || await one(`SELECT
            (SELECT count(*) FROM content_items) AS items,
            (SELECT count(*) FROM sources) AS sources,
            (SELECT count(*) FROM sources WHERE active = 1) AS sources_on,
            (SELECT count(*) FROM claims) AS claims,
            (SELECT count(*) FROM intake) AS intake,
            (SELECT count(*) FROM rights) AS rights,
            (SELECT count(*) FROM intel_comments) AS comments,
            (SELECT count(*) FROM tasks WHERE status = 'open') AS tasks`);
        const stRow = await one("SELECT payload, at FROM intel_stats WHERE key = 'main'");
        let extra = {};
        try { extra = stRow && stRow.payload ? JSON.parse(stRow.payload) : {}; } catch (_) { extra = {}; }
        const srcStats = {};
        for (const s of (extra.source_stats || [])) srcStats[s.id] = s;

        const sources = (await all('SELECT id,name,url,kind,trust_score,active FROM sources ORDER BY name')).map((s) => {
          const e = srcStats[s.id] || {};
          return { id: s.id, name: s.name, url: s.url, kind: s.kind, trust_score: s.trust_score, active: s.active,
                   produced: e.produced == null ? null : e.produced, last_at: e.last_at || null };
        });

        const intakeRows = (await all(`SELECT i.id, i.item_id, i.platform, i.publisher, i.title, i.published_at, i.url, i.state,
            (SELECT count(*) FROM claims c WHERE c.item_id = i.item_id) AS claims,
            (SELECT count(*) FROM claim_evidence e JOIN claims c2 ON c2.id = e.claim_id WHERE c2.item_id = i.item_id) AS evidence,
            (SELECT reason FROM tasks t WHERE t.item_id = i.item_id ORDER BY t.id LIMIT 1) AS why
          FROM intake i ORDER BY i.id DESC LIMIT 50`)).map((x) => Object.assign({}, x, { kind: 'intake' }));
        const feedRows = (await all(`SELECT c.id, c.title, c.source_name, c.source_url, c.created_at, c.verification,
            (SELECT count(*) FROM claims cl WHERE cl.item_id = c.id) AS claims,
            (SELECT reason FROM tasks t WHERE t.item_id = c.id ORDER BY t.id LIMIT 1) AS why
          FROM content_items c WHERE c.story_ref LIKE 'snapshot:%' ORDER BY c.id DESC LIMIT 15`))
          .map((x) => Object.assign({}, x, { kind: 'feed', publisher: x.source_name, published_at: x.created_at }));
        const stories = intakeRows.concat(feedRows);

        const editorial = await all(`SELECT c.id, c.title, c.status, c.source_name, substr(c.body,1,500) AS body,
            (SELECT count(*) FROM claims cl WHERE cl.item_id = c.id) AS claims,
            (SELECT count(*) FROM claims cl WHERE cl.item_id = c.id AND cl.status IN ('verified','supported')) AS ok_claims,
            (SELECT count(*) FROM rights r WHERE r.item_id = c.id AND r.status <> 'cleared') AS rights_pending
          FROM content_items c
          WHERE c.id IN (SELECT item_id FROM claims WHERE item_id IS NOT NULL)
             OR c.id IN (SELECT item_id FROM intake WHERE item_id IS NOT NULL)
          ORDER BY c.id DESC LIMIT 12`);
        for (const e of editorial) {
          e.missing = e.rights_pending > 0
            ? 'الحقوق: ' + e.rights_pending + ' مقطع لسه قيد المراجعة'
            : (e.claims > e.ok_claims ? (e.claims - e.ok_claims) + ' ادعاء غير محسوم' : (e.claims ? 'الادعاءات محسومة' : 'لا ادعاءات مستخرجة'));
        }

        const claimStatus = await all('SELECT status, count(*) AS n FROM claims GROUP BY status');
        const claimItems = await all(`SELECT c.item_id, (SELECT title FROM content_items ci WHERE ci.id = c.item_id) AS title,
            count(*) AS n, sum(CASE WHEN c.status IN ('verified','supported') THEN 1 ELSE 0 END) AS ok
          FROM claims c GROUP BY c.item_id ORDER BY c.item_id DESC`);

        const pages = await all(`SELECT page_key, count(*) AS n,
            sum(CASE WHEN polarity = 'positive' THEN 1 ELSE 0 END) AS pos,
            sum(CASE WHEN polarity = 'negative' THEN 1 ELSE 0 END) AS neg,
            sum(CASE WHEN polarity = 'neutral' THEN 1 ELSE 0 END) AS neu
          FROM intel_comments GROUP BY page_key ORDER BY n DESC`);
        const assets = await all('SELECT key, name FROM assets');
        const nameOf = {};
        for (const a of assets) nameOf[a.key] = a.name;
        const hours = extra.page_hours || [];
        for (const p of pages) {
          p.name = nameOf[p.page_key] || p.page_key;
          const h = hours.filter((x) => x.page === p.page_key)[0];
          p.best_hour = h ? h.hour : null;
          p.best_hour_n = h ? h.n : null;
          p.top = await all('SELECT message, likes, polarity, created_at FROM intel_comments WHERE page_key = ? ORDER BY likes DESC, id DESC LIMIT 3', p.page_key);
        }

        const rightsRows = await all(`SELECT r.id, r.ref, r.item_id, r.holder, r.basis, r.status, r.note, r.updated_at,
            (SELECT title FROM content_items ci WHERE ci.id = r.item_id) AS title FROM rights r ORDER BY r.id`);
        const runs = await all('SELECT key, name, last_run_at, detail, count, status, note FROM modules ORDER BY id');
        const live = INTEL_MODULES.filter((x) => x.state === 'live').length;
        return json({
          generated_at: extra.generated_at || (stRow ? stRow.at : null),
          stats, sources, stories, editorial,
          claims: { byStatus: claimStatus, items: claimItems, total: stats.claims },
          comments: { pages, total: stats.comments },
          rights: rightsRows,
          runs,
          modules: INTEL_MODULES,
          modules_summary: { total: INTEL_MODULES.length, live, off: INTEL_MODULES.length - live },
        });
      }

      // رفع لقطة المركز الاستخباراتي: التعليقات بحالتها، وإحصاءات المصادر وساعات التفاعل.
      if (path === '/api/sync/intel' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureModules(env);
        const comments = Array.isArray(body.comments) ? body.comments : [];
        await env.DB.prepare('DELETE FROM intel_comments').run();
        const stmts = comments.map((c) => env.DB.prepare(
          'INSERT OR REPLACE INTO intel_comments (id,page_key,message,likes,replies,created_at,hour,polarity,category) VALUES (?,?,?,?,?,?,?,?,?)'
        ).bind(Number(c.id), String(c.page_key || ''), String(c.message || '').slice(0, 600), Number(c.likes || 0), Number(c.replies || 0),
          c.created_at == null ? null : String(c.created_at), c.hour == null ? null : Number(c.hour),
          c.polarity == null ? null : String(c.polarity), c.category == null ? null : String(c.category)));
        for (let i = 0; i < stmts.length; i += 60) await env.DB.batch(stmts.slice(i, i + 60));
        const payload = JSON.stringify({ source_stats: body.source_stats || [], page_hours: body.page_hours || [], generated_at: body.generated_at || now() });
        await env.DB.prepare("INSERT INTO intel_stats (key,payload,at) VALUES ('main',?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, at=excluded.at")
          .bind(payload, now()).run();
        await audit(env, me.email, 'intel.sync', 'intel_comments', comments.length, 'sources ' + (body.source_stats || []).length);
        return json({ ok: true, comments: comments.length, sources: (body.source_stats || []).length });
      }

      // المصادر: إضافة وإيقاف وحذف. التغيير يُسجَّل كأمر وينفَّذ على دورة الجمع القادمة.
      if (path === '/api/sources' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureModules(env);
        const name = String(body.name || '').trim();
        const url = String(body.url || '').trim();
        if (!name || !url) return json({ error: 'الاسم والرابط مطلوبان' }, 400);
        if (!/^https?:\/\//i.test(url)) return json({ error: 'الرابط لازم يبدأ بـ http' }, 400);
        const mx = await env.DB.prepare('SELECT coalesce(max(id),0) AS n FROM sources').first();
        const id = Number(mx.n) + 1;
        await env.DB.prepare('INSERT INTO sources (id,name,url,kind,trust_score,active,created_at) VALUES (?,?,?,?,?,1,?)')
          .bind(id, name, url, String(body.kind || 'rss'), null, now()).run();
        await env.DB.prepare("INSERT INTO source_overrides (op,source_id,payload,at) VALUES ('add',?,?,?)")
          .bind(id, JSON.stringify({ name, url, kind: String(body.kind || 'rss') }), now()).run();
        await audit(env, me.email, 'source.add', 'sources', id, name);
        return json({ ok: true, id }, 201);
      }
      if ((m = path.match(/^\/api\/sources\/(\d+)\/state$/)) && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureModules(env);
        const id = Number(m[1]);
        const active = Number(body.active) ? 1 : 0;
        const row = await env.DB.prepare('SELECT id, name FROM sources WHERE id = ?').bind(id).first();
        if (!row) return json({ error: 'المصدر غير موجود' }, 404);
        await env.DB.prepare('UPDATE sources SET active = ? WHERE id = ?').bind(active, id).run();
        await env.DB.prepare("INSERT INTO source_overrides (op,source_id,payload,at) VALUES ('state',?,?,?)")
          .bind(id, JSON.stringify({ active }), now()).run();
        await audit(env, me.email, active ? 'source.resume' : 'source.pause', 'sources', id, row.name);
        return json({ ok: true, id, active });
      }
      if ((m = path.match(/^\/api\/sources\/(\d+)$/)) && method === 'DELETE') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureModules(env);
        const id = Number(m[1]);
        const row = await env.DB.prepare('SELECT id, name FROM sources WHERE id = ?').bind(id).first();
        if (!row) return json({ error: 'المصدر غير موجود' }, 404);
        await env.DB.prepare('DELETE FROM sources WHERE id = ?').bind(id).run();
        await env.DB.prepare("INSERT INTO source_overrides (op,source_id,payload,at) VALUES ('delete',?,?,?)")
          .bind(id, JSON.stringify({}), now()).run();
        await audit(env, me.email, 'source.delete', 'sources', id, row.name);
        return json({ ok: true, deleted: id });
      }
      // تعبئة أرشيف بحث ووردبريس مرة واحدة: بيمشي على الصفحات كلها لحد ما تخلص
      if (path === '/api/news/backfill-wp' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const sid = Number(body.source_id || 0);
        const term = String(body.term || '').trim();
        const perPage = Math.min(Math.max(Number(body.per_page) || 100, 1), 100);
        const maxPages = Math.min(Math.max(Number(body.max_pages) || 6, 1), 20);
        if (!sid || !term) return json({ error: 'source_id و term مطلوبين' }, 400);
        const src = await env.DB.prepare('SELECT id, name, url FROM sources WHERE id = ?').bind(sid).first();
        if (!src) return json({ error: 'المصدر غير موجود' }, 404);
        let stored = 0, pages = 0, total = null, err = null;
        for (let page = 1; page <= maxPages; page++) {
          const u = String(src.url) + (String(src.url).indexOf('?') < 0 ? '?' : '&') + 'search=' + encodeURIComponent(term) +
            '&per_page=' + perPage + '&page=' + page + '&orderby=date&order=desc&_fields=id,link,title,date,content';
          try {
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 15000);
            // عنوان المصدر جاي من قاعدة البيانات (المالك بضيفه)، وبرضه بيفوت من فلتر الـSSRF
            // لأن مصدر مخترق أو عنوان اتغير يقدر يوجه الطلب لشبكة داخلية.
            const r = await safeFetch(u, { signal: ctl.signal, headers: { 'user-agent': 'MersadBot/1.0', accept: 'application/json' } });
            clearTimeout(timer);
            if (r.headers.get('x-wp-total')) total = Number(r.headers.get('x-wp-total')) || total;
            if (!r.ok) { err = 'HTTP ' + r.status; break; }
            const arr = await r.json().catch(() => null);
            if (!Array.isArray(arr) || !arr.length) break;
            pages++;
            const stmts = [];
            for (const po of arr) {
              const title = stripHtml((po.title && po.title.rendered) || '');
              if (!title) continue;
              const ref = src.id + ':wp:' + String(po.id || '');
              stmts.push(env.DB.prepare('INSERT INTO news_items (ref, source_id, source_name, title, link, published_at, fetched_at, body) VALUES (?,?,?,?,?,?,?,?) ' +
                'ON CONFLICT(ref) DO UPDATE SET body = CASE WHEN news_items.body IS NULL OR news_items.body = \'\' THEN excluded.body ELSE news_items.body END WHERE (news_items.body IS NULL OR news_items.body = \'\') AND excluded.body IS NOT NULL AND excluded.body <> \'\'')
                .bind(ref, src.id, src.name, title.slice(0, 300), po.link || null, po.date ? new Date(po.date).toISOString() : null, now(),
                  stripHtml((po.content && po.content.rendered) || '').slice(0, 4000) || null));
            }
            for (let i = 0; i < stmts.length; i += 25) {
              const res = await env.DB.batch(stmts.slice(i, i + 25));
              for (const x of res) stored += (x.meta && x.meta.changes) || 0;
            }
            if (arr.length < perPage) break;
          } catch (e) { err = String((e && e.message) || e); break; }
        }
        await audit(env, me.email, 'news.backfill', 'sources', sid, term + ' stored ' + stored);
        return json({ ok: !err, source_id: sid, term, pages, stored, total_from_site: total, error: err });
      }
      if ((m = path.match(/^\/api\/news\/purge-source\/(\d+)$/)) && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const sid = Number(m[1]);
        const before = await safeFirst(env, 'SELECT count(*) AS n FROM news_items WHERE source_id = ?', sid);
        await env.DB.prepare('DELETE FROM news_items WHERE source_id = ?').bind(sid).run();
        const after = await safeFirst(env, 'SELECT count(*) AS n FROM news_items WHERE source_id = ?', sid);
        await audit(env, me.email, 'news.purge_source', 'news_items', sid, 'removed ' + (before ? before.n : 0));
        return json({ ok: true, source_id: sid, removed: before ? Number(before.n) || 0 : 0, left: after ? Number(after.n) || 0 : 0 });
      }
      if (path === '/api/intel/source-overrides' && method === 'GET') {
        await ensureModules(env);
        const { results } = await env.DB.prepare(
          'SELECT id, op, source_id, payload, at FROM source_overrides WHERE applied_at IS NULL ORDER BY id'
        ).all();
        return json({ overrides: results });
      }
      if (path === '/api/intel/source-overrides/ack' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isFinite) : [];
        if (ids.length) await env.DB.prepare('UPDATE source_overrides SET applied_at = ? WHERE id IN (' + ids.join(',') + ')').bind(now()).run();
        return json({ ok: true, acked: ids.length });
      }

      // ===== الرئيسية: حالة التشغيل من نظرة، وكل رقم بتاريخه ومصدره =====
      // ===== شاشة الرئيسية: حسابات حقيقية من D1 =====
      // ===== لوحة القيادة: أرقام حقيقية من قاعدة البيانات ومن Graph، وبلا نسب مخترعة =====
      if (path === '/api/dashboard' && method === 'GET') {
        await ensureTrack(env);
        const acct = await fbAccounts(env, false);
        const pages = (acct.pages || []).map((p) => ({ id: p.id, name: p.name, picture: p.picture, cover: p.cover, verified: p.verified, can_post: p.can_post }));
        const win = (n) => `datetime('now','-${n} days')`;
        // مساران للمقارنة قبل التحويل: الافتراضي item_checks، و?reads=cl بيقرأ من check_latest
        const useCl = url.searchParams.get('reads') !== 'old';
        const days = Number(url.searchParams.get('days')) || 7;
        const winSql = win([7, 30, 90].indexOf(days) >= 0 ? days : 7);

        // آخر فحص لكل صفحة، واللي قبله: الدلتا بتتحسب بس لو الفحص اللي قبله موجود
        const pageNow = useCl
          ? await safeAll(env, `SELECT page, SUM(followers) AS followers, MAX(checked_at) AS at FROM check_latest WHERE scope = 'page' AND followers IS NOT NULL GROUP BY page`)
          : await safeAll(env,
          `WITH r AS (SELECT page, ref, followers, checked_at, ROW_NUMBER() OVER (PARTITION BY page, ref ORDER BY checked_at DESC) rn
             FROM item_checks WHERE scope = 'page' AND followers IS NOT NULL)
           SELECT page, SUM(followers) AS followers, MAX(checked_at) AS at FROM r WHERE rn = 1 GROUP BY page`);
        const pagePrev = useCl
          ? await safeAll(env, `SELECT page, SUM(prev_followers) AS followers, MAX(prev_at) AS at FROM check_latest WHERE scope = 'page' AND prev_followers IS NOT NULL GROUP BY page`)
          : await safeAll(env,
          `WITH r AS (SELECT page, ref, followers, checked_at, ROW_NUMBER() OVER (PARTITION BY page, ref ORDER BY checked_at DESC) rn
             FROM item_checks WHERE scope = 'page' AND followers IS NOT NULL)
           SELECT page, SUM(followers) AS followers, MAX(checked_at) AS at FROM r WHERE rn = 2 GROUP BY page`);
        const postNow = useCl
          ? await safeAll(env, `SELECT COALESCE(SUM(reactions),0) AS reactions, COALESCE(SUM(comments),0) AS comments, COALESCE(SUM(shares),0) AS shares, COUNT(reactions) + COUNT(comments) + COUNT(shares) AS known_n, MAX(checked_at) AS at FROM check_latest WHERE scope = 'post'`)
          : await safeAll(env,
          `WITH r AS (SELECT ref, reactions, comments, shares, checked_at, ROW_NUMBER() OVER (PARTITION BY ref ORDER BY checked_at DESC) rn
             FROM item_checks WHERE scope = 'post')
           SELECT COALESCE(SUM(reactions),0) AS reactions, COALESCE(SUM(comments),0) AS comments, COALESCE(SUM(shares),0) AS shares,
                  COUNT(reactions) + COUNT(comments) + COUNT(shares) AS known_n, MAX(checked_at) AS at FROM r WHERE rn = 1`);
        const postPrev = useCl
          ? await safeAll(env, `SELECT COALESCE(SUM(prev_reactions),0) AS reactions, COALESCE(SUM(prev_comments),0) AS comments, COALESCE(SUM(prev_shares),0) AS shares FROM check_latest WHERE scope = 'post' AND prev_at IS NOT NULL`)
          : await safeAll(env,
          `WITH r AS (SELECT ref, reactions, comments, shares, checked_at, ROW_NUMBER() OVER (PARTITION BY ref ORDER BY checked_at DESC) rn
             FROM item_checks WHERE scope = 'post')
           SELECT COALESCE(SUM(reactions),0) AS reactions, COALESCE(SUM(comments),0) AS comments, COALESCE(SUM(shares),0) AS shares FROM r WHERE rn = 2`);
        const sumF = (rows) => rows.reduce((a, x) => a + (Number(x.followers) || 0), 0);        const inter = (row) => row ? (Number(row.reactions) || 0) + (Number(row.comments) || 0) + (Number(row.shares) || 0) : 0;
        const viewsNow = useCl
          ? await safeAll(env, `SELECT page, SUM(views) AS views, MAX(checked_at) AS at FROM check_latest WHERE scope = 'page' AND views IS NOT NULL GROUP BY page`)
          : await safeAll(env,
          `WITH r AS (SELECT page, ref, views, checked_at, ROW_NUMBER() OVER (PARTITION BY page, ref ORDER BY checked_at DESC) rn
             FROM item_checks WHERE scope = 'page' AND views IS NOT NULL)
           SELECT page, SUM(views) AS views, MAX(checked_at) AS at FROM r WHERE rn = 1 GROUP BY page`);
        const views = viewsNow.reduce((a, x) => a + (Number(x.views) || 0), 0);
        const postsChecked = useCl
          ? await safeFirst(env, "SELECT COUNT(*) AS n FROM check_latest WHERE scope = 'post'")
          : await safeFirst(env, "SELECT count(DISTINCT ref) AS n FROM item_checks WHERE scope = 'post'");
        const nPosts = Number(postsChecked && postsChecked.n) || 0;
        const followers = sumF(pageNow);
        const interactionsKnown = Number(postNow[0] && postNow[0].known_n) > 0;
        const interactions = interactionsKnown ? inter(postNow[0]) : null;
        const interactionsPrev = inter(postPrev[0]);
        const followersPrev = sumF(pagePrev);
        const published = await safeFirst(env, 'SELECT count(*) AS n FROM posts');
        await ensureNewsCols(env);
        const newsToday = await safeFirst(env, "SELECT count(*) AS n FROM news_items WHERE excluded IS NULL AND fetched_at >= datetime('now','-1 day')");
        const newsPrev = await safeFirst(env, "SELECT count(*) AS n FROM news_items WHERE excluded IS NULL AND fetched_at >= datetime('now','-2 days') AND fetched_at < datetime('now','-1 day')");
        const delta = (now, prev) => (prev == null || !isFinite(prev) || prev <= 0 || now == null) ? null : Math.round(((now - prev) / prev) * 100);

        // سلسلة يومية حقيقية: المنشورات المنشورة في اليوم ده
        const series = await safeAll(env,
          `SELECT date(COALESCE(published_at, created_at)) AS d, count(*) AS n FROM posts
            WHERE COALESCE(published_at, created_at) >= ${winSql} GROUP BY d ORDER BY d`);
        const seriesMap = {};
        series.forEach((r) => { seriesMap[r.d] = Number(r.n) || 0; });
        const out = [];
        for (let i = days - 1; i >= 0; i--) {
          const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
          out.push({ day: d, n: seriesMap[d] || 0 });
        }

        // سلسلة حقيقية لإجمالي متابعين الصفحات لكل يوم فحص (آخر لقطة لكل صفحة في اليوم)
        const fSeries = await safeAll(env,
          `SELECT day, SUM(followers) AS followers, COUNT(*) AS pages FROM check_daily
            WHERE scope = 'page' AND followers IS NOT NULL AND day >= date('now','-90 days') GROUP BY day ORDER BY day`);

        const waiting = await safeAll(env,
          "SELECT id, title, source_name, source_url, published_at FROM thread_items ORDER BY added_at DESC LIMIT 6");
        const acts = await safeAll(env,
          "SELECT id, reason, started_at, finished_at, ok, checked, failed, detail FROM track_runs ORDER BY id DESC LIMIT 6");
        const lastRun = acts[0] || null;
        // مقارنة بمخزون أمس من اللقطة اليومية (المشاهدات والتفاعلات ماكانش لها سابق قبل كده)
        const viewsPrevRow = await safeFirst(env, `SELECT SUM(views) AS v FROM check_daily WHERE scope = 'page' AND views IS NOT NULL AND day = date('now','-1 day')`);
        const viewsPrev = viewsPrevRow && viewsPrevRow.v != null ? Number(viewsPrevRow.v) : null;
        const interPrevRow = await safeFirst(env, `SELECT SUM(COALESCE(reactions,0)+COALESCE(comments,0)+COALESCE(shares,0)) AS v, COUNT(*) AS n FROM check_daily WHERE scope = 'post' AND day = date('now','-1 day')`);
        const interPrev = interPrevRow && Number(interPrevRow.n) > 0 ? Number(interPrevRow.v) : null;
        // مقارنة صفر مقابل صفر = «بلا تغيير»، مش «مفيش فترة سابقة»
        const deltaZ = (cur, prev) => (prev == null || cur == null) ? null : (prev === 0 ? (cur === 0 ? 0 : null) : delta(cur, prev));
        const interDelta = interactions == null ? null : (interPrev != null ? deltaZ(interactions, interPrev) : (!postPrev.length ? null : delta(interactions, interactionsPrev)));
        const pubPrevRow = await safeFirst(env, "SELECT count(*) AS n FROM posts WHERE date(COALESCE(published_at, created_at)) < date('now')");
        const pubPrev = Number(pubPrevRow && pubPrevRow.n) || 0;
        const pubTotal = Number(published && published.n) || 0;

        return json({
          generated_at: now(),
          pages, pages_ok: !!acct.ok, pages_reason: acct.reason || null,
          kpi: {
            followers: { value: followers, delta: delta(followers, pagePrev.length ? followersPrev : null), label: 'متابعين (page_follows)' },
            views: { value: views, delta: viewsPrev != null ? deltaZ(views, viewsPrev) : null, prev: viewsPrev, label: 'مشاهدات الصفحة (page_views_total)', pages_with_views: viewsNow.length },
            interactions: { value: interactions, delta: interDelta, label: 'تفاعلات على ' + nPosts + ' منشور مفحوص', known: interactionsKnown, posts_checked: nPosts, reason: interactionsKnown ? null : 'الفحص ما رجّعش أرقام تفاعل لسه' },
            published: { value: pubTotal, delta: pubPrev != null ? deltaZ(pubTotal, pubPrev) : null, delta_abs: pubTotal - pubPrev, prev: pubPrev, label: 'منشور منشور فعلاً' },
            news: { value: Number(newsToday && newsToday.n) || 0, delta: delta(Number(newsToday && newsToday.n) || 0, Number(newsPrev && newsPrev.n) || null), label: 'مادة إخبارية في آخر ٢٤ ساعة' },
          },
          chart: { days, series: out, metric: 'منشورات منشورة في اليوم', followers: fSeries, followers_metric: 'إجمالي متابعين الصفحات في يوم الفحص' },
          pages_followers: pageNow,
          waiting, activity: acts, last_run: lastRun,
        });
      }

      if (path === '/api/accounts' && method === 'GET') {
        await ensureModules(env);
        await ensureStudio(env);
        const dests = (await env.DB.prepare(
          'SELECT id, key, name, kind, url, publish_mode, approval_required, scheduling, active FROM destinations ORDER BY id'
        ).all()).results;
        const assets = await safeAll(env, 'SELECT * FROM assets ORDER BY id');
        const byKey = {};
        assets.forEach((a) => { byKey[a.key] = a; });
        const todayRows = await safeAll(env,
          "SELECT source_name AS page, count(*) AS n, max(COALESCE(observed_at, created_at)) AS last_at FROM content_items WHERE kind = 'post' AND " + CAIRO_TODAY + ' GROUP BY source_name');
        const todayBy = {};
        todayRows.forEach((r) => { todayBy[r.page] = r; });
        const qRows = await safeAll(env, 'SELECT destination_id, count(*) AS n FROM publish_queue GROUP BY destination_id');
        const qBy = {};
        qRows.forEach((r) => { qBy[r.destination_id] = r.n; });
        const pRows = await safeAll(env, 'SELECT destination_id, count(*) AS n, max(published_at) AS last_at FROM posts GROUP BY destination_id');
        const pBy = {};
        pRows.forEach((r) => { pBy[r.destination_id] = r; });
        const projects = (await safeFirst(env, 'SELECT count(*) AS n FROM studio_projects')) || { n: 0 };
        const accounts = dests.map((d) => {
          const ak = ASSET_LINK[d.key] || null;
          const a = ak ? byKey[ak] || null : null;
          const page = a && a.name ? todayBy[a.name] || null : null;
          return {
            key: d.key, id: d.id, name: d.name, kind: d.kind, kind_ar: KIND_AR[d.kind] || d.kind,
            page_id: pageIdOf(a && a.url) || pageIdOf(d.url),
            url: (a && a.url) || d.url || null,
            publish_mode: d.publish_mode, publish_mode_ar: MODE_AR[d.publish_mode] || d.publish_mode,
            approval_required: d.approval_required, active: d.active, asset_key: ak,
            measured: !!(a && a.checked_at),
            measured_reason: a ? (a.checked_at ? null : 'الأصل مسجل من غير لقطة قياس') : 'مفيش أصل رصد مربوط بالوجهة دي',
            health: a ? a.health : null,
            followers: a ? a.followers : null,
            posts14: a ? a.posts14 : null,
            eng28: a ? a.eng28 : null,
            views28: a ? a.views28 : null,
            last_post_at: a ? a.last_post_at : null,
            last_post_url: a ? a.last_post_url : null,
            checked_at: a ? a.checked_at : null,
            note: a ? a.note : null,
            posts_today: page ? page.n : null,
            posts_today_reason: page ? null : 'مفيش منشور للوجهة دي مسجّل في رصد النهاردة',
            scheduled: qBy[d.id] || 0,
            published_in_platform: pBy[d.id] ? pBy[d.id].n : 0,
            last_published_at: pBy[d.id] ? pBy[d.id].last_at : null,
          };
        });
        const checked = assets.map((a) => a.checked_at).filter(Boolean).sort();
        return json({
          generated_at: now(),
          checked_at: checked.length ? checked[checked.length - 1] : null,
          counts: {
            destinations: dests.length,
            measured: accounts.filter((a) => a.measured).length,
            posts_today: todayRows.reduce((s2, r) => s2 + r.n, 0),
            projects: projects.n,
            scheduled: (await safeFirst(env, 'SELECT count(*) AS n FROM publish_queue')).n,
            waiting: (await safeFirst(env, "SELECT count(*) AS n FROM content_items WHERE status = 'pending_approval'")).n,
            open_tasks: (await safeFirst(env, "SELECT count(*) AS n FROM tasks WHERE status = 'open'")).n,
          },
          accounts,
        });
      }

      // تفاصيل حساب واحد: نفس التبويبات العشرة، وكل تبويب من بيانات حقيقية أو يقول لماذا لا توجد.
      if ((m = path.match(/^\/api\/accounts\/([a-z0-9-]+)$/)) && method === 'GET') {
        await ensureModules(env);
        const d = await env.DB.prepare('SELECT * FROM destinations WHERE key = ?').bind(m[1]).first();
        if (!d) return json({ error: 'الوجهة غير موجودة' }, 404);
        const ak = ASSET_LINK[d.key] || null;
        const a = ak ? await safeFirst(env, 'SELECT * FROM assets WHERE key = ?', ak) : null;
        const pageName = a ? a.name : d.name;
        const posts = await safeAll(env,
          'SELECT id, kind, title, status, source_url, ' + CAIRO_DAY + ' AS day, COALESCE(observed_at, created_at) AS at FROM content_items WHERE source_name = ? ORDER BY at DESC LIMIT 20', pageName);
        const videos = await safeAll(env,
          "SELECT id, title, status, source_url, COALESCE(observed_at, created_at) AS at FROM content_items WHERE kind IN ('video','reel') AND source_name = ? ORDER BY at DESC LIMIT 15", pageName);
        const queue = await safeAll(env,
          'SELECT q.id, q.item_id, q.run_at, q.status, q.reason, (SELECT title FROM content_items c WHERE c.id = q.item_id) AS title FROM publish_queue q WHERE q.destination_id = ? ORDER BY q.run_at LIMIT 20', d.id);
        const queueOthers = await safeFirst(env, 'SELECT count(*) AS n FROM publish_queue WHERE destination_id <> ?', d.id);
        const published = await safeAll(env,
          'SELECT p.id, p.published_at, p.url, p.status, (SELECT title FROM content_items c WHERE c.id = p.item_id) AS title FROM posts p WHERE p.destination_id = ? ORDER BY p.published_at DESC LIMIT 20', d.id);
        const items = await safeAll(env,
          'SELECT id, title, status, updated_at FROM content_items WHERE destination_id = ? ORDER BY updated_at DESC LIMIT 10', d.id);
        const sources = await safeFirst(env, 'SELECT count(*) AS n FROM sources');
        const mods = await safeAll(env, 'SELECT key, count FROM modules');
        const modMap = {};
        mods.forEach((x) => { modMap[x.key] = x.count; });
        return json({
          generated_at: now(),
          account: {
            key: d.key, id: d.id, name: d.name, kind: d.kind, kind_ar: KIND_AR[d.kind] || d.kind,
            page_id: pageIdOf(a && a.url) || pageIdOf(d.url), url: (a && a.url) || d.url || null,
            publish_mode_ar: MODE_AR[d.publish_mode] || d.publish_mode, approval_required: d.approval_required,
            active: d.active, page_name_measured: a ? a.name : null,
            measured: !!(a && a.checked_at), health: a ? a.health : null,
            followers: a ? a.followers : null, posts14: a ? a.posts14 : null,
            eng28: a ? a.eng28 : null, views28: a ? a.views28 : null,
            last_post_at: a ? a.last_post_at : null, last_post_text: a ? a.last_post_text : null,
            last_post_url: a ? a.last_post_url : null, checked_at: a ? a.checked_at : null, note: a ? a.note : null,
          },
          posts, videos, queue, published, items,
          queue_others: (queueOthers && queueOthers.n) || 0,
          sources_count: sources ? sources.n : null,
          modules: modMap,
          comments_count: modMap.comments == null ? null : modMap.comments,
        });
      }

      // ===== خطة الأسبوع وتقريره من نفس البيانات =====
      if (path === '/api/week' && method === 'GET') {
        await ensureModules(env);
        const assets = await safeAll(env, 'SELECT key, name, kind, url, followers, eng28, views28, posts14, last_post_at, checked_at, health, note FROM assets ORDER BY id');
        const days = [];
        for (let i = 6; i >= 0; i--) {
          const t = new Date(Date.now() - i * 86400000 + 2 * 3600000);
          days.push(t.toISOString().slice(0, 10));
        }
        const rows = await safeAll(env,
          "SELECT source_name AS page, " + CAIRO_DAY + ' AS day, count(*) AS n FROM content_items WHERE kind IN (\'post\',\'video\',\'reel\') AND ' + CAIRO_DAY + " >= date('now', '+2 hours', '-6 days') GROUP BY 1, 2");
        const pubRows = await safeAll(env,
          "SELECT d.name AS page, date(p.published_at, '+2 hours') AS day, count(*) AS n FROM posts p JOIN destinations d ON d.id = p.destination_id WHERE date(p.published_at, '+2 hours') >= date('now', '+2 hours', '-6 days') GROUP BY 1, 2");
        const queue = await safeAll(env,
          'SELECT q.id, q.run_at, q.status, q.reason, d.name AS destination, (SELECT title FROM content_items c WHERE c.id = q.item_id) AS title FROM publish_queue q LEFT JOIN destinations d ON d.id = q.destination_id ORDER BY q.run_at LIMIT 50');
        const waiting = await safeAll(env,
          "SELECT id, title, status, updated_at FROM content_items WHERE status = 'pending_approval' ORDER BY updated_at DESC LIMIT 20");
        const postRows = await safeAll(env,
          'SELECT c.id, c.title, c.kind, c.source_name AS page, ' + CAIRO_DAY + ' AS day FROM content_items c WHERE c.kind IN (\'post\',\'video\',\'reel\') AND ' + CAIRO_DAY + " >= date('now', '+2 hours', '-6 days') ORDER BY c.id DESC LIMIT 300");
        const byPage = {};
        rows.forEach((r) => { if (!byPage[r.page]) byPage[r.page] = {}; byPage[r.page][r.day] = (byPage[r.page][r.day] || 0) + r.n; });
        const pubByPage = {};
        pubRows.forEach((r) => { if (!pubByPage[r.page]) pubByPage[r.page] = {}; pubByPage[r.page][r.day] = (pubByPage[r.page][r.day] || 0) + r.n; });
        const pages = assets.map((a) => {
          const m2 = byPage[a.name] || {};
          const series = days.map((dd) => m2[dd] || 0);
          const total = series.reduce((x, y) => x + y, 0);
          const pubm = pubByPage[a.name] || {};
          return {
            key: a.key, name: a.name, kind: a.kind, url: a.url, series, total,
            avg: Math.round((total / 7) * 10) / 10,
            empty_days: days.filter((dd) => !m2[dd]).length,
            published_in_platform: Object.keys(pubm).reduce((x, k2) => x + pubm[k2], 0),
            followers: a.followers, eng28: a.eng28, views28: a.views28, posts14: a.posts14,
            last_post_at: a.last_post_at, checked_at: a.checked_at, health: a.health, note: a.note,
          };
        });
        return json({ generated_at: now(), days, pages, queue, waiting, posts: postRows });
      }

      // ===== استوديو المونتاج: مشاريع في D1 =====
      if (path === '/api/studio' && method === 'GET') {
        await ensureStudio(env);
        const projects = await safeAll(env,
          'SELECT p.id, p.name, p.status, p.preview_name, p.created_at, p.updated_at, (SELECT count(*) FROM studio_scenes s WHERE s.project_id = p.id) AS scenes FROM studio_projects p ORDER BY p.updated_at DESC');
        return json({ projects, generated_at: now() });
      }
      if (path === '/api/studio/pages' && method === 'GET') {
        await ensureStudio(env);
        const acct = await fbAccounts(env);
        if (!acct.ok) return json({ ok: false, reason: acct.reason, pages: [] });
        const over = await safeAll(env, 'SELECT page_id FROM page_logos');
        const has = {};
        for (const o of over) has[String(o.page_id)] = true;
        return json({
          ok: true,
          pages: (acct.pages || []).map((p) => ({ id: String(p.id), name: p.name, has_own_logo: !!has[String(p.id)] })),
        });
      }
      // اللوجو الفعلي للصفحة: اللي المستخدم رفعه، وإلا صورتها من فيسبوك محوّلة لبيانات
      // جوه نفس الأصل عشان الرسم على الكانفس ما يلوّثش الصورة.
      if (path === '/api/studio/page-logo' && method === 'GET') {
        await ensureStudio(env);
        const pid = String(url.searchParams.get('page_id') || '').trim();
        if (!pid) return json({ ok: false, reason: 'مفيش صفحة محددة' }, 400);
        const own = await env.DB.prepare('SELECT logo FROM page_logos WHERE page_id = ?').bind(pid).first();
        if (own && own.logo) return json({ ok: true, page_id: pid, logo: own.logo, source: 'upload' });
        const acct = await fbAccounts(env);
        if (!acct.ok) return json({ ok: false, reason: acct.reason, logo: null }, 200);
        const pg = (acct.pages || []).find((x) => String(x.id) === pid);
        if (!pg || !pg.picture) return json({ ok: false, reason: 'مفيش صورة للصفحة دي', logo: null }, 200);
        try {
          const r = await safeFetch(pg.picture);
          if (!r.ok) return json({ ok: false, reason: 'فيسبوك رفض صورة الصفحة', logo: null }, 200);
          const buf = await r.arrayBuffer();
          if (buf.byteLength > 160000) return json({ ok: false, reason: 'صورة الصفحة كبيرة', logo: null }, 200);
          const sniffed = sniffImage(new Uint8Array(buf));
          if (!sniffed) return json({ ok: false, reason: 'اللي رجع من فيسبوك مش صورة معروفة', logo: null }, 200);
          const b64 = base64Of(buf);
          return json({ ok: true, page_id: pid, logo: 'data:' + sniffed.mime + ';base64,' + b64, source: 'facebook' });
        } catch (e) {
          return json({ ok: false, reason: 'تعذّر جلب صورة الصفحة', logo: null }, 200);
        }
      }
      if (path === '/api/studio/page-logo' && method === 'POST') {
        await ensureStudio(env);
        const pid = String(body.page_id || '').trim();
        if (!pid) return json({ ok: false, reason: 'مفيش صفحة محددة' }, 400);
        const lg = body.logo ? String(body.logo).slice(0, 220000) : null;
        if (!lg) {
          await env.DB.prepare('DELETE FROM page_logos WHERE page_id = ?').bind(pid).run();
          await audit(env, me.email, 'studio.page_logo_clear', 'page_logos', pid, null);
          return json({ ok: true, cleared: true });
        }
        // اللوجو بيترسم على الكانفس وبيتحول لـdata URL، فالنوع لازم يتأكد من البايتات:
        // data:image/svg+xml أو نص متسمّى صورة كان هيعدي على أنه صورة.
        const lm = lg.match(/^data:([a-z0-9.+\/-]+);base64,([A-Za-z0-9+/=]+)$/i);
        if (!lm) return json({ ok: false, reason: 'اللوجو لازم يبقى صورة مضمّنة (data URL)' }, 400);
        let logoBytes = null;
        try { logoBytes = unb64(lm[2]); } catch (e) { logoBytes = null; }
        const logoSniff = logoBytes ? sniffImage(logoBytes) : null;
        if (!logoSniff) return json({ ok: false, reason: 'محتوى الملف مش صورة PNG/JPEG/WebP/GIF حقيقية', code: 'bad_media_type' }, 415);
        const storedLogo = 'data:' + logoSniff.mime + ';base64,' + lm[2];
        await env.DB.prepare('INSERT INTO page_logos (page_id, logo, updated_at) VALUES (?,?,?) ON CONFLICT(page_id) DO UPDATE SET logo = excluded.logo, updated_at = excluded.updated_at')
          .bind(pid, storedLogo, now()).run();
        await audit(env, me.email, 'studio.page_logo', 'page_logos', pid, 'bytes ' + storedLogo.length);
        return json({ ok: true, page_id: pid, saved_at: now() });
      }
      if (path === '/api/studio/projects' && method === 'POST') {
        await ensureStudio(env);
        const nm = String(body.name || '').trim() || 'مشروع جديد';
        const id = await createStudioProject(env, me, nm);
        return json({ id }, 201);
      }
      if ((m = path.match(/^\/api\/studio\/projects\/(\d+)$/)) && method === 'GET') {
        await ensureStudio(env);
        const p = await env.DB.prepare('SELECT * FROM studio_projects WHERE id = ?').bind(Number(m[1])).first();
        if (!p) return json({ error: 'المشروع غير موجود' }, 404);
        const scenes = await safeAll(env, 'SELECT id, position, title, text, clip_start, clip_end FROM studio_scenes WHERE project_id = ? ORDER BY position, id', p.id);
        return json({ project: p, scenes });
      }
      if ((m = path.match(/^\/api\/studio\/projects\/(\d+)$/)) && method === 'POST') {
        await ensureStudio(env);
        const id = Number(m[1]);
        const p = await env.DB.prepare('SELECT * FROM studio_projects WHERE id = ?').bind(id).first();
        if (!p) return json({ error: 'المشروع غير موجود' }, 404);
        const nm = String(body.name || p.name || 'مشروع جديد').trim().slice(0, 120);
        const scenes = Array.isArray(body.scenes) ? body.scenes.slice(0, 40) : [];
        const t = now();
        const sz = ['auto', '916', '11', '169'].indexOf(String(body.size || '')) >= 0 ? String(body.size) : (p.size || 'auto');
        const au = ['video', 'mute'].indexOf(String(body.audio || '')) >= 0 ? String(body.audio) : (p.audio || 'video');
        const lg = body.logo === null ? null : (body.logo ? String(body.logo).slice(0, 220000) : p.logo);
        const wmv = body.watermark === undefined ? Number(p.watermark || 0) : (Number(body.watermark) ? 1 : 0);
        const sbv = body.subtitles === undefined ? Number(p.subtitles || 0) : (Number(body.subtitles) ? 1 : 0);
        const pgId = body.page_id === null ? null : (body.page_id ? String(body.page_id).slice(0, 40) : p.page_id);
        const pgNm = body.page_name === null ? null : (body.page_name ? String(body.page_name).slice(0, 120) : p.page_name);
        await env.DB.prepare('UPDATE studio_projects SET name = ?, preview_name = ?, size = ?, audio = ?, logo = ?, page_id = ?, page_name = ?, watermark = ?, subtitles = ?, updated_at = ? WHERE id = ?')
          .bind(nm, body.preview_name ? String(body.preview_name).slice(0, 160) : p.preview_name, sz, au, lg, pgId, pgNm, wmv, sbv, t, id).run();
        await env.DB.prepare('DELETE FROM studio_scenes WHERE project_id = ?').bind(id).run();
        for (let i = 0; i < scenes.length; i++) {
          const sc = scenes[i] || {};
          // null أو فاضي معناه «من غير قطع»، مش صفر — الصفر كان بيتخزن كأنه قطع من أول الفيديو.
          const cs = (sc.clip_start === null || sc.clip_start === undefined || sc.clip_start === '') ? NaN : Number(sc.clip_start);
          const ce = (sc.clip_end === null || sc.clip_end === undefined || sc.clip_end === '') ? NaN : Number(sc.clip_end);
          const csV = Number.isFinite(cs) && cs >= 0 ? cs : null;
          const ceV = Number.isFinite(ce) && ce > 0 ? ce : null;
          await env.DB.prepare('INSERT INTO studio_scenes (project_id, position, title, text, clip_start, clip_end, created_at) VALUES (?,?,?,?,?,?,?)')
            .bind(id, i, String(sc.title || 'مشهد ' + (i + 1)).slice(0, 120), String(sc.text || '').slice(0, 4000), csV, ceV, t).run();
        }
        await audit(env, me.email, 'studio.save', 'studio_projects', id, 'scenes ' + scenes.length);
        return json({ ok: true, id, name: nm, scenes: scenes.length, saved_at: t });
      }
      if ((m = path.match(/^\/api\/studio\/projects\/(\d+)$/)) && method === 'DELETE') {
        await ensureStudio(env);
        const id = Number(m[1]);
        await env.DB.prepare('DELETE FROM studio_scenes WHERE project_id = ?').bind(id).run();
        await env.DB.prepare('DELETE FROM studio_projects WHERE id = ?').bind(id).run();
        await audit(env, me.email, 'studio.delete', 'studio_projects', id, null);
        return json({ ok: true });
      }

      // ===== مساعد الذكاء الاصطناعي: المفتاح على الخادم فقط، ولا يوجد مفتاح في المتصفح =====
      // ===== فحص الجاهزية للريلز: تسع نقاط من قائمة ميتا، بالأرقام الحقيقية =====
      if (path === '/api/reels/caption' && method === 'POST') {
        const long = String(body.text || '').trim().slice(0, 8000);
        if (!long) return json({ ok: false, reason: 'مفيش نص طويل نعمل منه كابشن.' }, 400);
        const LIMIT = 400;
        // خطة احتياطية من غير أي خدمة: نجمع جمل كاملة بس، وعمرنا ما بنقطع جملة في نصها.
        const sentences = long.split(/(?<=[.!؟?])\s+|\n+/).map((x) => x.trim()).filter((x) => x.length > 1);
        let fb = '';
        for (const sen of sentences) {
          const next = fb ? fb + ' ' + sen : sen;
          if (next.length > LIMIT) break;
          fb = next;
        }
        let fbCut = false;
        if (!fb) {
          const words = String(sentences[0] || long).split(/\s+/);
          let acc = '';
          for (const w of words) {
            if ((acc ? acc + ' ' + w : w).length > LIMIT - 1) break;
            acc = acc ? acc + ' ' + w : w;
          }
          fb = (acc || long.slice(0, LIMIT - 1)).trim() + '…';
          fbCut = true;
        }
        if (fb.length < 10) return json({ ok: false, reason: 'النص قصير جدًا، الكابشن لازم ١٠ أحرف على الأقل.' }, 400);
        const hasAI = !!(env.AI && typeof env.AI.run === 'function');
        if (!hasAI) return json({ ok: true, caption: fb, chars: fb.length, source: 'fallback', truncated: fbCut, limit: LIMIT });
        try {
          const r = await env.AI.run(AI_MODEL, {
            messages: [
              { role: 'system', content: 'انت محرر مصري بتكتب كابشن ريلز لصفحة إخبارية. اكتب كابشن واحد بالعربية المصرية، بنفس معنى الخبر، من غير مبالغة ومن غير هاشتاجات كتير، ومن غير أي رقم مش موجود في النص. لازم يكون بين ١٠ و٣٨٠ حرف. ردّ بالكابشن نفسه بس، من غير مقدمات ومن غير علامات اقتباس.' },
              { role: 'user', content: long },
            ],
            max_tokens: 400,
          });
          let txt = '';
          if (typeof r === 'string') txt = r;
          else if (r && typeof r.response === 'string') txt = r.response;
          else if (r && r.choices && r.choices[0] && r.choices[0].message) txt = r.choices[0].message.content || '';
          txt = String(txt || '').trim().replace(/^["'«]|["'»]$/g, '').trim();
          if (txt.length >= 10 && txt.length <= LIMIT) {
            await audit(env, me.email, 'reels.caption', 'platform', null, 'ai chars ' + txt.length);
            return json({ ok: true, caption: txt, chars: txt.length, source: 'ai', truncated: false, limit: LIMIT });
          }
          return json({ ok: true, caption: fb, chars: fb.length, source: 'fallback', truncated: fbCut, limit: LIMIT, note: 'الذكاء الاصطناعي رجّع نص بره المدى، فاستخدمنا جمل كاملة من النص الأصلي.' });
        } catch (e) {
          return json({ ok: true, caption: fb, chars: fb.length, source: 'fallback', truncated: fbCut, limit: LIMIT, note: 'الذكاء الاصطناعي مش متاح دلوقتي: ' + String((e && e.message) || e) });
        }
      }
      if (path === '/api/reels/check' && method === 'POST') {
        const f = body.file || {};
        const desc = String(body.description || '');
        const W = Number(f.width) || 0, H = Number(f.height) || 0, DUR = Number(f.duration) || 0;
        const hasAudio = f.has_audio === true;
        const bars = f.bars || {};
        const maxBar = Math.max(Number(bars.top) || 0, Number(bars.bottom) || 0, Number(bars.left) || 0, Number(bars.right) || 0);
        const checks = [];
        const add = (key, label, ok, value, note) => checks.push({ key, label, ok: !!ok, value: String(value == null ? '' : value), note: note || null });
        const dLen = desc.trim().length;
        add('desc', 'الوصف بين ١٠ و٤٠٠ حرف', dLen >= 10 && dLen <= 400, dLen + ' حرف',
          dLen < 10 ? 'الكابشن أقصر من ١٠ أحرف' : (dLen > 400 ? 'أطول من المسموح بـ ' + (dLen - 400) + ' حرف' : null));
        const shortSide = W && H ? Math.min(W, H) : 0;
        add('res', 'دقة الفيديو ٧٢٠p أو أعلى', shortSide >= 720, W && H ? W + '×' + H : 'مقاسة من الملف', shortSide && shortSide < 720 ? 'أقصر ضلع ' + shortSide + ' بكسل' : null);
        add('bars', 'مفيش حدود أو شرائط سودا', maxBar <= 2, maxBar ? ('أعرض شريط ' + maxBar + '% من الضلع') : 'المقاس مليان', maxBar > 2 ? 'الفيديو متبطن (letterbox) بمقدار ' + maxBar + '%' : null);
        const vertical = H > W;
        let ratioTxt = '';
        if (W && H) {
          const gcd = (a, b) => (b ? gcd(b, a % b) : a);
          const gg = gcd(W, H) || 1;
          ratioTxt = (W / gg) + ':' + (H / gg);
          if (ratioTxt.length > 9) ratioTxt = (W / H).toFixed(2) + ':1';
        }
        add('ratio', 'المقاس طولي مناسب للموبايل', vertical, W && H ? W + '×' + H + ' (' + ratioTxt + ')' : 'مقاس غير معروف', vertical ? null : 'المقاس مش طولي، الريلز بيحتاج ٩:١٦');
        add('audio', 'فيه مسار صوت', hasAudio, hasAudio ? 'فيه صوت' : 'مفيش صوت', hasAudio ? null : 'الملف من غير صوت');
        add('dur', 'المدة أطول من ١٠ ثواني', DUR > 10, DUR ? (Math.round(DUR * 10) / 10) + ' ثانية' : 'مدة غير معروفة', DUR && DUR <= 10 ? 'المدة ' + (Math.round(DUR * 10) / 10) + ' ثانية بس' : null);
        // إعادة نشر حديثة: بنقارن أول ٤٠ حرف من الكابشن بما عندنا فعلاً في قاعدة البيانات.
        const probe = desc.trim().slice(0, 40);
        let repost = null;
        if (probe.length >= 15) {
          repost = await safeFirst(env, "SELECT p.id, p.published_at FROM posts p JOIN content_items c ON c.id = p.item_id WHERE c.title LIKE ? AND p.deleted_at IS NULL AND p.published_at >= datetime('now','-30 days') ORDER BY p.published_at DESC LIMIT 1", ['%' + probe + '%']);
        }
        add('repost', 'مش إعادة نشر حديثة لنفس المحتوى', !repost, repost ? ('اتنشر قبل كده ' + String(repost.published_at || '')) : 'مفيش تكرار في آخر ٣٠ يوم', repost ? 'نفس المحتوى اتنشر قبل كده' : null);
        add('still', 'ده فيديو مش صورة ثابتة', f.still !== true, f.still === true ? 'الفريمات متطابقة' : 'الفريمات بتتغير', f.still === true ? 'الفيديو شكله صورة ثابتة' : null);
        const wm = body.watermark_on === true;
        checks.push({ key: 'watermark', label: 'العلامة المائية', ok: true, advisory: true, value: wm ? 'لوجو مركز القيادة مفعّل' : 'من غير علامة من عندنا', note: wm ? 'اللوجو بتاعنا مفعّل على المشروع. ميتا بتحسب العلامة المائية ضد الوصول، فالأفضل تسيبه مقفول للريلز.' : 'إحنا بنشوف علامتنا بس. علامة من مصدر خارجي مش بنقدر نكتشفها.' });
        const failed = checks.filter((c) => !c.advisory && !c.ok);
        return json({ ok: true, checks, failed: failed.length, passed: checks.filter((c) => !c.advisory && c.ok).length, ready: failed.length === 0 });
      }

      // ===== صحة جمع الأخبار: كام خبر اتخزن بنصه الكامل وكام لعنوانه بس =====
      if (path === '/api/diag/news' && method === 'GET') {
        await ensureTrack(env);
        await ensureNewsCols(env);
        const tot = await safeFirst(env, 'SELECT count(*) AS n FROM news_items WHERE excluded IS NULL');
        const flagged = await safeFirst(env, 'SELECT count(*) AS n FROM news_items WHERE excluded IS NOT NULL');
        const withBody = await safeFirst(env, "SELECT count(*) AS n FROM news_items WHERE excluded IS NULL AND body IS NOT NULL AND length(body) > 40");
        const avg = await safeFirst(env, "SELECT avg(length(body)) AS a FROM news_items WHERE excluded IS NULL AND body IS NOT NULL AND length(body) > 40");
        const bySource = await safeAll(env,
          "SELECT source_name, count(*) AS n, sum(CASE WHEN body IS NOT NULL AND length(body) > 40 THEN 1 ELSE 0 END) AS with_body FROM news_items WHERE excluded IS NULL GROUP BY source_name ORDER BY n DESC LIMIT 200");
        const sample = await safeAll(env,
          "SELECT id, source_name, title, length(body) AS body_len FROM news_items WHERE body IS NOT NULL AND length(body) > 40 ORDER BY id DESC LIMIT 8");
        return json({
          ok: true,
          items: tot ? Number(tot.n) : 0,
          with_body: withBody ? Number(withBody.n) : 0,
          avg_body_length: avg && avg.a != null ? Math.round(Number(avg.a)) : null,
          by_source: bySource.map((r) => ({ source: r.source_name, items: Number(r.n) || 0, with_body: Number(r.with_body) || 0 })),
          sample,
        });
      }

      // ===== فحص صحة توكنات الصفحات: بيقول مين عنده توكن شغال ومين لأ، من غير ما يرجّع أي توكن =====
      if (path === '/api/diag/fb' && method === 'GET') {
        const acct = await fbAccounts(env, true);
        const dests = await safeAll(env, 'SELECT id, key, name, url, active FROM destinations ORDER BY id');
        const pidOf = (u) => { try { return pageIdOf(String(u || '')) || null; } catch (e) { return null; } };
        const lastChecks = await safeAll(env,
          "SELECT ref, page, ok, reason, checked_at FROM item_checks WHERE scope = 'page' AND checked_at = (SELECT max(checked_at) FROM item_checks c2 WHERE c2.scope = 'page' AND c2.ref = item_checks.ref) ORDER BY checked_at DESC LIMIT 60");
        const checkByRef = {};
        lastChecks.forEach((c) => { checkByRef[String(c.ref)] = c; });
        const destByPage = {};
        dests.forEach((d) => { const pid = pidOf(d.url); if (pid) destByPage[String(pid)] = d; });
        return json({
          ok: acct.ok,
          reason: acct.reason || null,
          pages_from_facebook: acct.pages.length,
          pages: acct.pages.map((p) => {
            const d = destByPage[p.id] || null;
            const c = checkByRef[p.id] || null;
            return {
              id: p.id, name: p.name,
              has_token: !!p.access_token, token_length: p.access_token ? String(p.access_token).length : 0,
              can_post: !!p.can_post, tasks: p.tasks, verification_status: p.verification_status,
              is_destination: !!d, destination_key: d ? d.key : null, destination_active: d ? !!d.active : null,
              last_check_at: c ? c.checked_at : null, last_check_ok: c ? !!c.ok : null, last_check_reason: c ? c.reason : null,
            };
          }),
          destinations: dests.map((d) => {
            const pid = pidOf(d.url);
            return {
              id: d.id, key: d.key, name: d.name, page_id: pid, active: !!d.active,
              found_in_facebook: pid ? acct.pages.some((p) => p.id === String(pid)) : false,
              has_token: pid ? acct.pages.some((p) => p.id === String(pid) && !!p.access_token) : false,
            };
          }),
          page_refs: await safeAll(env,
            "SELECT ref, page, count(*) AS n, min(checked_at) AS first_at, max(checked_at) AS last_at, sum(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS fails FROM item_checks WHERE scope = 'page' GROUP BY ref ORDER BY last_at DESC LIMIT 40"),
          page_hours: await safeAll(env,
            "SELECT substr(checked_at,1,13) AS h, count(*) AS n, count(DISTINCT ref) AS refs, sum(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS fails FROM item_checks WHERE scope = 'page' GROUP BY h ORDER BY h DESC LIMIT 12"),
          recent_page_checks: await safeAll(env,
            "SELECT ref, page, ok, reason, checked_at FROM item_checks WHERE scope = 'page' ORDER BY checked_at DESC LIMIT 40"),
          note: 'التوكنات بتتجاب من فيسبوك كل دورة وبتفضل في الذاكرة دقيقة، مش محفوظة في D1 ولا بترجع للمتصفح. الفحص هنا بيرجّع وجود التوكن وطوله بس.',
        });
      }

      // ===== كشف التكرار: مجموعات بنفس العنوان أو نفس الرابط، بالمعرّفات عشان يتفحص قبل أي حذف =====
      if (path === '/api/dups' && method === 'GET') {
        const content = await safeAll(env,
          "SELECT lower(trim(title)) AS k, count(*) AS n, group_concat(id) AS ids, min(title) AS title, max(created_at) AS last_at " +
          "FROM content_items WHERE title IS NOT NULL AND trim(title) <> '' AND trim(title) <> '(بلا عنوان)' GROUP BY k HAVING count(*) > 1 ORDER BY n DESC, last_at DESC LIMIT 50");
        const newsLink = await safeAll(env,
          "SELECT link AS k, count(*) AS n, group_concat(id) AS ids, min(title) AS title, max(fetched_at) AS last_at " +
          "FROM news_items WHERE link IS NOT NULL AND trim(link) <> '' GROUP BY link HAVING count(*) > 1 ORDER BY n DESC LIMIT 50");
        const newsTitle = await safeAll(env,
          "SELECT lower(trim(title)) AS k, count(*) AS n, group_concat(id) AS ids, min(title) AS title, max(fetched_at) AS last_at " +
          "FROM news_items WHERE title IS NOT NULL AND trim(title) <> '' GROUP BY k HAVING count(*) > 1 ORDER BY n DESC LIMIT 50");
        const sum = (rows) => rows.reduce((a, r) => a + (Number(r.n) || 0), 0);
        return json({
          ok: true,
          content: { groups: content.length, extra_rows: sum(content) - content.length, items: content.map((r) => ({ title: r.title, n: Number(r.n), ids: String(r.ids || '').split(',').map(Number), last_at: r.last_at })) },
          news_link: { groups: newsLink.length, extra_rows: sum(newsLink) - newsLink.length, items: newsLink.map((r) => ({ title: r.title, n: Number(r.n), ids: String(r.ids || '').split(',').map(Number), link: r.k })) },
          news_title: { groups: newsTitle.length, extra_rows: sum(newsTitle) - newsTitle.length, items: newsTitle.map((r) => ({ title: r.title, n: Number(r.n), ids: String(r.ids || '').split(',').map(Number), last_at: r.last_at })) },
          note: 'الكشف بيقارن العنوان بعد التوحيد (مسافات وحالة الحروف) أو نفس الرابط. مفيش حذف تلقائي: القرار لك.',
        });
      }

      // ===== تصدير التقارير: CSV من نفس الأرقام اللي على الشاشة، مش حساب تاني =====
      if (path === '/api/export' && method === 'GET') {
        await ensureModules(env);
        const what = String(url.searchParams.get('what') || 'week');
        const cell = (v) => {
          const t = v == null ? '' : String(v);
          return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
        };
        const csv = (rows) => '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
        let rows = [];
        let name = 'export';
        if (what === 'week') {
          const assets = await safeAll(env, 'SELECT key, name, kind, followers, eng28, views28, posts14, last_post_at, checked_at, health FROM assets ORDER BY id');
          const rows7 = await safeAll(env,
            "SELECT source_name AS page, " + CAIRO_DAY + ' AS day, count(*) AS n FROM content_items WHERE kind IN (\'post\',\'video\',\'reel\') AND ' + CAIRO_DAY + " >= date('now', '+2 hours', '-6 days') GROUP BY 1, 2");
          const byPage = {};
          rows7.forEach((r) => { byPage[r.page] = byPage[r.page] || {}; byPage[r.page][r.day] = (byPage[r.page][r.day] || 0) + Number(r.n || 0); });
          const days = [];
          for (let i = 6; i >= 0; i--) days.push(new Date(Date.now() - i * 86400000 + 2 * 3600000).toISOString().slice(0, 10));
          rows = [['الصفحة', 'النوع', 'إجمالي آخر ٧ أيام', 'المتوسط اليومي'].concat(days).concat(['متابعين', 'تفاعلات ٢٨ يوم', 'مشاهدات', 'منشورات ١٤ يوم', 'آخر منشور', 'آخر فحص', 'الحالة'])];
          assets.forEach((a) => {
            const m = byPage[a.name] || {};
            const series = days.map((d) => Number(m[d] || 0));
            const total = series.reduce((x, y) => x + y, 0);
            rows.push([a.name, a.kind, total, Math.round((total / 7) * 10) / 10].concat(series).concat([
              a.followers == null ? 'غير متاح' : a.followers,
              a.eng28 == null ? 'غير متاح' : a.eng28,
              a.views28 == null ? 'غير متاح' : a.views28,
              a.posts14 == null ? 'غير متاح' : a.posts14,
              a.last_post_at || 'غير متاح', a.checked_at || 'غير متاح', a.health || 'غير متاح',
            ]));
          });
          name = 'mersad-week-' + new Date().toISOString().slice(0, 10);
        } else if (what === 'ops') {
          const runs = await safeAll(env, 'SELECT id, reason, started_at, finished_at, ok, checked, failed, detail, error FROM track_runs ORDER BY id DESC LIMIT 500');
          rows = [['رقم التشغيلة', 'الوقت', 'النوع', 'النتيجة', 'المدة (ثانية)', 'كتابات', 'استعلامات', 'صفحات مفحوصة', 'فشل', 'نص الخطأ', 'رصد', 'أخبار', 'خيوط', 'تنبؤات']];
          runs.forEach((r) => {
            const kv = {};
            String(r.detail || '').split(/\s+/).forEach((t) => { const i = t.indexOf('='); if (i > 0) kv[t.slice(0, i)] = t.slice(i + 1); });
            const secs = (r.finished_at && r.started_at) ? Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000) : '';
            rows.push([r.id, r.started_at, r.reason, r.ok == null ? 'ما خلصتش' : (r.ok ? 'نجحت' : 'فشلت'), secs,
              kv.writes == null ? '' : kv.writes, kv.queries == null ? '' : kv.queries, r.checked || 0, r.failed || 0, r.error || '',
              kv.w_track || 0, kv.w_news || 0, kv.w_clusters || 0, kv.w_forecasts || 0]);
          });
          name = 'mersad-ops-' + new Date().toISOString().slice(0, 10);
        } else if (what === 'tasks') {
          const ts = await safeAll(env, 'SELECT id, kind, body, reason, due_on, status, created_at, closed_at FROM tasks ORDER BY id DESC LIMIT 500');
          rows = [['رقم المهمة', 'النوع', 'المهمة', 'السبب', 'الاستحقاق', 'الحالة', 'أُنشئت', 'أُغلقت']];
          ts.forEach((t) => rows.push([t.id, t.kind || '', t.body || '', t.reason || '', t.due_on || '', t.status || '', t.created_at || '', t.closed_at || '']));
          name = 'mersad-tasks-' + new Date().toISOString().slice(0, 10);
        } else if (what === 'content') {
          const cs = await safeAll(env, 'SELECT id, title, kind, source_name, status, created_at, updated_at FROM content_items ORDER BY id DESC LIMIT 1000');
          rows = [['رقم المحتوى', 'العنوان', 'النوع', 'الصفحة', 'الحالة', 'أُنشئ', 'آخر تحديث']];
          cs.forEach((c) => rows.push([c.id, c.title || '', c.kind || '', c.source_name || '', c.status || '', c.created_at || '', c.updated_at || '']));
          name = 'mersad-content-' + new Date().toISOString().slice(0, 10);
        } else if (what === 'mpnews') {
          // تصدير أخبار فيها ذكر شخص معيّن: بحث في العنوان والنص حيث النص موجود فعلاً، مع مقتطف حقيقي
          const terms = String(url.searchParams.get('q') || 'أحمد بلال,بلال البرلسي,البرلسي').split(',').map((x) => x.trim()).filter(Boolean);
          const since = String(url.searchParams.get('since') || '2026-12-01');
          // آخر يوم في النافذة: طلب النائب كان من ١ لـ ٧ ديسمبر شاملة، فالحد الأعلى لازم يتحدد
          const until = String(url.searchParams.get('until') || new Date().toISOString().slice(0, 10));
          const ex = (text, term) => {
            // سطر واحد فعلاً: بنشيل أي سطر جديد جوه النص عشان الملف يفضل صف لكل خبر
            const t = String(text || '').replace(/\s+/g, ' ').trim();
            const i = t.indexOf(term);
            if (i < 0) return t.slice(0, 160);
            const a = Math.max(0, i - 70);
            return (a > 0 ? '…' : '') + t.slice(a, Math.min(t.length, i + term.length + 70)) + (i + term.length + 70 < t.length ? '…' : '');
          };
          const hit = (text) => terms.find((t) => String(text || '').includes(t)) || null;
          rows = [['القسم', 'رقم العنصر', 'التاريخ (تاريخ النشر على المصدر)', 'المصدر أو الصفحة', 'العنوان', 'الرابط', 'مقتطف', 'الكلمة المطابقة']];
          const seen = {};
          for (const term of terms) {
            const like = '%' + term + '%';
            const ni = await safeAll(env,
              "SELECT id, title, body, link, source_name, COALESCE(published_at, fetched_at) AS at FROM news_items WHERE (title LIKE ? OR body LIKE ?) AND date(COALESCE(published_at, fetched_at)) >= date(?) AND date(COALESCE(published_at, fetched_at)) <= date(?) ORDER BY at DESC LIMIT 300", like, like, since, until);
            ni.forEach((r) => {
              const k = 'news:' + r.id;
              if (seen[k]) return; seen[k] = 1;
              rows.push(['أخبار', r.id, r.at || '', r.source_name || '', r.title || '', r.link || '', ex(String(r.title || '').includes(term) ? r.title : (r.body || r.title), term), term]);
            });
            const ci = await safeAll(env,
              "SELECT c.id, c.title, c.body, c.source_name, c.source_url, COALESCE(c.created_at, c.updated_at) AS at, " +
              "(SELECT d.name FROM destinations d WHERE d.id = c.destination_id) AS page_name " +
              "FROM content_items c WHERE (c.title LIKE ? OR c.body LIKE ?) AND date(COALESCE(c.created_at, c.updated_at)) >= date(?) AND date(COALESCE(c.created_at, c.updated_at)) <= date(?) ORDER BY at DESC LIMIT 300", like, like, since, until);
            ci.forEach((r) => {
              const k = 'content:' + r.id;
              if (seen[k]) return; seen[k] = 1;
              const where = String(r.title || '').includes(term) ? r.title : (r.body || r.title);
              rows.push(['محتوى مركز القيادة', r.id, r.at || '', r.page_name || r.source_name || 'غير محدد', r.title || '', r.source_url || '', ex(where, term), term]);
            });
            const ii = await safeAll(env,
              "SELECT id, title, caption, publisher, url, COALESCE(published_at, fetched_at) AS at FROM intake WHERE (title LIKE ? OR caption LIKE ?) AND date(COALESCE(published_at, fetched_at)) >= date(?) AND date(COALESCE(published_at, fetched_at)) <= date(?) ORDER BY at DESC LIMIT 300", like, like, since, until);
            ii.forEach((r) => {
              const k = 'intake:' + r.id;
              if (seen[k]) return; seen[k] = 1;
              const where = String(r.title || '').includes(term) ? r.title : (r.caption || r.title);
              rows.push(['رصد اجتماعي', r.id, r.at || '', r.publisher || '', r.title || '', r.url || '', ex(where, term), term]);
            });
            const ti = await safeAll(env,
              "SELECT id, title, source_name, source_url, published_at AS at FROM thread_items WHERE title LIKE ? AND date(COALESCE(published_at, added_at)) >= date(?) AND date(COALESCE(published_at, added_at)) <= date(?) ORDER BY at DESC LIMIT 300", like, since, until);
            ti.forEach((r) => {
              const k = 'thread:' + r.id;
              if (seen[k]) return; seen[k] = 1;
              rows.push(['خيوط الرصد', r.id, r.at || '', r.source_name || '', r.title || '', r.source_url || '', ex(r.title, term), term]);
            });
          }
          name = 'mersad-mp-news-' + since + '-to-' + until;
        } else {
          return json({ ok: false, reason: 'نوع التصدير غير معروف: week / ops / tasks / content' }, 400);
        }
        return new Response(csv(rows), {
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="' + name + '.csv"',
            'cache-control': 'no-store',
          },
        });
      }

      // ===== سجل العمليات: كل تشغيلة أتمتة بأرقامها الحقيقية، مع المهام المعلّقة =====
      if (path === '/api/ops' && method === 'GET') {
        await ensureModules(env);
        const lim = Math.min(Math.max(Number(url.searchParams.get('limit') || 24) || 24, 5), 100);
        const runs = await safeAll(env,
          'SELECT id, reason, started_at, finished_at, ok, checked, failed, detail, error FROM track_runs ORDER BY id DESC LIMIT ' + lim);
        const parsed = runs.map((r) => {
          const kv = {};
          String(r.detail || '').split(/\s+/).forEach((tok) => {
            const i = tok.indexOf('=');
            if (i > 0) kv[tok.slice(0, i)] = tok.slice(i + 1);
          });
          // finished_at في الصف بيخص مرحلة الرصد بس، فمدة الدورة الكاملة بتتجاب من ms_total
          const trackSecs = (r.finished_at && r.started_at)
            ? Math.max(0, Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000)) : null;
          const secs = kv.ms_total ? Math.round(Number(kv.ms_total) / 1000) : trackSecs;
          return {
            id: r.id, reason: r.reason, started_at: r.started_at, finished_at: r.finished_at,
            ok: r.ok == null ? null : !!r.ok, checked: Number(r.checked) || 0, failed: Number(r.failed) || 0,
            seconds: secs,
            track_seconds: trackSecs,
            writes: kv.writes == null ? null : Number(kv.writes),
            queries: kv.queries == null ? null : Number(kv.queries),
            // الصفوف اللي الدورة قرأتها فعلاً من D1 — ده الرقم اللي بياكل الحصة المجانية
            reads: kv.reads == null ? null : Number(kv.reads),
            parts: { track: Number(kv.w_track || 0), news: Number(kv.w_news || 0), clusters: Number(kv.w_clusters || 0), forecasts: Number(kv.w_forecasts || 0) },
            skipped: { threads: Number(kv.skipped_threads || 0), posts: Number(kv.skipped_posts || 0), prices: Number(kv.skipped_prices || 0) },
            // طلبات الشبكة اللي الدورة صرفتها فعلاً، عشان نعرف لو التخفيف رجّعنا لتحت
            subreq: {
              track: Number(kv.subreq_track || 0), news: Number(kv.subreq_news || 0),
              total: Number(kv.subreq_total || 0), cap: Number(kv.subreq_cap || 0),
              skipped: Number(kv.subreq_skipped || 0),
            },
            pages_alt: Number(kv.pages_alt || 0),
            // ثواني كل مرحلة، عشان نعرف مين اللي بياكل الوقت
            ms: {
              track: Number(kv.ms_track || 0), news: Number(kv.ms_news || 0), clusters: Number(kv.ms_clusters || 0),
              forecasts: Number(kv.ms_forecasts || 0), scoring: Number(kv.ms_scoring || 0), total: Number(kv.ms_total || 0),
            },
            detail: r.detail || null,
            error: r.error || null,
          };
        });
        // الإحصاءات بتتحسب من الجدول كله، مش من الصفحة المعروضة، عشان «آخر ٢٤ ساعة» تبقى صح مهما كان الـ limit.
        // كلها في batch واحد: نداء واحد للقاعدة بدل ٨ نداءات، ونفس الأرقام بالحرف.
        const dayAgo = new Date(Date.now() - 86400000).toISOString();
        const budget = await readBudget(env);
        await ensureJobRequests(env);
        let bres = [];
        try {
          bres = await env.DB.batch([
            env.DB.prepare(
              'SELECT (SELECT count(*) FROM track_runs WHERE started_at >= ?) AS n24, ' +
              '(SELECT sum(CASE WHEN ok = 0 THEN 1 ELSE 0 END) FROM track_runs WHERE started_at >= ?) AS f24, ' +
              '(SELECT max(finished_at) FROM track_runs WHERE ok = 1) AS last_ok, ' +
              '(SELECT max(COALESCE(finished_at, started_at)) FROM track_runs) AS last_any, ' +
              '(SELECT count(*) FROM track_runs) AS total_all, ' +
              '(SELECT avg((julianday(finished_at) - julianday(started_at)) * 86400) FROM track_runs WHERE ok = 1 AND started_at >= ?) AS avg_s, ' +
              "(SELECT count(*) FROM tasks WHERE status = 'open') AS open_tasks"
            ).bind(dayAgo, dayAgo, dayAgo),
            env.DB.prepare("SELECT started_at, detail FROM track_runs WHERE started_at >= datetime('now','-7 days') ORDER BY id DESC LIMIT 300"),
            // نافذة الحدود اتقصّرت من ٧ أيام لـ٤٨ ساعة: المسح ده هو أغلى استعلام في الصفحة
            env.DB.prepare(
              "SELECT page, count(*) AS n, min(checked_at) AS first_at, max(checked_at) AS last_at FROM item_checks " +
              "WHERE scope = 'page' AND ok = 0 AND reason LIKE '%rate limit%' AND checked_at >= datetime('now','-2 days') " +
              'GROUP BY page ORDER BY n DESC LIMIT 20'
            ),
            env.DB.prepare('SELECT id, status, requested_at, started_at, finished_at, wait_s, run_s, note FROM job_requests ORDER BY id DESC LIMIT 1'),
          ]);
        } catch (_) { bres = []; }
        const rowOf = (i) => ((bres[i] && bres[i].results && bres[i].results[0]) || null);
        const rowsOf = (i) => ((bres[i] && bres[i].results) || []);
        const agg = rowOf(0);
        const stats = {
          runs_24h: agg ? Number(agg.n24) || 0 : 0,
          failed_24h: agg ? Number(agg.f24) || 0 : 0,
          last_ok_at: agg ? (agg.last_ok || null) : null,
          last_run_at: agg ? (agg.last_any || null) : null,
          avg_seconds: (agg && agg.avg_s != null) ? Math.round(Number(agg.avg_s)) : null,
          total_runs: agg ? Number(agg.total_all) || 0 : 0,
        };
        const open = { n: agg ? Number(agg.open_tasks) || 0 : 0 };
        // متوسط ومدة أطول مرحلة في اليوم، عشان لو الأخبار عدّت ميزانيتها نلاحظها من الرقم مش من الإحساس
        const week = rowsOf(1);
        const byDay = {};
        // متوسط مدة الدورة في آخر ٢٤ ساعة من ms_total، مش من صف الرصد (اللي بيقيس مرحلة واحدة بس)
        const last24 = [];
        for (const r of week) {
          const kv = {};
          String(r.detail || '').split(/\s+/).forEach((t) => { const i = t.indexOf('='); if (i > 0) kv[t.slice(0, i)] = t.slice(i + 1); });
          if (!kv.ms_total) continue;
          if (parseTs(r.started_at) >= Date.now() - 86400000) last24.push(Number(kv.ms_total) / 1000);
          const day = String(r.started_at || '').slice(0, 10);
          const d = byDay[day] || (byDay[day] = { day, n: 0, total: [], news: [] });
          d.n++;
          d.total.push(Number(kv.ms_total) / 1000);
          if (kv.ms_news) d.news.push(Number(kv.ms_news) / 1000);
        }
        const avgOf = (a) => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
        const daily = Object.keys(byDay).sort().reverse().map((k) => {
          const d = byDay[k];
          return {
            day: d.day, runs: d.n,
            avg_total_s: avgOf(d.total), max_total_s: d.total.length ? Math.round(Math.max.apply(null, d.total)) : null,
            avg_news_s: avgOf(d.news), max_news_s: d.news.length ? Math.round(Math.max.apply(null, d.news)) : null,
          };
        });
        // حدود فيسبوك على قراءة الأرقام: جاية من نفس الـ batch فوق (نافذة ٤٨ ساعة)
        const insightLimits = rowsOf(2);
        stats.avg_seconds = last24.length ? Math.round(last24.reduce((x, y) => x + y, 0) / last24.length) : null;
        const queue = rowOf(3);
        return json({ ok: true, stats, runs: parsed, tasks_open: open ? Number(open.n) || 0 : 0, daily, queue, insight_limits: insightLimits, read_budget: budget, account_budget: await readAccountBudget(env) });
      }

      // ===== سجل ميزانية القراءة من عدّاد كلاودفلير، يوم بيوم =====
      if (path === '/api/ops/read-budget' && method === 'GET') {
        const days = Math.min(Math.max(Number(url.searchParams.get('days') || 7) || 7, 1), 30);
        const since = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
        let rows = [];
        try {
          rows = await safeAll(env,
            'SELECT day, db, rows_read, measured_at, window_start, window_end, source, state, note ' +
            'FROM read_budget_daily WHERE day >= ? ORDER BY day DESC, db LIMIT 200', since);
        } catch (_) { rows = []; }
        return json({ ok: true, live: await readAccountBudget(env), days: rows });
      }


      // ===== البحث الموحد: فلاتر وترقيم صفحات من D1 على الخادم =====
      if (path === '/api/search' && method === 'GET') {
        const q=String(url.searchParams.get('q')||'').trim().slice(0,120);
        if(q.length<2)return json({ok:false,reason:'اكتب حرفين على الأقل.'},400);
        await ensureIntelWarnings(env); await ensureIntelGraph(env);
        await ensureIntelCoverage(env); await ensureIntelCases(env); await ensureModules(env);
        const page=Math.max(1,Math.min(10000,Number(url.searchParams.get('page'))||1));
        const limit=Math.max(5,Math.min(100,Number(url.searchParams.get('limit'))||20));
        const offset=(page-1)*limit,like='%'+q+'%';
        const from=String(url.searchParams.get('from')||'').slice(0,10);
        const to=String(url.searchParams.get('to')||'').slice(0,10);
        const status=String(url.searchParams.get('status')||'').slice(0,40);
        const source=String(url.searchParams.get('source')||'').slice(0,120);
        const author=Number(url.searchParams.get('author'))||null;
        const platform=String(url.searchParams.get('platform')||'').slice(0,40);
        const kind=String(url.searchParams.get('kind')||'').slice(0,40);
        const sort=url.searchParams.get('sort')==='oldest'?'ASC':'DESC';
        const groups=[];
        const push=(key,label,count,rows,route)=>groups.push({key,label,count:Number(count)||0,page,limit,has_more:(Number(count)||0)>offset+rows.length,rows:(rows||[]).map(r=>Object.assign({route},r))});
        const cWhere=['(title LIKE ? OR body LIKE ?)'],cArgs=[like,like];
        if(from){cWhere.push('date(created_at)>=date(?)');cArgs.push(from)}
        if(to){cWhere.push('date(created_at)<=date(?)');cArgs.push(to)}
        if(status){cWhere.push('status=?');cArgs.push(status)}
        if(source){cWhere.push("(source_name LIKE ? OR source_url LIKE ?)");cArgs.push('%'+source+'%','%'+source+'%')}
        if(author){cWhere.push('created_by=?');cArgs.push(author)}
        if(kind){cWhere.push('kind=?');cArgs.push(kind)}
        const cw=cWhere.join(' AND ');
        const content=await safeAll(env,`SELECT id,title,status,kind,created_at,source_name FROM content_items WHERE ${cw} ORDER BY created_at ${sort} LIMIT ? OFFSET ?`,...cArgs,limit,offset);
        const contentN=await safeFirst(env,`SELECT count(*) AS n FROM content_items WHERE ${cw}`,...cArgs);
        push('content','المحتوى',contentN&&contentN.n,content.map(r=>({id:r.id,label:r.title||('محتوى #'+r.id),sub:String(r.kind||'')+' · '+String(r.status||'')+' · '+String(r.created_at||'').slice(0,10),route:'#/content/'+r.id})),'#/content');
        const nWhere=['(title LIKE ? OR source_name LIKE ?)'],nArgs=[like,like];
        if(from){nWhere.push('date(published_at)>=date(?)');nArgs.push(from)}
        if(to){nWhere.push('date(published_at)<=date(?)');nArgs.push(to)}
        if(source){nWhere.push('source_name LIKE ?');nArgs.push('%'+source+'%')}

        const nw=nWhere.join(' AND ');
        const news=await safeAll(env,`SELECT id,title,source_name,published_at FROM news_items WHERE ${nw} ORDER BY published_at ${sort} LIMIT ? OFFSET ?`,...nArgs,limit,offset);
        const newsN=await safeFirst(env,`SELECT count(*) AS n FROM news_items WHERE ${nw}`,...nArgs);

        const iWhere=['(title LIKE ? OR caption LIKE ? OR publisher LIKE ?)'],iArgs=[like,like,like];
        if(platform){iWhere.push('platform=?');iArgs.push(platform)}
        if(from){iWhere.push('date(COALESCE(published_at,fetched_at))>=date(?)');iArgs.push(from)}
        if(to){iWhere.push('date(COALESCE(published_at,fetched_at))<=date(?)');iArgs.push(to)}
        if(source){iWhere.push('publisher LIKE ?');iArgs.push('%'+source+'%')}
        if(status){iWhere.push('state=?');iArgs.push(status)}
        const iw=iWhere.join(' AND ');
        const intakeRows=await safeAll(env,`SELECT id,title,publisher,platform,state,published_at FROM intake WHERE ${iw} ORDER BY fetched_at ${sort} LIMIT ? OFFSET ?`,...iArgs,limit,offset);
        const intakeN=await safeFirst(env,`SELECT count(*) AS n FROM intake WHERE ${iw}`,...iArgs);
        push('intake','مواد الرصد والاستقبال',intakeN&&intakeN.n,intakeRows.map(r=>({id:r.id,label:r.title||('مادة رصد #'+r.id),sub:String(r.publisher||'')+' · '+String(r.platform||'')+' · '+String(r.state||''),route:'#/radar'})),'#/radar');
        push('news','الأخبار',newsN&&newsN.n,news.map(r=>({id:r.id,label:r.title,sub:String(r.source_name||'')+' · '+String(r.published_at||'').slice(0,16),route:'#/news'})),'#/news');
        const clWhere=['text LIKE ?'],clArgs=[like];if(status){clWhere.push('status=?');clArgs.push(status)}
        const clw=clWhere.join(' AND '),cl=await safeAll(env,`SELECT id,text,status FROM claims WHERE ${clw} ORDER BY id ${sort} LIMIT ? OFFSET ?`,...clArgs,limit,offset);
        const clN=await safeFirst(env,`SELECT count(*) AS n FROM claims WHERE ${clw}`,...clArgs);
        push('claims','الادعاءات',clN&&clN.n,cl.map(r=>({id:r.id,label:String(r.text||'').slice(0,120),sub:String(r.status||''),route:'#/claims/'+r.id})),'#/claims');
        const tkWhere=['body LIKE ?'],tkArgs=[like];if(status){tkWhere.push('status=?');tkArgs.push(status)}
        const tkw=tkWhere.join(' AND '),tk=await safeAll(env,`SELECT id,body,status,due_on FROM tasks WHERE ${tkw} ORDER BY id ${sort} LIMIT ? OFFSET ?`,...tkArgs,limit,offset);
        const tkN=await safeFirst(env,`SELECT count(*) AS n FROM tasks WHERE ${tkw}`,...tkArgs);
        push('tasks','المهام',tkN&&tkN.n,tk.map(r=>({id:r.id,label:String(r.body||'').slice(0,120),sub:String(r.status||'')+(r.due_on?' · '+String(r.due_on).slice(0,10):''),route:'#/tasks/'+r.id})),'#/tasks');
        const asWhere=['(name LIKE ? OR key LIKE ?)'],asArgs=[like,like];if(kind){asWhere.push('kind=?');asArgs.push(kind)}
        const asw=asWhere.join(' AND '),as=await safeAll(env,`SELECT key,name,kind FROM assets WHERE ${asw} ORDER BY name LIMIT ? OFFSET ?`,...asArgs,limit,offset);
        const asN=await safeFirst(env,`SELECT count(*) AS n FROM assets WHERE ${asw}`,...asArgs);
        push('assets','الصفحات والأصول',asN&&asN.n,as.map(r=>({id:r.key,label:r.name,sub:String(r.kind||''),route:'#/assets'})),'#/assets');
        const entWhere=['(e.name LIKE ? OR e.aliases LIKE ?)'],entArgs=[like,like];if(status)entWhere.push("COALESCE(rv.status,'pending_review')=?"),entArgs.push(status);
        const ew=entWhere.join(' AND ');
        const entities=await safeAll(env,`SELECT e.id,e.name,e.kind,COALESCE(rv.status,'pending_review') AS status FROM intel_graph_entities e LEFT JOIN intel_graph_entity_review rv ON rv.entity_id=e.id WHERE ${ew} ORDER BY e.id DESC LIMIT ? OFFSET ?`,...entArgs,limit,offset);
        const entitiesN=await safeFirst(env,`SELECT count(*) AS n FROM intel_graph_entities e LEFT JOIN intel_graph_entity_review rv ON rv.entity_id=e.id WHERE ${ew}`,...entArgs);
        push('entities','كيانات الرسم المعرفي',entitiesN&&entitiesN.n,entities.map(r=>({id:r.id,label:r.name,sub:r.kind+' · '+r.status,route:'#/intel'})),'#/intel');
        const wWhere=['w.headline LIKE ?'],wArgs=[like];if(status&&['pending_review','confirmed','dismissed'].includes(status)){wWhere.push('w.status=?');wArgs.push(status)}
        const ww=wWhere.join(' AND ');
        const warns=await safeAll(env,`SELECT w.id,w.headline,w.level,w.status,t.title AS topic FROM early_warnings w JOIN intel_topics t ON t.id=w.topic_id WHERE ${ww} ORDER BY w.created_at ${sort} LIMIT ? OFFSET ?`,...wArgs,limit,offset);
        const warnsN=await safeFirst(env,`SELECT count(*) AS n FROM early_warnings w JOIN intel_topics t ON t.id=w.topic_id WHERE ${ww}`,...wArgs);
        push('warnings','الإنذارات',warnsN&&warnsN.n,warns.map(r=>({id:r.id,label:r.headline,sub:r.level+' · '+r.status+' · '+r.topic,route:'#/intel'})),'#/intel');
        const gapWhere=['t.title LIKE ?'],gapArgs=[like];if(status&&['open','converted','dismissed'].includes(status)){gapWhere.push('g.status=?');gapArgs.push(status)}
        const gw=gapWhere.join(' AND ');
        const gaps=await safeAll(env,`SELECT g.id,t.title,g.status,g.score FROM intel_coverage_gaps g JOIN intel_topics t ON t.id=g.topic_id WHERE ${gw} ORDER BY g.score DESC LIMIT ? OFFSET ?`,...gapArgs,limit,offset);
        const gapsN=await safeFirst(env,`SELECT count(*) AS n FROM intel_coverage_gaps g JOIN intel_topics t ON t.id=g.topic_id WHERE ${gw}`,...gapArgs);
        push('gaps','فجوات التغطية',gapsN&&gapsN.n,gaps.map(r=>({id:r.id,label:r.title,sub:r.status+' · درجة '+r.score,route:'#/intel'})),'#/intel');
        const fuWhere=['f.body LIKE ?'],fuArgs=[like];if(status&&['open','sent','answered','closed'].includes(status)){fuWhere.push('f.status=?');fuArgs.push(status)}
        const fuw=fuWhere.join(' AND ');
        const followups=await safeAll(env,`SELECT f.id,f.body,f.status,f.kind FROM intel_followup_tasks f WHERE ${fuw} ORDER BY f.id ${sort} LIMIT ? OFFSET ?`,...fuArgs,limit,offset);
        const followupsN=await safeFirst(env,`SELECT count(*) AS n FROM intel_followup_tasks f WHERE ${fuw}`,...fuArgs);
        push('followups','المتابعات',followupsN&&followupsN.n,followups.map(r=>({id:r.id,label:r.body,sub:r.kind+' · '+r.status,route:'#/intel'})),'#/intel');
        const cases=await safeAll(env,`SELECT c.id,c.code,c.title,c.status FROM investigation_cases c JOIN investigation_members m ON m.case_id=c.id
          WHERE m.user_id=? AND (c.code LIKE ? OR c.title LIKE ? OR COALESCE(c.summary,'') LIKE ?) ORDER BY c.id ${sort} LIMIT ? OFFSET ?`,me.id,like,like,like,limit,offset);
        const casesN=await safeFirst(env,`SELECT count(*) AS n FROM investigation_cases c JOIN investigation_members m ON m.case_id=c.id
          WHERE m.user_id=? AND (c.code LIKE ? OR c.title LIKE ? OR COALESCE(c.summary,'') LIKE ?)`,me.id,like,like,like);
        push('cases','القضايا المصرّح بها',casesN&&casesN.n,cases.map(r=>({id:r.id,label:r.code+' — '+r.title,sub:r.status,route:'#/intel'})),'#/intel');
        const total=groups.reduce((n,g)=>n+g.count,0);
        const probe=await safeFirst(env,'SELECT count(*) AS n FROM content_items');
        return json({ok:true,q,total,page,limit,has_more:groups.some(g=>g.has_more),filters:{from,to,status,source,author,platform,kind,sort},groups,db_ok:!!probe,db_items:probe?Number(probe.n):null});
      }

      if (path === '/api/ai/ask' && method === 'POST') {
        const question = String(body.question || '').trim().slice(0, 2000);
        if (!question) return json({ ok: false, reason: 'اكتب السؤال الأول.' }, 400);
        const key = env.ANTHROPIC_API_KEY || '';
        const hasAI = !!(env.AI && typeof env.AI.run === 'function');
        if (!key && !hasAI) {
          return json({
            ok: false,
            configured: false,
            reason: 'مساعد الذكاء الاصطناعي غير مفعّل: مفيش Workers AI binding على العامل ومفيش مفتاح خدمة على الخادم. مركز القيادة ما بيحطش مفاتيح في المتصفح.',
          });
        }
        // Workers AI من غير أي مفتاح خارجي: بنمررله وقائع حقيقية من D1 وبنسأله عليها،
        // ولو الرقم مش موجود في الوقائع بيقول إنه مش عنده.
        if (hasAI && !key) {
          try {
            const newsAll = await safeFirst(env, 'SELECT count(*) AS n FROM news_items');
            const news24 = await safeFirst(env, "SELECT count(*) AS n FROM news_items WHERE fetched_at >= datetime('now','-1 day')");
            const threads = await safeFirst(env, 'SELECT count(*) AS n FROM threads');
            const posts = await safeFirst(env, 'SELECT count(*) AS n FROM posts');
            const pages = await safeAll(env,
              `WITH r AS (SELECT ref, followers, ROW_NUMBER() OVER (PARTITION BY ref ORDER BY checked_at DESC) rn
                 FROM item_checks WHERE scope = 'page' AND followers IS NOT NULL)
               SELECT ref, followers FROM r WHERE rn = 1`);
            const waiting = await safeFirst(env, 'SELECT count(*) AS n FROM thread_items');
            const run = await safeFirst(env, 'SELECT reason, started_at, checked, failed FROM track_runs ORDER BY id DESC LIMIT 1');
            const fol = pages.reduce((a, x) => a + (Number(x.followers) || 0), 0);
            const facts = [
              'عدد المواد الإخبارية في قاعدة البيانات: ' + ((newsAll && newsAll.n) || 0),
              'مواد دخلت آخر ٢٤ ساعة: ' + ((news24 && news24.n) || 0),
              'عدد الخيوط الإخبارية: ' + ((threads && threads.n) || 0),
              'منشورات منشورة من مركز القيادة: ' + ((posts && posts.n) || 0),
              'إجمالي متابعين الصفحات المرصودة: ' + fol + ' على ' + pages.length + ' صفحة',
              'مواد في قائمة المراجعة: ' + ((waiting && waiting.n) || 0),
              run ? ('آخر فحص دوري: ' + String(run.started_at || '') + ' · ' + String(run.reason || '') + ' · ' + (run.checked || 0) + ' فحص · ' + (run.failed || 0) + ' فشل') : 'مفيش فحص دوري مسجّل',
            ].join('\n');
            const r = await env.AI.run(AI_MODEL, {
              messages: [
                { role: 'system', content: 'انت مساعد تحرير إعلامي مصري. بترد بالعربية المصرية، مختصر ومباشر. ممنوع تختلق أي رقم. لو السؤال محتاج رقم أو معلومة مش موجودة في الوقائع اللي معاك، قول بالحرف إن المعلومة دي مش عندك واقترح من فين تتجاب في مركز القيادة.' },
                { role: 'user', content: 'الوقائع الحقيقية من قاعدة البيانات:\n' + facts + '\n\nسؤال المستخدم: ' + question },
              ],
              max_tokens: 900,
            });
            let txt = '';
            if (typeof r === 'string') txt = r;
            else if (r && typeof r.response === 'string') txt = r.response;
            else if (r && typeof r.text === 'string') txt = r.text;
            else if (r && r.choices && r.choices[0] && r.choices[0].message && typeof r.choices[0].message.content === 'string') txt = r.choices[0].message.content;
            txt = String(txt || '').trim();
            if (!txt) return json({ ok: false, configured: true, reason: 'Workers AI رجّع رد فاضي.' });
            await audit(env, me.email, 'ai.ask', 'platform', null, 'workers-ai chars ' + txt.length);
            return json({ ok: true, configured: true, via: 'workers-ai', model: AI_MODEL, answer: txt });
          } catch (e) {
            return json({ ok: false, configured: true, reason: 'Workers AI رفض الطلب: ' + String((e && e.message) || e) });
          }
        }
        try {
          const r = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
            body: JSON.stringify({
              model: env.ANTHROPIC_MODEL || 'claude-sonnet-4-5',
              max_tokens: 1200,
              messages: [{ role: 'user', content: 'أنت مساعد تحرير إعلامي بالعربية المصرية. لا تختلق أرقامًا. الطلب: ' + question }],
            }),
          });
          const j = await r.json();
          if (!r.ok) return json({ ok: false, configured: true, reason: 'الخدمة رفضت الطلب: ' + String((j.error && j.error.message) || r.status) });
          const text = (j.content || []).map((x) => x.text || '').join('') || '';
          await audit(env, me.email, 'ai.ask', 'platform', null, 'chars ' + text.length);
          return json({ ok: true, configured: true, answer: text });
        } catch (e) {
          return json({ ok: false, configured: true, reason: 'تعذّر الوصول لخدمة الذكاء الاصطناعي: ' + String((e && e.message) || e) });
        }
      }

      // ===== حالة الربط بفيسبوك: قراءة حقيقية من /me/accounts في كل طلب =====
      if (path === '/api/fb/status' && method === 'GET') {
        const acct = await fbAccounts(env, url.searchParams.get('refresh') === '1');
        const dests = (await env.DB.prepare("SELECT id, key, name, kind FROM destinations WHERE kind = 'facebook_page' ORDER BY id").all()).results;
        const assets = await safeAll(env, 'SELECT key, url FROM assets');
        const assetBy = {};
        assets.forEach((a) => { assetBy[a.key] = a; });
        const rows = dests.map((d) => {
          const a = assetBy[ASSET_LINK[d.key]] || null;
          const pid = pageIdOf(a && a.url) || pageIdOf(d.url);
          const live = pid ? acct.pages.find((p) => p.id === pid) || null : null;
          return {
            key: d.key, name: d.name, destination_id: d.id, page_id: pid,
            connected: !!(live && live.can_post),
            graph_name: live ? live.name : null,
            tasks: live ? live.tasks : [],
            reason: !acct.ok ? acct.reason
              : (!pid ? 'مفيش معرّف صفحة في D1 للوجهة دي'
                : (live ? (live.can_post ? null : 'الرمز مالوش صلاحية CREATE_CONTENT على الصفحة دي')
                  : 'الصفحة مش ظاهرة في /me/accounts بالرمز الحالي')),
          };
        });
        return json({
          configured: !!env.FB_USER_TOKEN,
          ok: acct.ok,
          reason: acct.reason,
          checked_at: now(),
          connected_count: rows.filter((r) => r.connected).length,
          pages: rows,
          account_pages: acct.pages.map((p) => ({ id: p.id, name: p.name, can_post: p.can_post })),
        });
      }

      if (path === '/api/home' && method === 'GET') {
        await ensureModules(env);
        const fams = [
          { key: 'gold21', name: 'ذهب عيار ٢١', unit: 'جنيه/جرام', like: '%عيار 21%', karat: 21, min: 100, max: 100000 },
          { key: 'gold24', name: 'ذهب عيار ٢٤', unit: 'جنيه/جرام', like: '%عيار 24%', karat: 24, min: 100, max: 100000 },
          { key: 'usd', name: 'الدولار الأمريكي', unit: 'جنيه', like: '%الدولار%', karat: null, min: 1, max: 1000 },
          { key: 'egx', name: 'بورصة مصر', unit: 'نقطة', like: '%بورصة%', karat: null, min: 500, max: 500000 },
        ];
        const num = (t, f) => {
          const s = String(t || '')
            .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
            .replace(/[\u066B]/g, '.')
            .replace(/[\u066C,]/g, '');
          if (f.karat) {
            const i = s.indexOf('عيار ' + f.karat);
            if (i >= 0) {
              const seg = s.slice(i, i + 80);
              const m3 = seg.match(/(\d{3,6}(?:\.\d{1,2})?)/);
              if (m3) return Number(m3[1]);
            }
          }
          const cands = [];
          const re = /(\d{1,7}(?:\.\d{1,2})?)\s*(?:جنيه|جنية|جنيها|نقطة|نقطه)/g;
          let mm;
          while ((mm = re.exec(s))) cands.push(Number(mm[1]));
          const ok = cands.filter((v) => v >= f.min && v <= f.max);
          if (ok.length) return ok[0];
          return cands.length ? cands[0] : null;
        };
        const market = [];
        for (const f of fams) {
          const { results } = await env.DB.prepare(
            `SELECT id, title, source_name, source_url, COALESCE(observed_at, updated_at, created_at) AS at
               FROM content_items WHERE title LIKE ? ORDER BY at DESC LIMIT 2`
          ).bind(f.like).all();
          const cur = results[0] || null;
          const prev = results[1] || null;
          const v = cur ? num(cur.title, f) : null;
          const pv = prev ? num(prev.title, f) : null;
          const { results: pts } = await env.DB.prepare(
            'SELECT day, value FROM price_points WHERE kind = ? ORDER BY day'
          ).bind(f.key).all();
          market.push({
            key: f.key, name: f.name, unit: f.unit, value: v, prev: pv,
            delta: v != null && pv != null ? v - pv : null,
            at: cur ? cur.at : null, source_name: cur ? cur.source_name : null,
            source_url: cur ? cur.source_url : null, item_id: cur ? cur.id : null,
            title: cur ? cur.title : null,
            series: pts || [],
          });
        }
        const c = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).first()).n;
        const all = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
        const postsToday = await all(
          `SELECT source_name AS page, count(*) AS n, max(COALESCE(observed_at, created_at)) AS last_at
             FROM content_items
            WHERE kind = 'post' AND date(COALESCE(observed_at, created_at), '+2 hours') = date('now', '+2 hours')
            GROUP BY source_name ORDER BY n DESC`
        );
        const videosToday = await all(
          `SELECT id, title, source_name, COALESCE(observed_at, created_at) AS at FROM content_items
            WHERE kind IN ('video','reel') AND date(COALESCE(observed_at, created_at), '+2 hours') = date('now', '+2 hours')
            ORDER BY at DESC LIMIT 10`
        );
        const scheduledNext = await all(
          `SELECT q.id, q.run_at, (SELECT title FROM content_items ci WHERE ci.id = q.item_id) AS title,
                  (SELECT name FROM destinations d WHERE d.id = q.destination_id) AS destination
             FROM publish_queue q ORDER BY q.run_at LIMIT 3`
        );
        const waiting = await all(
          `SELECT id, title, status, updated_at FROM content_items WHERE status IN ('pending_approval','approved')
            ORDER BY updated_at DESC LIMIT 5`
        );
        const counts = {
          posts_today: await c(`SELECT count(*) AS n FROM content_items WHERE kind = 'post' AND date(COALESCE(observed_at, created_at), '+2 hours') = date('now', '+2 hours')`),
          videos_today: videosToday.length,
          scheduled: await c('SELECT count(*) AS n FROM publish_queue'),
          waiting: await c("SELECT count(*) AS n FROM content_items WHERE status IN ('pending_approval','approved')"),
          new_today: await c(`SELECT count(*) AS n FROM content_items WHERE date(COALESCE(observed_at, created_at), '+2 hours') = date('now', '+2 hours')`),
          claims_today: await c(`SELECT count(*) AS n FROM claims WHERE date(extracted_at, '+2 hours') = date('now', '+2 hours')`),
          tasks_open: await c("SELECT count(*) AS n FROM tasks WHERE status = 'open'"),
        };
        const moved = [];
        for (const p of market) {
          if (p.delta != null && p.delta !== 0 && p.value != null) {
            moved.push(p.name + ': ' + p.value + ' ' + p.unit + ' (' + (p.delta > 0 ? '+' : '') + p.delta + ' عن الخبر السابق)');
          }
        }
        if (counts.new_today) moved.push('دخل ' + counts.new_today + ' عنصر جديد النهاردة');
        if (counts.claims_today) moved.push(counts.claims_today + ' ادعاء اتسجل النهاردة');
        if (!moved.length) moved.push('مفيش حركة مادية النهاردة على البيانات المسجلة');
        return json({
          generated_at: now(), market, counts,
          today: { posts: postsToday, videos: videosToday, scheduled: scheduledNext, waiting },
          moved,
        });
      }

      // نقاط الأسعار اليومية: تُحفظ يوم بيوم حتى تتراكم الخطوط الحقيقية.
      if (path === '/api/sync/prices' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureModules(env);
        const pts = Array.isArray(body.points) ? body.points : [];
        const stmts = pts.filter((p) => p && p.kind && p.day && p.value != null).map((p) => env.DB.prepare(
          `INSERT INTO price_points (kind, day, value, unit, source, url, at) VALUES (?,?,?,?,?,?,?)
           ON CONFLICT(kind, day) DO UPDATE SET value=excluded.value, unit=excluded.unit, source=excluded.source,
             url=excluded.url, at=excluded.at`
        ).bind(String(p.kind), String(p.day), Number(p.value), p.unit == null ? null : String(p.unit),
          p.source == null ? null : String(p.source), p.url == null ? null : String(p.url), p.at == null ? null : String(p.at)));
        for (let i = 0; i < stmts.length; i += 60) await env.DB.batch(stmts.slice(i, i + 60));
        const t = async (sql) => (await env.DB.prepare(sql).first()).n;
        return json({ ok: true, points: stmts.length, stored: await t('SELECT count(*) AS n FROM price_points') });
      }

      // مهمة واحدة بعنصرها: نص العنصر ومصدره وصفحته وحالته، ومنها للمحرر.
      if ((m = path.match(/^\/api\/tasks\/(\d+)$/)) && method === 'GET') {
        await ensureModules(env);
        const id = Number(m[1]);
        const task = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(id).first();
        if (!task) return json({ error: 'المهمة غير موجودة' }, 404);
        let item = null;
        if (task.item_id) {
          item = await env.DB.prepare(
            `SELECT c.id, c.title, c.body, c.kind, c.status, c.verification, c.source_name, c.source_url,
                    c.destination_id, c.observed_at, c.created_at, c.updated_at, c.story_ref,
                    (SELECT name FROM destinations d WHERE d.id = c.destination_id) AS destination,
                    (SELECT count(*) FROM claims cl WHERE cl.item_id = c.id) AS claims,
                    (SELECT count(*) FROM rights r WHERE r.item_id = c.id AND r.status <> 'cleared') AS rights_pending
               FROM content_items c WHERE c.id = ?`
          ).bind(task.item_id).first();
        }
        const { results: same } = await env.DB.prepare(
          'SELECT id, body, kind, status FROM tasks WHERE item_id = ? ORDER BY id'
        ).bind(task.item_id || -1).all();
        return json({ task, item, related: same });
      }

      if ((m = path.match(/^\/api\/audit\/([a-z_]+)\/([^/]+)$/)) && method === 'GET') {
        const { results } = await env.DB.prepare('SELECT at, actor, action, entity, entity_id FROM audit_log WHERE entity = ? AND entity_id = ? ORDER BY id')
          .bind(m[1], m[2])
          .all();
        return json({ entries: results });
      }

      // ===== التتبع: آخر الفحوص وسلاسل الأرقام والحالات =====
      if (path === '/api/track' && method === 'GET') {
        await ensureTrack(env);
        const runs = await safeAll(env, 'SELECT * FROM track_runs ORDER BY id DESC LIMIT 10');
        const postLatest = await safeAll(env,
          "SELECT c.ref, c.item_id, c.page, c.reactions, c.comments, c.shares, c.clicks, c.ok, c.reason, c.checked_at, (SELECT title FROM content_items ci WHERE ci.id = c.item_id) AS title, (SELECT url FROM posts p WHERE p.external_id = c.ref) AS url FROM item_checks c JOIN (SELECT ref, max(checked_at) AS m FROM item_checks WHERE scope = 'post' GROUP BY ref) x ON x.ref = c.ref AND x.m = c.checked_at WHERE c.scope = 'post' ORDER BY c.checked_at DESC LIMIT 60");
        const postHist = await safeAll(env, "SELECT ref, reactions, comments, shares, checked_at FROM item_checks WHERE scope = 'post' AND checked_at >= datetime('now','-3 days') ORDER BY checked_at");
        const pageLatest = await safeAll(env,
          "SELECT c.ref, c.page, c.engagements, c.views, c.followers, c.ok, c.reason, c.checked_at FROM item_checks c JOIN (SELECT ref, max(checked_at) AS m FROM item_checks WHERE scope = 'page' GROUP BY ref) x ON x.ref = c.ref AND x.m = c.checked_at WHERE c.scope = 'page' ORDER BY c.page");
        const pageHist = await safeAll(env, "SELECT ref, engagements, views, followers, checked_at FROM item_checks WHERE scope = 'page' AND checked_at >= datetime('now','-3 days') ORDER BY checked_at");
        const intake = await safeAll(env, 'SELECT id, item_id, url, platform, publisher, published_at, fetched_at, state, track_state, track_reason FROM intake ORDER BY id DESC LIMIT 50');
        const fails = await safeAll(env, 'SELECT scope, ref, page, reason, checked_at FROM item_checks WHERE ok = 0 ORDER BY id DESC LIMIT 12');
        const prices = await safeAll(env, 'SELECT kind, day, value, unit, source, url FROM price_points ORDER BY day DESC, kind LIMIT 40');
        const byRef = (rows, key) => {
          const m = {};
          for (const r of rows) { if (!m[r.ref]) m[r.ref] = []; m[r.ref].push({ at: r.checked_at, v: r[key] }); }
          return m;
        };
        const ph = byRef(postHist, 'reactions');
        const gh = byRef(pageHist, 'engagements');
        const states = { new: 0, transcribing: 0, checking: 0, complete: 0, failed: 0 };
        for (const r of intake) { const k = r.track_state || 'new'; if (states[k] == null) states[k] = 0; states[k]++; }
        return json({
          generated_at: now(),
          runs,
          last_run: runs[0] || null,
          posts: postLatest.map((p) => Object.assign({}, p, { series: (ph[p.ref] || []).slice(-12) })),
          pages: pageLatest.map((p) => Object.assign({}, p, { series: (gh[p.ref] || []).slice(-12) })),
          intake,
          states,
          failures: fails,
          prices,
        });
      }

      if (path === '/api/track/run' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const track = await runTrack(env, 'manual:' + me.email);
        await refreshTrackStates(env);
        await audit(env, me.email, 'track.run', 'platform', null, 'checked ' + (track.checked || 0));
        return json({ ok: true, track });
      }

      if ((m = path.match(/^\/api\/track\/item\/(\d+)$/)) && method === 'GET') {
        await ensureTrack(env);
        const id = Number(m[1]);
        const checks = await safeAll(env, 'SELECT scope, ref, page, reactions, comments, shares, clicks, views, engagements, followers, price, price_unit, ok, reason, source, checked_at FROM item_checks WHERE item_id = ? ORDER BY checked_at DESC LIMIT 40', id);
        const item = await env.DB.prepare('SELECT id, title, source_name, source_url, status FROM content_items WHERE id = ?').bind(id).first();
        const intake = await env.DB.prepare('SELECT id, item_id, url, platform, publisher, published_at, fetched_at, track_state, track_reason FROM intake WHERE item_id = ? ORDER BY id DESC LIMIT 1').bind(id).first();
        return json({ item_id: id, item: item || null, intake: intake || null, checks });
      }

      // وسم صفوف جوجل نيوز ويوتيوب كـ«عنوان بدون نص»: بتتشال من العدّ، وبتفضل في القاعدة.
      if (path === '/api/news/flag-padding' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureNewsCols(env);
        const g = await env.DB.prepare("UPDATE news_items SET excluded = 'جوجل نيوز: عنوان بدون نص' WHERE excluded IS NULL AND source_id IN (SELECT id FROM sources WHERE url LIKE '%news.google.com%')").run();
        const y = await env.DB.prepare("UPDATE news_items SET excluded = 'يوتيوب: عنوان بدون نص' WHERE excluded IS NULL AND source_id IN (SELECT id FROM sources WHERE url LIKE '%youtube.com/feeds/videos.xml%')").run();
        const kept = await env.DB.prepare('SELECT count(*) AS n FROM news_items WHERE excluded IS NULL').first();
        const keptBody = await env.DB.prepare('SELECT count(*) AS n FROM news_items WHERE excluded IS NULL AND body IS NOT NULL AND length(body) > 40').first();
        const flagged = await env.DB.prepare('SELECT excluded, count(*) AS n FROM news_items WHERE excluded IS NOT NULL GROUP BY excluded').all();
        await audit(env, me.email, 'news.flag_padding', 'platform', null, 'google ' + ((g.meta && g.meta.changes) || 0) + ' youtube ' + ((y.meta && y.meta.changes) || 0));
        return json({
          ok: true,
          flagged_google: (g.meta && g.meta.changes) || 0,
          flagged_youtube: (y.meta && y.meta.changes) || 0,
          kept: kept ? Number(kept.n) : 0,
          kept_with_body: keptBody ? Number(keptBody.n) : 0,
          flagged: (flagged.results || []),
        });
      }

      // ===== رصد الأخبار من برّه =====
      if (path === '/api/news' && method === 'GET') {
        await ensureTrack(env);
        await ensureNewsCols(env);
        // قراءة واحدة مجمّعة بدل استعلامين لكل مصدر: نفس الأرقام بحصة قراءة أقل بكتير
        let sources = [];
        try {
          sources = await safeAll(env,
            `SELECT s.id, s.name, s.url, n.last_fetch_at, n.last_ok_at, n.last_count, n.last_error,
                    COALESCE(g.items, 0) AS items, COALESCE(g.with_body, 0) AS items_with_body
               FROM sources s
               LEFT JOIN news_sources n ON n.feed_url = s.url
               LEFT JOIN (SELECT source_id, count(*) AS items,
                                 sum(CASE WHEN body IS NOT NULL AND body <> '' THEN 1 ELSE 0 END) AS with_body
                            FROM news_items GROUP BY source_id) g ON g.source_id = s.id
              WHERE s.active = 1 ORDER BY s.name`);
        } catch (_) {
          sources = await safeAll(env,
            `SELECT s.id, s.name, s.url, n.last_fetch_at, n.last_ok_at, n.last_count, n.last_error,
                    (SELECT count(*) FROM news_items ni WHERE ni.source_id = s.id) AS items,
                    (SELECT count(*) FROM news_items ni WHERE ni.source_id = s.id AND ni.body IS NOT NULL AND ni.body <> '') AS items_with_body
               FROM sources s LEFT JOIN news_sources n ON n.feed_url = s.url WHERE s.active = 1 ORDER BY s.name`);
        }
        const items = await safeAll(env, "SELECT id, source_name, title, link, published_at, fetched_at, thread_id FROM news_items WHERE excluded IS NULL ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT 60");
        const threads = await safeAll(env, "SELECT id, title, item_count, source_count, importance, importance_reason, first_seen, last_seen FROM threads WHERE item_count >= 2 ORDER BY importance DESC, last_seen DESC LIMIT 25");
        await attachThreadItems(env, threads, 8);
        // الأرقام كانت بتتحسب بست قراءات كاملة لجدول الأخبار في كل نداء. قراءة واحدة بتمريرة واحدة،
        // ولو حصل أي خطأ في الصيغة بنرجع للاستعلام القديم بدل ما الصفحة تقع.
        let counts = null;
        // أرقام دي كانت بتعدّ news_items (٢٦ ألف صف) في كل فتح صفحة. بقت صفوف صغيرة في stat_cache
        // بتتحدّث مرة كل دورة (والأرقام الكبيرة مرة في الساعة)، واللي جانبها وقت آخر تحديث.
        const cachedNews = await readStatCache(env);
        if (cachedNews && cachedNews.news_items != null) {
          counts = {
            items: cachedNews.news_items,
            today: cachedNews.news_today,
            excluded: cachedNews.news_excluded,
            with_body: cachedNews.news_with_body,
            threads: cachedNews.threads,
            sources_ok: cachedNews.sources_ok,
            sources_bad: cachedNews.sources_bad,
            body_pct: Math.round((1000 * Number(cachedNews.news_with_body || 0)) / Math.max(1, Number(cachedNews.news_items || 0))) / 10,
            counts_at: cachedNews.stats_at || null
          };
        }
        try {
          if (!counts) counts = await env.DB.prepare(
            `SELECT COALESCE(sum(CASE WHEN excluded IS NULL THEN 1 ELSE 0 END), 0) AS items,
                    COALESCE(sum(CASE WHEN excluded IS NULL AND fetched_at >= datetime('now','-1 day') THEN 1 ELSE 0 END), 0) AS today,
                    COALESCE(sum(CASE WHEN excluded IS NOT NULL THEN 1 ELSE 0 END), 0) AS excluded,
                    COALESCE(sum(CASE WHEN excluded IS NULL AND body IS NOT NULL AND length(body) > 40 THEN 1 ELSE 0 END), 0) AS with_body
               FROM news_items`).first();
          const small = await env.DB.prepare(
            "SELECT (SELECT count(*) FROM threads) AS threads, (SELECT count(*) FROM news_sources WHERE last_error IS NULL) AS sources_ok, (SELECT count(*) FROM news_sources WHERE last_error IS NOT NULL) AS sources_bad").first();
          counts = Object.assign({}, counts, small);
          counts.body_pct = Math.round((1000 * Number(counts.with_body || 0)) / Math.max(1, Number(counts.items || 0))) / 10;
        } catch (_) {
          counts = await env.DB.prepare("SELECT (SELECT count(*) FROM news_items WHERE excluded IS NULL) AS items, (SELECT count(*) FROM news_items WHERE excluded IS NULL AND fetched_at >= datetime('now','-1 day')) AS today, (SELECT count(*) FROM news_items WHERE excluded IS NOT NULL) AS excluded, (SELECT count(*) FROM threads) AS threads, (SELECT count(*) FROM news_sources WHERE last_error IS NULL) AS sources_ok, (SELECT count(*) FROM news_sources WHERE last_error IS NOT NULL) AS sources_bad, (SELECT count(*) FROM news_items WHERE excluded IS NULL AND body IS NOT NULL AND length(body) > 40) AS with_body, (SELECT round(100.0 * sum(CASE WHEN excluded IS NULL AND body IS NOT NULL AND length(body) > 40 THEN 1 ELSE 0 END) / max(1, sum(CASE WHEN excluded IS NULL THEN 1 ELSE 0 END)), 1) FROM news_items) AS body_pct").first();
        }
        return json({ generated_at: now(), counts, sources, items, threads });
      }

      // تشخيص الخلاصات من العامل نفسه: الحالة والجسم الحقيقي اللي رجع، مش تخمين من برّه.
      if (path === '/api/diag/clusters' && method === 'GET') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        await ensureTrack(env);
        const items = await safeAll(env,
          "SELECT id, source_name, title, published_at, fetched_at FROM news_items WHERE fetched_at >= datetime('now','-2 days') ORDER BY id DESC LIMIT 300");
        const oldEval = clusterEval(items, 'old');
        const newEval = clusterEval(items, 'new');
        // ونفس القياس على الخيوط الحقيقية اللي المستخدم شايفها، مش على محاكاة
        let prod = null;
        try {
          const rows = await safeAll(env,
            "SELECT t.id AS thread_id, ti.title, ti.published_at, ti.added_at FROM threads t JOIN thread_items ti ON ti.thread_id = t.id WHERE t.last_seen >= datetime('now','-7 days') ORDER BY ti.thread_id, ti.id LIMIT 6000");
          const byT = {};
          for (const r of rows) (byT[r.thread_id] = byT[r.thread_id] || []).push(r);
          const list = Object.values(byT).filter((x) => x.length >= 2);
          const sc = list.map((x) => scoreCluster(x));
          const m = list.length;
          prod = {
            threads_multi: m,
            items: rows.length,
            mixed: sc.filter((x) => x.mixed).length,
            mixed_rate: m ? Math.round((sc.filter((x) => x.mixed).length / m) * 1000) / 10 : null,
            stale: sc.filter((x) => x.stale).length,
            stale_rate: m ? Math.round((sc.filter((x) => x.stale).length / m) * 1000) / 10 : null,
            dup: sc.filter((x) => x.dup).length,
            dup_rate: m ? Math.round((sc.filter((x) => x.dup).length / m) * 1000) / 10 : null,
            samples: sc.filter((x) => x.mixed || x.stale).slice(0, 6).map((x) => ({ mixed: x.mixed, stale: x.stale, span_days: x.span_days, title: x.titles[0], outlier: x.outlier })),
          };
        } catch (e) { prod = { error: String((e && e.message) || e) }; }
        return json({ ok: true, window_items: items.length, at: now(), old: oldEval, new: newEval, prod: prod });
      }

      if (path === '/api/diag/forecast-score-test' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const r = await runForecastScore(env, 1, { dry: true, id: Number(body.id) || 0 });
        return json(r);
      }

      if (path === '/api/diag/forecast-archive' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const id = Number(body.id) || 0;
        if (!id && body.all !== true) return json({ error: 'محتاج id أو all:true' }, 400);
        if (body.all === true) {
          const noteAll = String(body.note || 'اتأرشف: اتعمل قبل ما يبقى فيه فحص للتوقعات، ومش قابل للفحص').slice(0, 300);
          const before = await env.DB.prepare("SELECT count(*) AS n, max(created_at) AS last FROM forecasts WHERE status = 'open'").first();
          const r = await env.DB.prepare("UPDATE forecasts SET status = 'archived', score_note = ? WHERE status = 'open'").bind(noteAll).run();
          await audit(env, me.email, 'forecast.archive_all', 'forecasts', null, 'archived ' + ((r.meta && r.meta.changes) || 0));
          return json({ ok: true, all: true, archived: (r.meta && r.meta.changes) || 0, open_before: (before && before.n) || 0, newest_created_at: (before && before.last) || null, note: noteAll });
        }
        const f = await env.DB.prepare('SELECT id, status, scenario_ar FROM forecasts WHERE id = ?').bind(id).first();
        if (!f) return json({ error: 'مفيش توقع بالرقم ده' }, 404);
        const note = String(body.note || 'اتأرشف: اتعمل قبل ما يبقى فيه فحص للتوقعات، ومش قابل للفحص').slice(0, 300);
        await env.DB.prepare("UPDATE forecasts SET status = 'archived', score_note = ? WHERE id = ?").bind(note, id).run();
        await audit(env, me.email, 'forecast.archive', 'forecast', String(id), note);
        return json({ ok: true, id: id, was: f.status, status: 'archived', note: note, scenario: f.scenario_ar });
      }

      if (path === '/api/diag/forecast-test' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const r = await runForecasts(env, Number(body.limit) || 3, { dry: true, ignoreOpen: true });
        return json(r);
      }

      if (path === '/api/diag/repair' && (method === 'GET' || method === 'POST')) {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const apply = method === 'POST' && body && body.apply === true;
        const r = await repairThreads(env, !apply);
        return json({ ok: true, applied: apply, ...r });
      }

      if (path === '/api/diag/feed' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const u = String(body.url || '');
        if (!/^https?:\/\//.test(u)) return json({ error: 'محتاج رابط http(s)' }, 400);
        const ua = String(body.ua || 'MersadBot/1.0');
        const t0 = Date.now();
        const out = { url: u, ua: ua, at: now() };
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 15000);
          const r = await safeFetch(u, {
            signal: ctl.signal,
            headers: { 'user-agent': ua, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
          });
          clearTimeout(timer);
          const txt = await r.text().catch(() => '');
          out.status = r.status;
          out.ok = r.ok;
          out.content_type = r.headers.get('content-type');
          out.bytes = txt.length;
          out.ms = Date.now() - t0;
          out.body_prefix = txt.slice(0, 700);
          out.looks_xml = /^\s*<\?xml|^\s*<(rss|feed)/i.test(txt.slice(0, 200));
        } catch (e) {
          if (e && e.code) {
            return json({ error: 'الرابط مرفوض: ' + e.code, code: 'blocked_url', url: u }, 400);
          }
          out.error = String((e && e.message) || e);
          out.ms = Date.now() - t0;
        }
        return json(out);
      }

      if (path === '/api/jobs/run' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        // الدورة بتاخد حوالي ٨٠ ثانية، وطلب الويب بيتقطع قبل ما تسجل نتيجتها.
        // فبنرجع فوراً ونسجل طلب، وكرون الخمس دقايق هو اللي ينفذه.
        await ensureJobRequests(env);
        const open = await env.DB.prepare("SELECT id, requested_at FROM job_requests WHERE status IN ('queued','running') ORDER BY id DESC LIMIT 1").first();
        if (open) {
          return json({
            ok: true, queued: true, already: true, id: open.id, requested_at: open.requested_at,
            note: 'الطلب مسجل بالفعل ومستني التنفيذ. مش محتاج تدوس تاني.',
          }, 200);
        }
        const q = await env.DB.prepare("INSERT INTO job_requests (requested_by, requested_at, status) VALUES (?,?, 'queued')")
          .bind(me.email, now()).run();
        await audit(env, me.email, 'jobs.queue', 'platform', null, 'queued ' + q.meta.last_row_id);
        return json({
          ok: true, queued: true, id: q.meta.last_row_id, requested_at: now(),
          note: 'اتسجل. الدورة هتشتغل خلال ٥ دقايق، ونتيجتها هتظهر في «المهام والسجل».',
        }, 202);
      }

      if (path === '/api/news/run' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const n = await runNews(env, Number(body.sources) || NEWS_PER_RUN);
        const c = await runClusters(env);
        await audit(env, me.email, 'news.run', 'platform', null, 'added ' + n.added);
        return json({ ok: true, news: n, clusters: c });
      }

      if (path === '/api/news/cluster' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const c = await runClusters(env);
        await audit(env, me.email, 'news.cluster', 'platform', null, 'threads ' + (c.threads || 0));
        return json({ ok: true, clusters: c });
      }

      // ===== التنبؤ =====
      if (path === '/api/forecast' && method === 'GET') {
        await ensureTrack(env);
        const rows = await safeAll(env, "SELECT * FROM forecasts WHERE COALESCE(status,'') != 'archived' ORDER BY id DESC LIMIT 100");
        const stats = { total: rows.length, open: 0, scored: 0, right: 0, wrong: 0, partial: 0, unresolved: 0 };
        for (const f of rows) {
          if (f.status === 'open') stats.open++;
          else {
            stats.scored++;
            if (f.verdict === 'right') stats.right++;
            else if (f.verdict === 'wrong') stats.wrong++;
            else if (f.verdict === 'partial') stats.partial++;
            else stats.unresolved++;
          }
        }
        const decided = stats.right + stats.wrong + stats.partial;
        stats.hit_rate = decided ? Math.round((stats.right / decided) * 1000) / 10 : null;
        const ready = await env.DB.prepare("SELECT count(*) AS n FROM threads t WHERE t.item_count >= 3 AND t.source_count >= 2 AND NOT EXISTS (SELECT 1 FROM forecasts f WHERE f.thread_id = t.id AND f.status = 'open')").first();
        const threads = await safeAll(env, 'SELECT id, title, item_count, source_count, importance, importance_reason FROM threads WHERE item_count >= 2 ORDER BY importance DESC, last_seen DESC LIMIT 20');
        await attachThreadItems(env, threads, 8);
        return json({ generated_at: now(), ai: { bound: !!env.AI, model: AI_MODEL }, stats, ready_threads: (ready && ready.n) || 0, forecasts: rows, threads });
      }

      if (path === '/api/forecast/run' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const c = await runClusters(env);
        const r = await runForecasts(env, Number(body.limit) || 3);
        r.clusters = c;
        await audit(env, me.email, 'forecast.run', 'platform', null, 'created ' + (r.created || 0));
        return json(r);
      }

      if (path === '/api/forecast/score' && method === 'POST') {
        if (me.role !== 'owner') return json({ error: 'owner only' }, 403);
        const r = await runForecastScore(env, Number(body.limit) || 5);
        await audit(env, me.email, 'forecast.score', 'platform', null, 'scored ' + (r.scored || 0));
        return json(r);
      }

      return json({ error: 'not found' }, 404);
    } catch (err) {
      const msg = String(err.message || err);
      const status = /invalid credentials/.test(msg) ? 401 : /not found/.test(msg) ? 404 : /already has a password|invalid setup key|disabled/.test(msg) ? 409 : 400;
      return json({ error: msg }, status);
    }
  },
  async scheduled(event, env, ctx) {
    const cron = String((event && event.cron) || '');
    // كرون الخمس دقايق بيفرغ طلبات التشغيل اليدوي بس، ومش بيعمل دورة من نفسه.
    if (cron === '*/5 * * * *') {
      ctx.waitUntil(drainJobRequests(env).catch(() => {}));
      return;
    }
    // عينة عدّاد كلاودفلير: كرون مستقل مستحيل — الحساب المجاني سقفه ٥ كرونات للحساب كله
    // (code 10072)، وأي كرون سادس بيفشّل النشر كله عند خطوة الجداول. فالعينة بتتاخد من
    // كرون النص ساعة نفسه، مرة واحدة في الساعة (أول نص ساعة). بعد منتصف الليل UTC بناخد
    // كمان يوم أمس كامل، عشان كل يوم يبقى له رقم نهائي مقيس بمدى ٢٤ ساعة.
    if (cron === '*/30 * * * *') {
      ctx.waitUntil((async () => {
        const now = new Date();
        if (now.getUTCMinutes() >= 30) return;
        await sampleReadBudget(env, now.getTime());
        if (now.getUTCHours() === 0) await sampleFullDay(env, now.getTime() - 86400000, now.getTime());
      })().catch((e) => console.error('read_budget_sample_failed: ' + String((e && e.message) || e).slice(0, 200))));
    }
    ctx.waitUntil(triggerMemoryIngest(env).catch((e) => console.error('memory ingest dispatch:', e.message)));
    // الكرون الدوري: الفحص من العامل نفسه، من غير أي caller خارجي.
    ctx.waitUntil(
      (async () => { await ensureTrack(env).catch(() => {}); await ensureCheckLatest(env).catch(() => {}); await ensureDailySnapshots(env).catch(() => {}); })()
        .then(() => runAllJobs(env, 'cron:' + cron, { heavy: new Date().getUTCMinutes() < 30 }))
        .then((out) => { ctx.waitUntil(writeHealthSnapshot(env, { at: now(), db_ok: true, run_id: (out && out.run_id) || null }).catch(() => {})); })
        .catch((e) => {
          // أثر للفشل في اللوج دايمًا، حتى لو الكتابة نفسها فاشلة.
          console.error('cron_cycle_failed: ' + String((e && e.message) || e).slice(0, 300));
          ctx.waitUntil(writeHealthSnapshot(env, { at: now(), db_ok: false, error: String((e && e.message) || e).slice(0, 200) }).catch(() => {}));
        })
        .then(() => snapshotDaily(env).catch(() => {}))
        .then(() => refreshYouTubeAsset(env).catch(() => {}))
        .then(() => ytAccessToken(env, { force: true }).catch(() => {}))
        .catch(() => {})
    );
  },
};

// صفحة الرابط المباشر. لا شيء يُطلب من الخارج: كل شيء من نفس النطاق.
// بعد نجاح التبديل يُمسح الرمز من شريط العنوان حتى لا يبقى في تاريخ المتصفح.
const PASSKEY_PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>تسجيل البصمة — مركز القيادة الإعلامي</title>
<style>
:root{--gold:#d9a93a;--card:#12203d;--ln:#243a66;--tx:#eef1fa;--mut:#9aa8c6}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(120% 60% at 50% 0,#14305f 0,#0a1428 60%);color:var(--tx);
font-family:"IBM Plex Sans Arabic","Noto Sans Arabic",system-ui,sans-serif;padding:26px 16px;min-height:100vh;display:flex;align-items:center;justify-content:center}
.card{background:var(--card);border:1px solid var(--ln);border-radius:16px;padding:22px;max-width:440px;width:100%;text-align:center}
.badge{display:inline-block;border:1px solid var(--gold);color:var(--gold);border-radius:99px;padding:3px 10px;font-size:12px}
h1{font-size:20px;margin:14px 0 6px}#msg{color:var(--mut);font-size:14px;line-height:1.7;margin:0}
button{width:100%;padding:12px;border:1px solid var(--gold);border-radius:10px;background:#1a2a49;color:#fff;font-size:15px;margin-top:14px}
.code{font-family:ui-monospace,Menlo,monospace;font-size:19px;letter-spacing:2px;background:#0e1a33;border:1px dashed var(--gold);border-radius:10px;padding:14px;margin:12px 0;word-break:break-all}
.warn{color:#ffd479;font-size:13px;line-height:1.8}.row{font-size:13px;color:var(--mut);text-align:right;border-top:1px solid #1d2c4d;padding:8px 0}
</style></head><body><div class="card">
<div class="badge">MIRSAD PLATFORM</div>
<h1>تسجيل البصمة</h1>
<p id="msg">جارٍ التحقق…</p>
<div id="step1" style="display:none"><button id="regbtn" onclick="register()">سجّل البصمة أو مفتاح المرور</button>
<button id="resetbtn" onclick="resetKeys()" style="background:#0e1a33;border-color:#243a66;font-size:13px">امسح المفاتيح القديمة وابدأ من جديد</button></div>
<div id="step0" style="display:none;margin-top:16px;border-top:1px solid #243a66;padding-top:14px;text-align:right">
<div class="warn">لو معاك كود استرجاع جاهز (مثلاً من الخزنة)، اكتبه هنا مرة واحدة. اللي بيتحفظ هو ال-hash بس.</div>
<input id="inpcode" placeholder="كود الاسترجاع" style="width:100%;padding:11px;border-radius:10px;border:1px solid #243a66;background:#0e1a33;color:#eef1fa;font-size:15px;text-align:center;letter-spacing:1px;margin-top:8px">
<button onclick="saveCode()">احفظ الكود</button>
</div>
<div id="step2" style="display:none">
<p class="warn">ده كود الاسترجاع بتاعك. احفظه دلوقتي في مكان آمن — هيظهر مرة واحدة بس، وهو طريقك الوحيد لو الموبايل ضاع أو البصمة اتقفلت.</p>
<div class="code" id="code"></div>
<button onclick="copyCode()">انسخ الكود</button>
<p class="warn" style="margin-top:12px">بعد ما تحفظه، اقفل الصفحة وافتح مركز القيادة.</p>
</div>
<div id="list" style="margin-top:14px"></div>
</div>
<script>
var K='mersad_token',tok=localStorage.getItem(K)||'';
function say(s){document.getElementById('msg').textContent=s}
function hdr(){return{'content-type':'application/json',authorization:'Bearer '+tok}}
function enc64u(buf){var a=new Uint8Array(buf),s='';for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replaceAll('=','').replaceAll('+','-').replaceAll('/','_')}
function dec64u(s){s=String(s||'').replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a}
async function sha256hex(s){var b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return Array.from(new Uint8Array(b)).map(function(x){return x.toString(16).padStart(2,'0')}).join('')}
function genCode(){var A='ABCDEFGHJKMNPQRSTUVWXYZ23456789',a=new Uint8Array(16);crypto.getRandomValues(a);var s='';for(var i=0;i<16;i++)s+=A[a[i]%31];return s.slice(0,4)+'-'+s.slice(4,8)+'-'+s.slice(8,12)+'-'+s.slice(12,16)}
async function register(){
 var b=document.getElementById('regbtn');b.disabled=true;say('جارٍ تجهيز التسجيل…');
 try{
  if(!window.PublicKeyCredential)throw new Error('المتصفح ده مش بيدعم مفاتيح المرور');
  var o=await (await fetch('/api/auth/passkeys/register/options',{method:'POST',headers:hdr(),body:'{}'})).json();
  var cred=await navigator.credentials.create({publicKey:{challenge:dec64u(o.challenge),rp:{id:o.rp.id,name:o.rp.name},user:{id:dec64u(o.user.id),name:o.user.name,displayName:o.user.displayName},pubKeyCredParams:o.pubKeyCredParams,timeout:o.timeout,attestation:o.attestation,authenticatorSelection:o.authenticatorSelection,excludeCredentials:(o.excludeCredentials||[]).map(function(c){return{type:'public-key',id:dec64u(c.id),transports:c.transports}})}});
  if(!cred)throw new Error('ما تمّش إنشاء مفتاح المرور');
  say('جارٍ تأكيد البصمة…');
  var payload={credential:{id:cred.id,rawId:enc64u(cred.rawId),type:cred.type,response:{clientDataJSON:enc64u(cred.response.clientDataJSON),attestationObject:enc64u(cred.response.attestationObject),transports:cred.response.getTransports?cred.response.getTransports():[]}},label:(/android|linux arm/i.test(navigator.userAgent+navigator.platform)?'موبايل أندرويد':(navigator.platform||'جهاز'))+' '+(new Date()).toLocaleDateString('ar-EG')};
  var v=await fetch('/api/auth/passkeys/register/verify',{method:'POST',headers:hdr(),body:JSON.stringify(payload)});
  var j=await v.json().catch(function(){return{}});
  if(!v.ok)throw new Error(j.error||('HTTP '+v.status));
  say('تم تسجيل البصمة على السيرفر.');
  try{await makeRecovery()}catch(e){say('البصمة اتسجلت فعلًا، لكن كود الاسترجاع ما اتحفظش: '+String(e.message||e))}
 }catch(e){say('تعذر التسجيل: '+friendly(e));b.disabled=false}
}
function friendly(e){
 var n=String((e&&e.name)||''),m=String((e&&e.message)||e);
 if(n==='InvalidStateError'||m.indexOf('already registered')>-1)return 'الموبايل فيه مفتاح قديم لنفس الحساب مش متسجل عندنا. اضغط "امسح المفاتيح القديمة وابدأ من جديد" وجرّب. لو رجع نفس الكلام، امسح المفتاح من إعدادات الجهاز الأول.';
 if(n==='NotAllowedError')return 'ما تمّش التحقق في الوقت المحدد. جرّب تاني وخلّي البصمة جاهزة.';
 if(n==='SecurityError')return 'المتصفح رفض العملية. اتأكد إنك فاتح الصفحة على نفس الدومين بالظبط.';
 return m;
}
async function resetKeys(){
 if(!confirm('هيمسح كل المفاتيح المسجلة على السيرفر. نكمل؟'))return;
 try{
  var r=await fetch('/api/admin/passkeys/reset',{method:'POST',headers:hdr(),body:'{}'});
  var j=await r.json().catch(function(){return{}});
  if(!r.ok)throw new Error(j.error||('HTTP '+r.status));
  say('اتمسح '+(j.revoked||0)+' مفتاح من السيرفر. سجّل البصمة من جديد.');
  setTimeout(function(){location.reload()},1200);
 }catch(e){say('تعذر المسح: '+String(e.message||e))}
}
async function makeRecovery(){
 var st=await (await fetch('/api/admin/recovery-code',{headers:hdr()})).json().catch(function(){return{}});
 if(st&&st.set&&!st.used_at){document.getElementById('step2').style.display='none';return}
 var code=genCode();
 var r=await fetch('/api/admin/recovery-code',{method:'POST',headers:hdr(),body:JSON.stringify({code:code})});
 if(!r.ok){var e=await r.text().catch(function(){return''});throw new Error('HTTP '+r.status+' — '+String(e).slice(0,120))}
 document.getElementById('code').textContent=code;
 document.getElementById('step1').style.display='none';
 document.getElementById('step2').style.display='block';
 window.__code=code;
}
function copyCode(){try{navigator.clipboard.writeText(window.__code||'');say('اتنسخ.')}catch(e){say('انسخه بإيدك.')}}
async function saveCode(){
 var v=document.getElementById('inpcode').value.trim();if(!v){say('اكتب الكود الأول');return}
 try{
  var r=await fetch('/api/admin/recovery-code',{method:'POST',headers:hdr(),body:JSON.stringify({code:v})});
  if(!r.ok){var t=await r.text().catch(function(){return''});throw new Error('HTTP '+r.status+' — '+String(t).slice(0,120))}
  document.getElementById('inpcode').value='';say('اتحفظ كود الاسترجاع. خليه في مكان آمن.');
 }catch(e){say('تعذر حفظ الكود: '+String(e.message||e))}
}
(async function(){
 if(!tok){say('محتاج تدخل الأول. افتح رابط الدخول اللي المالك بعته.');return}
 try{
  var me=await fetch('/api/me',{headers:{authorization:'Bearer '+tok}});
  if(!me.ok)throw new Error('الجلسة انتهت — افتح رابط دخول جديد.');
  var p=await (await fetch('/api/auth/passkeys',{headers:{authorization:'Bearer '+tok}})).json();
  var arr=(p.passkeys||[]);
  document.getElementById('list').innerHTML=arr.length?('<div class="row">مسجّل عندك: '+arr.length+' مفتاح</div>'+arr.map(function(x){return '<div class="row">'+String(x.label||'').replace(/[<>]/g,'')+' — آخر استخدام: '+String(x.last_used_at||'لسه').slice(0,10)+'</div>'}).join('')):'<div class="row">مفيش مفتاح مسجّل لسه</div>';
  say(arr.length?'تقدر تضيف جهاز تاني، أو تعمل كود استرجاع جديد.':'سجّل بصمتك دلوقتي — خطوة واحدة.');
  document.getElementById('step1').style.display='block';
  document.getElementById('step0').style.display='block';
 }catch(e){say(String(e.message||e))}
})();
</script></body></html>`;

const LOGIN_PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>دخول المالك — مركز القيادة الإعلامي</title>
<style>
:root{--gold:#d9a93a;--navy:#0a1428;--card:#12203d;--ln:#243a66;--tx:#eef1fa;--mut:#9aa8c6}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(120% 60% at 50% 0,#14305f 0,#0a1428 60%);color:var(--tx);
font-family:"IBM Plex Sans Arabic","Noto Sans Arabic",system-ui,sans-serif;padding:26px 16px;min-height:100vh;
display:flex;align-items:center;justify-content:center}
.card{background:var(--card);border:1px solid var(--ln);border-radius:16px;padding:22px;max-width:420px;width:100%;text-align:center}
.badge{display:inline-block;border:1px solid var(--gold);color:var(--gold);border-radius:99px;padding:3px 10px;font-size:12px}
h1{font-size:20px;margin:14px 0 6px}#msg{color:var(--mut);font-size:14px;line-height:1.7;margin:0}
.spin{width:34px;height:34px;margin:18px auto 0;border:3px solid #243a66;border-top-color:var(--gold);border-radius:50%;animation:s 1s linear infinite}
@keyframes s{to{transform:rotate(360deg)}}
a{color:var(--gold);font-size:14px;text-decoration:none}
</style></head><body><div class="card">
<div class="badge">MIRSAD PLATFORM</div>
<h1>مركز القيادة الإعلامي</h1>
<p id="msg">جارٍ الدخول…</p>
<div class="spin" id="spin"></div>
<div id="act" style="margin-top:14px"></div>
<div id="recwrap" style="display:none;margin-top:16px;border-top:1px solid #243a66;padding-top:14px;text-align:right">
<div style="font-size:13px;color:#9aa8c6;margin-bottom:6px">لو الرابط مش معاك: اكتب كود الاسترجاع</div>
<input id="reccode" inputmode="latin" autocapitalize="characters" placeholder="كود الاسترجاع" style="width:100%;padding:11px;border-radius:10px;border:1px solid #243a66;background:#0e1a33;color:#eef1fa;font-size:15px;text-align:center;letter-spacing:1px">
<button onclick="recoveryLogin()" style="margin-top:10px;width:100%;padding:11px;border:1px solid #243a66;border-radius:10px;background:#0e1a33;color:#eef1fa;font-size:14px">دخول بالكود</button>
</div>
</div>
<script>
var K='mersad_token',q=new URLSearchParams(location.search),hs=new URLSearchParams(String(location.hash||'').replace(/^#/,'')),t=hs.get('t')||q.get('t');
function say(s){document.getElementById('msg').textContent=s}
function stop(){var s=document.getElementById('spin');if(s)s.remove()}
function strip(){try{history.replaceState({},'','/login')}catch(e){}}
async function me(tok){try{var r=await fetch('/api/me',{headers:{authorization:'Bearer '+tok}});return r.ok}catch(e){return false}}

function enc64u(buf){var a=new Uint8Array(buf),s='';for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replaceAll('=','').replaceAll('+','-').replaceAll('/','_')}
function dec64u(s){s=String(s||'').replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a}
// الدخول بالبصمة اتلغى (19 ديسمبر 2026): مفيش استدعاء لأي مسار passkey من الصفحة.
async function recoveryLogin(){
 var c=document.getElementById('reccode').value.trim();if(!c){say('اكتب كود الاسترجاع الأول');return}
 say('جارٍ التحقق من الكود…');
 try{
  var r=await fetch('/api/auth/recovery',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:c})});
  var j=await r.json().catch(function(){return{}});
  if(!r.ok)throw new Error(j.error||('HTTP '+r.status));
  localStorage.setItem(K,j.token);say('تم الدخول بالكود.');location.replace('/console');
 }catch(e){say('الكود مش صحيح أو مستخدم قبل كده. جرّب تاني.');document.getElementById('reccode').value=''}
}
(async function(){
  var cur=localStorage.getItem(K);
  if(cur&&await me(cur)){strip();say('أنت داخل بالفعل…');location.replace('/console');return}
  if(!t){stop();say('الدخول برابط المالك أو بكود الاسترجاع.');document.getElementById('recwrap').style.display='block';return}
  try{
    var r=await fetch('/api/auth/login-link',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({t:t})});
    var j=await r.json().catch(function(){return{}});
    if(!r.ok)throw new Error(j.error||('HTTP '+r.status));
    localStorage.setItem(K,j.token);strip();
    say('تم الدخول: '+(j.user&&j.user.role==='owner'?'المالك':(j.user&&j.user.name)||''));
    location.replace('/console');
  }catch(e){
    stop();say('الرابط انتهى أو مش صالح — اطلب رابط جديد من المالك.');
    document.getElementById('act').innerHTML='<span style="color:#9aa8c6;font-size:12px">'+String(e.message||"").slice(0,80)+'</span>';
  }
})();
</script></body></html>`;

// token rotation check 2026-12-09

// deploy smoke test 2026-12-09 (no behavior change)
