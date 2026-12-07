import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as se from '../lib/sentiment.js';
import * as au from '../lib/audience.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','E','editor')").run();
  return { db, uid: Number(u.lastInsertRowid) };
}

test('confidence comes from evidence count, never invented', () => {
  assert.equal(se.classify('متابع').confidence, 0);
  assert.equal(se.classify('متابع').polarity, 'neutral');
  assert.equal(se.classify('شكرا').confidence, 0.33);
  assert.equal(se.classify('شكرا ممتاز رائع').confidence, 1);
  assert.equal(se.classify('انقطاع سيء ومهمل').polarity, 'negative');
});

test('run scores only unscored comments and summary reports real counts', () => {
  const { db, uid } = fresh();
  au.ingestComments(db, uid, 'p', { comments: [
    { id: 'a', message: 'شكرا على التغطية الممتازة' },
    { id: 'b', message: 'انقطاع المياه مستمر والوضع سيء' },
    { id: 'c', message: 'متابع' },
  ] });
  assert.equal(se.runSentiment(db, uid, {}).computed, 3);
  assert.equal(se.runSentiment(db, uid, {}).computed, 0);
  const s = se.sentimentSummary(db, {});
  assert.equal(s.total, 3);
  assert.equal(s.byPolarity.positive, 1);
  assert.equal(s.byPolarity.negative, 1);
  assert.equal(s.byPolarity.neutral, 1);
  assert.equal(s.note, 'signal_requires_human_review');
  assert.equal(s.method, 'rule_lexicon');
  const high = se.sentimentSummary(db, { minConfidence: 0.5 });
  assert.equal(high.total, 2);
  assert.equal(se.sentimentSummary(db, { minConfidence: 0.9 }).total, 1);
});

test('a human review replaces the rule signal and is counted separately', () => {
  const { db, uid } = fresh();
  au.ingestComments(db, uid, 'p', { comments: [{ id: 'x', message: 'متابع' }] });
  se.runSentiment(db, uid, {});
  const id = db.prepare('SELECT id FROM audience_comments').get().id;
  se.reviewSentiment(db, uid, id, { polarity: 'negative', note: 'سياق الخبر سلبي' });
  const s = se.sentimentSummary(db, {});
  assert.equal(s.byPolarity.negative, 1);
  assert.equal(s.reviewed, 1);
  assert.equal(s.unreviewed, 0);
  assert.throws(() => se.reviewSentiment(db, uid, 999, { polarity: 'neutral' }), /not computed/);
});

test('empty corpus reports no_data', () => {
  const { db } = fresh();
  assert.equal(se.sentimentSummary(db, {}).note, 'no_data');
});
