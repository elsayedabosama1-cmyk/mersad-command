import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as co from '../lib/service.js';
import * as tw from '../lib/tower.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','Editor','owner')").run().lastInsertRowid);
  return { db, u };
}

test('the tower always has all eighteen sections', () => {
  const { db } = fresh();
  const out = tw.tower(db);
  assert.equal(out.sections.length, 18);
  assert.equal(out.sections[0].key, 'breaking_news');
  assert.ok(out.sections.some((s) => s.key === 'integration_health'));
});

test('sections without a real source say so instead of showing a fake zero', () => {
  const { db } = fresh();
  const out = tw.tower(db);
  assert.deepEqual(out.noSource.sort(), ['advertising_campaigns', 'backup_status', 'financial_summary', 'publishing_failures']);
  for (const s of out.sections.filter((x) => x.status === 'no_source')) {
    assert.equal(s.value, null);
    assert.ok(s.needs && s.needs.length > 5);
  }
});

test('real rows move the numbers that have a source', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'خبر الآن', body: 'نص' });
  db.prepare("UPDATE content_items SET observed_at = datetime('now','-5 minutes') WHERE id = ?").run(id);
  const pending = co.createItem(db, u, { title: 'بانتظار الموافقة', body: 'نص' });
  db.prepare("UPDATE content_items SET status = 'pending_approval' WHERE id = ?").run(pending);
  const out = tw.tower(db);
  const get = (k) => out.sections.find((s) => s.key === k);
  assert.equal(get('breaking_news').value, 1);
  assert.equal(get('breaking_news').status, 'ok');
  assert.equal(get('pending_approvals').value, 1);
});

test('a stale import is reported as stale, not as healthy', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'خبر قديم', body: 'نص' });
  db.prepare("UPDATE content_items SET observed_at = datetime('now','-40 hours') WHERE id = ?").run(id);
  const s = tw.tower(db).sections.find((x) => x.key === 'integration_health');
  assert.equal(s.status, 'stale');
  assert.ok(s.value >= 39);
  assert.ok(s.lastSuccessfulSync);
});

test('an ISO timestamp with Z is read without producing NaN', () => {
  const { db, u } = fresh();
  const id = co.createItem(db, u, { title: 'خبر', body: 'نص' });
  db.prepare('UPDATE content_items SET observed_at = ? WHERE id = ?').run('2026-12-06T21:15:41.000Z', id);
  const s = tw.tower(db).sections.find((x) => x.key === 'integration_health');
  assert.ok(Number.isFinite(s.value), `age should be a number, got ${s.value}`);
  assert.ok(s.value > 0);
});
