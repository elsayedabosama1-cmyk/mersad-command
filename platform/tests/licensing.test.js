import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as lic from '../lib/licensing.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  return { db };
}

const base = {
  client_name: 'صحيفة النيل',
  ownership_basis: 'owned',
  permitted_usage: ['publish', 'archive'],
  permitted_destinations: ['nile.example', 'sada.example'],
  starts_on: '2026-01-01',
  expires_on: '2027-01-01',
  fee_amount: 12000,
};

test('a request needs an ownership basis and evidence when we do not own the content', () => {
  const { db } = fresh();
  assert.throws(() => lic.createRequest(db, 'a@x.y', { ...base, ownership_basis: 'agency' }), /evidence/);
  const r = lic.createRequest(db, 'a@x.y', { ...base, ownership_basis: 'agency', ownership_evidence: 'عقد وكالة 2026/14' });
  assert.equal(r.approval_state, 'requested');
  assert.equal(r.code, `LIC-${new Date().getUTCFullYear()}-001`);
});

test('usage is refused until the request is approved', () => {
  const { db } = fresh();
  const r = lic.createRequest(db, 'a@x.y', base);
  assert.equal(lic.checkUse(db, r.id, { destination: 'nile.example', usageType: 'publish' }).allowed, false);
  lic.decide(db, 'boss@x.y', r.id, { approve: true, note: 'تم' });
  assert.equal(lic.checkUse(db, r.id, { destination: 'nile.example', usageType: 'publish' }).allowed, true);
});

test('a destination or usage outside the license is blocked, and the attempt is still recorded', () => {
  const { db } = fresh();
  const r = lic.createRequest(db, 'a@x.y', base);
  lic.decide(db, 'boss@x.y', r.id, { approve: true });
  assert.throws(() => lic.recordUsage(db, 'e@x.y', r.id, { destination: 'other.example', usageType: 'publish' }), /not permitted/);
  assert.throws(() => lic.recordUsage(db, 'e@x.y', r.id, { destination: 'nile.example', usageType: 'translate' }), /not permitted/);
  const hist = lic.usageHistory(db, r.id);
  assert.equal(hist.length, 2);
  assert.ok(hist.every((h) => h.allowed === 0 && h.block_reason));
});

test('an expired license blocks use even though it was approved', () => {
  const { db } = fresh();
  const r = lic.createRequest(db, 'a@x.y', { ...base, expires_on: '2026-06-30' });
  lic.decide(db, 'boss@x.y', r.id, { approve: true });
  const later = new Date('2026-12-07T00:00:00Z');
  assert.equal(lic.statusOf(lic.get(db, r.id), later).status, 'expired');
  assert.equal(lic.checkUse(db, r.id, { destination: 'nile.example', usageType: 'publish', now: later }).allowed, false);
  assert.throws(() => lic.recordUsage(db, 'e@x.y', r.id, { destination: 'nile.example', usageType: 'publish', now: later }), /expired/);
});

test('renewals surface a license inside the window, and revenue only counts decided ones', () => {
  const { db } = fresh();
  const r = lic.createRequest(db, 'a@x.y', { ...base, expires_on: '2026-12-20' });
  const pending = lic.createRequest(db, 'a@x.y', { ...base, client_name: 'قناة', fee_amount: 5000 });
  lic.decide(db, 'boss@x.y', r.id, { approve: true });
  const now = new Date('2026-12-07T00:00:00Z');
  const soon = lic.renewals(db, 30, now);
  assert.equal(soon.length, 1);
  assert.equal(soon[0].status, 'expiring');
  assert.ok(soon[0].daysLeft > 0 && soon[0].daysLeft <= 30);
  const rev = lic.revenue(db);
  assert.equal(rev.total, 12000);
  assert.equal(lic.summary(db, now).pendingRequests, 1);
  assert.equal(pending.approval_state, 'requested');
});

test('a revoked license can no longer be used', () => {
  const { db } = fresh();
  const r = lic.createRequest(db, 'a@x.y', base);
  lic.decide(db, 'boss@x.y', r.id, { approve: true });
  lic.revoke(db, 'boss@x.y', r.id, 'إخلال بالشروط');
  assert.equal(lic.checkUse(db, r.id, { destination: 'nile.example', usageType: 'publish' }).allowed, false);
  assert.throws(() => lic.revoke(db, 'boss@x.y', r.id, 'again'), /cannot revoke/);
});
