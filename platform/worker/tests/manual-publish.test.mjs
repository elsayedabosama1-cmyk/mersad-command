// نشر يدوي للوجهات اللي مالهاش API: معاينة المحتوى وتسجيل المنشور.
// الـD1 مزيّف: بيرد على الاستعلامات المعروفة ويسجّل اللي اتنفّذ.
import worker from '../src/index.js';

let role = 'owner';
let destRow = null;
let itemRow = null;
let insertError = null;
let approvalRow = null;
const inserted = [];

const db = {
  prepare(sql) {
    const st = { sql, args: [] };
    const finish = {
      async first() {
        if (sql.indexOf('FROM sessions s JOIN users u') >= 0) {
          return { id: 1, email: 'owner@example.com', name: 'Owner', role, active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
        }
        if (sql.indexOf('FROM destinations WHERE key') >= 0) return destRow;
        if (sql.indexOf('FROM content_items WHERE id') >= 0) return itemRow;
        if (sql.indexOf('FROM approvals WHERE item_id') >= 0) return approvalRow;
        return null;
      },
      async run() {
        if (sql.indexOf('INSERT INTO posts') >= 0) {
          if (insertError) throw new Error(insertError);
          inserted.push(st.args.slice());
          return { meta: { last_row_id: 7, changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
      async all() { return { results: [] }; },
    };
    return {
      bind(...args) { st.args = args; return finish; },
      first: finish.first,
      run: finish.run,
      all: finish.all,
    };
  },
};

// ensureInit/ensureModules بينادوا batch؛ الـD1 المزيّف بيرد بنجاح من غير أي تغيير.
db.batch = async (stmts) => stmts.map(() => ({ meta: { changes: 1 }, results: [] }));

const env = { DB: db, SESSION_DAYS: '30' };
const TOKEN = 'a'.repeat(64);
const call = (path, init) => worker.fetch(new Request('https://staging.example.com' + path, {
  ...init,
  headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
}), env, {});

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

// ١) مش مالك → ٤٠٣ على المسارين
role = 'editor';
let r = await call('/api/destinations/manual-preview?item_id=1');
check('preview غير المالك 403', r.status === 403);
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'grp-tagamoa', item_id: 1 }) });
check('publish غير المالك 403', r.status === 403);

role = 'owner';
// ٢) معاينة بترجع المحتوى
itemRow = { id: 1, title: 'عنوان', body: 'نص', status: 'draft', current_version: 3 };
r = await call('/api/destinations/manual-preview?item_id=1');
let j = await r.json();
check('preview 200 بالمحتوى', r.status === 200 && j.item && j.item.id === 1 && j.item.current_version === 3, j);
check('preview بلا موافقة → approved=false', j.approved === false, j);

// ٢ب) معاينة عنصر معتمد على إصداره الحالي
approvalRow = { id: 11 };
r = await call('/api/destinations/manual-preview?item_id=1');
j = await r.json();
check('preview مع موافقة → approved=true', r.status === 200 && j.approved === true, j);
approvalRow = null;

// ٣) صفحة فيسبوك مرفوضة ٤٠٠
destRow = { id: 1, key: 'fb-tagamoa', kind: 'facebook_page', name: 'صفحة' };
itemRow = { id: 1, current_version: 3 };
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'fb-tagamoa', item_id: 1 }) });
j = await r.json();
check('facebook_page 400', r.status === 400, { status: r.status, j });

// ٤) يوتيوب مرفوض ٤٠٠ كمان
destRow = { id: 2, key: 'yt-mirsad', kind: 'youtube', name: 'يوتيوب' };
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'yt-mirsad', item_id: 1 }) });
check('youtube 400', r.status === 400);

// ٥) جروب: تسجيل نشر ناجح بيرجع الصف
destRow = { id: 4, key: 'grp-tagamoa', kind: 'facebook_group', name: 'جروب' };
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'grp-tagamoa', item_id: 1, url: 'https://www.facebook.com/groups/x/posts/9' }) });
j = await r.json();
check('manual-publish 200 وid راجع', r.status === 200 && j.ok === true && j.id === 7 && j.key === 'grp-tagamoa', j);
check('الصف اتسجل بالإصدار الحالي وexternal_id فاضي', inserted.length === 1 && inserted[0][1] === 4 && inserted[0][2] === 3 && inserted[0][3] === null, inserted);

// ٦) رابط مش https → ٤٠٠
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'grp-tagamoa', item_id: 1, url: 'http://x.example' }) });
check('رابط http مرفوض 400', r.status === 400);

// ٧) من غير رابط مسموح (الجروبات مش بتدي رابط دايمًا)
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'grp-tagamoa', item_id: 1 }) });
check('من غير رابط 200', r.status === 200);

// ٨) قاعدة البيانات رفضت (مفيش موافقة) → ٤٠٩ مش ٥٠٠
insertError = 'destination requires approval for this version';
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'grp-tagamoa', item_id: 1 }) });
check('مفيش موافقة → 409', r.status === 409);
insertError = 'content item is frozen';
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'grp-tagamoa', item_id: 1 }) });
check('محتوى مجمّد → 409', r.status === 409);
insertError = null;

// ٩) وجهة مش موجودة → ٤٠٤
destRow = null;
r = await call('/api/destinations/manual-publish', { method: 'POST', body: JSON.stringify({ key: 'nope', item_id: 1 }) });
check('وجهة مش موجودة 404', r.status === 404);

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
