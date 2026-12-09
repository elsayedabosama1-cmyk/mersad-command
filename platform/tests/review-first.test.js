import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from '../db/migrate.js';

// قاعدة قبل 023: بنطبّق كل الترحيلات ما عدا 023 عشان نجرّب التحويل نفسه.
function dbBeforeReviewFirst() {
  const src = path.join(import.meta.dirname, '..', 'db', 'migrations');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mersad-022-'));
  for (const f of fs.readdirSync(src).filter((f) => f.endsWith('.sql') && f < '023')) {
    fs.copyFileSync(path.join(src, f), path.join(dir, f));
  }
  const db = new DatabaseSync(':memory:');
  migrate(db, dir);
  return db;
}

function dbMigrated() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  return db;
}

function user(db, role = 'owner') {
  return Number(
    db
      .prepare("INSERT INTO users (email,name,role) VALUES (?,?,?)")
      .run(`${role}@mersad.test`, role, role).lastInsertRowid
  );
}

function destination(db, { key = 'web', mode = 'auto', approval = 0 } = {}) {
  return Number(
    db
      .prepare('INSERT INTO destinations (key,name,kind,url,publish_mode,approval_required) VALUES (?,?,?,?,?,?)')
      .run(key, key, 'website', 'https://example.test/', mode, approval).lastInsertRowid
  );
}

function item(db, { status = 'draft', version = 1, by = null } = {}) {
  return Number(
    db
      .prepare('INSERT INTO content_items (kind,title,body,status,current_version,created_by) VALUES (?,?,?,?,?,?)')
      .run('news', 'خبر', 'نص', status, version, by).lastInsertRowid
  );
}

function approve(db, id, version, by) {
  db.prepare("INSERT INTO approvals (item_id,version,decision,decided_by) VALUES (?,?,'approved',?)").run(id, version, by);
}

test('المصادر القديمة بتتحول لوضع المراجعة عند تطبيق 023', () => {
  const db = dbBeforeReviewFirst();
  db.prepare("INSERT INTO sources (name,url,kind,active) VALUES ('مصدر قديم','https://old.test/rss','rss',1)").run();
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM pragma_table_info('sources') WHERE name='review_mode'").get().n,
    0,
    'قبل 023 مفيش عمود review_mode'
  );
  migrate(db);
  const row = db.prepare("SELECT review_mode FROM sources WHERE url='https://old.test/rss'").get();
  assert.equal(row.review_mode, 'review');
  db.close();
});

test('المصدر الجديد بيدخل مراجعة افتراضيًا', () => {
  const db = dbMigrated();
  db.prepare("INSERT INTO sources (name,url,kind) VALUES ('مصدر','https://new.test/rss','rss')").run();
  assert.equal(db.prepare("SELECT review_mode FROM sources WHERE url='https://new.test/rss'").get().review_mode, 'review');
  db.close();
});

test('الوجهات كلها بقت تتطلب موافقة ومفيش نشر تلقائي', () => {
  const db = dbBeforeReviewFirst();
  destination(db, { key: 'auto-dest', mode: 'auto', approval: 0 });
  destination(db, { key: 'manual-dest', mode: 'manual', approval: 1 });
  migrate(db);
  const rows = db.prepare('SELECT key,publish_mode,approval_required FROM destinations ORDER BY key').all();
  assert.deepEqual(rows.map((r) => [r.key, r.publish_mode, r.approval_required]), [
    ['auto-dest', 'manual', 1],
    ['manual-dest', 'manual', 1],
  ]);
  db.close();
});

test('الحارس بيمنع إدخال خبر منشور من غير موافقة', () => {
  const db = dbMigrated();
  const u = user(db);
  assert.throws(() => item(db, { status: 'published', by: u }), /publish requires approval/);
  db.close();
});

test('الحارس بيمنع الانتقال لمنشور من غير موافقة، وبيسمح بيها', () => {
  const db = dbMigrated();
  const u = user(db);
  const id = item(db, { by: u });
  assert.throws(
    () => db.prepare("UPDATE content_items SET status='published' WHERE id=?").run(id),
    /publish requires approval/
  );
  approve(db, id, 1, u);
  db.prepare("UPDATE content_items SET status='published' WHERE id=?").run(id);
  assert.equal(db.prepare('SELECT status FROM content_items WHERE id=?').get(id).status, 'published');
  db.close();
});

test('الحارس على الانتقال بس: المنشور القديم والتجميد والإلغاء والأرشفة ما بتتأثرش', () => {
  const db = dbMigrated();
  const u = user(db);
  // خبر منشور قبل الحارس (زي الـ867 اللي في الإنتاج) من غير صف موافقة
  const old = item(db, { status: 'draft', by: u });
  db.exec('DROP TRIGGER ci_publish_guard_update');
  db.prepare("UPDATE content_items SET status='published' WHERE id=?").run(old);
  db.exec(`CREATE TRIGGER ci_publish_guard_update BEFORE UPDATE OF status ON content_items
    WHEN NEW.status='published' AND OLD.status<>'published'
     AND NOT EXISTS (SELECT 1 FROM approvals WHERE item_id=NEW.id AND version=NEW.current_version AND decision='approved')
    BEGIN SELECT RAISE(ABORT,'publish requires approval'); END`);
  // تعديل عنوان خبر منشور قديم
  db.prepare("UPDATE content_items SET title='عنوان معدّل' WHERE id=?").run(old);
  // تجميد ثم إرجاع لمسودة ثم إلغاء: مسارات موجودة ومش بتنشر
  db.prepare("UPDATE content_items SET status='frozen' WHERE id=?").run(old);
  db.prepare("UPDATE content_items SET status='draft' WHERE id=?").run(old);
  db.prepare("UPDATE content_items SET status='rejected' WHERE id=?").run(old);
  assert.equal(db.prepare('SELECT status FROM content_items WHERE id=?').get(old).status, 'rejected');
  // الرجوع لمنشور من مسودة انتقال جديد، فمحتاج موافقة
  assert.throws(
    () => db.prepare("UPDATE content_items SET status='published' WHERE id=?").run(old),
    /publish requires approval/
  );
  db.close();
});

test('الموافقة على إصدار قديم ما بتفتحش نشر الإصدار الحالي', () => {
  const db = dbMigrated();
  const u = user(db);
  const id = item(db, { version: 2, by: u });
  approve(db, id, 1, u);
  assert.throws(
    () => db.prepare("UPDATE content_items SET status='published' WHERE id=?").run(id),
    /publish requires approval/
  );
  approve(db, id, 2, u);
  db.prepare("UPDATE content_items SET status='published' WHERE id=?").run(id);
  assert.equal(db.prepare('SELECT status FROM content_items WHERE id=?').get(id).status, 'published');
  db.close();
});
