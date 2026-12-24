// d1-backup.mjs — نسخة احتياطية كاملة من mirsad_db + تحقق فعلي من المحتوى.
//
// ليه اتغير: النسخة القديمة كانت بتعمل SELECT count(*) لكل جدول عبر D1 query API،
// وده بيقع أول ما الحساب يعدّي حد قراءة الصفوف اليومي (code 7500)، وكمان ما كانش
// بيصدّر أي محتوى — أعداد + جدولين إعدادات بس، يعني مفيش استعادة ممكنة.
// دلوقتي بنستخدم wrangler d1 export (مسار تصدير SQL كامل، مش استعلامات صفوف)،
// وبنتحقق من المحتوى باستعادة حقيقية في SQLite قبل ما نعتبر النسخة ناجحة.
//
// التخزين قابل للتبديل عبر BACKUP_DEST:
//   none                → النسخة بتتعمل وتتحقق، وما بتتخزنش (بيفشل بصوت عالي)
//   artifact-encrypted  → بتتشفر بـBACKUP_PASSPHRASE وبتترفع كـartifact
//   r2                  → بترفع على R2 (لسه مش متفعّل)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DB = process.env.MIRSAD_D1_NAME || 'mirsad_db';
const CONFIG = process.env.MIRSAD_WRANGLER_CONFIG || 'd1-backup.wrangler.toml';
const OUT = process.env.MIRSAD_BACKUP_DIR || process.cwd();
const DEST = (process.env.BACKUP_DEST || 'none').trim();
const PASS = process.env.BACKUP_PASSPHRASE || '';

// حدود معقولة: القاعدة ٦٣ ميجا و٥٣ جدول. أي حاجة أقل بكتير = نسخة فاشلة.
const MIN_DUMP_BYTES = 10 * 1024 * 1024;
const MIN_TABLES = 50;
const KEY_TABLES = ['news_items', 'threads', 'content_items', 'review_queue'];

const DUMP = resolve(OUT, 'mirsad_db.sql');
const fail = (msg) => { console.error('::error::' + msg); process.exit(1); };

// ---------- ١) التصدير ----------
// تشغيل تاني في نفس المساحة: امسح أي ملفات قديمة عشان ما نختبرش نسخة قديمة
for (const f of ['mirsad_db.sql', 'mirsad_db.sql.enc', 'restore-check.db']) rmSync(resolve(OUT, f), { force: true });
console.log('تصدير ' + DB + ' عبر wrangler d1 export …');
execFileSync('npx', ['--yes', 'wrangler@3', 'd1', 'export', DB, '--remote',
  '--output', DUMP, '--config', CONFIG], { stdio: 'inherit', maxBuffer: 256 * 1024 * 1024 });
if (!existsSync(DUMP)) fail('التصدير ما أنتجش ملف خالص');

const bytes = statSync(DUMP).size;
const sha256 = createHash('sha256').update(readFileSync(DUMP)).digest('hex');
const sql = readFileSync(DUMP, 'utf8');
const createTables = (sql.match(/^CREATE TABLE /gm) || []).length;
console.log(`الملف: ${bytes} بايت · ${createTables} جدول · sha256 ${sha256}`);

// ---------- ٢) تحقق المحتوى ----------
const checks = { size_ok: bytes >= MIN_DUMP_BYTES, tables_ok: createTables >= MIN_TABLES, restore_ok: false };

// استعادة حقيقية: تحميل الملف في SQLite محلي وعدّ الصفوف. لو ده فشل، النسخة مش نسخة.
const RESTORE = resolve(OUT, 'restore-check.db');
try {
  rmSync(RESTORE, { force: true });   // قاعدة الاستعادة لازم تبدأ فاضية
  execFileSync('sqlite3', [RESTORE], { input: readFileSync(DUMP), maxBuffer: 512 * 1024 * 1024 });
  const rows = {};
  for (const t of KEY_TABLES) {
    const out = execFileSync('sqlite3', [RESTORE, `SELECT count(*) FROM "${t}";`], { encoding: 'utf8' }).trim();
    rows[t] = Number(out);
  }
  const tablesInRestore = Number(execFileSync('sqlite3', [RESTORE,
    "SELECT count(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"],
    { encoding: 'utf8' }).trim());
  checks.restore_ok = tablesInRestore >= MIN_TABLES && KEY_TABLES.every((t) => rows[t] > 0);
  checks.restore_tables = tablesInRestore;
  checks.restore_rows = rows;
  console.log('استعادة تجريبية: ' + JSON.stringify(rows) + ' · جداول ' + tablesInRestore);
} catch (e) {
  console.error('الاستعادة التجريبية فشلت: ' + e.message);
}

const report = {
  database: DB,
  at: new Date().toISOString(),
  dump_bytes: bytes,
  sha256,
  create_tables: createTables,
  storage: DEST,
  checks,
};
writeFileSync(resolve(OUT, 'counts.json'), JSON.stringify(report, null, 2));

if (!checks.size_ok) fail(`النسخة أصغر من الحد: ${bytes} < ${MIN_DUMP_BYTES} بايت`);
if (!checks.tables_ok) fail(`عدد الجداول أقل من المتوقع: ${createTables} < ${MIN_TABLES}`);
if (!checks.restore_ok) fail('الاستعادة التجريبية فشلت أو الجداول الأساسية فاضية — النسخة مش صالحة');

// ---------- ٣) التخزين ----------
if (DEST === 'none') {
  fail('النسخة اتعملت واتحققت بس **ما اتخزنتش**: مكان التخزين لسه مش متقرر (BACKUP_DEST=none). '
    + 'مفيش نسخة احتياطية محفوظة لحد ما يتحدد R2 أو artifact مشفر.');
}
if (DEST === 'artifact-encrypted') {
  if (!PASS) fail('BACKUP_DEST=artifact-encrypted ومفيش BACKUP_PASSPHRASE — ممنوع نرفع نسخة كاملة غير مشفرة في مستودع عام');
  execFileSync('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-salt',
    '-in', DUMP, '-out', DUMP + '.enc', '-pass', 'env:BACKUP_PASSPHRASE'], { stdio: 'inherit' });
  const encBytes = statSync(DUMP + '.enc').size;
  console.log('اتشفرت: ' + encBytes + ' بايت');
  writeFileSync(resolve(OUT, 'encryption.txt'),
    'openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in mirsad_db.sql.enc -out mirsad_db.sql -pass env:BACKUP_PASSPHRASE\n');
} else if (DEST !== 'r2') {
  fail('BACKUP_DEST مش معروف: ' + DEST);
} else {
  fail('R2 لسه مش متفعّل — لازم bucket وبيانات اعتماد قبل ما نستخدمه');
}

console.log('تم: النسخة اتعملت واتحققت' + (DEST === 'artifact-encrypted' ? ' واتشفرت' : ''));
