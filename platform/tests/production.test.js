import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as pr from '../lib/production.js';
import * as ed from '../lib/editorial.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = db.prepare("INSERT INTO users (email, name, role) VALUES ('o@x.y','O','owner')").run();
  const story = db.prepare("INSERT INTO stories (title, status) VALUES ('قصة','open')").run();
  const sid = Number(story.lastInsertRowid);
  let n = 0;
  const mk = (status) => {
    n += 1;
    const id = Number(db.prepare(
      'INSERT INTO content_items (story_id, kind, title, body, status, source_url, source_name) VALUES (?,?,?,?,?,?,?)'
    ).run(sid, 'news', 'ارتفاع سعر البطاطس في الأسواق', 'قال التجار إن السعر ارتفع بسبب انتهاء المخزون. وشهدت الأسواق إقبالاً كبيراً.', status === 'published' ? 'draft' : status, 'https://example.com/a' + n, 'مصدر').lastInsertRowid);
    // حارس قاعدة البيانات بيمنع النشر من غير موافقة، فالتجهيز بيسجّل موافقة الأول.
    if (status === 'published') {
      db.prepare("INSERT INTO approvals (item_id, version, decision, decided_by) VALUES (?,1,'approved',?)").run(id, Number(u.lastInsertRowid));
      db.prepare("UPDATE content_items SET status='published' WHERE id=?").run(id);
    }
    return id;
  };
  return { db, uid: Number(u.lastInsertRowid), mk };
}

test('only an approved story with a source can be repurposed', () => {
  const { db, uid, mk } = fresh();
  assert.throws(() => pr.repurposeItem(db, uid, mk('draft'), {}), /approved or published/);
  const approved = mk('approved');
  db.prepare('UPDATE content_items SET source_url = NULL WHERE id = ?').run(approved);
  assert.throws(() => pr.repurposeItem(db, uid, approved, {}), /no source url/);
});

test('repurposing creates drafts of each kind in the normal approval path', () => {
  const { db, uid, mk } = fresh();
  const id = mk('approved');
  const out = pr.repurposeItem(db, uid, id, {});
  assert.equal(out.created.length, 6);
  const rows = db.prepare('SELECT kind, status FROM content_items WHERE id <> ?').all(id);
  assert.ok(rows.every((r) => r.status === 'draft'));
  assert.deepEqual(rows.map((r) => r.kind).sort(), ['caption', 'infographic', 'manchette', 'post', 'reel', 'scenario']);
  assert.equal(pr.packageFor(db, id).variants.length, 6);
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'content.repurpose'").get().n, 1);
});

test('a brand with banned terminology blocks generation instead of producing text to fix later', () => {
  const { db, uid, mk } = fresh();
  ed.setBrandStyle(db, uid, 'mirsad', { bannedTerms: ['البطاطس'] });
  assert.throws(() => pr.repurposeItem(db, uid, mk('approved'), { brand: 'mirsad' }), /banned terminology/);
});

test('requested subset is respected and unknown kinds are rejected', () => {
  const { db, uid, mk } = fresh();
  const id = mk('published');
  assert.deepEqual(pr.repurposeItem(db, uid, id, { kinds: ['post', 'caption'] }).created.map((c) => c.kind), ['post', 'caption']);
  assert.throws(() => pr.repurposeItem(db, uid, id, { kinds: ['nope'] }), /no valid kinds/);
});
