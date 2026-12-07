import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as fo from '../lib/forensics.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','Editor','owner')").run().lastInsertRowid);
  return { db, u };
}
const dir = '/tmp/forensic-fixtures';
fs.mkdirSync(dir, { recursive: true });
const img = `${dir}/a.jpg`;
const imgCopy = `${dir}/a-copy.jpg`;
const imgNeg = `${dir}/a-negated.jpg`;
const vid = `${dir}/clip.mp4`;
if (!fs.existsSync(img)) execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64', '-frames:v', '1', '-y', img]);
fs.copyFileSync(img, imgCopy);
if (!fs.existsSync(imgNeg)) execFileSync('ffmpeg', ['-v', 'error', '-i', img, '-vf', 'negate', '-y', imgNeg]);
if (!fs.existsSync(vid)) execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=64x64:rate=10', '-y', vid]);

test('the same bytes are recognised as a duplicate and the hash is stable', () => {
  const { db, u } = fresh();
  const first = fo.analyze(db, u, { filePath: img });
  const second = fo.analyze(db, u, { filePath: imgCopy });
  assert.equal(first.sha256, second.sha256);
  assert.ok(second.findings.some((f) => f.kind === 'duplicate'));
});

test('a perceptually different image is not flagged as the same', () => {
  const { db, u } = fresh();
  const a = fo.analyze(db, u, { filePath: img });
  const b = fo.analyze(db, u, { filePath: imgNeg });
  assert.notEqual(a.sha256, b.sha256);
  assert.ok(!b.findings.some((f) => f.kind === 'visually_similar'));
});

test('missing metadata is reported as missing, never as manipulation', () => {
  const { db, u } = fresh();
  const r = fo.analyze(db, u, { filePath: img });
  const exif = r.methods.find((m) => m.method === 'exif');
  assert.ok(exif);
  assert.match(exif.limitations, /not evidence of manipulation/);
  assert.equal(r.conclusion, 'descriptive_only');
});

test('video frames are extracted and their timestamps recorded', () => {
  const { db, u } = fresh();
  const r = fo.analyze(db, u, { filePath: vid, frameDir: `${dir}/frames` });
  const fr = r.methods.find((m) => m.method === 'frames');
  assert.ok(fr);
  assert.equal(fr.result.frames.length, 4);
  assert.ok(fs.existsSync(fr.result.frames[0].path));
});

test('integrity check notices when the original file changed on disk', () => {
  const { db, u } = fresh();
  const r = fo.analyze(db, u, { filePath: imgCopy });
  assert.equal(fo.integrity(db, r.jobId).intact, true);
  fs.appendFileSync(imgCopy, Buffer.from([0]));
  assert.equal(fo.integrity(db, r.jobId).intact, false);
  fs.copyFileSync(img, imgCopy);
});
