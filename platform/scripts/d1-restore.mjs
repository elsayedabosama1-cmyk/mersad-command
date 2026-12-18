// d1-restore.mjs — استعادة نسخة كاملة إلى قاعدة D1، مع تحقق فعلي بعد الاستعادة.
//
// مبادئ الأمان المطبقة هنا:
//   - ممنوع تلمس قاعدة الإنتاج (mirsad_db) إلا بعلامتين صريحتين: --allow-production و --confirm-restore.
//   - ممنوع تشتغل بدون --confirm-restore (عشان ما تتشغلش بالغلط من سكربت تاني).
//   - بتحذف الجداول الموجودة فقط لو --drop اتقال. من غيرها بتحاول تضيف، ولو الجداول موجودة بتفشل برسالة واضحة.
//   - التحقق مش «الملف اتقرأ»: بعد الاستعادة بنعيد تصدير القاعدة الهدف، ونقارن البصمة
//     (عدد الصفوف + هاش المحتوى لكل جدول) ببصمة النسخة الأصلية. الفرق = فشل.
//
// الاستخدام:
//   node platform/scripts/d1-restore.mjs \
//     --file backups/d1-full-<stamp>.sql.enc --manifest backups/d1-full-<stamp>.manifest.json \
//     --target mirsad_db_staging --env staging --drop --confirm-restore
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { decryptBuffer } from './backup-crypto.mjs';
import { compareManifests, manifestFromFile } from './d1-snapshot.mjs';
import { checkRestoreTarget } from './wrangler-target.mjs';

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : dflt;
}
const flag = (name) => process.argv.includes('--' + name);

const file = arg('file');
const manifestPath = arg('manifest');
const target = arg('target', 'mirsad_db_staging');
const config = arg('config', 'd1-backup.wrangler.toml');
const envName = arg('env');
const workDir = resolve(arg('work', join(tmpdir(), 'd1-restore-' + Date.now())));
const PRODUCTION_DB = 'mirsad_db';

function fail(msg) { console.error('✗ ' + msg); process.exit(1); }
function say(msg) { console.log(msg); }

if (!file || !existsSync(file)) fail('مفيش ملف نسخة: ' + file);
if (!manifestPath || !existsSync(manifestPath)) fail('مفيش ملف بصمة: ' + manifestPath);
if (!flag('confirm-restore')) fail('الاستعادة بتكتب في قاعدة حقيقية، فمحتاجة --confirm-restore صريح.');
if (target === PRODUCTION_DB && !flag('allow-production')) fail('الهدف هو قاعدة الإنتاج. لو ده مقصود فعلًا: --allow-production كمان.');

// ٠) الهدف الحقيقي: بنقرا ملف الإعداد ونتأكد إن ربط البيئة المطلوبة هو اللي هيستقبل الكتابة.
// من غير الخطوة دي، `--env staging` على ملف مفيهوش بيئة staging ممكن يسقط على ربط الإنتاج.
if (!existsSync(config)) fail('ملف إعداد wrangler مش موجود: ' + config + ' — مفيش طريقة نتأكد من الهدف.');
const targetCheck = checkRestoreTarget({
  tomlText: readFileSync(config, 'utf8'),
  envName,
  target,
  allowProduction: flag('allow-production'),
});
if (!targetCheck.ok) fail('الهدف مش مطابق لربط wrangler: ' + targetCheck.error);
say('  ✓ الهدف مطابق للربط: ' + targetCheck.resolved.database_name + ' / ' + targetCheck.resolved.database_id.slice(0, 8) + '… (' + (envName || 'المستوى الأعلى') + ')');

mkdirSync(workDir, { recursive: true });

const expected = JSON.parse(readFileSync(manifestPath, 'utf8'));

// ١) فك التشفير لو الملف مشفّر
let sqlPath = file;
if (file.endsWith('.enc')) {
  const pass = process.env.D1_BACKUP_PASSPHRASE || '';
  if (!pass) fail('النسخة مشفّرة ومحتاجة D1_BACKUP_PASSPHRASE.');
  sqlPath = join(workDir, 'restore.sql');
  try {
    const plain = decryptBuffer(readFileSync(file), pass);
    writeFileSync(sqlPath, plain);
  } catch (e) {
    fail('فك التشفير فشل (عبارة سرية غلط أو ملف تالف): ' + e.message);
  }
  say('→ فك التشفير: ' + (readFileSync(sqlPath).length / 1048576).toFixed(2) + ' ميجابايت');
}

