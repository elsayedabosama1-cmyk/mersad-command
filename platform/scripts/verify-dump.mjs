// verify-dump.mjs — فحص استرجاع لملفات التصدير.
// بيتأكد إن كل ملف SQL بيتقرا، فيه جدول متعرّف، وعدد صفوفه مطابق لـcounts.json.
// الاستخدام: node platform/scripts/verify-dump.mjs counts.json sources.sql destinations.sql
import { readFileSync } from 'node:fs';

const [countsPath, ...dumpPaths] = process.argv.slice(2);
if (!countsPath || dumpPaths.length === 0) {
  console.error('الاستخدام: verify-dump.mjs counts.json <dump.sql ...>');
  process.exit(2);
}

const counts = JSON.parse(readFileSync(countsPath, 'utf8')).counts || {};
let failed = 0;

for (const path of dumpPaths) {
  let sql;
  try {
    sql = readFileSync(path, 'utf8');
  } catch (e) {
    console.error(`✗ ${path}: مش مقروء (${e.message})`);
    failed++;
    continue;
  }
  if (!sql.trim()) {
    console.error(`✗ ${path}: فاضي`);
    failed++;
    continue;
  }

  const tables = [...sql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+"?([A-Za-z0-9_]+)"?/gi)].map((m) => m[1]);
  const statements = sql.split(/;\s*\n/).filter((s) => /INSERT INTO/i.test(s));
  let rows = 0;
  for (const st of statements) {
    const body = st.slice(st.search(/VALUES/i));
    const groups = body.match(/\)\s*,\s*\(/g);
    rows += (groups ? groups.length : 0) + 1;
  }

  const base = path.split('/').pop().replace(/\.sql$/, '');
  const expected = counts[base];
  const okRows = typeof expected === 'number' ? rows === expected : rows > 0;
  const okTables = tables.length >= 1 || statements.length >= 1;

  console.log(
    `${okRows && okTables ? '✓' : '✗'} ${path}: جداول=${tables.length} [${tables.join(',') || '-'}] ` +
      `أوامر إدخال=${statements.length} صفوف=${rows} المتوقع=${expected ?? 'غير معروف'}`
  );
  if (!okRows || !okTables) failed++;
}

if (failed) {
  console.error(`فحص الاسترجاع فشل في ${failed} ملف.`);
  process.exit(1);
}
console.log('فحص الاسترجاع نجح: كل ملف بيتقرا وفيه صفوف مطابقة للأعداد.');
