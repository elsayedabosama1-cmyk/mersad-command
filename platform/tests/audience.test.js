import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as au from '../lib/audience.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','E','editor')").run();
  return { db, uid: Number(u.lastInsertRowid) };
}
const sample = {
  comments: [
    { id: 'c1', post_id: 'p1', message: 'ليه سعر البطاطس بقى كده؟', likes: 3, created_utc: '2026-12-06T15:28:06+0000', created_cairo: '2026-12-06 17:28' },
    { id: 'c2', post_id: 'p1', message: 'انقطاع المياه مستمر والوضع سيء جداً', likes: 7 },
    { id: 'c3', post_id: 'p2', message: 'شكراً على التغطية الممتازة', likes: 1 },
    { id: 'c4', post_id: 'p2', message: 'ياريت تعملوا تقرير عن الطرق الداخلية', likes: 0 },
    { id: 'c5', post_id: 'p2', message: 'متابع', likes: 0 },
  ],
};

test('rule based categorization of real comment shapes', () => {
  assert.equal(au.categorizeComment('ليه سعر البطاطس بقى كده؟'), 'question');
  assert.equal(au.categorizeComment('انقطاع المياه مستمر والوضع سيء'), 'complaint');
  assert.equal(au.categorizeComment('ياريت تعملوا تقرير'), 'suggestion');
  assert.equal(au.categorizeComment('شكراً على التغطية'), 'praise');
  assert.equal(au.categorizeComment('متابع'), 'other');
});

test('ingest is idempotent and keeps real engagement numbers', () => {
  const { db, uid } = fresh();
  const first = au.ingestComments(db, uid, 'mahalla', sample);
  assert.equal(first.added, 5);
  const second = au.ingestComments(db, uid, 'mahalla', sample);
  assert.equal(second.added, 0);
  assert.equal(second.skipped, 5);
  const stats = au.commentStats(db, { page: 'mahalla' });
  assert.equal(stats.total, 5);
  assert.equal(stats.byCategory.complaint, 1);
  assert.equal(stats.byCategory.question, 1);
  const top = au.listComments(db, { page: 'mahalla', category: 'complaint' });
  assert.equal(top.length, 1);
  assert.equal(top[0].likes, 7);
});

test('empty data reports no_data instead of zeroes that look like a result', () => {
  const { db } = fresh();
  const stats = au.commentStats(db);
  assert.equal(stats.total, 0);
  assert.equal(stats.note, 'no_data');
});

test('a human recategorization overrides the rule and is audited', () => {
  const { db, uid } = fresh();
  au.ingestComments(db, uid, 'mp', sample);
  const c = au.listComments(db, { page: 'mp', category: 'other' })[0];
  au.setCommentCategory(db, uid, c.id, 'complaint');
  const row = db.prepare('SELECT category, category_origin, reviewed_by FROM audience_comments WHERE id = ?').get(c.id);
  assert.equal(row.category, 'complaint');
  assert.equal(row.category_origin, 'manual');
  assert.equal(row.reviewed_by, uid);
  const actions = db.prepare('SELECT action FROM audit_log ORDER BY id').all().map((r) => r.action);
  assert.deepEqual(actions, ['comments.ingest', 'comment.category']);
});

test('audience metrics are stored as received and summarised from rows only', async () => {
  const { db, uid } = fresh();
  const au = await import('../lib/audience.js');
  const payload = { last_28_days: { page_daily_follows: [
    { end_time: '2026-11-09T08:00:00+0000', value: 6 },
    { end_time: '2026-11-10T08:00:00+0000', value: 48 },
  ] } };
  assert.equal(au.ingestInsights(db, uid, 'mahalla', payload).added, 2);
  assert.equal(au.ingestInsights(db, uid, 'mahalla', payload).added, 0);
  const s = au.audienceSummary(db, { page: 'mahalla' });
  assert.equal(s.series.length, 1);
  assert.equal(s.series[0].days, 2);
  assert.equal(s.series[0].total, 54);
  assert.equal(s.latest[0].value, 48);
  assert.equal(au.audienceSummary(db, { page: 'nope' }).note, 'no_data');
});
