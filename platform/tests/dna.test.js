import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as co from '../lib/service.js';
import * as dna from '../lib/dna.js';

function fresh(n = 6) {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const a = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','Editor','owner')").run().lastInsertRowid);
  for (let i = 0; i < n; i += 1) {
    const id = co.createItem(db, a, { title: `خبر المحلة ${i}`, body: 'قال مسؤول محلي إن شبكة الكهرباء عادت إلى العمل في المحلة بعد ساعات انقطاع. وأضاف أن الصيانة استغرقت يوماً كاملاً.' });
    db.prepare("INSERT INTO approvals (item_id, version, decision, decided_by) VALUES (?,1,'approved',?)").run(id, a);
    db.prepare("UPDATE content_items SET status='published' WHERE id=?").run(id);
  }
  return { db, a };
}

test('the fingerprint is built from real published text and says how many samples it used', () => {
  const { db } = fresh(6);
  const p = dna.buildDna(db);
  assert.equal(p.sample, 6);
  assert.ok(p.wordsPerSentence > 0);
  assert.ok(p.topTerms.length > 0);
  assert.equal(p.basis, 'approved_and_published_items');
});

test('too little published content is reported instead of inventing a profile', () => {
  const { db } = fresh(2);
  const p = dna.buildDna(db);
  assert.equal(p.note, 'not_enough_published_content');
  assert.equal(dna.scoreDraft(db, 'أي نص').scored, false);
});

test('a draft that matches our style scores high and one that does not scores lower', () => {
  const { db } = fresh(6);
  const p = dna.buildDna(db);
  const close = dna.scoreDraft(db, 'قال مسؤول محلي إن شبكة الكهرباء عادت إلى العمل في المحلة بعد ساعات انقطاع.', { dna: p });
  const far = dna.scoreDraft(db, ('كلمة '.repeat(80)) + '🎉🎉🎉🎉🎉🎉🎉🎉', { dna: p });
  assert.equal(close.scored, true);
  assert.ok(close.score > far.score, `${close.score} should beat ${far.score}`);
  assert.ok(far.deltas.length > 0);
});
