// بيانات منشور الفيديو (الوجهة والنص واسم الملف) بقت في هيدرز مش في الرابط.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/entry.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const UI = fs.readFileSync(path.join(here, '..', 'src', 'ui.js'), 'utf8');

function makeDb(seen) {
  const st = { sql: '', args: [] };
  const finish = {
    async first() {
      if (/FROM sessions s JOIN users u/.test(st.sql)) return { id: 1, email: 'o@e.com', name: 'O', role: 'owner', active: 1, expires_at: new Date(Date.now() + 864e5).toISOString() };
      if (/FROM destinations WHERE key = \?/.test(st.sql)) {
        seen.destKey = st.args[0];
        return st.args[0] ? { id: 1, key: st.args[0], kind: 'facebook_page', approval_required: 0 } : null;
      }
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

const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
const TOKEN = 'a'.repeat(64);
const post = (url, headers, env) => worker.fetch(new Request('https://probe.test' + url, {
  method: 'POST',
  headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'video/mp4', 'content-length': '16', ...headers },
  body: new Uint8Array(16),
}), env, { waitUntil() {} });

test('الوجهة والنص بيتقروا من الهيدرز (ونص عربي مشوّش base64)', async () => {
  const seen = {};
  const env = { DB: makeDb(seen), SESSION_DAYS: '30' };
  const r = await post('/api/compose/video', {
    'x-dest-key': 'fb_main',
    'x-post-text-b64': b64('منشور تجريبي بالنص العربي'),
    'x-file-name': encodeURIComponent('clip.mp4'),
  }, env);
  assert.equal(seen.destKey, 'fb_main', 'الوجهة اتقرأت من الهيدر');
  assert.notEqual(r.status, 404, 'ما وقفش عند «الوجهة غير موجودة»');
  const j = await r.json();
  assert.equal(/الوجهة غير موجودة/.test(JSON.stringify(j)), false);
});

test('الرابط القديم (?key=&text=) لسه شغال لحد ما كل النسخ تتحدّث', async () => {
  const seen = {};
  const env = { DB: makeDb(seen), SESSION_DAYS: '30' };
  const r = await post('/api/compose/video?key=fb_old&text=' + encodeURIComponent('نص قديم'), {}, env);
  assert.equal(seen.destKey, 'fb_old');
  assert.notEqual(r.status, 404);
});

test('الصفحة ما بتحطش الوجهة ولا النص في الرابط', () => {
  assert.equal(UI.includes("route+'?key='"), false, 'لسه بيبني الرابط بالـquery');
  assert.ok(UI.includes('x-post-text-b64'), 'بيبعته في هيدر');
  assert.ok(UI.includes('x-dest-key'), 'بيبعته في هيدر');
});
