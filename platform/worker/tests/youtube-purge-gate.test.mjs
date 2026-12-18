// مسح توكن يوتيوب من القاعدة: ما يتنفذش غير بعد إثبات إن السر شغال، ولو القراءة
// وقفت بعد المسح بيرجّع التوكن مكانه.
import worker from '../src/index.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const state = { dbToken: 'db-refresh-token', deleted: 0, restored: 0, fetchMode: 'ok', failBackupRead: false, googleCalls: 0 };

function makeDb() {
  return {
    prepare(sql) {
      const args = [];
      const fin = {
        async first() {
          if (/FROM sessions s JOIN users u/.test(sql)) return { id: 1, email: 'o@e.com', name: 'O', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
          if (/FROM app_settings WHERE key = 'youtube_refresh_token'/.test(sql)) {
            if (state.failBackupRead) throw new Error('D1_ERROR: backup read failed');
            return state.dbToken ? { value: state.dbToken } : null;
          }
          // توكن وصول مخزّن ساري (لو الحالة محدّداه): بنستخدمه بس لو force مش مطلوبة.
          if (/FROM app_settings WHERE key/.test(sql)) {
            if (!state.cachedAccess) return null;
            if (args[0] === 'youtube_access_token') { state.cachedServed = (state.cachedServed || 0) + 1; return { value: state.cachedAccess }; }
            if (args[0] === 'youtube_access_exp') return { value: String(Math.floor(Date.now() / 1000) + 1800) };
            return null;
          }
          return null;
        },
        async all() { return { results: [], meta: { rows_read: 1 } }; },
        async run() {
          if (/DELETE FROM app_settings WHERE key = 'youtube_refresh_token'/.test(sql)) { state.deleted++; state.dbToken = null; return { meta: { changes: 1 } }; }
          if (/INSERT OR REPLACE INTO app_settings/.test(sql) && args[0] === 'youtube_refresh_token') { state.restored++; state.dbToken = args[1]; return { meta: { changes: 1 } }; }
          return { meta: { changes: 1 } };
        },
      };
      return { bind(...a) { args.length = 0; args.push(...a); return fin; }, first: fin.first, all: fin.all, run: fin.run };
    },
    async batch(stmts) { return stmts.map(() => ({ results: [], meta: { changes: 0 } })); },
  };
}

const ctx = { waitUntil: (p) => { if (p && p.catch) p.catch(() => {}); } };
const call = (env) => worker.fetch(new Request('https://example.com/api/admin/youtube/purge-db-token', {
  method: 'POST',
  headers: { authorization: 'Bearer ' + 'a'.repeat(64), 'content-type': 'application/json' },
  body: '{}',
}), env, ctx);

const originalFetch = globalThis.fetch;
function mockGoogle(behaviour) {
  globalThis.fetch = async () => {
    state.googleCalls++;
    if (behaviour === 'reject') return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) };
    if (behaviour === 'ok-then-reject') {
      state.calls = (state.calls || 0) + 1;
      if (state.calls > 1) return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) };
    }
    return { ok: true, status: 200, json: async () => ({ access_token: 'ya29.test', expires_in: 3600 }) };
  };
}

