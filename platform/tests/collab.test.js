import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as co from '../lib/service.js';
import * as cb from '../lib/collab.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const a = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','Editor','editor')").run().lastInsertRowid);
  const b = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('w@x.y','Writer','editor')").run().lastInsertRowid);
  const itemId = co.createItem(db, a, { title: 'خبر المحلة', body: 'نص' });
  return { db, a, b, itemId };
}
const day = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

test('assigning a story shows up in that writer work queue', () => {
  const { db, a, b, itemId } = fresh();
  cb.assign(db, a, itemId, { assignee: b, note: 'راجع الأرقام', dueOn: day(2) });
  const work = cb.myWork(db, b);
  assert.equal(work.open, 1);
  assert.equal(work.overdue, 0);
  assert.equal(work.items[0].title, 'خبر المحلة');
  assert.equal(cb.myWork(db, a).open, 0);
});

test('a passed due date is reported as overdue, not hidden', () => {
  const { db, a, b, itemId } = fresh();
  cb.assign(db, a, itemId, { assignee: b, dueOn: day(-1) });
  const work = cb.myWork(db, b);
  assert.equal(work.overdue, 1);
  assert.equal(work.items[0].overdue, true);
});

test('closing twice is refused instead of silently overwriting who closed it', () => {
  const { db, a, b, itemId } = fresh();
  const asg = cb.assign(db, a, itemId, { assignee: b });
  cb.closeAssignment(db, b, asg.id, 'done');
  assert.throws(() => cb.closeAssignment(db, a, asg.id, 'dropped'), /already closed/);
  assert.equal(cb.myWork(db, b).open, 0);
});

test('comments keep their author and kind, and a decision can be resolved by someone else', () => {
  const { db, a, b, itemId } = fresh();
  const q = cb.comment(db, b, itemId, { body: 'من صوّر الصورة؟', kind: 'question' });
  cb.resolveComment(db, a, q.id);
  const rows = cb.commentsFor(db, itemId);
  assert.equal(rows[0].author_name, 'Writer');
  assert.equal(rows[0].kind, 'question');
  assert.ok(rows[0].resolved_at);
});

test('an empty comment is refused', () => {
  const { db, b, itemId } = fresh();
  assert.throws(() => cb.comment(db, b, itemId, { body: '   ' }), /required/);
});

test('the activity log carries comments, assignments and versions together', () => {
  const { db, a, b, itemId } = fresh();
  cb.comment(db, b, itemId, { body: 'جاهز للمراجعة' });
  cb.assign(db, a, itemId, { assignee: b });
  const types = cb.activityFor(db, itemId).map((e) => e.type);
  assert.ok(types.includes('comment'));
  assert.ok(types.includes('assignment'));
  assert.ok(types.includes('version'));
});
