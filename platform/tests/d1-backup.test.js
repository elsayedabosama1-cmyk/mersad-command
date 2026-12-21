// اختبارات النسخة الاحتياطية الكاملة والاستعادة.
// بتشتغل من غير شبكة ومن غير Cloudflare: بتستخدم SQLite محلي (node:sqlite) زي ما سكربت الاستعادة بيعمل.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { encryptBuffer, decryptBuffer, encryptFile, decryptFile } from '../scripts/backup-crypto.mjs';
import { manifestFromSql, manifestFromDatabase, manifestFromFile, compareManifests } from '../scripts/d1-snapshot.mjs';

const PASS = 'a-very-long-passphrase-for-tests-123';
const dir = mkdtempSync(join(tmpdir(), 'd1-backup-test-'));

const DUMP = [
  'CREATE TABLE "users" ("id" INTEGER PRIMARY KEY, "email" TEXT);',
  'CREATE TABLE "audit_log" ("id" INTEGER PRIMARY KEY, "actor" TEXT, "note" TEXT);',
  'CREATE TABLE "content_items" ("id" INTEGER PRIMARY KEY, "title" TEXT);',
  `INSERT INTO "users" ("id","email") VALUES(1,'owner@example.com');`,
  `INSERT INTO "users" ("id","email") VALUES(2,'editor@example.com');`,
  `INSERT INTO "audit_log" ("id","actor","note") VALUES(1,'owner@example.com','نشر؛ تم');`,
  `INSERT INTO "content_items" ("id","title") VALUES(1,'عنوان فيه ; فاصلة منقوطة');`,
].join('\n');

test('التشفير: النسخة بتتفك بنفس العبارة السرية', () => {
  const plain = Buffer.from(DUMP, 'utf8');
  const enc = encryptBuffer(plain, PASS);
  assert.notDeepEqual(enc.subarray(0, 32), plain.subarray(0, 32), 'المحتوى لازم يكون مشفّر');
  assert.equal(decryptBuffer(enc, PASS).toString('utf8'), DUMP);
});

test('التشفير: عبارة سرية غلط بتفشل', () => {
  const enc = encryptBuffer(Buffer.from(DUMP), PASS);
  assert.throws(() => decryptBuffer(enc, 'a-different-passphrase-000000'));
});

test('التشفير: تعديل بايت واحد في الملف بيتم اكتشافه', () => {
  const enc = encryptBuffer(Buffer.from(DUMP), PASS);
  enc[enc.length - 1] ^= 0xff;
  assert.throws(() => decryptBuffer(enc, PASS));
});

test('التشفير: عبارة قصيرة مرفوضة', () => {
  assert.throws(() => encryptBuffer(Buffer.from(DUMP), 'short'), /16/);
});

test('التشفير: ملفات على القرص', () => {
  const inPath = join(dir, 'dump.sql');
  const encPath = join(dir, 'dump.sql.enc');
  const outPath = join(dir, 'back.sql');
  writeFileSync(inPath, DUMP);
  encryptFile(inPath, encPath, PASS);
  decryptFile(encPath, outPath, PASS);
  assert.equal(readFileSync(outPath, 'utf8'), DUMP);
});

test('البصمة: عدد الصفوف والجداول صح', async () => {
  const m = await manifestFromSql(DUMP);
  assert.equal(m.table_count, 3);
  assert.equal(m.total_rows, 4);
  assert.equal(m.tables.users.count, 2);
  assert.equal(m.tables.audit_log.count, 1);
});

test('البصمة: مستقلة عن ترتيب الصفوف', async () => {
  const reordered = [
    'CREATE TABLE "users" ("id" INTEGER PRIMARY KEY, "email" TEXT);',
    `INSERT INTO "users" ("id","email") VALUES(2,'editor@example.com');`,
    `INSERT INTO "users" ("id","email") VALUES(1,'owner@example.com');`,
  ].join('\n');
  const a = await manifestFromSql(DUMP);
  const b = await manifestFromSql(reordered);
  assert.equal(a.tables.users.hash, b.tables.users.hash);
});

test('البصمة: تغيير محتوى صف واحد بيغيّر الهاش', async () => {
  const changed = DUMP.replace('editor@example.com', 'someone@example.com');
  const a = await manifestFromSql(DUMP);
  const b = await manifestFromSql(changed);
  assert.equal(a.tables.users.count, b.tables.users.count);
  assert.notEqual(a.tables.users.hash, b.tables.users.hash);
});

test('المقارنة: نسخة مطابقة = نجاح', async () => {
  const a = await manifestFromSql(DUMP);
  const b = await manifestFromSql(DUMP);
  const r = compareManifests(a, b);
  assert.equal(r.ok, true, JSON.stringify(r.diffs));
});

test('المقارنة: صف ناقص = فشل بعدد غير مطابق', async () => {
  const a = await manifestFromSql(DUMP);
  const b = await manifestFromSql(DUMP.replace(`INSERT INTO "users" ("id","email") VALUES(2,'editor@example.com');`, ''));
  const r = compareManifests(a, b);
  assert.equal(r.ok, false);
  assert.ok(r.diffs.some((d) => d.table === 'users' && d.kind === 'count_mismatch'), JSON.stringify(r.diffs));
});

test('المقارنة: جدول ناقص في الهدف = فشل', async () => {
  const a = await manifestFromSql(DUMP);
  const b = await manifestFromSql(DUMP.replace('CREATE TABLE "audit_log" ("id" INTEGER PRIMARY KEY, "actor" TEXT, "note" TEXT);', '').replace(`INSERT INTO "audit_log" ("id","actor","note") VALUES(1,'owner@example.com','نشر؛ تم');`, ''));
  const r = compareManifests(a, b);
  assert.equal(r.ok, false);
  assert.ok(r.diffs.some((d) => d.table === 'audit_log' && d.kind === 'missing_in_target'), JSON.stringify(r.diffs));
});

test('الاستعادة المحلية: تحميل النسخة في قاعدة جديدة يطابق البصمة', async () => {
  // ده نفس منطق التحقق اللي d1-restore.mjs بيعمله بعد الاستعادة: تحميل SQL في قاعدة،
  // حساب بصمة القاعدة، مقارنتها ببصمة النسخة.
  const sqlPath = join(dir, 'real.sql');
  writeFileSync(sqlPath, DUMP);
  const source = await manifestFromFile(sqlPath);

  const db = new DatabaseSync(join(dir, 'restored.sqlite'));
  db.exec(readFileSync(sqlPath, 'utf8'));
  const restored = manifestFromDatabase(db, { source: 'restored.sqlite' });
  db.close();

  const r = compareManifests(source, restored);
  assert.equal(r.ok, true, JSON.stringify(r.diffs));
  assert.equal(restored.total_rows, source.total_rows);
});

test('الاستعادة المحلية: لو الاستعادة أسقطت صف، التحقق بيفشل', async () => {
  const db = new DatabaseSync(join(dir, 'partial.sqlite'));
  db.exec(DUMP);
  db.prepare('DELETE FROM content_items WHERE id = 1').run();
  const partial = manifestFromDatabase(db);
  db.close();
  const source = await manifestFromSql(DUMP);
  const r = compareManifests(source, partial);
  assert.equal(r.ok, false);
  assert.ok(r.diffs.some((d) => d.table === 'content_items'));
});