// ---------- ١) سر غير شغال: مفيش مسح ----------
state.deleted = 0; state.restored = 0; state.calls = 0;
mockGoogle('reject');
let r = await call({ DB: makeDb(), YOUTUBE_REFRESH_TOKEN: 'bad-secret', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec' });
let body = await r.json().catch(() => ({}));
check('سر مش شغال → 409 secret_not_working', r.status === 409 && body.code === 'secret_not_working', { status: r.status, body });
check('ومفيش أي مسح حصل', state.deleted === 0 && state.dbToken === 'db-refresh-token', { deleted: state.deleted });

// ---------- ٢) سر شغال: مسح + تأكيد بعده ----------
state.deleted = 0; state.restored = 0; state.calls = 0;
mockGoogle('ok');
r = await call({ DB: makeDb(), YOUTUBE_REFRESH_TOKEN: 'good-secret', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec' });
body = await r.json().catch(() => ({}));
check('سر شغال → 200 والصف اتمسح', r.status === 200 && body.ok === true && state.deleted === 1, { status: r.status, body, deleted: state.deleted });
check('الرد بيقول إن التحقق بعد المسح نجح', body.verified_after_purge === true, body);
check('مفيش إعادة للتوكن في الحالة السليمة', state.restored === 0, state.restored);

// ---------- ٣) القراءة وقفت بعد المسح: يرجع التوكن ----------
state.dbToken = 'db-refresh-token'; state.deleted = 0; state.restored = 0; state.calls = 0;
mockGoogle('ok-then-reject');
r = await call({ DB: makeDb(), YOUTUBE_REFRESH_TOKEN: 'good-secret', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec' });
body = await r.json().catch(() => ({}));
check('فشل بعد المسح → 500 post_check_failed', r.status === 500 && body.code === 'post_check_failed', { status: r.status, body });
check('التوكن اترجّع للقاعدة', state.restored === 1 && state.dbToken === 'db-refresh-token', { restored: state.restored, dbToken: state.dbToken });
check('الرد بيقول إنه رجّعه', body.restored === true, body);

// ---------- ٤) قراءة النسخة الاحتياطية فشلت: مفيش مسح ----------
state.dbToken = 'db-refresh-token'; state.deleted = 0; state.restored = 0; state.calls = 0; state.failBackupRead = true;
mockGoogle('ok');
r = await call({ DB: makeDb(), YOUTUBE_REFRESH_TOKEN: 'good-secret', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec' });
body = await r.json().catch(() => ({}));
check('فشل قراءة النسخة الاحتياطية → 500 backup_unreadable', r.status === 500 && body.code === 'backup_unreadable', { status: r.status, body });
check('ومفيش مسح خالص', state.deleted === 0 && state.dbToken === 'db-refresh-token', { deleted: state.deleted });
state.failBackupRead = false;

// ---------- ٥) force:true بتتحقق من جوجل حتى لو فيه توكن وصول مخزّن ----------
state.dbToken = 'db-refresh-token'; state.deleted = 0; state.googleCalls = 0;
mockGoogle('ok');
r = await call({ DB: makeDb(), YOUTUBE_REFRESH_TOKEN: 'good-secret', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec' });
body = await r.json().catch(() => ({}));
check('التحقق القبلي بينادي جوجل (مش بياخد توكن مخزّن)', state.googleCalls >= 2, { googleCalls: state.googleCalls });
check('والرد بيقول إن الفحص حقيقي وإجباري', body.pre_check === 'google_refresh_ok' && body.forced === true, body);

// ---------- ٦) مفيش صف أصلًا: مفيش حاجة تتمسح ----------
state.dbToken = null; state.deleted = 0;
mockGoogle('ok');
r = await call({ DB: makeDb(), YOUTUBE_REFRESH_TOKEN: 'good-secret', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec' });
body = await r.json().catch(() => ({}));
check('مفيش صف → 200 nothing_to_purge ومفيش DELETE', r.status === 200 && body.nothing_to_purge === true && state.deleted === 0, { status: r.status, body, deleted: state.deleted });
state.dbToken = 'db-refresh-token';

// ---------- ٧) force:true بتتجاهل توكن وصول مخزّن ساري ----------
state.dbToken = 'db-refresh-token'; state.deleted = 0; state.googleCalls = 0; state.cachedAccess = 'ya29.cached-and-valid';
mockGoogle('ok');
r = await call({ DB: makeDb(), YOUTUBE_REFRESH_TOKEN: 'good-secret', YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec' });
body = await r.json().catch(() => ({}));
// إثبات مباشر: التوكن المخزّن كان ساري وموجود في القاعدة لو حد قراه،
// والكود ما قراهوش خالص واتحقق من جوجل.
const servedDuringPurge = state.cachedServed || 0;
const probe = await makeDb().prepare('SELECT value FROM app_settings WHERE key = ?').bind('youtube_access_token').first();
check('التوكن المخزّن الساري موجود في القاعدة', !!probe && probe.value === 'ya29.cached-and-valid', probe);
check('force ما قرأتش التوكن المخزّن خالص أثناء الطلب', servedDuringPurge === 0, { servedDuringPurge });
check('وجوجل اتنادت بدلًا منه', state.googleCalls >= 1, { googleCalls: state.googleCalls });
check('والمسح تم بعد تحقق حقيقي', r.status === 200 && body.verified_after_purge === true, { status: r.status, body });
state.cachedAccess = null;

// ---------- ٨) بدون سر: مفيش مسح من الأساس ----------
state.dbToken = 'db-refresh-token'; state.deleted = 0;
r = await call({ DB: makeDb() });
body = await r.json().catch(() => ({}));
check('بدون سر → 409 secret_missing', r.status === 409 && body.code === 'secret_missing', { status: r.status, body });
check('ومفيش مسح', state.deleted === 0, state.deleted);

globalThis.fetch = originalFetch;
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
