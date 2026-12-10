import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as sy from '../lib/syndication.js';
import * as lc from '../lib/licensing.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const item = Number(
    db
      .prepare("INSERT INTO content_items (title, body, kind, status, current_version) VALUES ('خبر المحلة','نص الخبر','post','approved',1)")
      .run().lastInsertRowid
  );
  const lic = lc.createRequest(db, 'o@x.y', {
    client_name: 'بوابة النيل',
    ownership_basis: 'owned',
    permitted_usage: ['redistribute'],
    permitted_destinations: ['https://nile.example'],
    starts_on: '2026-01-01',
    expires_on: '2027-12-31',
  });
  lc.decide(db, 'o@x.y', lic.id, { approve: true });
  return { db, item, licId: lic.id };
}

test('a partner key is shown once and authenticates by hash', () => {
  const { db, licId } = fresh();
  const { partner, apiKey } = sy.addPartner(db, 'o@x.y', { name: 'بوابة النيل', canonical_base: 'https://nile.example', license_id: licId });
  assert.equal(apiKey.length, 48);
  assert.ok(!JSON.stringify(partner).includes(apiKey), 'the raw key is never stored');
  assert.equal(sy.authenticate(db, apiKey).ok, true);
  assert.equal(sy.authenticate(db, 'wrong').reason, 'unknown key');
});

test('an expired partner is refused even with the right key', () => {
  const { db, licId } = fresh();
  const { partner, apiKey } = sy.addPartner(db, 'o@x.y', { name: 'ب', canonical_base: 'https://nile.example', license_id: licId, expires_on: '2026-06-30' });
  const later = new Date('2026-12-07T00:00:00Z');
  assert.equal(sy.authenticate(db, apiKey, later).reason, 'partner agreement expired');
  const d = sy.deliver(db, 'o@x.y', partner.id, 1, { now: later });
  assert.equal(d.result, 'blocked');
  assert.match(d.reason, /expired/);
});

test('the feed carries only licensed, approved items, with attribution and a canonical link', () => {
  const { db, item, licId } = fresh();
  const { partner } = sy.addPartner(db, 'o@x.y', {
    name: 'بوابة النيل',
    canonical_base: 'https://nile.example/',
    license_id: licId,
    attribution_text: 'المصدر: مرصد الإخبارية',
  });
  const out = sy.feed(db, { partnerId: partner.id });
  assert.equal(out.count, 1);
  assert.match(out.xml, /<link>https:\/\/nile\.example\/news\/1<\/link>/);
  assert.match(out.xml, /<copyright>المصدر: مرصد الإخبارية<\/copyright>/);
  assert.ok(out.xml.startsWith('<?xml'));
});

test('a partner whose license does not allow redistribution gets an empty feed and a reason', () => {
  const { db, item } = fresh();
  const narrow = lc.createRequest(db, 'o@x.y', {
    client_name: 'جهة',
    ownership_basis: 'owned',
    permitted_usage: ['publish'],
    permitted_destinations: ['https://nile.example'],
  });
  lc.decide(db, 'o@x.y', narrow.id, { approve: true });
  const { partner } = sy.addPartner(db, 'o@x.y', { name: 'جهة', canonical_base: 'https://nile.example', license_id: narrow.id });
  const out = sy.feed(db, { partnerId: partner.id });
  assert.equal(out.count, 0);
  assert.match(out.reason, /usage/);
});

test('delivery is blocked in this build and never duplicated for the same version', () => {
  const { db, item, licId } = fresh();
  const { partner } = sy.addPartner(db, 'o@x.y', { name: 'بوابة النيل', canonical_base: 'https://nile.example', license_id: licId });
  const first = sy.deliver(db, 'o@x.y', partner.id, item);
  assert.equal(first.result, 'blocked');
  assert.match(first.reason, /delivery disabled/);
  const again = sy.deliver(db, 'o@x.y', partner.id, item);
  assert.equal(again.id, first.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM syndication_deliveries').get().n, 1);
});

test('an unapproved item or a revoked partner cannot be delivered', () => {
  const { db, item, licId } = fresh();
  const { partner } = sy.addPartner(db, 'o@x.y', { name: 'بوابة النيل', canonical_base: 'https://nile.example', license_id: licId });
  db.prepare("UPDATE content_items SET status = 'draft' WHERE id = ?").run(item);
  assert.match(sy.deliver(db, 'o@x.y', partner.id, item).reason, /not approved/);
  db.prepare("UPDATE content_items SET status = 'approved', current_version = 2 WHERE id = ?").run(item);
  sy.revokePartner(db, 'o@x.y', partner.id, 'انتهاء التعاون');
  assert.match(sy.deliver(db, 'o@x.y', partner.id, item).reason, /not active/);
});

test('the rate limit counts recent attempts per partner', () => {
  const { db, item, licId } = fresh();
  const { partner, apiKey } = sy.addPartner(db, 'o@x.y', { name: 'بوابة النيل', canonical_base: 'https://nile.example', license_id: licId, rate_limit_per_hour: 1 });
  sy.deliver(db, 'o@x.y', partner.id, item);
  const auth = sy.authenticate(db, apiKey);
  assert.equal(auth.ok, false);
  assert.match(auth.reason, /rate limit/);
  assert.equal(sy.summary(db).partners, 1);
});
