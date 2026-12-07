import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as co from '../lib/service.js';
import * as fu from '../lib/followups.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','Editor','owner')").run().lastInsertRowid);
  const w = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('w@x.y','Writer','editor')").run().lastInsertRowid);
  return { db, u, w };
}

test('a number in the text becomes a verification question carrying that number', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'ارتفاع 25% في الأسعار', body: 'قال التقرير إن الأسعار ارتفعت 25% خلال شهر.' });
  const out = fu.generate(db, u, { itemId: id });
  assert.ok(out.created.some((t) => t.kind === 'question' && t.body.includes('25%')));
  assert.equal(out.note, 'tasks_are_internal_only_never_published');
});

test('a story without a source link gets a missing-information task, not a guess', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'خبر بلا رابط', body: 'نص' });
  const out = fu.generate(db, u, { itemId: id });
  assert.ok(out.created.some((t) => t.kind === 'missing_info' && t.reason === 'source_url_missing'));
});

test('generating twice does not duplicate the same task', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'ارتفاع 10% في المبيعات', body: 'نص' });
  const first = fu.generate(db, u, { itemId: id });
  const second = fu.generate(db, u, { itemId: id });
  assert.ok(first.created.length > 0);
  assert.equal(second.created.length, 0);
});

test('a task needs a response before it can be closed, and moves in order', () => {
  const { db, u, w } = fresh();
  const id = co.createItem(db, u, { title: 'خبر', body: 'نص' });
  const task = fu.generate(db, u, { itemId: id }).created[0];
  fu.assignTask(db, u, task.id, { assignee: w, dueOn: '2026-12-08' });
  assert.throws(() => fu.advance(db, u, task.id, { to: 'closed' }), /cannot move/);
  fu.advance(db, u, task.id, { to: 'sent' });
  assert.throws(() => fu.advance(db, u, task.id, { to: 'answered' }), /needs the response text/);
  fu.advance(db, u, task.id, { to: 'answered', response: 'الرقم من بيان رسمي' });
  fu.advance(db, u, task.id, { to: 'closed' });
  const closed = fu.listTasks(db, { status: 'closed' });
  assert.equal(closed.length, 1);
  assert.equal(closed[0].response, 'الرقم من بيان رسمي');
});

test('a date is not treated as a quantity to verify', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'سعر الذهب اليوم الأحد 6 ديسمبر 2026', body: 'عيار 21 يغلق عند 5930 جنيها.' });
  const out = fu.generate(db, u, { itemId: id });
  const bodies = out.created.map((t) => t.body).join(' | ');
  assert.ok(!bodies.includes('تحقق من الرقم 6'));
  assert.ok(bodies.includes('5930'));
});
