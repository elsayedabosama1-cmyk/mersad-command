// wrangler-target.mjs — تحديد قاعدة D1 اللي الاستعادة هتكتب فيها، والتأكد إنها مش الإنتاج.
//
// ليه ده موجود: الاستعادة بتاخد اسم قاعدة و`--env`، وwrangler بيحوّلهم لربط من ملف الإعداد.
// لو ملف الإعداد مفيهوش بيئة staging، أو فيه ربط staging بيشاور على قاعدة الإنتاج،
// الاستعادة ممكن تكتب فوق الإنتاج من غير ما حد يقصد. الفحص هنا بيقفل الباب ده قبل أي كتابة.
//
// مفيش مكتبة TOML كاملة هنا عن قصد: ملف الإعداد بسيط ومكتوب بإيدينا، والقراءة بتغطي
// الشكلين اللي بنستخدمهم ([env.x] و [[env.x.d1_databases]]).

// بيقرا أقسام الملف ويرجّع روابط D1 لكل قسم.
export function parseWranglerBindings(tomlText) {
  const out = { default: [], byEnv: {} };
  let section = null; // null = المستوى الأعلى، أو اسم البيئة
  let inD1 = false;
  for (const rawLine of String(tomlText || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const tableArr = line.match(/^\[\[\s*([^\]]+?)\s*\]\]$/);
    const table = line.match(/^\[\s*([^\]]+?)\s*\]$/);
    if (tableArr || table) {
      const name = (tableArr ? tableArr[1] : table[1]).trim();
      const m = name.match(/^env\.([^.]+)\.d1_databases$/);
      if (m) { section = m[1]; inD1 = true; continue; }
      if (name === 'd1_databases') { section = null; inD1 = true; continue; }
      const envOnly = name.match(/^env\.([^.]+)$/);
      if (envOnly) { section = envOnly[1]; inD1 = false; continue; }
      inD1 = false;
      continue;
    }
    if (!inD1) continue;
    const kv = line.match(/^([A-Za-z0-9_]+)\s*=\s*"([^"]*)"$/);
    if (!kv) continue;
    const [, key, value] = kv;
    const bucket = section == null ? out.default : (out.byEnv[section] = out.byEnv[section] || []);
    let entry = bucket[bucket.length - 1];
    if (!entry || entry._closed) { entry = { _closed: false }; bucket.push(entry); }
    entry[key] = value;
    if (key === 'database_id') entry._closed = true; // كل [[d1_databases]] بينتهي بالـid
  }
  for (const k of Object.keys(out.byEnv)) out.byEnv[k] = out.byEnv[k].map(({ _closed, ...rest }) => rest);
  out.default = out.default.map(({ _closed, ...rest }) => rest);
  return out;
}

export const PRODUCTION_DB_NAME = 'mirsad_db';

// بيرجّع الربط اللي هيستخدمه wrangler فعلًا للهدف ده.
export function resolveTargetBinding(tomlText, envName, bindingName = 'DB') {
  const parsed = parseWranglerBindings(tomlText);
  const list = envName ? (parsed.byEnv[envName] || []) : parsed.default;
  const hit = list.find((b) => b.binding === bindingName) || list[0];
  return hit || null;
}

// الفحص اللي بيمنع الكتابة على القاعدة الغلط.
// - لازم يكون فيه ربط للبيئة المطلوبة (مفيش سقوط صامت على المستوى الأعلى).
// - اسم القاعدة في الربط لازم يساوي الهدف اللي اتطلب.
// - لو الهدف مش الإنتاج، الـid لازم يختلف عن id الإنتاج المكتوب في نفس الملف.
export function checkRestoreTarget({ tomlText, envName, target, allowProduction = false, bindingName = 'DB' }) {
  if (!tomlText) return { ok: false, error: 'ملف إعداد wrangler مش موجود أو فاضي — مفيش طريقة نتأكد إن الهدف صح.' };
  const parsed = parseWranglerBindings(tomlText);
  if (envName && !(parsed.byEnv[envName] || []).length) {
    return { ok: false, error: 'مفيش ربط D1 للبيئة «' + envName + '» في ملف الإعداد. الاستعادة اتوقفت بدل ما wrangler يسقط على ربط تاني.' };
  }
  const resolved = resolveTargetBinding(tomlText, envName, bindingName);
  if (!resolved || !resolved.database_name || !resolved.database_id) {
    return { ok: false, error: 'الربط اللي هيستخدمه wrangler ناقص (اسم أو id).' };
  }
  if (resolved.database_name !== target) {
    return { ok: false, error: 'الهدف المطلوب «' + target + '» مش زي الربط الفعلي «' + resolved.database_name + '». اتوقفت قبل أي كتابة.' };
  }
  const prod = (parsed.default || []).find((b) => b.database_name === PRODUCTION_DB_NAME);
  const isProd = target === PRODUCTION_DB_NAME;
  if (isProd && !allowProduction) {
    return { ok: false, error: 'الهدف هو قاعدة الإنتاج ومفيش --allow-production.' };
  }
  if (!isProd && prod && prod.database_id && prod.database_id === resolved.database_id) {
    return { ok: false, error: 'ربط «' + envName + '» بيشاور على نفس id قاعدة الإنتاج (' + resolved.database_id + '). الاستعادة اتوقفت.' };
  }
  return { ok: true, resolved, production: prod || null };
}
