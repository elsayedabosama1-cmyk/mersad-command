// التعاون: تكليف بخبر، نقاش عليه، وسجل ما جرى. كل شيء مربوط بالخبر نفسه لا بمحادثة منفصلة.
const TODAY = () => new Date().toISOString().slice(0, 10);

function userOrThrow(db, id) {
  const u = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(id);
  if (!u) throw new Error('user not found');
  return u;
}
function itemOrThrow(db, id) {
  const i = db.prepare('SELECT id, title, status FROM content_items WHERE id = ?').get(id);
  if (!i) throw new Error('item not found');
  return i;
}

export function assign(db, actor, itemId, { assignee, note = null, dueOn = null } = {}) {
  const item = itemOrThrow(db, itemId);
  if (!assignee) throw new Error('assignee is required');
  userOrThrow(db, assignee);
  if (dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) throw new Error('dueOn must be YYYY-MM-DD');
  const info = db
    .prepare('INSERT INTO item_assignments (item_id, assignee, assigned_by, note, due_on) VALUES (?,?,?,?,?)')
    .run(itemId, assignee, actor, note, dueOn);
  return { id: Number(info.lastInsertRowid), itemId, title: item.title, assignee, dueOn, status: 'open' };
}

export function closeAssignment(db, actor, assignmentId, status = 'done') {
  if (!['done', 'dropped'].includes(status)) throw new Error('status must be done or dropped');
  const row = db.prepare('SELECT * FROM item_assignments WHERE id = ?').get(assignmentId);
  if (!row) throw new Error('assignment not found');
  if (row.status !== 'open') throw new Error('assignment already closed');
  db.prepare("UPDATE item_assignments SET status = ?, closed_at = datetime('now') WHERE id = ?").run(status, assignmentId);
  return { id: assignmentId, status, closedBy: actor };
}

export function assignmentsFor(db, itemId) {
  return db
    .prepare(
      `SELECT a.*, u.name AS assignee_name, b.name AS assigned_by_name
         FROM item_assignments a JOIN users u ON u.id = a.assignee JOIN users b ON b.id = a.assigned_by
        WHERE a.item_id = ? ORDER BY a.id DESC`
    )
    .all(itemId)
    .map((r) => ({ ...r, overdue: r.status === 'open' && r.due_on ? r.due_on < TODAY() : false }));
}

// ما عليّ أنا الآن: مفتوح ومتأخر ومستحق اليوم، مع عنوان الخبر وحالته.
export function myWork(db, userId) {
  const rows = db
    .prepare(
      `SELECT a.id, a.item_id, a.due_on, a.note, a.created_at, c.title, c.status AS item_status
         FROM item_assignments a JOIN content_items c ON c.id = a.item_id
        WHERE a.assignee = ? AND a.status = 'open'
        ORDER BY (a.due_on IS NULL), a.due_on, a.id`
    )
    .all(userId);
  const today = TODAY();
  const work = rows.map((r) => ({ ...r, overdue: r.due_on ? r.due_on < today : false, dueToday: r.due_on === today }));
  return {
    open: work.length,
    overdue: work.filter((w) => w.overdue).length,
    dueToday: work.filter((w) => w.dueToday).length,
    items: work,
  };
}

export function comment(db, actor, itemId, { body, kind = 'note' } = {}) {
  itemOrThrow(db, itemId);
  if (!body || !String(body).trim()) throw new Error('comment body is required');
  if (!['note', 'question', 'decision'].includes(kind)) throw new Error('kind must be note, question or decision');
  const info = db
    .prepare('INSERT INTO item_comments (item_id, author, body, kind) VALUES (?,?,?,?)')
    .run(itemId, actor, String(body).trim(), kind);
  return { id: Number(info.lastInsertRowid), itemId, kind };
}

export function resolveComment(db, actor, commentId) {
  const row = db.prepare('SELECT * FROM item_comments WHERE id = ?').get(commentId);
  if (!row) throw new Error('comment not found');
  if (row.resolved_at) return { id: commentId, alreadyResolved: true, resolvedBy: row.resolved_by };
  db.prepare("UPDATE item_comments SET resolved_by = ?, resolved_at = datetime('now') WHERE id = ?").run(actor, commentId);
  return { id: commentId, resolved: true };
}

export function commentsFor(db, itemId) {
  return db
    .prepare(
      `SELECT c.*, u.name AS author_name FROM item_comments c JOIN users u ON u.id = c.author
        WHERE c.item_id = ? ORDER BY c.id`
    )
    .all(itemId);
}

// سجل واحد للخبر: التعليقات والتكليفات وتغييرات الحالة، مرتبة بالوقت.
export function activityFor(db, itemId) {
  itemOrThrow(db, itemId);
  const events = [];
  for (const c of commentsFor(db, itemId)) {
    events.push({ at: c.created_at, type: 'comment', who: c.author_name, detail: c.body, kind: c.kind });
  }
  for (const a of assignmentsFor(db, itemId)) {
    events.push({ at: a.created_at, type: 'assignment', who: a.assigned_by_name, detail: `assigned to ${a.assignee_name}${a.due_on ? ` due ${a.due_on}` : ''}` });
    if (a.closed_at) events.push({ at: a.closed_at, type: 'assignment_closed', who: a.assignee_name, detail: a.status });
  }
  for (const v of db.prepare('SELECT version, created_at, created_by FROM content_versions WHERE item_id = ? ORDER BY version').all(itemId)) {
    events.push({ at: v.created_at, type: 'version', who: String(v.created_by || ''), detail: `v${v.version}` });
  }
  return events.sort((x, y) => String(x.at).localeCompare(String(y.at)));
}
