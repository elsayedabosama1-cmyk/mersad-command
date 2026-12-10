// بذر البيانات الحقيقية: الوجهات من توجيه المستخدم، والمصادر من مستودع mirsad.
// لا أرقام ولا وجهات مُختلقة. أي شيء غير متاح يُترك فارغًا ويُبلَّغ عنه.
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { createDestination, createUser, audit } from '../lib/service.js';
import { hashPassword } from '../lib/auth.js';

export const DESTINATIONS = [
  // صفحات فيسبوك
  { key: 'fb-elsayed', name: 'صفحة السيد محمد الشخصية', kind: 'facebook_page', url: null, publishMode: 'contextual' },
  { key: 'fb-mirsad', name: 'مرصد الاقتصادية', kind: 'facebook_page', url: 'https://www.facebook.com/mirsad.news', publishMode: 'auto' },
  { key: 'fb-btw', name: 'By The Way', kind: 'facebook_page', url: 'https://www.facebook.com/share/1BGjHafNnU/', publishMode: 'contextual' },
  { key: 'fb-mahalla', name: 'بتوقيت المحلة', kind: 'facebook_page', url: 'https://www.facebook.com/share/153aTpcAJ52/', publishMode: 'manual' },
  { key: 'fb-tagamoa', name: 'حزب التجمع', kind: 'facebook_page', url: 'https://www.facebook.com/share/1Cgz88AtHi/', publishMode: 'manual' },
  { key: 'fb-belal', name: 'النائب أحمد بلال البرلسي', kind: 'facebook_page', url: 'https://www.facebook.com/share/1CTkG1AY5n/', publishMode: 'manual' },
  // مجموعات فيسبوك
  { key: 'grp-mahalla', name: 'المحلة الكبرى وناسها', kind: 'facebook_group', url: 'https://www.facebook.com/share/g/1Jbb2UdtMg/', publishMode: 'contextual' },
  { key: 'grp-tagamoa', name: 'جروب حزب التجمع بالغربية', kind: 'facebook_group', url: 'https://www.facebook.com/share/g/1A5F8GkeSy/', publishMode: 'manual' },
  { key: 'grp-belal', name: 'جروب مكتب النائب أحمد بلال البرلسي', kind: 'facebook_group', url: 'https://www.facebook.com/share/g/1JhwjiQUHM/', publishMode: 'manual' },
  // منتجات مرصد
  { key: 'yt-mirsad', name: 'قناة مرصد الاقتصادية', kind: 'youtube', url: 'https://www.youtube.com/@mirsad.economy', publishMode: 'auto' },
  { key: 'web-mirsad', name: 'منصة مرصد الإخبارية', kind: 'website', url: 'https://elsayedabosama1-cmyk.github.io/mirsad/', publishMode: 'auto' },
  { key: 'app-mirsad', name: 'تطبيق مرصد Android', kind: 'android', url: null, publishMode: 'auto' },
];

// الوجهات التي لا يُنشر عليها شيء قبل موافقة صريحة.
export const APPROVAL_ONLY = new Set(['fb-mahalla', 'fb-tagamoa', 'fb-belal', 'grp-tagamoa', 'grp-belal']);

export function seedDestinations(db) {
  const existing = new Set(db.prepare('SELECT key FROM destinations').all().map((r) => r.key));
  let added = 0;
  for (const d of DESTINATIONS) {
    if (existing.has(d.key)) continue;
    createDestination(db, 'seed', {
      ...d,
      // كل وجهة تبدأ بموافقة مطلوبة. الوجهات الأربع «التلقائية» لا تُفتح
      // للنشر التلقائي إلا بعد اكتمال الربط والمراجعة الفنية، بقرار صريح.
      approvalRequired: 1,
      contentReview: 1,
      notifications: 1,
      scheduling: 1,
    });
    added++;
  }
  return added;
}

export function seedSources(db, mirsadDir) {
  const file = path.join(mirsadDir, 'data', 'sources.json');
  if (!fs.existsSync(file)) return { added: 0, reason: `missing ${file}` };
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = Array.isArray(data.sources) ? data.sources : [];
  const existing = new Set(db.prepare('SELECT url FROM sources').all().map((r) => r.url));
  const ins = db.prepare('INSERT OR IGNORE INTO sources (name, url, kind, trust_score) VALUES (?, ?, ?, ?)');
  let added = 0;
  for (const s of list) {
    const url = s.url || s.feed || s.link;
    if (!url || existing.has(url)) continue;
    const kind = s.kind === 'facebook' ? 'facebook' : s.kind === 'youtube' ? 'youtube' : 'rss';
    const r = ins.run(s.name || s.title || url, url, kind, typeof s.trust === 'number' ? s.trust : null);
    if (r.changes === 1) added++;
  }
  return { added, total: list.length };
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const file = process.env.MIRSAD_DB || path.join(import.meta.dirname, '..', 'data', 'mersad.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = openDb(file);
  const ownerEmail = process.env.MIRSAD_OWNER_EMAIL || 'elsayedabosama4@gmail.com';
  if (ownerEmail && !db.prepare('SELECT 1 FROM users WHERE email = ?').get(ownerEmail)) {
    const password = process.env.MIRSAD_OWNER_PASSWORD;
    createUser(db, {
      email: ownerEmail,
      name: 'المالك',
      role: 'owner',
      passwordHash: password ? hashPassword(password) : null,
    });
  }
  const dests = seedDestinations(db);
  const srcs = seedSources(db, process.env.MIRSAD_NEWS_DIR || '/tmp/mirsad');
  audit(db, 'seed', 'seed.run', 'platform', null, JSON.stringify({ dests, srcs }));
  const counts = {
    destinations: db.prepare('SELECT count(*) AS n FROM destinations').get().n,
    approvalOnly: db.prepare('SELECT count(*) AS n FROM destinations WHERE key IN (' +
      [...APPROVAL_ONLY].map(() => '?').join(',') + ')').get(...APPROVAL_ONLY).n,
    sources: db.prepare('SELECT count(*) AS n FROM sources').get().n,
  };
  db.close();
  console.log(JSON.stringify({ db: file, added: { destinations: dests, sources: srcs }, counts }));
}
