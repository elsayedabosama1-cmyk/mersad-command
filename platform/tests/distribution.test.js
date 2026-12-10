import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as dx from '../lib/distribution.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const a = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('owner@x.y','Owner','owner')").run().lastInsertRowid);
  db.prepare("INSERT INTO destinations (key, name, kind, publish_mode, approval_required, scheduling, active) VALUES ('fb-a','صفحة أ','facebook_page','auto',1,1,1)").run();
  db.prepare("INSERT INTO destinations (key, name, kind, publish_mode, approval_required, scheduling, active) VALUES ('fb-b','صفحة ب','facebook_page','auto',1,1,1)").run();
  const item = Number(
    db
      .prepare("INSERT INTO content_items (title, body, kind, status, current_version) VALUES ('خبر المحلة','نص الخبر الأصلي','post', 'draft', 1)")
      .run().lastInsertRowid
  );
  return { db, a, item };
}

test('configuring a destination does not connect it', () => {
  const { db, a } = fresh();
  const cfg = dx.configureDestination(db, a, 1, { max_chars: 280, link_mode: 'none', hashtags: 'المحلة اقتصاد' });
  assert.equal(cfg.connection_state, 'not_connected');
  assert.equal(cfg.max_chars, 280);
  assert.throws(() => dx.setConnection(db, a, 1, 'connected'), /note/);
  assert.equal(dx.setConnection(db, a, 1, 'connected', 'صفحة فيسبوك عبر OAuth').connection_state, 'connected');
});

test('an unapproved item is queued as blocked, and says why', () => {
  const { db, a, item } = fresh();
  dx.configureDestination(db, a, 1, {});
  const job = dx.enqueue(db, a, item, 1);
  assert.equal(job.status, 'blocked');
  assert.match(job.block_reason, /approval/);
});

test('the same item, destination and version never produces a second job', () => {
  const { db, a, item } = fresh();
  dx.configureDestination(db, a, 1, {});
  const one = dx.enqueue(db, a, item, 1);
  const two = dx.enqueue(db, a, item, 1);
  assert.equal(one.id, two.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM distribution_jobs').get().n, 1);
});

test('run stops at the connection check, and again at publishing being off', () => {
  const { db, a, item } = fresh();
  dx.configureDestination(db, a, 1, {});
  db.prepare("INSERT INTO approvals (item_id, version, decision, decided_by) VALUES (?, 1, 'approved', ?)").run(item, a);
  const job = dx.enqueue(db, a, item, 1);
  assert.equal(job.status, 'ready');
  let run = dx.runDue(db, a);
  assert.deepEqual(run.reasons, { 'destination not connected': 1 });
  dx.setConnection(db, a, 1, 'connected', 'OAuth');
  dx.retry(db, a, job.id);
  run = dx.runDue(db, a);
  assert.deepEqual(run.reasons, { 'publishing disabled in this build': 1 });
  const after = db.prepare('SELECT * FROM distribution_jobs WHERE id = ?').get(job.id);
  assert.equal(after.status, 'blocked');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM distribution_attempts WHERE job_id = ?').get(job.id).n, 3); // محاولة، إعادة، محاولة
});

test('a newer version invalidates the approval and stops the job', () => {
  const { db, a, item } = fresh();
  dx.configureDestination(db, a, 1, {});
  db.prepare("INSERT INTO approvals (item_id, version, decision, decided_by) VALUES (?, 1, 'approved', ?)").run(item, a);
  const job = dx.enqueue(db, a, item, 1);
  db.prepare("UPDATE content_items SET current_version = 2, body = 'نص معدّل' WHERE id = ?").run(item);
  const run = dx.runDue(db, a);
  assert.match(JSON.stringify(run.reasons), /invalidated/);
  assert.equal(db.prepare('SELECT status FROM distribution_jobs WHERE id = ?').get(job.id).status, 'blocked');
});

test('an item already published to a destination is not queued again', () => {
  const { db, a, item } = fresh();
  dx.configureDestination(db, a, 1, {});
  db.prepare("INSERT INTO approvals (item_id, version, decision, decided_by) VALUES (?, 1, 'approved', ?)").run(item, a);
  db.prepare("INSERT INTO posts (item_id, destination_id, version, status) VALUES (?, 1, 1, 'published')").run(item);
  const job = dx.enqueue(db, a, item, 1);
  assert.equal(job.status, 'skipped_duplicate');
});

test('each destination gets its own version, trimmed to its own limit', () => {
  const { db, a, item } = fresh();
  dx.configureDestination(db, a, 1, { max_chars: 12, link_mode: 'none', hashtags: 'المحلة' });
  dx.configureDestination(db, a, 2, { max_chars: 500, link_mode: 'full' });
  db.prepare("UPDATE content_items SET source_url = 'https://example.test/news/1' WHERE id = ?").run(item);
  const a1 = dx.formatFor(db, item, 1);
  const a2 = dx.formatFor(db, item, 2);
  assert.ok(a1.body.length <= 12 && a1.body.endsWith('…'));
  assert.equal(a1.link, null);
  assert.deepEqual(a1.hashtags, ['#المحلة']);
  assert.equal(a2.body, 'نص الخبر الأصلي');
  assert.equal(a2.link, 'https://example.test/news/1');
});

test('retry is capped and blocked jobs report by destination', () => {
  const { db, a, item } = fresh();
  dx.configureDestination(db, a, 1, {});
  const job = dx.enqueue(db, a, item, 1);
  dx.configureDestination(db, a, 1, {});
  dx.retry(db, a, job.id);
  dx.runDue(db, a);
  dx.retry(db, a, job.id);
  dx.runDue(db, a);
  dx.retry(db, a, job.id);
  assert.throws(() => dx.retry(db, a, job.id), /retry limit/);
  const rep = dx.report(db);
  assert.equal(rep.publishingEnabled, false);
  assert.ok(rep.rows.length >= 1);
  assert.equal(dx.summary(db).no_source, 'no_connected_destinations');
});
