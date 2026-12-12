import test from 'node:test';
import assert from 'node:assert/strict';
import { triggerMemoryIngest } from '../src/memory-trigger.js';

test('من غير التوكن مفيش أي طلب', async () => {
  const r = await triggerMemoryIngest({}, async () => assert.fail('fetch called'));
  assert.deepEqual(r, { skipped: true });
});

test('بالتوكن بيطلب تشغيل ingest.yml على main', async () => {
  const calls = [];
  const r = await triggerMemoryIngest({ MEMORY_DISPATCH_TOKEN: 't' }, async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /Mersad-new-memory\/actions\/workflows\/ingest\.yml\/dispatches$/);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.authorization, 'Bearer t');
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main' });
});

test('رفض GitHub بيرجع ok=false من غير استثناء', async () => {
  const r = await triggerMemoryIngest({ MEMORY_DISPATCH_TOKEN: 't' }, async () => new Response('no', { status: 401 }));
  assert.deepEqual(r, { ok: false, status: 401 });
});
