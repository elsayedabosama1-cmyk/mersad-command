// الاستماع الاجتماعي على المدونة المتاحة فعلاً (تعليقات محفوظة): ما يتكرر الآن مقابل الفترة السابقة.
// لا استنتاج من فراغ: كل كلمة تُعرض مع عددها الحقيقي وفرقها عن الفترة السابقة.
const STOP = new Set(['من','في','على','عن','الى','إلى','مع','هذا','هذه','ذلك','التي','الذي','كان','كانت','ما','لا','لم','أن','ان','إن','او','أو','و','يا','كل','بعد','قبل','حتى','هو','هي','هم','انا','أنا','احنا','إحنا','علي','عليه','فيه','فيها','بس','ده','دي','كده','الله','بجد','جدا','جداً','مش','ايه','إيه','ليه','كيف','متى','هل','يا','والله','عشان','لان','لأن','ولا','الا','إلا','قد','ثم','بين','عند','عندما','هنا','هناك','اي','أي','بعض','غير','كما','لكن','لقد']);

export function termsFrom(text) {
  const words = String(text || '')
    .replace(/[^\p{L}\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !STOP.has(w));
  const out = new Set(words);
  for (let i = 0; i < words.length - 1; i += 1) {
    if (words[i].length >= 3 && words[i + 1].length >= 3) out.add(words[i] + ' ' + words[i + 1]);
  }
  return [...out];
}

// يقارن نافذتين متساويتين من التعليقات الحقيقية. بلا بيانات في أي منهما يُعلن ذلك.
export function emergingTopics(db, { page = null, days = 7, minCount = 3, limit = 20 } = {}) {
  const args = [];
  let pageClause = '';
  if (page) { pageClause = ' AND page_key = ?'; }
  const recentSql = `SELECT id, message FROM audience_comments WHERE COALESCE(created_at, captured_at) >= datetime('now', ?)${pageClause}`;
  const prevSql = `SELECT id, message FROM audience_comments
                    WHERE COALESCE(created_at, captured_at) < datetime('now', ?)
                      AND COALESCE(created_at, captured_at) >= datetime('now', ?)${pageClause}`;
  const recent = db.prepare(recentSql).all(`-${Number(days)} days`, ...(page ? [page] : []));
  const prev = db.prepare(prevSql).all(`-${Number(days)} days`, `-${Number(days) * 2} days`, ...(page ? [page] : []));
  if (!recent.length) return { terms: [], note: 'no_recent_data', recentComments: 0, previousComments: prev.length };

  const count = (rows) => {
    const m = new Map();
    for (const r of rows) for (const t of termsFrom(r.message)) m.set(t, (m.get(t) || 0) + 1);
    return m;
  };
  const now = count(recent);
  const before = count(prev);
  const terms = [...now.entries()]
    .map(([term, n]) => ({ term, count: n, previous: before.get(term) || 0, delta: n - (before.get(term) || 0) }))
    .filter((t) => t.count >= Number(minCount))
    .sort((a, b) => b.delta - a.delta || b.count - a.count)
    .slice(0, Number(limit));
  // نافذة سابقة فارغة تعني أن الفرق لا يُقرأ كصعود حقيقي، فنقولها صراحة.
  const note = prev.length === 0 ? 'no_previous_window' : terms.length ? null : 'not_enough_repetition';
  return { terms, note, recentComments: recent.length, previousComments: prev.length };
}

// أسئلة الجمهور الحقيقية، لأنها أقرب ما ينفع المحرر اليوم.
export function audienceQuestions(db, { page = null, days = 30, limit = 20 } = {}) {
  const args = [`-${Number(days)} days`];
  let sql = `SELECT id, page_key, message, likes, created_cairo FROM audience_comments
              WHERE category = 'question' AND COALESCE(created_at, captured_at) >= datetime('now', ?)`;
  if (page) { sql += ' AND page_key = ?'; args.push(page); }
  sql += ' ORDER BY likes DESC, id DESC LIMIT ?';
  args.push(Number(limit));
  const rows = db.prepare(sql).all(...args);
  return { questions: rows, note: rows.length ? null : 'no_data' };
}
