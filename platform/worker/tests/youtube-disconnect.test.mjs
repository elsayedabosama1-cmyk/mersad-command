// مسار فصل حساب جوجل: سياسة الخصوصية بتوعد إن التوكن بيتمسح أول ما تفصل الحساب،
// فالاختبار ده بيتأكد إن المسار موجود، محمي بالجلسة والمالك، وبيمسح المفاتيح فعلًا.
import worker from '../src/index.js';

const SESSION = 'a'.repeat(64);
const deleted = [];
let auditRows = 0;
let delSql = '';

const db = {
  prepare(sql) {
    const st = { sql };
    const finish = {
      async first() {
        if (sql.indexOf('FROM sessions s JOIN users u') >= 0) {
          return { id: 1, email: 'owner@example.com', name: 'Owner', role: 'owner', active: 1, expires_at: new Date(Date.now() + 86400000).toISOString() };
        }
        if (sql.indexOf('FROM sessions') >= 0) return { user_id: 1, expires_at: new Date(Date.now() + 86400000).toISOString() };
        return null;
      },
      async run() {
        if (sql.indexOf('DELETE FROM app_settings') === 0) {
          delSql = sql;
          deleted.push('app_settings');
          return { meta: { changes: 5 } };
        }
        if (sql.indexOf('INSERT INTO audit_log') === 0 || sql.indexOf('audit_log') >= 0) auditRows++;
        return { meta: { changes: 1 } };
      },
      async all() { return { results: [] }; },
    };
    return { bind() { return finish; }, first: finish.first, run: finish.run, all: finish.all };
  },
  async batch(stmts) { return stmts.map(() => ({ meta: { changes: 1 }, results: [] })); },
};
const env = { DB: db };
const post = (p, tok) => worker.fetch(new Request('https://staging.example.com' + p, {
  method: 'POST',
  headers: tok ? { authorization: 'Bearer ' + tok } : {},
}), env, {});

let pass = 0, fail = 0;
const check = (n, ok, extra) => { if (ok) { pass++; console.log('ok   ' + n); } else { fail++; console.log('FAIL ' + n + ' :: ' + JSON.stringify(extra)); } };

let r = await post('/api/youtube/disconnect');
check('من غير جلسة → 401', r.status === 401, r.status);

r = await post('/api/youtube/disconnect', SESSION);
const j = await r.json().catch(() => ({}));
check('بجلسة المالك → 200', r.status === 200, r.status);
check('بيرجع عدد المفاتيح الممسوحة', j.ok === true && Array.isArray(j.deleted_keys) && j.deleted_keys.length === 5, j);
check('بيمسح التوكن فعلًا (SQL DELETE على app_settings)', deleted.length === 1 && /DELETE FROM app_settings WHERE key IN \(\?,\?,\?,\?,\?\)/.test(delSql), delSql);
check('بيسجل الحدث في التدقيق', auditRows >= 1, auditRows);
check('المفاتيح المستهدفة فيها refresh_token', String(j.deleted_keys).indexOf('youtube_refresh_token') >= 0, j.deleted_keys);

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
