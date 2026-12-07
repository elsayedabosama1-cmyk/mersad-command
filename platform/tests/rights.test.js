import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as ri from '../lib/rights.js';
import * as co from '../lib/service.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','E','editor')").run();
  const uid = Number(u.lastInsertRowid);
  const itemId = co.createItem(db, uid, { title: 'خبر', body: 'نص', kind: 'post' });
  return { db, uid, itemId };
}

test('a licensed asset inside its term is clear', () => {
  const { db, uid, itemId } = fresh();
  ri.addAsset(db, uid, itemId, { label: 'صورة الميدان', owner_name: 'وكالة', license_type: 'licensed', expires_on: '2099-01-01' });
  const gate = ri.publishGate(db, itemId);
  assert.equal(gate.ok, true);
  assert.equal(gate.assetCount, 1);
  assert.equal(gate.blocking.length, 0);
});

test('an expired license blocks publishing and says why', () => {
  const { db, uid, itemId } = fresh();
  ri.addAsset(db, uid, itemId, { label: 'فيديو قديم', owner_name: 'مصور', license_type: 'licensed', expires_on: '2020-01-01' });
  const gate = ri.publishGate(db, itemId);
  assert.equal(gate.ok, false);
  assert.equal(gate.blocking.length, 1);
  assert.equal(gate.blocking[0].reasons[0], 'license expired');
});

test('expiring within 30 days is a warning, not a block', () => {
  const { db, uid, itemId } = fresh();
  const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  ri.addAsset(db, uid, itemId, { label: 'صورة', owner_name: 'مصور', license_type: 'licensed', expires_on: soon });
  const gate = ri.publishGate(db, itemId);
  assert.equal(gate.ok, true);
  assert.equal(gate.warnings[0].status, 'expiring');
});

test('unknown license or a restriction is flagged for review', () => {
  const { db, uid, itemId } = fresh();
  ri.addAsset(db, uid, itemId, { label: 'لقطة', owner_name: 'مجهول', license_type: 'unknown' });
  ri.addAsset(db, uid, itemId, { label: 'خريطة', owner_name: 'جهة', license_type: 'agency', restrictions: 'لا يُعدّل' });
  const gate = ri.publishGate(db, itemId);
  assert.equal(gate.ok, true);
  assert.equal(gate.warnings.length, 2);
  assert.ok(gate.warnings.every((w) => w.status === 'needs_review'));
});

test('an item with no recorded assets says so instead of implying it is cleared', () => {
  const { db, itemId } = fresh();
  const gate = ri.publishGate(db, itemId);
  assert.equal(gate.note, 'no_assets_recorded');
});

test('expiring report returns assets with their computed status', () => {
  const { db, uid, itemId } = fresh();
  ri.addAsset(db, uid, itemId, { label: 'أ', owner_name: 'x', license_type: 'licensed', expires_on: '2020-01-01' });
  const rows = ri.expiringSoon(db, 30);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'expired');
  assert.equal(rows[0].item_title, 'خبر');
});
