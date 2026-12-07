import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as ev from '../lib/events.js';

const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return db; };

test('an emitted event is pending until a consumer claims it', () => {
  const db = fresh();
  ev.emit(db, 'system', 'warning.created', { entity: 'early_warnings', entityId: 7, payload: { level: 'HIGH' } });
  assert.equal(ev.pending(db).length, 1);
  const taken = ev.claim(db, 'control_tower');
  assert.equal(taken.length, 1);
  assert.equal(taken[0].payload.level, 'HIGH');
  assert.equal(ev.pending(db).length, 0);
});

test('two consumers cannot take the same event', () => {
  const db = fresh();
  ev.emit(db, 'system', 'gap.detected', { entity: 'coverage_gaps', entityId: 1 });
  assert.equal(ev.claim(db, 'follow_up').length, 1);
  assert.equal(ev.claim(db, 'control_tower').length, 0);
});

test('a failed consumption returns the event to the queue and counts the attempt', () => {
  const db = fresh();
  const e = ev.emit(db, 'system', 'license.expired', { entity: 'media_assets', entityId: 3 });
  ev.claim(db, 'distribution');
  const out = ev.fail(db, e.id, 'destination refused');
  assert.equal(out.attempts, 1);
  assert.equal(ev.pending(db).length, 1);
  assert.equal(ev.recent(db)[0].last_error, 'destination refused');
});

test('a malformed event type is refused instead of entering the queue', () => {
  const db = fresh();
  assert.throws(() => ev.emit(db, 'system', 'Warning Created'), /module.action/);
  assert.equal(ev.pending(db).length, 0);
});

test('consumers can filter by type without losing the rest', () => {
  const db = fresh();
  ev.emit(db, 'system', 'warning.created', { entityId: 1 });
  ev.emit(db, 'system', 'license.expired', { entityId: 2 });
  assert.equal(ev.claim(db, 'control_tower', { type: 'warning.created' }).length, 1);
  assert.equal(ev.pending(db).length, 1);
  assert.equal(ev.pending(db)[0].type, 'license.expired');
});
