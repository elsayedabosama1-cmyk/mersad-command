// d1-snapshot.mjs — بيحوّل ملف تصدير D1 إلى «بصمة» (manifest) قابلة للمقارنة.
//
// الفكرة: بدل ما نقارن ملفات SQL نصًا (ترتيب الصفوف وتنسيق الأرقام بيتغيروا)، بنحمّل
// ملف التصدير في SQLite داخل الذاكرة، ونحسب لكل جدول:
//   - count: عدد الصفوف
//   - hash: sha256 لِـ(sorted(sha256(JSON للصف))) — مستقل عن ترتيب الصفوف
// البصمة دي هي اللي بتثبت إن الاستعادة طابقت الأصل، مش مجرد «الملف اتقرأ».
//
// الاستخدام:
//   node platform/scripts/d1-snapshot.mjs dump.sql > manifest.json
//   node platform/scripts/d1-snapshot.mjs --compare a.json b.json
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

// node:sqlite متاح من Node 22.5 (وبنستخدمه كأداة تحقق محلية فقط، مش في العامل).
async function loadDb() {
  const mod = await import('node:sqlite');
  return new mod.DatabaseSync(':memory:');
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

// بتبني البصمة من قاعدة مفتوحة (مستخدمة من التصدير ومن اختبار الاستعادة المحلي).
export function manifestFromDatabase(db, opts = {}) {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => r.name)
    // جداول Cloudflare الداخلية مش جزء من بياناتنا ومش قابلة للقراءة بالتوكن.
    .filter((t) => !/^_cf_/i.test(t));

  const out = {};
  let total = 0;
  for (const t of tables) {
    const rows = db.prepare(`SELECT * FROM "${t}"`).all();
    const rowHashes = rows.map((r) => sha(Buffer.from(JSON.stringify(r))));
    rowHashes.sort();
    out[t] = { count: rows.length, hash: sha(Buffer.from(rowHashes.join('\n'))) };
    total += rows.length;
  }
  return {
    format: 'mersad-d1-manifest/1',
    at: opts.at || new Date().toISOString(),
    source: opts.source || null,
    tables: out,
    table_count: tables.length,
    total_rows: total,
  };
}

export async function manifestFromSql(sqlText, opts = {}) {
  const db = await loadDb();
  try {
    db.exec(sqlText);
    return manifestFromDatabase(db, opts);
  } finally {
    db.close();
  }
}

export async function manifestFromFile(path, opts = {}) {
  const sqlText = readFileSync(path, 'utf8');
  const m = await manifestFromSql(sqlText, Object.assign({ source: path }, opts));
  m.bytes = statSync(path).size;
  m.file_sha256 = sha(readFileSync(path));
  return m;
}

// مقارنة بصمتين: بترجع قائمة فروق واضحة (جدول ناقص/زائد/عدد مختلف/محتوى مختلف).
export function compareManifests(a, b) {
  const diffs = [];
  const at = (a && a.tables) || {};
  const bt = (b && b.tables) || {};
  for (const name of Object.keys(at)) {
    if (!(name in bt)) { diffs.push({ table: name, kind: 'missing_in_target', expected: at[name].count, actual: 0 }); continue; }
    if (at[name].count !== bt[name].count) {
      diffs.push({ table: name, kind: 'count_mismatch', expected: at[name].count, actual: bt[name].count });
      continue;
    }
    if (at[name].hash !== bt[name].hash) {
      diffs.push({ table: name, kind: 'content_mismatch', expected: at[name].hash.slice(0, 12), actual: bt[name].hash.slice(0, 12) });
    }
  }
  for (const name of Object.keys(bt)) {
    if (!(name in at)) diffs.push({ table: name, kind: 'extra_in_target', expected: 0, actual: bt[name].count });
  }
  return { ok: diffs.length === 0, diffs, source_total_rows: a && a.total_rows, target_total_rows: b && b.total_rows };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args[0] === '--compare') {
    const a = JSON.parse(readFileSync(args[1], 'utf8'));
    const b = JSON.parse(readFileSync(args[2], 'utf8'));
    const r = compareManifests(a, b);
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  const path = args[0];
  if (!path) { console.error('الاستخدام: d1-snapshot.mjs <dump.sql> | --compare a.json b.json'); process.exit(2); }
  const m = await manifestFromFile(path);
  console.log(JSON.stringify(m, null, 2));
}