// ٢) تحقق إن النسخة سليمة وقابلة للتحميل قبل أي لمس للقاعدة
say('→ فحص النسخة قبل الاستعادة');
const actual = await manifestFromFile(sqlPath);
const pre = compareManifests(expected, actual);
if (!pre.ok) {
  console.error(JSON.stringify(pre.diffs.slice(0, 20), null, 2));
  fail('النسخة نفسها مش مطابقة لبصمتها — الاستعادة اتوقفت قبل أي كتابة.');
}
say('  ✓ النسخة مطابقة لبصمتها (' + actual.total_rows + ' صف، ' + actual.table_count + ' جدول)');

// ٣) تقسيم الملف لدفعات (wrangler بيرسل الملف كطلب واحد، والملفات الكبيرة محتاجة تقسيم)
function splitStatements(sql) {
  const out = [];
  let buf = '';
  let inStr = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    buf += ch;
    if (ch === "'") {
      if (inStr && sql[i + 1] === "'") { buf += sql[i + 1]; i++; continue; }
      inStr = !inStr;
    } else if (ch === ';' && !inStr) {
      out.push(buf.trim());
      buf = '';
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter((s) => s && !/^PRAGMA\s+defer_foreign_keys/i.test(s));
}

const statements = splitStatements(readFileSync(sqlPath, 'utf8'));
say('→ ' + statements.length + ' جملة SQL');

const tables = Object.keys(expected.tables || {});
const chunks = [];
if (flag('drop')) {
  // حذف نظيف: كل جدول في البصمة بيتشال قبل التحميل، بترتيب آمن للعلاقات.
  const drops = tables.map((t) => `DROP TABLE IF EXISTS "${t}";`);
  chunks.push(drops.join('\n'));
}
let cur = [];
let curBytes = 0;
for (const st of statements) {
  cur.push(st + ';');
  curBytes += st.length + 2;
  if (cur.length >= 200 || curBytes >= 512 * 1024) { chunks.push(cur.join('\n')); cur = []; curBytes = 0; }
}
if (cur.length) chunks.push(cur.join('\n'));

// ٤) التنفيذ
function wrangler(args) {
  return execFileSync('npx', ['--yes', 'wrangler@3', 'd1', ...args], {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
const targetArgs = ['--remote', '--config', config].concat(envName ? ['--env', envName] : []);

say('→ استعادة إلى ' + target + (envName ? ' (بيئة ' + envName + ')' : '') + ' في ' + chunks.length + ' دفعة');
for (let i = 0; i < chunks.length; i++) {
  const chunkPath = join(workDir, 'chunk-' + String(i + 1).padStart(3, '0') + '.sql');
  writeFileSync(chunkPath, chunks[i]);
  try {
    wrangler(['execute', target, ...targetArgs, '--yes', '--file', chunkPath]);
  } catch (e) {
    const msg = String((e && e.stderr) || (e && e.message) || e);
    if (/already exists/i.test(msg) && !flag('drop')) {
      fail('الجداول موجودة في الهدف. الاستعادة الكاملة محتاجة --drop (بيحذف جداول الهدف الأول).');
    }
    fail('الدفعة ' + (i + 1) + ' فشلت: ' + msg.slice(0, 600));
  }
  process.stdout.write('\r  ' + (i + 1) + '/' + chunks.length);
}
process.stdout.write('\n');

// ٥) التحقق: إعادة تصدير الهدف ومقارنة البصمة
say('→ تحقق: إعادة تصدير القاعدة الهدف ومقارنة البصمة');
const verifyPath = join(workDir, 'verify.sql');
try {
  wrangler(['export', target, ...targetArgs, '--output', verifyPath]);
} catch (e) {
  fail('تعذّر تصدير الهدف للتحقق: ' + String((e && e.message) || e).slice(0, 400));
}
const restored = await manifestFromFile(verifyPath, { at: new Date().toISOString(), source: target });
const result = compareManifests(expected, restored);

const report = {
  at: new Date().toISOString(),
  source_manifest: manifestPath,
  target,
  env: envName || null,
  dropped_first: flag('drop'),
  expected_rows: expected.total_rows,
  restored_rows: restored.total_rows,
  expected_tables: expected.table_count,
  restored_tables: restored.table_count,
  ok: result.ok,
  diffs: result.diffs,
};
const reportPath = join(workDir, 'restore-report.json');
writeFileSync(reportPath, JSON.stringify(report, null, 2));
rmSync(verifyPath, { force: true });

if (!result.ok) {
  console.error(JSON.stringify(report.diffs.slice(0, 30), null, 2));
  fail('الاستعادة ناقصة: ' + report.diffs.length + ' فرق. التقرير: ' + reportPath);
}
say('✓ الاستعادة نجحت ومطابقة للأصل: ' + restored.total_rows + ' صف في ' + restored.table_count + ' جدول');
say('  التقرير: ' + reportPath);
