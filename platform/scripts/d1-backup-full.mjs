// d1-backup-full.mjs — نسخة احتياطية كاملة وقابلة للاستعادة.
//
// بيعمل إيه:
//   1) تصدير كامل لقاعدة mirsad_db من D1 (محتوى + سجل + قاعدة المعرفة + كل الجداول).
//   2) فحص إن التصدير بيحمّل فعلًا في SQLite (مش ملف ناقص أو مقطوع).
//   3) بصمة لكل جدول (عدد صفوف + هاش المحتوى) عشان الاستعادة تتحقق منها بعدين.
//   4) تشفير النسخة بمفتاح AES-256-GCM من سر D1_BACKUP_PASSPHRASE.
//   5) كتابة manifest.json (أرقام وهاشات بس — مفيش محتوى، فآمن إنه يتحفظ صريح).
//
// المخرجات: d1-full-<UTC>.sql.enc و d1-full-<UTC>.manifest.json
//
// الاستخدام (من GitHub Actions، اللي عنده CLOUDFLARE_API_TOKEN):
//   node platform/scripts/d1-backup-full.mjs --out backups
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { encryptFile } from './backup-crypto.mjs';
import { manifestFromFile } from './d1-snapshot.mjs';

const DB = process.env.MIRSAD_DB_NAME || 'mirsad_db';
const CONFIG = process.env.MIRSAD_WRANGLER_CONFIG || 'd1-backup.wrangler.toml';

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}

const outDir = resolve(arg('out', 'backups'));
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const plainPath = resolve(outDir, `d1-full-${stamp}.sql`);
const encPath = plainPath + '.enc';
const manifestPath = resolve(outDir, `d1-full-${stamp}.manifest.json`);

function wrangler(args) {
  return execFileSync('npx', ['--yes', 'wrangler@3', 'd1', ...args], {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    env: process.env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

function fail(msg) { console.error('✗ ' + msg); process.exit(1); }

// ١) التصدير الكامل
console.log('→ تصدير كامل لقاعدة ' + DB);
try {
  wrangler(['export', DB, '--remote', '--config', CONFIG, '--output', plainPath]);
} catch (e) {
  fail('التصدير فشل: ' + (e && e.message));
}
const size = statSync(plainPath).size;
if (size < 1024) fail('التصدير حجمه غير منطقي: ' + size + ' بايت');
console.log('  حجم التصدير: ' + (size / 1048576).toFixed(2) + ' ميجابايت');

// ٢+٣) فحص التحميل + البصمة
console.log('→ فحص إن التصدير بيحمّل فعلًا + حساب بصمة كل جدول');
const manifest = await manifestFromFile(plainPath, { at: new Date().toISOString(), source: DB });
manifest.database = DB;
if (!manifest.table_count) fail('التصدير مافيهوش أي جدول — مش هيتحفظ كنسخة.');
if (!manifest.total_rows) fail('التصدير مافيهوش أي صف — مش هيتحفظ كنسخة.');
// جداول لازم تكون موجودة؛ لو واحدة ناقصة النسخة مش كاملة.
const REQUIRED = ['users', 'content_items', 'posts', 'audit_log', 'news_items', 'destinations', 'sources'];
const missing = REQUIRED.filter((t) => !(t in manifest.tables));
if (missing.length) fail('جداول أساسية ناقصة من النسخة: ' + missing.join(', '));
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('  ' + manifest.table_count + ' جدول، ' + manifest.total_rows + ' صف');

// ٤) التشفير
const pass = process.env.D1_BACKUP_PASSPHRASE || '';
if (!pass) fail('سر D1_BACKUP_PASSPHRASE مش موجود — النسخة الكاملة ما تتحفظش صريحة أبدًا.');
console.log('→ تشفير النسخة (AES-256-GCM)');
const encSize = encryptFile(plainPath, encPath, pass);
rmSync(plainPath); // الملف الصريح بيتشال بعد التشفير، وما بيتحفظش كـartifact
console.log('  النسخة المشفّرة: ' + (encSize / 1048576).toFixed(2) + ' ميجابايت');

// ٥) تأكيد إن النسخة المشفّرة بتتفك بالمفتاح نفسه (فحص ذاتي قبل الرفع)
const { decryptBuffer } = await import('./backup-crypto.mjs');
const back = decryptBuffer(readFileSync(encPath), pass);
if (back.length !== size) fail('فك التشفير رجّع حجم مختلف — النسخة مش سليمة.');
console.log('✓ النسخة جاهزة: ' + encPath);
console.log('  البصمة: ' + manifestPath);
console.log('  العدد الكلي: ' + manifest.total_rows + ' صف في ' + manifest.table_count + ' جدول');
