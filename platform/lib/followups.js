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

// معطّل بقرار المالك — ٧ ديسمبر ٢٠٢٦: المولّدات اللي كانت بتخترع مهام من «رقم في النص»
// أو «اسم مصدر مذكور» اتقفلت. المهمة تظهر فقط لو فيه حدث خارجي حقيقي: تعليق أو رسالة من
// شخص برّه، موعد نهائي، فشل، أو قرار مطلوب من المالك. استدعاء بدون حدث مسجّل مايعملش حاجة.
const REAL_EVENTS = new Set(['external_comment', 'external_message', 'deadline', 'failure', 'decision']);
// كل حدث بيقابل نوع مهمة مسموح في المخطط (015_followups.sql)، عشان الإدخال يعدي من غير ما نغيّر قاعدة البيانات.
const EVENT_KIND = { external_comment: 'comment_request', external_message: 'comment_request', deadline: 'assignment', failure: 'missing_info', decision: 'question' };
const KINDS = new Set(['question', 'missing_info', 'comment_request', 'assignment']);

export function generate(db, actor, { itemId, gapId = null, event = null, eventRef = null, body = null, kind = null } = {}) {
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  if (!event || !REAL_EVENTS.has(event)) {
    return { itemId, created: [], skipped: 'no_real_external_event',
             note: 'مولّدات «رقم في النص» و«اسم المصدر» متوقفة؛ المهمة تحتاج حدثًا خارجيًا حقيقيًا.' };
  }
  if (!body) throw new Error('a task backed by an event needs its own body text');
  const taskKind = kind || EVENT_KIND[event];
  if (!KINDS.has(taskKind)) throw new Error(`unknown task kind: ${taskKind}`);
  const reason = event + ':' + (eventRef || '');
  // ON CONFLICT بدل INSERT OR IGNORE: التكرار بيتلغي، لكن أي مخالفة حقيقية للمخطط بتظهر كخطأ مش بتتبلع.
  const res = db.prepare('INSERT INTO follow_up_tasks (item_id, gap_id, kind, body, reason, created_by) VALUES (?,?,?,?,?,?) ON CONFLICT (item_id, kind, body) DO NOTHING')
    .run(itemId, gapId, taskKind, String(body), reason, actor);
  const created = res.changes === 1 ? [{ id: Number(res.lastInsertRowid), kind: taskKind, body, reason }] : [];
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
