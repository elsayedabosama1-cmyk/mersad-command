// نسخة احتياطية من D1 قبل أي ترحيل: يصدّر قاعدة mirsad_db، ويطبع عدد الصفوف لكل جدول.
// بيتشغّل من GitHub Actions بالسر الموجود (CLOUDFLARE_API_TOKEN)، مش من جهاز.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const DB = process.env.MIRSAD_D1_NAME || 'mirsad_db';
const OUT = process.env.MIRSAD_BACKUP_DIR || '.';
const REQUIRED = ['sources', 'content_items', 'approvals', 'destinations', 'content_versions', 'posts'];

function wrangler(args) {
  return execFileSync('npx', ['--yes', 'wrangler@3', 'd1', ...args], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 128,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function queryJson(sql) {
  const raw = wrangler(['execute', DB, '--remote', '--json', '--command', sql]);
  const parsed = JSON.parse(raw);
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  return (first && first.results) || [];
}

const tables = queryJson(
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
).map((r) => r.name);

const counts = {};
for (const t of tables) {
  const row = queryJson(`SELECT count(*) AS n FROM "${t}"`)[0];
  counts[t] = row ? Number(row.n) : null;
}

const missing = REQUIRED.filter((t) => !(t in counts));
const empty = REQUIRED.filter((t) => counts[t] === 0);
const manifest = { database: DB, exported_at: new Date().toISOString(), tables: counts, missing_required: missing, empty_required: empty };

fs.writeFileSync(`${OUT}/counts.json`, JSON.stringify(manifest, null, 2));
fs.writeFileSync(`${OUT}/tables.txt`, tables.join('\n') + '\n');
console.log(JSON.stringify(manifest, null, 2));

if (missing.length || empty.length) {
  console.error(`::error::النسخة الاحتياطية ناقصة: جداول مفقودة [${missing.join(', ')}] وجداول فاضية [${empty.join(', ')}]`);
  process.exit(1);
}
