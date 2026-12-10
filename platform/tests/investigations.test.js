import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as inv from '../lib/investigations.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const a = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('a@x.y','Owner','owner')").run().lastInsertRowid);
  const b = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('b@x.y','Reporter','editor')").run().lastInsertRowid);
  const c = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('c@x.y','Outsider','editor')").run().lastInsertRowid);
  return { db, a, b, c };
}

test('a case is visible only to its members, and a refused read is logged', () => {
  const { db, a, b, c } = fresh();
  const k = inv.createCase(db, a, { code: 'CASE-1', title: 'ملف المحلة', sensitivity: 'confidential' });
  inv.addMember(db, a, k.id, b, 'collaborator');
  assert.equal(inv.listCases(db, b).length, 1);
  assert.equal(inv.listCases(db, c).length, 0);
  assert.throws(() => inv.caseDetail(db, c, k.id), /access denied/);
  const log = db.prepare("SELECT allowed FROM investigation_access_log WHERE case_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1").get(k.id, c);
  assert.equal(log.allowed, 0);
});

test('protected source evidence is hidden from a viewer and from list summaries', () => {
  const { db, a, b } = fresh();
  const k = inv.createCase(db, a, { code: 'CASE-2', title: 'ملف ثانٍ' });
  inv.addMember(db, a, k.id, b, 'viewer');
  inv.addEvidence(db, a, k.id, { kind: 'interview', description: 'مصدر محمي: اسم ورقم', protectedSource: true });
  inv.addEvidence(db, a, k.id, { kind: 'link', description: 'رابط تقرير منشور', ref: 'https://example.org/r' });
  const detail = inv.caseDetail(db, b, k.id);
  assert.equal(detail.evidence.length, 1);
  assert.equal(detail.evidence[0].description, 'رابط تقرير منشور');
  assert.equal(inv.listCases(db, b)[0].open_evidence, 1);
});

test('an outsider cannot add evidence, and the attempt is recorded', () => {
  const { db, a, c } = fresh();
  const k = inv.createCase(db, a, { code: 'CASE-3', title: 'ملف ثالث' });
  assert.throws(() => inv.addEvidence(db, c, k.id, { kind: 'note', description: 'x' }), /access denied/);
  const log = db.prepare("SELECT action, allowed FROM investigation_access_log WHERE case_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1").get(k.id, c);
  assert.equal(log.action, 'evidence:add');
  assert.equal(log.allowed, 0);
});

test('questions get answered once and the timeline keeps its order', () => {
  const { db, a } = fresh();
  const k = inv.createCase(db, a, { code: 'CASE-4', title: 'ملف رابع' });
  const q = inv.addQuestion(db, a, k.id, { body: 'من صرّح بالرقم؟' });
  inv.answerQuestion(db, a, k.id, q.id, { answer: 'بيان رسمي بتاريخ 5 ديسمبر' });
  assert.throws(() => inv.answerQuestion(db, a, k.id, q.id, { answer: 'مرة أخرى' }), /already closed/);
  inv.addTimeline(db, a, k.id, { atTime: '2026-12-05', body: 'صدور البيان' });
  inv.addTimeline(db, a, k.id, { atTime: '2026-12-01', body: 'بداية الملف' });
  const detail = inv.caseDetail(db, a, k.id);
  assert.equal(detail.timeline[0].body, 'بداية الملف');
  assert.equal(detail.questions[0].status, 'answered');
});

test('opening a case emits an event other modules can consume', () => {
  const { db, a } = fresh();
  inv.createCase(db, a, { code: 'CASE-5', title: 'ملف خامس' });
  assert.equal(db.prepare("SELECT count(*) AS n FROM platform_events WHERE type = 'case.opened'").get().n, 1);
});
