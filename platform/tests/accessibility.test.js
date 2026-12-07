import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as ax from '../lib/accessibility.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const item = Number(
    db
      .prepare("INSERT INTO content_items (title, body, kind, status, current_version) VALUES ('خبر','<h1>عنوان</h1><h3>فرعي</h3><p>جملة قصيرة.</p>','post','draft',1)")
      .run().lastInsertRowid
  );
  return { db, item };
}

test('heading order issues are named, not just counted', () => {
  const r = ax.headingCheck('<h1>أ</h1><h3>ب</h3>');
  assert.deepEqual(r.issues, ['heading jumps from h1 to h3']);
  assert.deepEqual(ax.headingCheck('<h2>أ</h2>').issues, ['no h1']);
  assert.deepEqual(ax.headingCheck('<h1>أ</h1><h1>ب</h1>').issues, ['2 h1 headings']);
  assert.deepEqual(ax.headingCheck('').issues, ['no headings at all']);
});

test('contrast follows the WCAG thresholds', () => {
  assert.ok(ax.contrastRatio('#000000', '#ffffff') > 20);
  assert.equal(ax.checkContrast([{ fg: '#777777', bg: '#ffffff' }])[0].passes, false);
  assert.equal(ax.checkContrast([{ fg: '#767676', bg: '#ffffff' }])[0].passes, true);
  assert.equal(ax.checkContrast([{ fg: '#8a8a8a', bg: '#ffffff', large: true }])[0].passes, true);
  assert.throws(() => ax.contrastRatio('blue', '#fff'), /invalid colour/);
});

test('readability counts long sentences and scores them down', () => {
  const short = ax.readability('جملة قصيرة. جملة أخرى.');
  assert.equal(short.sentences, 2);
  assert.equal(short.longSentences, 0);
  assert.equal(short.score, 100);
  const long = ax.readability(`${Array(40).fill('كلمة').join(' ')}.`);
  assert.equal(long.longSentences, 1);
  assert.ok(long.score < 100);
});

test('subtitles come out as valid SRT and VTT', () => {
  const cues = [{ start: 0, end: 1.5, text: 'البداية' }, { start: 61.25, end: 63, text: 'بعد دقيقة' }];
  const srt = ax.srtFromCues(cues);
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:01,500\nالبداية/);
  assert.match(srt, /2\n00:01:01,250 --> 00:01:03,000/);
  const vtt = ax.vttFromCues(cues);
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.match(vtt, /00:00:01\.500/);
});

test('a generated draft stays a draft until reviewed, and editing an approved one sends it back', () => {
  const { db, item } = fresh();
  const [srt] = ax.draftSubtitle(db, 'a@x.y', item, { cues: [{ start: 0, end: 2, text: 'نص' }] });
  assert.equal(srt.state, 'draft');
  assert.throws(() => ax.review(db, 'a@x.y', srt.id, { approve: true }), /review it before approving/);
  ax.review(db, 'a@x.y', srt.id, {});
  assert.equal(ax.review(db, 'a@x.y', srt.id, { approve: true }).state, 'approved');
  const edited = ax.editAsset(db, 'a@x.y', srt.id, { content: 'WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\nنص معدّل\n' });
  assert.equal(edited.state, 'draft');
});

test('the report says keyboard checks are unavailable instead of inventing a pass', () => {
  const { db, item } = fresh();
  const rep = ax.analyzeItem(db, 'a@x.y', item, { colours: [{ fg: '#999999', bg: '#ffffff' }] });
  assert.equal(rep.heading_issues, 1);
  assert.equal(rep.contrast_issues, 1);
  assert.equal(rep.keyboard_status, 'no_source');
  assert.ok(rep.score < 100);
  const detail = JSON.parse(rep.detail);
  assert.match(detail.keyboard.reason, /browser/);
  assert.equal(ax.itemReport(db, item).note, null);
  assert.equal(ax.summary(db).reports, 1);
});

test('a video without an approved caption counts as missing', () => {
  const { db, item } = fresh();
  const mediaId = Number(db.prepare("INSERT INTO media (kind, path, sha256) VALUES ('video','/x.mp4','abc123')").run().lastInsertRowid);
  let rep = ax.analyzeItem(db, 'a@x.y', item);
  assert.equal(rep.missing_captions, 1);
  const [srt] = ax.draftSubtitle(db, 'a@x.y', item, { cues: [{ start: 0, end: 1, text: 'نص' }], mediaId });
  rep = ax.analyzeItem(db, 'a@x.y', item);
  assert.equal(rep.missing_captions, 1, 'a draft caption does not count until approved');
  ax.review(db, 'a@x.y', srt.id, {});
  ax.review(db, 'a@x.y', srt.id, { approve: true });
  rep = ax.analyzeItem(db, 'a@x.y', item);
  assert.equal(rep.missing_captions, 0);
});
