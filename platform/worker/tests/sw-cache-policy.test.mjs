// سياسة التخزين في الـservice worker: قشرة الموقع العام بس. أي طلب لغير الأصل،
// وأي طلب مش GET، بيمر على الشبكة ومش بيتخزن — يعني ردود الـAPI الخاصة ما بتتخزنش.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const swPath = path.join(here, '..', '..', '..', 'sw.js');
const SRC = fs.readFileSync(swPath, 'utf8');

function runSw() {
  const puts = [];
  const handled = [];
  const listeners = {};
  const cache = { put: async (req) => { puts.push(String(req.url || req)); }, addAll: async () => {}, match: async () => null };
  const ctx = {
    self: {
      addEventListener: (t, fn) => { listeners[t] = fn; },
      skipWaiting: async () => {}, clients: { claim: async () => {} },
      location: { origin: 'https://elsayedabosama1-cmyk.github.io' },
    },
    caches: { open: async () => cache, keys: async () => [], delete: async () => {} },
    location: { origin: 'https://elsayedabosama1-cmyk.github.io' },
    URL, Request, Response, fetch: async () => new Response('ok', { status: 200 }), console,
  };
  ctx.self.location = ctx.location;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  const dispatch = async (url, method = 'GET') => {
    let responded = false;
    const ev = {
      request: { url, method },
      respondWith(p) { responded = true; return p; },
      waitUntil(p) { return p; },
    };
    listeners.fetch(ev);
    return responded;
  };
  return { dispatch, puts, handled };
}

test('طلب الـAPI على أصل تاني ما بيتخزنش', async () => {
  const sw = runSw();
  const responded = await sw.dispatch('https://media-command-center.elsayedabosama1.workers.dev/api/me');
  assert.equal(responded, false, 'الـSW ما يتدخلش في طلبات الـAPI');
  assert.deepEqual(sw.puts, []);
});

test('طلب POST حتى على نفس الأصل ما بيتخزنش', async () => {
  const sw = runSw();
  const responded = await sw.dispatch('https://elsayedabosama1-cmyk.github.io/mirsad/api/review', 'POST');
  assert.equal(responded, false);
  assert.deepEqual(sw.puts, []);
});

test('قشرة الموقع العام (نفس الأصل، GET) بتتخزن', async () => {
  const sw = runSw();
  const responded = await sw.dispatch('https://elsayedabosama1-cmyk.github.io/mirsad/data/news.json');
  assert.equal(responded, true);
});

test('قائمة القشرة مفيهاش أي مسار API أو بيانات خاصة', () => {
  const shell = SRC.match(/const SHELL = \[([^\]]*)\]/)[1];
  assert.equal(/api|token|auth|admin/i.test(shell), false, 'قائمة القشرة: ' + shell);
});
