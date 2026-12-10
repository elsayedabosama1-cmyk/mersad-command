import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as co from '../lib/service.js';
import * as ed from '../lib/editorial.js';
import * as wn from '../lib/warnings.js';
import * as ev from '../lib/events.js';

function setup(recent, older) {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','Editor','owner')").run().lastInsertRowid);
  const topic = ed.createTopic(db, u, { slug: 'gold', title: 'الذهب', keywords: 'ذهب' });
  const topicId = topic.id || topic;
  const mk = (n, hoursAgo, src) => {
    for (let i = 0; i < n; i += 1) {
      const id = co.createItem(db, u, { title: `خبر ${i}`, body: 'نص' });
      db.prepare("UPDATE content_items SET observed_at = datetime('now', ?), source_name = ? WHERE id = ?").run(`-${hoursAgo} hours`, src, id);
      ed.linkItemToTopic(db, u, topicId, id);
    }
  };
  mk(recent, 1, 'مصدر أ');
  mk(older, 48, 'مصدر ب');
  return { db, u, topicId };
}

test('a burst above the topic baseline raises a warning with its evidence', () => {
  const { db, u, topicId } = setup(12, 7);
  const out = wn.raise(db, u, topicId, { windowHours: 24, date: '2026-12-07' });
  assert.equal(out.raised, true);
  assert.ok(['MEDIUM', 'HIGH', 'CRITICAL'].includes(out.warning.level));
  const evidence = wn.evidenceFor(db, out.warning.id);
  assert.ok(evidence.length >= 3);
  assert.ok(evidence.some((e) => e.kind === 'volume'));
});

test('a warning emits an event so other modules can react', () => {
  const { db, u, topicId } = setup(12, 7);
  wn.raise(db, u, topicId, { windowHours: 24, date: '2026-12-07' });
  const pending = ev.pending(db, { type: 'warning.created' });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].payload.level !== undefined, true);
});

test('too few items is reported as insufficient evidence, not as a low warning', () => {
  const { db, u, topicId } = setup(2, 0);
  const out = wn.raise(db, u, topicId, { windowHours: 24, date: '2026-12-07' });
  assert.equal(out.raised, false);
  assert.equal(out.reason, 'insufficient_evidence');
});

test('the same topic does not produce two warnings on the same day', () => {
  const { db, u, topicId } = setup(12, 7);
  const first = wn.raise(db, u, topicId, { windowHours: 24, date: '2026-12-07' });
  const second = wn.raise(db, u, topicId, { windowHours: 24, date: '2026-12-07' });
  assert.equal(first.raised, true);
  assert.equal(second.raised, false);
  assert.equal(second.reason, 'already_raised_today');
});

test('accuracy counts only reviewed warnings and refuses a second review', () => {
  const { db, u, topicId } = setup(12, 7);
  const a = wn.raise(db, u, topicId, { windowHours: 24, date: '2026-12-07' });
  assert.equal(wn.accuracy(db).accuracy, null);
  wn.review(db, u, a.warning.id, { decision: 'confirmed', note: 'ظهر في تغطية المصادر' });
  assert.throws(() => wn.review(db, u, a.warning.id, { decision: 'dismissed' }), /already reviewed/);
  const acc = wn.accuracy(db);
  assert.equal(acc.reviewed, 1);
  assert.equal(acc.accuracy, 100);
});

test('a topic with almost no history cannot produce a spike: the baseline is too thin', () => {
  const { db, u, topicId } = setup(45, 1);
  const out = wn.raise(db, u, topicId, { windowHours: 24, date: '2026-12-07' });
  assert.equal(out.raised, false);
  assert.equal(out.reason, 'baseline_too_thin');
  assert.equal(wn.listWarnings(db, { status: null }).length, 0);
});
