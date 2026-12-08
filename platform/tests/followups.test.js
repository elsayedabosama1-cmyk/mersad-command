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

// القرار (٧ ديسمبر ٢٠٢٦): مفيش مهمة من «رقم في النص» ولا من «مصدر ناقص».
// المهمة تظهر بس لما فيه حدث خارجي حقيقي، وبنوع مسموح في المخطط.
test('a number in the text does not invent a task on its own', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'ارتفاع 25% في الأسعار', body: 'قال التقرير إن الأسعار ارتفعت 25% خلال شهر.' });
  const out = fu.generate(db, u, { itemId: id });
  assert.equal(out.created.length, 0);
  assert.equal(out.skipped, 'no_real_external_event');
  assert.equal(fu.listTasks(db, { status: 'open' }).length, 0);
});

test('a comment from outside becomes a task that carries its reason', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'خبر بلا رابط', body: 'نص' });
  const out = fu.generate(db, u, { itemId: id, event: 'external_comment', eventRef: 'c1', body: 'قارئ سأل عن مصدر الرقم' });
  assert.equal(out.created.length, 1);
  assert.equal(out.created[0].kind, 'comment_request');
  assert.equal(out.created[0].reason, 'external_comment:c1');
  assert.equal(out.note, 'tasks_are_internal_only_never_published');
});

test('every real event maps to a task kind the schema accepts', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'خبر', body: 'نص' });
  const want = { deadline: 'assignment', failure: 'missing_info', decision: 'question', external_message: 'comment_request' };
  for (const [event, kind] of Object.entries(want)) {
    const out = fu.generate(db, u, { itemId: id, event, eventRef: event, body: `مهمة من ${event}` });
    assert.equal(out.created.length, 1, `${event} should create a task`);
    assert.equal(out.created[0].kind, kind);
  }
  assert.throws(() => fu.generate(db, u, { itemId: id, event: 'external_comment', body: 'نص', kind: 'external_event' }), /unknown task kind/);
});

test('generating twice does not duplicate the same task', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'خبر', body: 'نص' });
  const opts = { itemId: id, event: 'external_comment', eventRef: 'c9', body: 'تعليق واحد' };
  const first = fu.generate(db, u, opts);
  const second = fu.generate(db, u, opts);
  assert.equal(first.created.length, 1);
  assert.equal(second.created.length, 0);
  assert.equal(fu.listTasks(db, { status: 'open' }).length, 1);
});

test('a task needs a response before it can be closed, and moves in order', () => {
  const { db, u, w } = fresh();
  const id = co.createItem(db, u, { title: 'خبر', body: 'نص' });
  const task = fu.generate(db, u, { itemId: id, event: 'external_comment', eventRef: 'c2', body: 'تعليق من قارئ' }).created[0];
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
