// d1-backup.mjs — نسخة احتياطية آمنة لريبو عام.
// بيطبع عدد الصفوف لكل جدول (أرقام بس)، وبيصدّر جدولين إعدادات صغيرين: sources و destinations.
// أي جدول محتوى (content_items, content_versions, approvals, posts) بيتطبع عدده بس، مفيش أي محتوى بيتنزّل.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DB = 'mirsad_db';
const OUT = process.env.MIRSAD_BACKUP_DIR || process.cwd();
const CONFIG = process.env.MIRSAD_WRANGLER_CONFIG || 'd1-backup.wrangler.toml';
const EXPORT_TABLES = ['sources', 'destinations'];
const REQUIRED = ['sources', 'content_items', 'approvals', 'destinations', 'content_versions', 'posts'];

function wrangler(args) {
  return execFileSync('npx', ['--yes', 'wrangler@3', 'd1', 'execute', DB, '--remote', '--json', '--config', CONFIG, ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: process.env,
  });
}

function query(sql) {
  const raw = wrangler(['--command', sql]);
  const parsed = JSON.parse(raw);
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!first || first.success === false) throw new Error('query failed: ' + sql);
  return first.results || [];
}

const tables = query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .map((r) => r.name)
  // جداول Cloudflare الداخلية (_cf_KV وأمثالها) مش قابلة للقراءة بالتوكن، وبتفشل بـSQLITE_AUTH [7500].
  // مش جزء من بياناتنا، فبنستثنيها من العدّ بدل ما النسخة الاحتياطية تفشل كلها.
  .filter((t) => !/^_cf_/i.test(t));

const counts = {};
for (const t of tables) {
  const rows = query(`SELECT count(*) AS n FROM "${t}"`);
  counts[t] = Number(rows[0] ? rows[0].n : 0);
}

const lines = Object.entries(counts).map(([t, n]) => `${t}: ${n}`);
writeFileSync(resolve(OUT, 'counts.json'), JSON.stringify({ database: DB, at: new Date().toISOString(), counts }, null, 2));
writeFileSync(resolve(OUT, 'tables.txt'), lines.join('\n') + '\n');

console.log('عدد الصفوف لكل جدول:');
for (const l of lines) console.log('  ' + l);

const missing = REQUIRED.filter((t) => !(t in counts));
const empty = REQUIRED.filter((t) => counts[t] === 0);
if (missing.length) console.error('جداول ناقصة: ' + missing.join(', '));
if (empty.length) console.error('جداول فاضية: ' + empty.join(', '));
if (missing.length || empty.length) process.exit(1);

console.log('التصدير: ' + EXPORT_TABLES.join(', ') + ' فقط (جداول إعدادات صغيرة).');
for (const t of EXPORT_TABLES) {
  execFileSync('npx', ['--yes', 'wrangler@3', 'd1', 'export', DB, '--remote', '--config', CONFIG, '--table', t, '--output', resolve(OUT, `${t}.sql`)], {
    stdio: 'inherit',
    env: process.env,
  });
}
console.log('تم.');
