import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as ed from '../lib/editorial.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = db.prepare("INSERT INTO users (email, name, role) VALUES ('a@b.c','A','owner')").run();
  const src = db.prepare("INSERT INTO sources (name, url, kind) VALUES ('مصدر أول','https://a.example','rss')").run();
  const item = db
    .prepare("INSERT INTO content_items (kind, title, body, source_name, source_url, observed_at) VALUES ('news','خبر','قال الوزير إن المشروع سينتهي قريبا. تفاصيل أخرى بلا نسبة.', 'مصدر أول','https://a.example/1', datetime('now'))")
    .run();
  return { db, uid: Number(u.lastInsertRowid), sid: Number(src.lastInsertRowid), iid: Number(item.lastInsertRowid) };
}

test('story radar: real snapshot counts and rising trend', () => {
  const { db, uid, iid } = fresh();
  const topic = ed.createTopic(db, uid, { slug: 'water', title: 'مياه' });
  ed.linkItemToTopic(db, uid, topic, iid);
  const first = ed.snapshotTopic(db, topic, 24);
  assert.equal(first.items, 1);
  assert.equal(first.sources, 1);
  assert.equal(ed.computeTrend(db, topic).trend, 'insufficient_data');
  ed.snapshotTopic(db, topic, 24);
  const t = ed.computeTrend(db, topic);
  assert.equal(t.trend, 'flat');
  const row = db.prepare('SELECT trend, score FROM topics WHERE id = ?').get(topic);
  assert.equal(row.trend, 'flat');
  assert.equal(row.score, 1);
});

test('source intelligence: reliability is null without events, computed with real ones', () => {
  const { db, uid, sid } = fresh();
  assert.equal(ed.sourceProfile(db, sid).reliability, null);
  ed.recordSourceEvent(db, uid, sid, { kind: 'publish' });
  ed.recordSourceEvent(db, uid, sid, { kind: 'publish' });
  ed.recordSourceEvent(db, uid, sid, { kind: 'correction', detail: 'تصحيح' });
  const p = ed.sourceProfile(db, sid);
  assert.equal(p.reliability, 0.667);
  assert.equal(p.basis.correction, 1);
});

test('claim checker: rule extraction stays unverified until human review with evidence', () => {
  const { db, uid, iid } = fresh();
  const res = ed.extractClaims(db, uid, iid);
  assert.equal(res.added, 1);
  const claim = ed.listClaims(db, { itemId: iid })[0];
  assert.equal(claim.origin, 'rule');
  assert.equal(claim.status, 'unverified');
  assert.throws(() => ed.reviewClaim(db, uid, claim.id, { decision: 'verify' }), /supporting evidence/);
  ed.addEvidence(db, uid, claim.id, { sourceUrl: 'https://a.example/doc', stance: 'supports' });
  const out = ed.reviewClaim(db, uid, claim.id, { decision: 'verify', note: 'مطابق للوثيقة' });
  assert.equal(out.status, 'verified');
  assert.equal(ed.claimDetail(db, claim.id).reviews.length, 1);
  assert.throws(() => ed.addEvidence(db, uid, claim.id, { stance: 'supports' }), /sourceUrl/);
});

test('editorial brain: banned terminology is flagged from the stored style', () => {
  const { db, uid } = fresh();
  ed.setBrandStyle(db, uid, 'mirsad', { tone: 'رسمي', bannedTerms: ['رادار مصر'], approvedTerms: ['مرصد الاقتصادية'] });
  const bad = ed.checkTerminology(db, 'mirsad', 'قال رادار مصر اليوم');
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.banned, ['رادار مصر']);
  const good = ed.checkTerminology(db, 'mirsad', 'نشر مرصد الاقتصادية تقريرا');
  assert.equal(good.ok, true);
  assert.equal(ed.checkTerminology(db, 'unknown', 'x').note, 'no_style_defined');
});

test('every mutation is written to the audit log', () => {
  const { db, uid, sid, iid } = fresh();
  const topic = ed.createTopic(db, uid, { slug: 'roads', title: 'طرق' });
  ed.linkItemToTopic(db, uid, topic, iid);
  ed.recordSourceEvent(db, uid, sid, { kind: 'publish' });
  const actions = db.prepare('SELECT action FROM audit_log ORDER BY id').all().map((r) => r.action);
  assert.deepEqual(actions, ['topic.create', 'topic.link', 'source.event']);
});
