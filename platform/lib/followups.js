// مولد المتابعات: سؤال من رقم ورد في النص، أو مصدر ناقص، أو تعليق لم يُطلب.
// كل مهمة تحمل سببها (reason) حتى يعرف المحرر من أين جاءت، ولا تُنشر اتهامات من تلقاء نفسها.
const NUM = /[0-9\u0660-\u0669][0-9\u0660-\u0669.,%]*/g;
// لا نسأل عن رقم ليس كمية: تاريخ (6 ديسمبر)، أو رقم عيار/ترتيب بلا وحدة.
const MONTHS = /(يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر)/;
const UNITS = /(%|٪|جنيه|جنية|جنيها|دولار|يورو|ريال|مليون|مليار|ألف|الف|طن|كيلو|متر|كم|ساعة|ساعات|يوم|أيام|شهر|أشهر|نسمة|فدان|مليار)/;
function meaningful(sentence, num) {
  // نستثني الرقم الملاصق لاسم شهر فقط، لا الجملة كلها: «6 ديسمبر» تاريخ، و«5930 جنيها» كمية.
  const at = sentence.indexOf(num);
  const near = sentence.slice(Math.max(0, at - 12), at + num.length + 12);
  if (MONTHS.test(near)) return false;
  if (UNITS.test(sentence)) return true;
  const digits = num.replace(/[^0-9\u0660-\u0669]/g, '');
  return digits.length >= 3;
}

function sentencesWithNumbers(text, limit = 3) {
  const out = [];
  for (const s of String(text || '').split(/[.!؟?\n]+/)) {
    const digitsOf = (n) => n.replace(/[^0-9\u0660-\u0669]/g, '').length;
    const m = (s.match(NUM) || [])
      .filter((n) => meaningful(s, n))
      .sort((a, b) => digitsOf(b) - digitsOf(a))[0];
    if (m && s.trim().length > 8) out.push({ sentence: s.trim(), number: m });
    if (out.length >= limit) break;
  }
  return out;
}

export function generate(db, actor, { itemId, gapId = null } = {}) {
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  const text = `${item.title || ''} ${item.body || ''}`;
  const wanted = [];
  if (!item.source_url) wanted.push({ kind: 'missing_info', body: 'ما مصدر هذا الخبر؟ لا يوجد رابط مصدر مسجل.', reason: 'source_url_missing' });
  for (const s of sentencesWithNumbers(text)) {
    wanted.push({ kind: 'question', body: `تحقق من الرقم ${s.number}: «${s.sentence}» — من أصدره وبأي منهج؟`, reason: `number_in_text:${s.number}` });
  }
  if (item.source_name) wanted.push({ kind: 'comment_request', body: `طلب تعليق من ${item.source_name} على ما نُشر عنه.`, reason: `source_named:${item.source_name}` });
  if (!wanted.length) wanted.push({ kind: 'assignment', body: 'لا إشارة قابلة للتحقق في النص؛ حدد ما ينقص الخبر قبل النشر.', reason: 'no_signal_found' });

  const insert = db.prepare('INSERT OR IGNORE INTO follow_up_tasks (item_id, gap_id, kind, body, reason, created_by) VALUES (?,?,?,?,?,?)');
  const created = [];
  for (const w of wanted) {
    const res = insert.run(itemId, gapId, w.kind, w.body, w.reason, actor);
    if (res.changes === 1) created.push({ id: Number(res.lastInsertRowid), ...w });
  }
  return { itemId, created, note: 'tasks_are_internal_only_never_published' };
}

export function assignTask(db, actor, taskId, { assignee, dueOn = null } = {}) {
  const task = db.prepare('SELECT * FROM follow_up_tasks WHERE id = ?').get(taskId);
  if (!task) throw new Error('task not found');
  if (!assignee) throw new Error('assignee is required');
  if (!db.prepare('SELECT 1 AS ok FROM users WHERE id = ?').get(assignee)) throw new Error('assignee not found');
  if (dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) throw new Error('dueOn must be YYYY-MM-DD');
  db.prepare('UPDATE follow_up_tasks SET assignee = ?, due_on = ? WHERE id = ?').run(assignee, dueOn, taskId);
  return { id: taskId, assignee, dueOn };
}

const NEXT = { open: ['sent'], sent: ['answered'], answered: ['closed'] };

export function advance(db, actor, taskId, { to, response = null } = {}) {
  const task = db.prepare('SELECT * FROM follow_up_tasks WHERE id = ?').get(taskId);
  if (!task) throw new Error('task not found');
  if (!NEXT[task.status] || !NEXT[task.status].includes(to)) {
    throw new Error(`cannot move a task from ${task.status} to ${to}`);
  }
  if (to === 'answered' && !response) throw new Error('an answered task needs the response text');
  db.prepare("UPDATE follow_up_tasks SET status = ?, response = COALESCE(?, response), closed_at = CASE WHEN ? = 'closed' THEN datetime('now') ELSE closed_at END WHERE id = ?").run(
    to, response, to, taskId
  );
  return { id: taskId, status: to };
}

export function listTasks(db, { status = 'open', itemId = null, limit = 100 } = {}) {
  const args = [];
  const clauses = [];
  if (status) { clauses.push('t.status = ?'); args.push(status); }
  if (itemId) { clauses.push('t.item_id = ?'); args.push(itemId); }
  args.push(limit);
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT t.*, c.title AS item_title, u.name AS assignee_name
         FROM follow_up_tasks t LEFT JOIN content_items c ON c.id = t.item_id LEFT JOIN users u ON u.id = t.assignee
        ${where} ORDER BY (t.due_on IS NULL), t.due_on, t.id DESC LIMIT ?`
    )
    .all(...args);
}
