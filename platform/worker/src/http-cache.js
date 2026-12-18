// مفتاح كاش الحافة: عزل المستخدمين بمفتاح مش قابل للتصادم، وتطبيع الاستعلام، وإبطال الكاش بعد الكتابة.
//
// ليه الملف ده منفصل: المفتاح والإبطال منطق نقي وقابل للاختبار من غير Worker ومن غير كاش حقيقي.
//
// قرارات التصميم:
//   - العزل بـSHA-256 على هيدر التصريح كامل (مش hash ضعيف زي DJB2 اللي ٣٢ بت وبالتالي
//     بيصطدم: توكنين مختلفين ممكن يطلعوا نفس المفتاح فيشوف مستخدم بيانات مستخدم تاني).
//     SHA-256 هنا للتقسيم مش للسرية: التوكن نفسه ما بيتخزنش، اللي بيتخزن بصمته.
//   - مفيش تصريح = مفيش كاش خالص. مفتاح من غير هوية معناه خلط مستخدمين، فبنرفض التخزين.
//   - مفتاح الكاش بيتحسب من غير `fresh`: `?fresh=1` بيتخطى القراءة من الكاش، بس لازم
//     يكتب تحت نفس مفتاح القراءة العادي، وإلا كل طلب fresh كان هيعمل نسخة كاش جديدة.
//   - الإبطال بعد الكتابة بـ«جيل» لكل مستخدم: مفتاح الكاش فيه رقم جيل، وأي كتابة ناجحة
//     بتزوّد الجيل، فكل مفاتيح المستخدم القديمة بتبقى غير قابلة للوصول فورًا (بأي معاملات)
//     من غير ما نعرف نعدّدها. الجيل نفسه بيتقرا من كاش الحافة، فمفيش أي قراءة زيادة على D1.
//     باقي المستخدمين جيلهم ما بيتغيرش، فبيشوفوا التغيير بعد انتهاء المدة (٩٠–٣٠٠ ثانية)
//     لأن الكاش الافتراضي مفيهوش مسح شامل.
export const CACHE_PATHS = [
  '/api/dashboard', '/api/news', '/api/forecast', '/api/items', '/api/intel',
  '/api/console', '/api/ops', '/api/health', '/api/platform', '/api/youtube.json',
];

// ترتيب ثابت للمعاملات + شيل `fresh` عشان نفس الطلب يدّي نفس المفتاح دايمًا.
export function normalizeSearch(search) {
  const p = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  p.delete('fresh');
  const pairs = [];
  for (const [k, v] of p) pairs.push([k, v]);
  pairs.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : (a[0] < b[0] ? -1 : 1)));
  return pairs.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
}

// بصمة المستخدم: SHA-256 على هيدر التصريح كامل (النوع + التوكن)، أول ٣٢ حرف hex.
// بترجع null لو مفيش تصريح أو لو التشفير مش متاح — وفي الحالتين مفيش كاش.
export async function userKey(auth) {
  const raw = String(auth || '').trim();
  if (!raw) return null;
  const subtle = (typeof crypto !== 'undefined' && crypto && crypto.subtle) ? crypto.subtle : null;
  if (!subtle) return null;
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 32);
}

const CACHE_ORIGIN = 'https://d1cache.internal';
export const GEN_PATH = '/__gen';

// رابط المفتاح: المسار + المعاملات المطبَّعة + بصمة المستخدم. بصمة المستخدم في الـquery
// (مش الـfragment) لأن الكاش بيتجاهل الـfragment في المفتاح.
export async function cacheKeyUrl(path, search, auth, gen = '0') {
  const u = await userKey(auth);
  if (!u) return null;
  const q = normalizeSearch(search);
  const parts = [];
  if (q) parts.push(q);
  parts.push('__u=' + u);
  parts.push('g=' + String(gen || '0'));
  return CACHE_ORIGIN + path + '?' + parts.join('&');
}

// جيل المستخدم الحالي. بيتقرا من كاش الحافة (مش من D1)، ولو مش موجود يبقى '0'.
export async function currentGen(cacheObj, auth) {
  if (!cacheObj || typeof cacheObj.match !== 'function') return '0';
  const u = await userKey(auth);
  if (!u) return '0';
  try {
    const hit = await cacheObj.match(new Request(CACHE_ORIGIN + GEN_PATH + '?__u=' + u));
    if (!hit) return '0';
    const txt = (await hit.text()).trim();
    return txt || '0';
  } catch (_) { return '0'; }
}

// تزويد الجيل: كل مفاتيح المستخدم القديمة بتبقى بعيدة عن المتناول فورًا.
export async function bumpGen(cacheObj, auth, nowMs = Date.now()) {
  if (!cacheObj || typeof cacheObj.put !== 'function') return null;
  const u = await userKey(auth);
  if (!u) return null;
  const g = String(Math.round(nowMs));
  try {
    await cacheObj.put(new Request(CACHE_ORIGIN + GEN_PATH + '?__u=' + u), new Response(g, {
      headers: { 'content-type': 'text/plain', 'cache-control': 'public, max-age=604800' },
    }));
    return g;
  } catch (_) { return null; }
}

// إبطال كاش المستخدم بعد الكتابة: تزويد الجيل (بيغطي أي معاملات) + مسح المفاتيح
// القياسية بدون معاملات كتنضيف إضافي.
export async function purgeUserCache(cacheObj, auth, paths = CACHE_PATHS) {
  if (!cacheObj) return 0;
  const u = await userKey(auth);
  if (!u) return 0;
  let n = 0;
  if (await bumpGen(cacheObj, auth)) n++;
  if (typeof cacheObj.delete === 'function') {
    for (const p of paths || []) {
      try { await cacheObj.delete(new Request(CACHE_ORIGIN + p + '?__u=' + u + '&g=0')); n++; } catch (_) { /* الكاش اختياري */ }
    }
  }
  return n;
}
