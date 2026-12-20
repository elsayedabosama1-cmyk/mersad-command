// نوع الملف من محتواه: الاسم وcontent-type اللي بيبعته المتصفح مش دليل.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/entry.js';
import { sniffMedia, sniffImage } from '../src/media-type.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 1, 2, 3, 4]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 3]);
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 1, 2, 3]);
const TEXT = new Uint8Array([60, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x20, 0x77]);

test('البصمة الحقيقية للنوع', () => {
  assert.equal(sniffMedia(PNG).mime, 'image/png');
  assert.equal(sniffMedia(JPEG).mime, 'image/jpeg');
  assert.equal(sniffMedia(MP4).kind, 'video');
  assert.equal(sniffMedia(TEXT).kind, 'other');
  assert.equal(sniffImage(TEXT), null);
});

function makeDb() {
  const st = { sql: '', args: [] };
  const finish = {
    async first() {
      if (/FROM sessions s JOIN users u/.test(st.sql)) return { id: 1, email: 'o@e.com', name: 'O', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
      return null;
    },
    async all() { return { results: [] }; },
    async run() { return { meta: { changes: 1, last_row_id: 1 } }; },
  };
  return {
    prepare(sql) { st.sql = sql; st.args = []; return { bind(...a) { st.args = a; return finish; }, first: finish.first, run: finish.run, all: finish.all }; },
    async batch(x) { return x.map(() => ({ meta: { changes: 1 }, results: [] })); },
    async exec() { return { count: 0 }; },
  };
}
const env = { DB: makeDb(), SESSION_DAYS: '30' };
const ctx = { waitUntil() {} };
const AUTH = { authorization: 'Bearer ' + 'a'.repeat(64) };
const call = (p, init) => worker.fetch(new Request('https://probe.test' + p, init), env, ctx);

const formWith = (bytes, type, name) => {
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type }), name);
  return fd;
};

test('الفحص الجنائي: ملف نصي اسمه .png بيترفض', async () => {
  const r = await call('/api/intel/forensics/jobs', { method: 'POST', headers: AUTH, body: formWith(TEXT, 'image/png', 'test.png') });
  assert.equal(r.status, 415);
  assert.equal((await r.json()).code, 'bad_media_type');
});

test('الفحص الجنائي: صورة حقيقية بتتقبل، والنوع المعلن المخالف بيترفض', async () => {
  let r = await call('/api/intel/forensics/jobs', { method: 'POST', headers: AUTH, body: formWith(PNG, 'image/png', 'real.png') });
  assert.equal(r.status, 201);
  const j = await r.json();
  assert.equal(j.kind, 'image');
  assert.equal(j.stored_file, false);
  r = await call('/api/intel/forensics/jobs', { method: 'POST', headers: AUTH, body: formWith(PNG, 'video/mp4', 'clip.mp4') });
  assert.equal(r.status, 415, 'بايتات صورة معلنة فيديو لازم تترفض');
});

test('لوجو الصفحة: SVG أو نص مش صورة بيترفض، وPNG حقيقي بيتقبل', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  let r = await call('/api/studio/page-logo', { method: 'POST', headers: { ...AUTH, 'content-type': 'application/json' }, body: JSON.stringify({ page_id: '1', logo: 'data:image/svg+xml;base64,' + svg }) });
  assert.equal(r.status, 415);
  assert.equal((await r.json()).code, 'bad_media_type');
  const b64png = Buffer.from(PNG).toString('base64');
  r = await call('/api/studio/page-logo', { method: 'POST', headers: { ...AUTH, 'content-type': 'application/json' }, body: JSON.stringify({ page_id: '1', logo: 'data:image/png;base64,' + b64png }) });
  assert.equal(r.status, 200);
  const ok = await r.json();
  assert.equal(ok.ok, true);
  assert.equal(ok.saved_at !== undefined, true);
});

test('منشور بصور: أي مرفق مش صورة حقيقية بيوقف النشر قبل أي نداء لفيسبوك', async () => {
  const fd = new FormData();
  fd.append('key', 'fb_main');
  fd.append('text', 'نص');
  fd.append('images', new Blob([TEXT], { type: 'image/png' }), 'fake.png');
  const r = await call('/api/compose/publish', { method: 'POST', headers: AUTH, body: fd });
  assert.equal(r.status, 415);
  assert.equal((await r.json()).code, 'bad_media_type');
});
