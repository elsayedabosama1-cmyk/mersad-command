// إشارة المشاعر: معجم عربي محدود، لا نموذج لغوي. النتيجة «إشارة» لا حكم، والثقة تُحسب من عدد القرائن.
// لا تُستخدم في المنتج قبل مراجعة بشرية، ولا تُعرض كرقم نهائي.
const POSITIVE = ['شكرا','شكراً','ممتاز','رائع','جميل','تحيا','تسلم','برافو','أحسنت','احسنت','الله ينور','عظيم','ممتازة','رائعة','مبروك','ألف مبروك','تغطية ممتازة','ونعم','ربنا يكرمكم','كلام صحيح','اتفق','صح'];
const NEGATIVE = ['سيء','سيئة','زفت','حرام','مشكلة','مشاكل','كارثة','فساد','انقطاع','تأخر','غلاء','مفيش','مهمل','فاشل','كذب','زحمة','تلوث','خطر','مأساة','ماساة','استغلال','سرقة','مرفوض','مش مقبول','للأسف','للاسف','حزين','قرف'];

const hits = (text, list) => list.reduce((n, w) => (text.includes(w) ? n + 1 : n), 0);

export function classify(text) {
  const body = String(text || '');
  const p = hits(body, POSITIVE);
  const n = hits(body, NEGATIVE);
  const polarity = p > n ? 'positive' : n > p ? 'negative' : 'neutral';
  const evidence = p + n;
  // ثقة من القرائن فقط: صفر قرائن = 0، قرينة واحدة = 0.33، ثلاث = 1. لا رقم مخترع.
  const confidence = Math.min(1, Number((evidence / 3).toFixed(2)));
  return { polarity, positiveHits: p, negativeHits: n, confidence, evidence };
}

// تشغيل على دفعة تعليقات لم تُحسب بعد. يعيد عدد ما حُسب فعلاً.
export function runSentiment(db, actor, { page = null, limit = 500 } = {}) {
  const args = [];
  let sql = `SELECT c.id, c.message FROM audience_comments c
              LEFT JOIN comment_sentiment s ON s.comment_id = c.id
              WHERE s.comment_id IS NULL`;
  if (page) { sql += ' AND c.page_key = ?'; args.push(page); }
  sql += ' ORDER BY c.id LIMIT ?';
  args.push(Number(limit));
  const rows = db.prepare(sql).all(...args);
  const insert = db.prepare(
    'INSERT OR REPLACE INTO comment_sentiment (comment_id, polarity, positive_hits, negative_hits, confidence) VALUES (?,?,?,?,?)'
  );
  for (const r of rows) {
    const c = classify(r.message);
    insert.run(r.id, c.polarity, c.positiveHits, c.negativeHits, c.confidence);
  }
  return { computed: rows.length };
}

// الملخص يعرض فقط ما حُسب فعلاً، ويفصل بين إشارة القاعدة والمراجعة البشرية.
export function sentimentSummary(db, { page = null, minConfidence = 0 } = {}) {
  const args = [Number(minConfidence)];
  let join = '';
  if (page) { join = ' AND c.page_key = ?'; args.push(page); }
  const rows = db
    .prepare(
      `SELECT COALESCE(s.final_polarity, s.polarity) AS polarity, count(*) AS n,
              sum(CASE WHEN s.reviewed_at IS NOT NULL THEN 1 ELSE 0 END) AS reviewed
         FROM comment_sentiment s JOIN audience_comments c ON c.id = s.comment_id
        WHERE s.confidence >= ?${join}
        GROUP BY 1`
    )
    .all(...args);
  const byPolarity = { positive: 0, negative: 0, neutral: 0 };
  let reviewed = 0;
  let total = 0;
  for (const r of rows) { byPolarity[r.polarity] = r.n; total += r.n; reviewed += r.reviewed; }
  const unscored = db
    .prepare(
      `SELECT count(*) AS n FROM audience_comments c LEFT JOIN comment_sentiment s ON s.comment_id = c.id WHERE s.comment_id IS NULL${page ? ' AND c.page_key = ?' : ''}`
    )
    .get(...(page ? [page] : [])).n;
  return {
    total,
    byPolarity,
    reviewed,
    unreviewed: total - reviewed,
    notYetScored: unscored,
    method: 'rule_lexicon',
    note: total === 0 ? 'no_data' : 'signal_requires_human_review',
  };
}

export function reviewSentiment(db, actor, commentId, { polarity, note = null }) {
  if (!['positive', 'negative', 'neutral'].includes(polarity)) throw new Error('invalid polarity');
  const row = db.prepare('SELECT comment_id FROM comment_sentiment WHERE comment_id = ?').get(commentId);
  if (!row) throw new Error('sentiment not computed for this comment');
  db.prepare("UPDATE comment_sentiment SET final_polarity = ?, origin = 'manual', reviewed_by = ?, reviewed_at = datetime('now'), review_note = ? WHERE comment_id = ?")
    .run(polarity, actor, note, commentId);
  return { polarity };
}
