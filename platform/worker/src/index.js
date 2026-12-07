// MIRSAD PLATFORM — Cloudflare Worker + D1
// نفس قواعد المنصة: موافقة على نفس الإصدار قبل النشر، محتوى مجمّد لا يُنشر،
// سجل تدقيق، وإصدارات محتوى غير قابلة للتعديل (مفروضة في مخطط قاعدة البيانات).

const enc = new TextEncoder();
// حد Cloudflare Workers لتكرارات PBKDF2 هو 100000، وأي قيمة أعلى ترفض الطلب كله.
const ITER = 100000;
// جلسة طويلة للمالك على هاتفه: ستة أشهر، وتُجدَّد تلقائياً مع الاستخدام.
const SESSION_DAYS = 180;
const SESSION_MS = SESSION_DAYS * 24 * 3600 * 1000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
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


// ---------- التهيئة الأولى (self-init) ----------
// لا نطلب من المالك إعداد أسرار إضافية من الهاتف: إذا كانت القاعدة فارغة تماماً
// نطبّق المخطط والبذرة مرة واحدة عند أول طلب، ثم نتوقف. لا يُعاد أي شيء بعد ذلك.
const sqlBase = (env) => env.SQL_BASE || 'https://raw.githubusercontent.com/elsayedabosama1-cmyk/mersad-command/platform-dev/platform/d1/';
const grabSql = async (env, f) => {
  const r = await fetch(sqlBase(env) + f, { cf: { cacheTtl: 60 } });
  if (!r.ok) throw new Error('fetch failed ' + f + ' ' + r.status);
  return await r.text();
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
const applySchemaAndSeed = async (env) => {
  // D1 does not support CREATE TRIGGER (its parser reads the trigger body's BEGIN as a
  // transaction statement and refuses). The invariants those triggers express are enforced
  // in the service layer; here we skip them and report how many were skipped.
  const all = splitSql(await grabSql(env, '001_schema.sql'));
  const triggers = all.filter((s) => /^create\s+trigger/i.test(s));
  const schema = all.filter((s) => !/^create\s+trigger/i.test(s));
  for (let i = 0; i < schema.length; i += 40) {
    await env.DB.batch(schema.slice(i, i + 40).map((s) => env.DB.prepare(s)));
  }
  const have = await env.DB.prepare('SELECT count(*) AS n FROM content_items').first();
  let seeded = 0;
  if (!have || !have.n) {
    const seed = splitSql(await grabSql(env, '002_seed.sql'));
    for (let i = 0; i < seed.length; i += 40) {
      await env.DB.batch(seed.slice(i, i + 40).map((s) => env.DB.prepare(s)));
    }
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
  } catch (_) {
    const r = await applySchemaAndSeed(env);
    INIT_DONE = true;
    return r;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      if (path.startsWith('/api/') && env.DB) {
        try { await ensureInit(env); } catch (e) { return json({ error: 'init failed', detail: String(e && e.message || e) }, 500); }
      }

      if (path === '/' || path === '/index.html') return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });

      // صفحة الرابط المباشر: لا تفعل شيئاً بنفسها، فقط تبدّل الرمز بجلسة ثم تدخل.
      if (path === '/login')
        return new Response(LOGIN_PAGE, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
          },
        });

      if (path === '/api/health') {
        if (!env.DB) return json({ ok: false, error: 'd1_binding_missing', fix: 'add a D1 binding named DB pointing to mirsad_db, then reload' }, 500);
        const c = async (sql) => (await env.DB.prepare(sql).first()).n;
        return json({
          ok: true,
          db: 'd1',
          counts: {
            users: await c('SELECT count(*) AS n FROM users'),
            destinations: await c('SELECT count(*) AS n FROM destinations'),
            sources: await c('SELECT count(*) AS n FROM sources'),
            items: await c('SELECT count(*) AS n FROM content_items'),
            audit: await c('SELECT count(*) AS n FROM audit_log'),
          },
        });
      }

      let body = {};
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
        body = await request.json().catch(() => ({}));
      }

      if (path === '/api/bootstrap' && method === 'POST') {
        const expected = env.SETUP_KEY || '';
        if (expected && String(body.key || '') !== expected) throw new Error('invalid setup key');
        const r = await applySchemaAndSeed(env);
        const items = await env.DB.prepare('SELECT count(*) AS n FROM content_items').first();
        return json({ ok: true, schema: r.schema, seeded: r.seeded, items: items.n });
      }

      if (path === '/api/setup' && method === 'POST') {
        const expected = env.SETUP_KEY || '';
        if (expected && String(body.key || '') !== expected) throw new Error('invalid setup key');
        const email = String(body.email || '').trim().toLowerCase();
        const owner = await env.DB.prepare("SELECT * FROM users WHERE lower(email) = ? AND role = 'owner'").bind(email).first();
        if (!owner) throw new Error('owner not found');
        if (owner.password_hash) throw new Error('owner already has a password');
        const hash = await hashPassword(String(body.password || ''));
        await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(hash, owner.id).run();
        await audit(env, owner.email, 'auth.setup', 'users', owner.id);
        return json({ ok: true });
      }

      // تبديل رمز الرابط بجلسة. آمن للتكرار: كل فتح يفتح جلسة سليمة، ولا يُستهلك الرمز.
      if (path === '/api/auth/login-link' && method === 'POST') {
        await ensureLinksTable(env);
        const raw = String(body.t || '').trim();
        if (!LINK_RE.test(raw)) return json({ error: 'invalid or revoked link' }, 401);
        const link = await env.DB.prepare('SELECT * FROM login_links WHERE token_hash = ?')
          .bind(await sha256hex(raw))
          .first();
        if (!link || link.revoked_at) return json({ error: 'invalid or revoked link' }, 401);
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

      if (path === '/api/sessions' && method === 'POST') {
        const email = String(body.email || '').trim().toLowerCase();
        const user = await env.DB.prepare('SELECT * FROM users WHERE lower(email) = ?').bind(email).first();
        if (!user || !user.active || !(await verifyPassword(user.password_hash, String(body.password || '')))) {
          return json({ error: 'invalid credentials' }, 401);
        }
        const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
        const expires = new Date(Date.now() + SESSION_MS).toISOString();
        await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)')
          .bind(await sha256hex(token), user.id, expires)
          .run();
        await audit(env, user.email, 'auth.login', 'users', user.id);
        return json({ token, expires_at: expires, session_days: SESSION_DAYS, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
      }

      // كل ما يلي يتطلب جلسة
      const auth = await userFromRequest(env, request);
      if (!auth) return json({ error: 'authentication required' }, 401);
      const me = auth.user;

      if (path === '/api/me' && method === 'GET') return json({ user: me, session_expires_at: me.expires_at, session_days: SESSION_DAYS });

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
        return json({ ok: true, id, url: `${url.origin}/login?t=${raw}`, label, expires: 'never', revoke_with: `POST /api/admin/login-links/${id}/revoke` }, 201);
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
        const current = String(body.current || '');
        const next = String(body.next || '');
        const full = await env.DB.prepare('SELECT id, email, password_hash FROM users WHERE id = ?').bind(me.id).first();
        if (!full || !(await verifyPassword(full.password_hash, current))) return json({ error: 'current password is wrong' }, 403);
        if (next.length < 10) return json({ error: 'new password must be at least 10 characters' }, 400);
        await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(next), me.id).run();
        await audit(env, me.email, 'auth.password', 'users', me.id);
        return json({ ok: true, sessions_kept: true });
      }

      if (path === '/api/sessions' && method === 'DELETE') {
        await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(auth.tokenHash).run();
        await audit(env, me.email, 'auth.logout', 'users', me.id);
        return json({ ok: true });
      }

      if (path === '/api/destinations' && method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT key, name, kind, publish_mode, approval_required, content_review, notifications, scheduling, active FROM destinations ORDER BY id'
        ).all();
        return json({ destinations: results });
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
        for (let i = 0; i < stmts.length; i += 40) {
          await env.DB.batch(stmts.slice(i, i + 40).map((s) => env.DB.prepare(s.sql).bind(...s.args)));
        }
        await audit(env, me.email, 'content.sync', 'content_items', items.length, `sources ${sources.length} destinations ${dests.length}`);
        const t = async (sql) => (await env.DB.prepare(sql).first()).n;
        return json({
          ok: true,
          statements: stmts.length,
          payload: { items: items.length, sources: sources.length, destinations: dests.length },
          totals: { items: await t('SELECT count(*) AS n FROM content_items'), sources: await t('SELECT count(*) AS n FROM sources'), destinations: await t('SELECT count(*) AS n FROM destinations') },
        });
      }

      if (path === '/api/items' && method === 'GET') {
        const q = (url.searchParams.get('q') || '').trim();
        const limit = Math.min(Number(url.searchParams.get('limit') || 100) || 100, 500);
        const cols = 'id, kind, title, status, current_version, source_name, source_url, observed_at';
        const stmt = q
          ? env.DB.prepare(`SELECT ${cols} FROM content_items WHERE title LIKE ? OR body LIKE ? OR source_name LIKE ? ORDER BY id DESC LIMIT ?`)
              .bind(`%${q}%`, `%${q}%`, `%${q}%`, limit)
          : env.DB.prepare(`SELECT ${cols} FROM content_items ORDER BY id DESC LIMIT ?`).bind(limit);
        const { results } = await stmt.all();
        return json({ items: results, query: q || null, limit });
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

      if ((m = path.match(/^\/api\/items\/(\d+)\/publish$/)) && method === 'POST') {
        if (!['owner', 'editor'].includes(me.role)) return json({ error: `role ${me.role} cannot publish` }, 403);
        const id = Number(m[1]);
        const item = await env.DB.prepare('SELECT * FROM content_items WHERE id = ?').bind(id).first();
        if (!item) return json({ error: 'item not found' }, 404);
        if (item.status === 'frozen') return json({ error: 'item is frozen' }, 409);
        const dest = await env.DB.prepare('SELECT * FROM destinations WHERE id = ?').bind(Number(body.destinationId)).first();
        if (!dest) return json({ error: 'destination not found' }, 404);
        if (!dest.active) return json({ error: 'destination is not active' }, 409);
        if (dest.publish_mode === 'draft_only') return json({ error: 'destination is draft only' }, 409);
        if (dest.approval_required === 1) {
          const ok = await env.DB.prepare("SELECT 1 AS ok FROM approvals WHERE item_id = ? AND version = ? AND decision = 'approved'")
            .bind(id, item.current_version)
            .first();
          if (!ok) return json({ error: 'approval required for the current version' }, 409);
        }
        const r = await env.DB.prepare('INSERT INTO posts (item_id, destination_id, version, published_by) VALUES (?,?,?,?)')
          .bind(id, dest.id, item.current_version, me.id)
          .run();
        await env.DB.prepare('UPDATE content_items SET status = ?, updated_at = ? WHERE id = ?').bind('published', now(), id).run();
        await audit(env, me.email, 'content.publish', 'content_items', id, dest.key);
        return json({ postId: r.meta.last_row_id }, 201);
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

      if ((m = path.match(/^\/api\/audit\/([a-z_]+)\/([^/]+)$/)) && method === 'GET') {
        const { results } = await env.DB.prepare('SELECT at, actor, action, entity, entity_id FROM audit_log WHERE entity = ? AND entity_id = ? ORDER BY id')
          .bind(m[1], m[2])
          .all();
        return json({ entries: results });
      }

      return json({ error: 'not found' }, 404);
    } catch (err) {
      const msg = String(err.message || err);
      const status = /invalid credentials/.test(msg) ? 401 : /not found/.test(msg) ? 404 : /already has a password|invalid setup key|disabled/.test(msg) ? 409 : 400;
      return json({ error: msg }, status);
    }
  },
};

const PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>MIRSAD PLATFORM</title>
<style>
:root{--gold:#d9a93a;--navy:#0a1428;--card:#12203d;--ln:#243a66;--tx:#eef1fa;--mut:#9aa8c6}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(120% 60% at 50% 0,#14305f 0,#0a1428 60%);color:var(--tx);font-family:"IBM Plex Sans Arabic","Noto Sans Arabic",system-ui,sans-serif;padding:18px 14px 40px;min-height:100vh}
h1{font-size:20px;margin:6px 0 2px}.sub{color:var(--mut);font-size:13px;margin:0 0 16px}
.card{background:var(--card);border:1px solid var(--ln);border-radius:14px;padding:14px;margin:0 0 12px}
label{display:block;font-size:13px;color:var(--mut);margin:10px 0 4px}
input{width:100%;padding:12px;border-radius:10px;border:1px solid var(--ln);background:#0d1b33;color:var(--tx);font:inherit}
button{width:100%;margin-top:14px;padding:13px;border-radius:10px;border:1px solid var(--gold);background:var(--gold);color:#0b1426;font:700 15px inherit;cursor:pointer}
.badge{display:inline-block;border:1px solid var(--gold);color:var(--gold);border-radius:99px;padding:3px 10px;font-size:12px}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.t{background:#0f1c36;border:1px solid var(--ln);border-radius:12px;padding:10px}
.t b{display:block;font-size:20px;color:var(--gold)}.t span{font-size:12px;color:var(--mut)}
ul{list-style:none;margin:0;padding:0}li{padding:8px 0;border-bottom:1px solid #1b2b4c;font-size:13px}
li small{display:block;color:var(--mut);font-size:12px;margin-top:2px}
.err{color:#ff9a9a;font-size:13px;margin-top:10px}
</style></head><body>
<div class="badge">MIRSAD PLATFORM</div>
<h1>منصة مرصد</h1>
<p class="sub" id="sub">تسجيل الدخول بحسابك</p>
<div class="card" id="auth">
  <label>البريد الإلكتروني</label><input id="email" type="email" autocomplete="username" dir="ltr">
  <label>كلمة السر</label><input id="password" type="password" autocomplete="current-password">
  <button id="go">دخول</button>
  <div class="err" id="err"></div>
</div>
<div id="out"></div>
<script>
const K='mersad_token';
const $=(s)=>document.querySelector(s);
const esc=(s)=>String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
async function api(p,opt={}){const t=localStorage.getItem(K);const r=await fetch(p,{...opt,headers:{...(opt.body?{'content-type':'application/json'}:{}),...(t?{authorization:'Bearer '+t}:{}),...opt.headers}});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j}
const setupKey=new URLSearchParams(location.search).get('k');
if(setupKey){$('#sub').textContent='التهيئة الأولى: عيّن كلمة سر المالك';$('#go').textContent='حفظ كلمة السر';$('#go').dataset.setup='1'}
$('#go').onclick=async()=>{try{
  $('#err').textContent='';
  if($('#go').dataset.setup){
    await api('/api/setup',{method:'POST',body:JSON.stringify({key:setupKey,email:$('#email').value.trim(),password:$('#password').value})});
    history.replaceState({},'',location.pathname);delete $('#go').dataset.setup;$('#go').textContent='دخول';$('#sub').textContent='تم تعيين كلمة السر. ادخل الآن.';
    return;
  }
  const r=await api('/api/sessions',{method:'POST',body:JSON.stringify({email:$('#email').value.trim(),password:$('#password').value})});
  localStorage.setItem(K,r.token);$('#auth').style.display='none';$('#sub').textContent='مرحبًا، '+r.user.name+' — '+(r.user.role==='owner'?'المالك':r.user.role);load();
}catch(e){$('#err').textContent=e.message}};
async function load(){
  if(!localStorage.getItem(K))return;
  try{
    const h=await api('/api/health');const d=await api('/api/destinations');const it=await api('/api/items');
    $('#out').innerHTML='<div class="card"><div class="grid">'+
      '<div class="t"><b>'+h.counts.items+'</b><span>عنصر محتوى</span></div>'+
      '<div class="t"><b>'+h.counts.destinations+'</b><span>وجهة</span></div>'+
      '<div class="t"><b>'+h.counts.sources+'</b><span>مصدر</span></div>'+
      '<div class="t"><b>'+h.counts.audit+'</b><span>سجل تدقيق</span></div>'+
      '</div></div>'+
      '<div class="card"><div class="sub">الوجهات</div><ul>'+d.destinations.map(x=>'<li>'+esc(x.name)+'<small>'+esc(x.kind)+' · '+(x.approval_required?'🔒 موافقة مطلوبة':'نشر مباشر')+'</small></li>').join('')+'</ul></div>'+
      '<div class="card"><div class="sub">أحدث المحتوى</div><ul>'+it.items.slice(0,12).map(x=>'<li>'+esc(x.title).slice(0,120)+'<small>'+esc(x.source_name||'غير متاح')+' · '+esc(x.status)+'</small></li>').join('')+'</ul></div>';
  }catch(e){$('#out').innerHTML='<div class="card err">'+esc(e.message)+'</div>'}
}
if(localStorage.getItem(K)){$('#auth').style.display='none';load()}
</script></body></html>`;

// صفحة الرابط المباشر. لا شيء يُطلب من الخارج: كل شيء من نفس النطاق.
// بعد نجاح التبديل يُمسح الرمز من شريط العنوان حتى لا يبقى في تاريخ المتصفح.
const LOGIN_PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>دخول المالك — منصة مرصد</title>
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
<h1>منصة مرصد</h1>
<p id="msg">جارٍ الدخول…</p>
<div class="spin" id="spin"></div>
<div id="act" style="margin-top:14px"></div>
</div>
<script>
var K='mersad_token',q=new URLSearchParams(location.search),t=q.get('t');
function say(s){document.getElementById('msg').textContent=s}
function stop(){var s=document.getElementById('spin');if(s)s.remove()}
function strip(){try{history.replaceState({},'','/login')}catch(e){}}
async function me(tok){try{var r=await fetch('/api/me',{headers:{authorization:'Bearer '+tok}});return r.ok}catch(e){return false}}
(async function(){
  var cur=localStorage.getItem(K);
  if(cur&&await me(cur)){strip();say('أنت داخل بالفعل…');location.replace('/');return}
  if(!t){stop();say('الرابط غير مكتمل: الرمز ناقص.');document.getElementById('act').innerHTML='<a href="/">فتح صفحة الدخول</a>';return}
  try{
    var r=await fetch('/api/auth/login-link',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({t:t})});
    var j=await r.json().catch(function(){return{}});
    if(!r.ok)throw new Error(j.error||('HTTP '+r.status));
    localStorage.setItem(K,j.token);strip();
    say('تم الدخول: '+(j.user&&j.user.role==='owner'?'المالك':(j.user&&j.user.name)||''));
    location.replace('/');
  }catch(e){
    stop();say('تعذّر الدخول من هذا الرابط: '+e.message);
    document.getElementById('act').innerHTML='<a href="/">فتح صفحة الدخول بكلمة السر</a>';
  }
})();
</script></body></html>`;
