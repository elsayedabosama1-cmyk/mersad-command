import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as li from '../lib/listening.js';
import * as au from '../lib/audience.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','E','editor')").run();
  return { db, uid: Number(u.lastInsertRowid) };
}

test('terms are extracted without stopwords and with bigrams', () => {
  const terms = li.termsFrom('ارتفاع اسعار البطاطس في الاسواق يقلق المواطنين');
  assert.ok(terms.includes('البطاطس'));
  assert.ok(terms.includes('الاسواق'));
  assert.ok(!terms.includes('في'));
});

test('emerging topics compare two equal real windows', () => {
  const { db, uid } = fresh();
  const recent = { comments: Array.from({ length: 5 }, (_, i) => ({ id: 'r' + i, message: 'ارتفاع اسعار البطاطس مشكلة كبيرة', created_utc: new Date().toISOString().replace('T', ' ').slice(0, 19) })) };
  const old = { comments: Array.from({ length: 5 }, (_, i) => ({ id: 'o' + i, message: 'نتائج مباراة الاهلي اليوم', created_utc: new Date(Date.now() - 12 * 86400000).toISOString().replace('T', ' ').slice(0, 19) })) };
  au.ingestComments(db, uid, 'p', recent);
  au.ingestComments(db, uid, 'p', old);
  const out = li.emergingTopics(db, { page: 'p', days: 7, minCount: 3 });
  assert.equal(out.recentComments, 5);
  assert.equal(out.previousComments, 5);
  const potato = out.terms.find((t) => t.term.includes('البطاطس'));
  assert.ok(potato, 'the rising term must be present');
  assert.equal(potato.count, 5);
  assert.equal(potato.previous, 0);
  assert.ok(potato.delta > 0);
});

test('no recent comments reports that plainly instead of an empty result', () => {
  const { db } = fresh();
  const out = li.emergingTopics(db, { days: 7 });
  assert.equal(out.note, 'no_recent_data');
  assert.deepEqual(out.terms, []);
});

test('audience questions come from real categorized comments', () => {
  const { db, uid } = fresh();
  au.ingestComments(db, uid, 'p', { comments: [{ id: 'q1', message: 'ليه سعر البطاطس بقى كده؟', likes: 4, created_utc: new Date().toISOString().slice(0, 19) }] });
  const out = li.audienceQuestions(db, { page: 'p' });
  assert.equal(out.questions.length, 1);
  assert.equal(out.questions[0].likes, 4);
});
