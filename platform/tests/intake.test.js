import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as it from '../lib/intake.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  return { db };
}

test('platform is read from the link, and tracking parameters are stripped', () => {
  assert.equal(it.platformOf('https://www.facebook.com/watch/?v=123'), 'facebook');
  assert.equal(it.platformOf('https://fb.watch/abc/'), 'facebook');
  assert.equal(it.platformOf('https://youtu.be/abc'), 'youtube');
  assert.equal(it.platformOf('https://www.tiktok.com/@x/video/1'), 'tiktok');
  assert.equal(it.platformOf('https://x.com/x/status/1'), 'x');
  assert.equal(it.platformOf('https://example.com/a'), 'other');
  const clean = it.normalizeUrl('https://www.facebook.com/watch/?v=123&fbclid=zzz&mibextid=abc');
  assert.equal(clean, 'https://www.facebook.com/watch/?v=123');
  assert.throws(() => it.normalizeUrl('not a url'), /http/);
});

test('a fetched video becomes an item that keeps its original link', () => {
  const { db } = fresh();
  const out = it.recordIntake(db, 'a@x.y', {
    url: 'https://www.facebook.com/watch/?v=1186214387257857&fbclid=1',
    title: 'وزارة الداخلية: ضبط واقعة طفل',
    caption: 'فى إطار كشف ملابسات مقطع فيديو\nسطر ثان',
    publisher: 'الصفحة الرسمية لوزارة الداخلية',
    publishedAt: '2026-12-06T12:00:00.000Z',
    thumbnailUrl: 'https://cdn.example/t.jpg',
    mediaPath: '/downloads/intake/1186214387257857.mp4',
    mediaBytes: 3582047,
    sha256: 'abc',
    durationSeconds: 23.808,
    width: 1200,
    height: 1200,
    codec: 'av1',
  });
  assert.equal(out.duplicate, false);
  assert.equal(out.intake.state, 'fetched');
  assert.equal(out.intake.url, 'https://www.facebook.com/watch/?v=1186214387257857');
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(out.itemId);
  assert.equal(item.kind, 'video');
  assert.equal(item.status, 'draft');
  assert.equal(item.source_url, 'https://www.facebook.com/watch/?v=1186214387257857');
  assert.equal(item.story_ref, 'manual:facebook');
  const media = db.prepare('SELECT * FROM media WHERE id = ?').get(out.mediaId);
  assert.equal(media.kind, 'video');
  assert.match(media.meta, /"width":1200/);
});

test('the Facebook view-count prefix is not kept as the title', () => {
  const { db } = fresh();
  const out = it.recordIntake(db, 'a@x.y', {
    url: 'https://www.facebook.com/watch/?v=1',
    title: '192K views · 2.4K reactions | ضبط واقعة طفل',
    caption: '',
  });
  assert.equal(out.intake.title, 'ضبط واقعة طفل');
});

test('the same link is not recorded twice', () => {
  const { db } = fresh();
  const first = it.recordIntake(db, 'a@x.y', { url: 'https://youtu.be/abc', caption: 'خبر' });
  const again = it.recordIntake(db, 'a@x.y', { url: 'https://youtu.be/abc?si=track', caption: 'خبر' });
  assert.equal(again.duplicate, true);
  assert.equal(again.intake.id, first.intake.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM content_items').get().n, 1);
});

test('a link with metadata but no media is stored as metadata only, not as a success', () => {
  const { db } = fresh();
  const out = it.recordIntake(db, 'a@x.y', { url: 'https://www.tiktok.com/@x/video/1', caption: 'مقطع' });
  assert.equal(out.intake.state, 'metadata_only');
  const item = db.prepare('SELECT kind FROM content_items WHERE id = ?').get(out.itemId);
  assert.equal(item.kind, 'post');
});

test('a blocked link is recorded with its reason and creates no item', () => {
  const { db } = fresh();
  const row = it.recordBlocked(db, 'a@x.y', { url: 'https://www.facebook.com/watch/?v=9', blocker: 'needs a session' });
  assert.equal(row.state, 'blocked');
  assert.equal(row.blocker, 'needs a session');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM content_items').get().n, 0);
  assert.throws(() => it.recordBlocked(db, 'a@x.y', { url: 'https://x.com/a' }), /reason/);
  const s = it.summary(db);
  assert.equal(s.total, 1);
  assert.equal(s.counts.length, 1);
  assert.equal(s.counts[0].state, 'blocked');
  assert.equal(s.counts[0].n, 1);
});

test('every intake keeps an audit trail entry', () => {
  const { db } = fresh();
  it.recordIntake(db, 'a@x.y', { url: 'https://youtu.be/abc', caption: 'خبر' });
  it.recordBlocked(db, 'a@x.y', { url: 'https://youtu.be/def', blocker: 'private' });
  const rows = db.prepare("SELECT action FROM audit_log WHERE entity = 'manual_intake' ORDER BY id").all();
  assert.deepEqual(rows.map((r) => r.action), ['intake.metadata_only', 'intake.blocked']);
});
