import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchScheduledWorkflows, dueSlot, inWindow, WORKFLOWS } from '../src/workflow-dispatch.js';

const at = (iso) => new Date(iso);

test('من غير التوكن مفيش أي طلب خالص', async () => {
  let called = 0;
  const r = await dispatchScheduledWorkflows({}, at('2026-12-20T08:00:00Z'), async () => { called += 1; return new Response(null, { status: 204 }); });
  assert.deepEqual(r, { skipped: true, reason: 'no_token' });
  assert.equal(called, 0);
});

test('دقيقة مش نص ساعة: مفيش تشغيل', async () => {
  assert.equal(dueSlot(at('2026-12-20T08:07:00Z')), null);
  assert.equal(dueSlot(at('2026-12-20T08:29:00Z')), null);
});

test('الدقايق ٠–٤ و٣٠–٣٤ هي النوافذ', async () => {
  assert.equal(dueSlot(at('2026-12-20T08:00:30Z')), 0);
  assert.equal(dueSlot(at('2026-12-20T08:03:59Z')), 0);
  assert.equal(dueSlot(at('2026-12-20T08:30:10Z')), 30);
});

test('نافذة الذهب من ٧ لـ١٩ UTC بس', async () => {
  const gold = WORKFLOWS.find((w) => w.file === 'gold.yml');
  assert.equal(inWindow(gold, at('2026-12-20T06:59:00Z')), false);
  assert.equal(inWindow(gold, at('2026-12-20T07:00:00Z')), true);
  assert.equal(inWindow(gold, at('2026-12-20T19:30:00Z')), true);
  assert.equal(inWindow(gold, at('2026-12-20T20:00:00Z')), false);
});

test('الساعة ٨: الوركفلوهات الاتنين بيتبعتوا', async () => {
  const calls = [];
  const r = await dispatchScheduledWorkflows({ MIRSAD_DISPATCH_TOKEN: 't' }, at('2026-12-20T08:00:10Z'), async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/runs?')) return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
    return new Response(null, { status: 204 });
  });
  assert.equal(r.slot, 0);
  const dispatched = calls.filter((c) => c.url.endsWith('/dispatches'));
  assert.equal(dispatched.length, 2);
  assert.ok(dispatched.some((c) => c.url.includes('import-news.yml')));
  assert.ok(dispatched.some((c) => c.url.includes('gold.yml')));
  assert.equal(dispatched[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(dispatched[0].init.body), { ref: 'main' });
});

test('الساعة ٣ الفجر: الاستيراد بس، الذهب بره نافذته', async () => {
  const calls = [];
  const r = await dispatchScheduledWorkflows({ MIRSAD_DISPATCH_TOKEN: 't' }, at('2026-12-20T03:00:10Z'), async (url) => {
    calls.push(url);
    if (url.includes('/runs?')) return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
    return new Response(null, { status: 204 });
  });
  const dispatched = calls.filter((u) => u.endsWith('/dispatches'));
  assert.equal(dispatched.length, 1);
  assert.ok(dispatched[0].includes('import-news.yml'));
  assert.ok(r.results.some((x) => x.file === 'gold.yml' && x.skipped === 'outside_window'));
});

test('لو فيه تشغيل قريب بنتخطاه ومش بنبعت نسخة تانية', async () => {
  const calls = [];
  const recent = new Date(Date.parse('2026-12-20T08:00:30Z') - 4 * 60000).toISOString();
  const r = await dispatchScheduledWorkflows({ MIRSAD_DISPATCH_TOKEN: 't' }, at('2026-12-20T08:00:30Z'), async (url) => {
    calls.push(url);
    if (url.includes('/runs?')) return new Response(JSON.stringify({ workflow_runs: [{ id: 999, created_at: recent }] }), { status: 200 });
    return new Response(null, { status: 204 });
  });
  assert.equal(calls.filter((u) => u.endsWith('/dispatches')).length, 0);
  assert.ok(r.results.every((x) => x.skipped === 'recent_run'));
});

test('رفض GitHub بيتسجّل وبيتخطى من غير استثناء', async () => {
  const r = await dispatchScheduledWorkflows({ MIRSAD_DISPATCH_TOKEN: 't' }, at('2026-12-20T08:00:10Z'), async (url) => {
    if (url.includes('/runs?')) return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
    return new Response('nope', { status: 403 });
  });
  assert.ok(r.results.every((x) => x.ok === false && x.status === 403));
});
