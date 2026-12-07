// أفضل وقت نشر: محسوب من توقيت التعليقات الفعلي (بتوقيت القاهرة) وتفاعلها (likes) لكل ساعة.
// هذا مؤشر على وقت تفاعل الجمهور مع المحتوى المنشور، وليس بيانات وصول — ونقول ذلك في كل رد.

const MIN_SAMPLE = 5;

export function engagementByHour(db, { page = null, days = 28 } = {}) {
  const args = [`-${Number(days)} days`];
  let clause = '';
  if (page) { clause = ' AND page_key = ?'; args.push(page); }
  const rows = db
    .prepare(
      `SELECT strftime('%H', COALESCE(created_cairo, created_at, captured_at)) AS hour,
              count(*) AS comments,
              sum(likes) AS likes,
              round(avg(likes), 2) AS avg_likes
         FROM audience_comments
        WHERE COALESCE(created_cairo, created_at, captured_at) >= datetime('now', ?)${clause}
        GROUP BY 1 ORDER BY 1`
    )
    .all(...args);
  if (!rows.length) {
    return { hours: [], recommendation: null, note: 'no_data', basis: 'comment_timestamps_and_likes', timezone: 'Africa/Cairo' };
  }
  const hours = rows.map((r) => ({ hour: r.hour, comments: r.comments, likes: r.likes || 0, avgLikes: r.avg_likes || 0 }));
  const eligible = hours.filter((h) => h.comments >= MIN_SAMPLE);
  const best = eligible.sort((a, b) => b.avgLikes - a.avgLikes || b.comments - a.comments)[0] || null;
  return {
    hours,
    recommendation: best ? { hour: best.hour, avgLikes: best.avgLikes, sample: best.comments } : null,
    minSample: MIN_SAMPLE,
    note: best ? null : 'not_enough_samples',
    basis: 'comment_timestamps_and_likes',
    timezone: 'Africa/Cairo',
    caveat: 'engagement of existing comments, not reach or impressions',
  };
}
