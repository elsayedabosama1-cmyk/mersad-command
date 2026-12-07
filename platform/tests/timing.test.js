import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as ti from '../lib/timing.js';
import * as au from '../lib/audience.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','E','editor')").run();
  return { db, uid: Number(u.lastInsertRowid) };
}
const at = (h) => `2026-12-0${h < 12 ? 5 : 6} ${String(h).padStart(2, '0')}:10:00`;

test('recommends the hour with the highest average engagement above the sample floor', () => {
  const { db, uid } = fresh();
  const comments = [];
  for (let i = 0; i < 6; i += 1) comments.push({ id: 'm' + i, message: 'تعليق مسائي', likes: 10, created_utc: at(20) });
  for (let i = 0; i < 6; i += 1) comments.push({ id: 'n' + i, message: 'تعليق صباحي', likes: 1, created_utc: at(9) });
  au.ingestComments(db, uid, 'p', { comments });
  const out = ti.engagementByHour(db, { page: 'p', days: 365 });
  assert.equal(out.recommendation.hour, '20');
  assert.equal(out.recommendation.sample, 6);
  assert.equal(out.recommendation.avgLikes, 10);
  assert.equal(out.basis, 'comment_timestamps_and_likes');
  assert.ok(out.caveat.includes('not reach'));
});

test('an hour below the sample floor is never recommended', () => {
  const { db, uid } = fresh();
  au.ingestComments(db, uid, 'p', { comments: [{ id: 'x', message: 'تعليق واحد فقط', likes: 50, created_utc: at(3) }] });
  const out = ti.engagementByHour(db, { page: 'p', days: 365 });
  assert.equal(out.recommendation, null);
  assert.equal(out.note, 'not_enough_samples');
});

test('no comments at all reports no_data instead of a guess', () => {
  const { db } = fresh();
  assert.equal(ti.engagementByHour(db, {}).note, 'no_data');
});
