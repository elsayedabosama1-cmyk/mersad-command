// استيراد المحتوى الحقيقي من مستودع mirsad إلى قاعدة البيانات.
// كل خبر يحمل: العنوان، نص الخبر، المصدر، الرابط، وقت الرصد، ودرجة التحقق (قيد التحقق افتراضيًا).
// لا نصوص مُختلقة: أي حقل غير موجود يُترك فارغًا.
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../lib/db.js';

const mirsadDir = process.env.MIRSAD_NEWS_DIR || '/tmp/mirsad';
const dbFile = process.env.MIRSAD_DB || path.join(import.meta.dirname, '..', 'data', 'mersad.db');

function toIso(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return new Date(v > 1e12 ? v : v * 1000).toISOString();
  const n = Number(v);
  if (!Number.isNaN(n) && String(v).trim() !== '') return new Date(n > 1e12 ? n : n * 1000).toISOString();
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function importNews(db, dir = mirsadDir) {
  const file = path.join(dir, 'data', 'news.json');
  if (!fs.existsSync(file)) return { error: `missing ${file}` };
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const items = Array.isArray(data.news) ? data.news : [];
  const ins = db.prepare(
    `INSERT OR IGNORE INTO content_items
       (kind, title, body, status, source_url, source_name, observed_at, verification, story_ref)
     VALUES ('news', ?, ?, 'draft', ?, ?, ?, 'checking', ?)`
  );
  let added = 0;
  let skipped = 0;
  db.exec('BEGIN');
  try {
    for (const it of items) {
      const title = String(it.t || '').trim();
      if (!title) {
        skipped++;
        continue;
      }
      const url = it.srcUrl ? String(it.srcUrl) : null;
      const r = ins.run(
        title,
        String(it.b || '').trim(),
        url,
        it.src ? String(it.src) : null,
        toIso(it.at ?? it.rn),
        it.id ? String(it.id) : null
      );
      if (r.changes === 1) added++;
      else skipped++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { total: items.length, added, skipped };
}

if (process.argv[1] && process.argv[1].endsWith('import-news.js')) {
  const db = openDb(dbFile);
  const out = importNews(db);
  const counts = db
    .prepare('SELECT status, count(*) AS n FROM content_items GROUP BY status ORDER BY n DESC')
    .all();
  const withSource = db.prepare('SELECT count(*) AS n FROM content_items WHERE source_url IS NOT NULL').get().n;
  db.close();
  console.log(JSON.stringify({ db: dbFile, import: out, byStatus: counts, withSource }));
}
