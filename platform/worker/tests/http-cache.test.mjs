// مفتاح كاش الحافة: عزل المستخدمين، تطبيع المعاملات (بدون fresh)، وإبطال الكاش بعد الكتابة.
import { cacheKeyUrl, normalizeSearch, userKey, purgeUserCache, currentGen, CACHE_PATHS } from '../src/http-cache.js';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const A = 'Bearer aaa111';
const B = 'Bearer bbb222';

// ---------- ٣) العزل ----------
const ka = await cacheKeyUrl('/api/ops', '', A);
const kb = await cacheKeyUrl('/api/ops', '', B);
check('مستخدمين مختلفين = مفتاحين مختلفين', ka !== kb, { ka, kb });
check('المفتاح فيه بصمة المستخدم مش التوكن نفسه', ka.indexOf('aaa111') < 0 && ka.indexOf('__u=') > 0, ka);

// ألف توكن مختلف: لازم ألف مفتاح مختلف، مفيش تصادم
const keys = new Set();
for (let i = 0; i < 1000; i++) keys.add(await cacheKeyUrl('/api/ops', '', 'Bearer tok-' + i));
check('١٠٠٠ توكن → ١٠٠٠ مفتاح (مفيش تصادم)', keys.size === 1000, keys.size);

// إثبات إن الطريقة القديمة (DJB2 ٣٢ بت) بتصطدم فعلًا، والجديدة لأ
const djb2 = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h; };
const seen = new Map();
let collA = null, collB = null;
for (let i = 0; i < 400000 && !collA; i++) {
  const tok = 'Bearer u' + i.toString(36);
  const h = djb2(tok);
  if (seen.has(h)) { collA = seen.get(h); collB = tok; } else seen.set(h, tok);
}
check('لقينا تصادم في الطريقة القديمة (DJB2)', !!collA, { collA, collB });
if (collA) {
  const oldA = 'https://d1cache.internal/api/ops?k=' + djb2(collA);
  const oldB = 'https://d1cache.internal/api/ops?k=' + djb2(collB);
  check('الطريقة القديمة بتدي نفس المفتاح لتوكنين مختلفين', oldA === oldB, { oldA, oldB });
  const newA = await cacheKeyUrl('/api/ops', '', collA);
  const newB = await cacheKeyUrl('/api/ops', '', collB);
  check('الطريقة الجديدة بتفضل تفرّق بينهم', newA !== newB, { newA, newB });
}

// مفيش تصريح = مفيش كاش
check('بدون تصريح مفيش مفتاح', (await cacheKeyUrl('/api/ops', '', '')) === null, await cacheKeyUrl('/api/ops', '', ''));
check('userKey بدون تصريح null', (await userKey('')) === null);

// ---------- ٤) fresh مش جزء من المفتاح ----------
check('fresh بيتشال من التطبيع', normalizeSearch('?a=1&fresh=1&b=2') === normalizeSearch('?b=2&a=1'), normalizeSearch('?a=1&fresh=1&b=2'));
check('ترتيب المعاملات ما بيفرقش', normalizeSearch('?b=2&a=1') === normalizeSearch('?a=1&b=2'), normalizeSearch('?b=2&a=1'));
const kPlain = await cacheKeyUrl('/api/ops', '?limit=5', A);
const kFresh = await cacheKeyUrl('/api/ops', '?limit=5&fresh=1', A);
check('fresh=1 بيحسب نفس مفتاح القراءة العادي', kPlain === kFresh, { kPlain, kFresh });
check('المعاملات التانية بتفرق', (await cacheKeyUrl('/api/ops', '?limit=6', A)) !== kPlain);

// ---------- ٥) الإبطال بعد الكتابة ----------
const store = new Map();
const fakeCache = {
  async match(req) { const v = store.get(req.url); return v ? new Response(v) : undefined; },
  async put(req, res) { store.set(req.url, await res.text()); },
  async delete(req) { const had = store.has(req.url); store.delete(req.url); return had; },
};
const put = async (auth, path, q, body) => { const u = await cacheKeyUrl(path, q, auth); store.set(u, body); return u; };
const uA = await put(A, '/api/ops', '', '{"who":"A"}');
const uB = await put(B, '/api/ops', '', '{"who":"B"}');
check('قبل الإبطال: كاش المستخدم أ موجود', store.has(uA), [...store.keys()]);
const n = await purgeUserCache(fakeCache, A, ['/api/ops', '/api/health']);
check('الإبطال مسح مفاتيح المستخدم أ', !store.has(uA), [...store.keys()]);
check('وما لمسش كاش مستخدم تاني', store.has(uB), [...store.keys()]);
check('الإبطال رجّع عدد المفاتيح اللي حاول يمسحها (جيل + مسارين)', n === 3, n);
check('قائمة المسارات فيها ops وhealth', CACHE_PATHS.indexOf('/api/ops') >= 0 && CACHE_PATHS.indexOf('/api/health') >= 0);

// بعد الإبطال: قراءة المستخدم أ بترجع MISS (بتقرا من القاعدة) والمستخدم ب لسه HIT
// الجيل: مفتاح القراءة بعد الإبطال مختلف، فالمخزّن القديم مبقاش بيتخدم
const genA = await currentGen(fakeCache, A);
check('الجيل اتزوّد بعد الإبطال', genA !== '0', genA);
const keyWithGen = await cacheKeyUrl('/api/ops', '', A, genA);
check('مفتاح القراءة بعد الإبطال مختلف عن القديم', keyWithGen !== uA, { keyWithGen, uA });
const missA = await fakeCache.match(new Request(await cacheKeyUrl('/api/ops', '', A, genA)));
const hitB = await fakeCache.match(new Request(await cacheKeyUrl('/api/ops', '', B)));
check('بعد الإبطال: أ MISS', missA === undefined, missA && 'hit');
check('بعد الإبطال: ب لسه HIT', !!hitB, hitB && 'hit');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
