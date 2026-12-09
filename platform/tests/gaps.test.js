import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as co from '../lib/service.js';
import * as ed from '../lib/editorial.js';
import * as gaps from '../lib/gaps.js';
import * as ev from '../lib/events.js';

function setup() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','Editor','owner')").run().lastInsertRowid);
  const gold = ed.createTopic(db, u, { slug: 'gold', title: 'الذهب', keywords: 'ذهب' });
  const dollar = ed.createTopic(db, u, { slug: 'dollar', title: 'الدولار', keywords: 'دولار' });
  const add = (topicId, n, src) => {
    for (let i = 0; i < n; i += 1) {
      const id = co.createItem(db, u, { title: `خبر ${i}`, body: 'نص' });
      db.prepare("UPDATE content_items SET observed_at = datetime('now','-2 hours'), source_name = ? WHERE id = ?").run(src, id);
      ed.linkItemToTopic(db, u, topicId, id);
    }
  };
  return { db, u, gold: gold.id || gold, dollar: dollar.id || dollar, add };
}

test('a heavily covered topic we never published appears as a gap, ranked by volume', () => {
  const { db, u, gold, add } = setup();
  add(gold, 6, 'مصدر أ');
  const out = gaps.detect(db, u, { windowHours: 24, date: '2026-12-07' });
  assert.equal(out.created.length, 1);
  assert.equal(out.created[0].externalItems, 6);
  assert.ok(out.created[0].score > 0);
  assert.equal(out.baseline, 'no_published_content_yet');
});

test('a topic we did publish is not a gap', () => {
  const { db, u, dollar, add } = setup();
  add(dollar, 6, 'مصدر ب');
  const published = db.prepare("SELECT id FROM content_items WHERE source_name = 'مصدر ب' LIMIT 1").get();
  db.prepare("INSERT INTO approvals (item_id, version, decision, decided_by) VALUES (?,1,'approved',?)").run(published.id, u);
  db.prepare("UPDATE content_items SET status = 'published' WHERE id = ?").run(published.id);
  const out = gaps.detect(db, u, { windowHours: 24, date: '2026-12-07' });
  assert.equal(out.created.length, 0);
  assert.ok(out.skipped.some((s) => s.reason === 'we_covered_it'));
  assert.equal(out.baseline, 'our_published_content');
});

test('a gap emits an event and is recorded once per day', () => {
  const { db, u, gold, add } = setup();
  add(gold, 6, 'مصدر أ');
  gaps.detect(db, u, { windowHours: 24, date: '2026-12-07' });
  const again = gaps.detect(db, u, { windowHours: 24, date: '2026-12-07' });
  assert.equal(again.created.length, 0);
  assert.equal(ev.pending(db, { type: 'gap.detected' }).length, 1);
});

test('converting a gap closes it and emits the conversion', () => {
  const { db, u, gold, add } = setup();
  add(gold, 6, 'مصدر أ');
  const out = gaps.detect(db, u, { windowHours: 24, date: '2026-12-07' });
  gaps.convert(db, u, out.created[0].id);
  assert.equal(gaps.listGaps(db, { status: 'open' }).length, 0);
  assert.throws(() => gaps.convert(db, u, out.created[0].id), /already closed/);
  assert.equal(ev.pending(db, { type: 'gap.converted' }).length, 1);
});
