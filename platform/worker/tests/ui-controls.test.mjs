// ضغط كل زر في لوحة القيادة ومراقبة النتيجة فعليًا.
//
// المنهج: الصفحة الحقيقية (PAGE) بتتشغّل في صندوق رمل، والضغطة بتوصل لمستمع
// الـclick نفسه اللي بيشتغل في المتصفح (data-act)، مع DOM وfetch مزيّفين.
// لكل إجراء بنسجّل: نداء API؟ تغيير مسار؟ رسالة نجاح/فشل؟ تغيير في الشاشة؟
// أي إجراء بيسيب الضغطة بلا أي أثر = فاشل. وأي إجراء بيكتب مرتين من ضغطتين = فاشل.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { PAGE } from '../src/ui.js';

const scriptMatch = PAGE.match(/<script>([\s\S]*)<\/script>/);
if (!scriptMatch) throw new Error('مفيش سكربت في الصفحة');
const SCRIPT = scriptMatch[1];

// ---------- DOM مصغّر ----------
function makeEl(name) {
  const el = {
    _name: name,
    _attrs: {},
    innerHTML: '',
    textContent: '',
    className: '',
    value: '',
    checked: true,
    disabled: false,
    hidden: false,
    files: [],
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    dataset: {},
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c) { if (this._s.has(c)) { this._s.delete(c); return false; } this._s.add(c); return true; },
      contains(c) { return this._s.has(c); },
    },
    click() {}, href: '', download: '',
    pause() {}, play() { return Promise.resolve(); }, load() {}, currentTime: 0, duration: 10, src: '', muted: false, volume: 1,
    getAttribute(k) { return this._attrs[k] === undefined ? null : this._attrs[k]; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    appendChild() {}, insertAdjacentHTML() {}, remove() {},
    addEventListener() {}, focus() {}, select() {},
    querySelector() { return makeEl('inner'); },
    querySelectorAll() { return []; },
    closest() { return null; },
    scrollTo() {},
    getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 }; },
    getContext() { return { drawImage() {}, imageSmoothingQuality: '' }; },
    toBlob(cb) { if (cb) cb(null); },
    width: 0, height: 0, naturalWidth: 0, naturalHeight: 0,
  };
  return el;
}

function valueFor(sel) {
  const s = String(sel);
  if (/url|Url|link|href/i.test(s)) return 'https://example.com/x';
  if (/#(pt|pf)$|when|Due|Time|date|Date/i.test(s)) return '2026-12-21T10:00:00.000Z';
  if (/#(pi|pd)$|Item|item|Member|Assignee|From|To|Qty|num|id/i.test(s)) return '5';
  return 'نص تجريبي';
}

function makeSandbox() {
  const registry = new Map();
  const listeners = { click: [], keydown: [], hashchange: [] };
  const log = { calls: [], toast: null, hash: '#/home', nav: [] };

  const get = (sel) => {
    if (!registry.has(sel)) {
      const el = makeEl(sel);
      el.value = valueFor(sel);
      if (sel === '#cpImg') el.files = [fakeFile('photo.png', 'image/png', 2048)];
      if (sel === '#cpVid') el.files = [fakeFile('clip.mp4', 'video/mp4', 4096)];
      if (sel === '#cpPages') el.querySelectorAll = () => [{ checked: true, disabled: false, value: 'fb_main', getAttribute: (k) => (k === 'data-id' ? 'fb_main' : 'الصفحة') }];
      if (sel === '#forensicFile') el.files = [fakeFile('x.png', 'image/png', 512)];
      registry.set(sel, el);
    }
    return registry.get(sel);
  };

  const document = {
    querySelector: get,
    getElementById: (id) => get('#' + id),
    querySelectorAll: () => [],
    createElement: (t) => makeEl(t),
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    body: makeEl('body'),
    documentElement: makeEl('html'),
  };

  const store = new Map([['mersad_token', 'a'.repeat(64)]]);
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  const location = {
    hash: '#/home',
    search: '',
    get origin() { return 'https://app.test'; },
    replace(u) { log.nav.push(u); },
  };

  const fetchStub = async (url, init) => {
    const method = (init && init.method) || 'GET';
    log.calls.push({ url: String(url), method, body: init && init.body });
    if (sandboxState.fail) return { status: 500, ok: false, json: async () => ({ error: 'تعذّر الاتصال بالخادم' }) };
    if (String(url) === '/api/me') return { status: 200, ok: true, json: async () => ({ user: { name: 'المالك', email: 'o@e.com', role: 'owner' } }) };
    if (String(url) === '/api/dashboard') return { status: 200, ok: true, json: async () => ({ waiting: [] }) };
    return { status: 200, ok: true, json: async () => ({ ok: true, id: 1, created: [], mentions: [], evidence: [], entries: [], jobs: [], projects: [], pages: [], user: { name: 'المالك', role: 'owner' } }) };
  };

  const sandboxState = { fail: false };
  const g = {
    document, localStorage, location, fetch: fetchStub,
    window: null, self: null,
    setTimeout: () => 1,   // المؤقتات ما بتتنفذش فورًا: رسالة النجاح/الفشل تفضل ظاهرة للقياس
    clearTimeout: () => {},
    confirm: () => true,
    prompt: () => '5',
    alert: () => {},
    navigator: { userAgent: 'test', clipboard: { writeText: async () => {} } },
    history: { replaceState() {} },
    FormData: class { constructor() { this._m = new Map(); } append(k, v) { this._m.set(k, v); } get(k) { return this._m.get(k); } getAll(k) { const v = this._m.get(k); return v === undefined ? [] : (Array.isArray(v) ? v : [v]); } },
    Blob: class { constructor(parts) { this.parts = parts; } },
    File: class { constructor(parts, name, opts) { this.name = name; this.type = (opts && opts.type) || ''; this.size = 1; } },
    Image: class { set src(v) { if (this.onerror) this.onerror(new Error('no canvas')); } },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    AbortController: class { constructor() { this.signal = null; } abort() {} },
    crypto: { getRandomValues: (a) => a, subtle: { digest: async () => new ArrayBuffer(32) } },
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    console,
    Intl, Date, Math, JSON, Number, String, Array, Object, RegExp, Error, Promise, TextEncoder, TextDecoder,
  };
  g.window = g; g.self = g;
  g.location = location;
  g.window.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
  g.window.scrollTo = () => {};
  vm.createContext(g);
  vm.runInContext(SCRIPT, g, { filename: 'ui.js' });
  return { g, listeners, log, registry, sandboxState };
}

function fakeFile(name, type, size) {
  return { name, type, size, arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]) };
}

// كل قيم data-act الموجودة في الصفحة
const ACTS = [...new Set([...PAGE.matchAll(/data-act="([a-z0-9-]+)"/g)].map((m) => m[1]))].sort();

function click(env, act, extra = {}) {
  const btn = makeEl(act);
  btn._attrs = { 'data-act': act, 'data-id': extra.id || '5', 'data-v': extra.v || 'accepted' };
  const before = { hash: env.g.location.hash, app: env.registry.get('#app') ? env.registry.get('#app').innerHTML.length : 0 };
  const ev = { target: { closest: (sel) => (sel === '[data-act]' ? btn : null) }, preventDefault() {} };
  const handlers = env.listeners.click || [];
  assert.ok(handlers.length > 0, 'مستمع الضغط موجود');
  const errors = [];
  for (const h of handlers) {
    try { h(ev); } catch (e) { errors.push(String((e && e.message) || e)); }
  }
  return { btn, before, errors };
}

// تشغيل غير متزامن: بنسيب الميكروتاسك تخلص
const settle = () => new Promise((r) => setImmediate(r));

test('كل زر data-act في الصفحة عنده مستمع، ومفيش زر بيعدي من غير أثر', async () => {
  assert.ok(ACTS.length >= 90, 'عدد الأزرار المعروفة ' + ACTS.length);
  console.log('عدد الأزرار المفحوصة: ' + ACTS.length);
  const silent = [];
  const exceptions = [];
  const effects = {};
  for (const act of ACTS) {
    const env = makeSandbox();
    const { btn, before, errors: thrown } = click(env, act);
    await settle(); await settle();
    if (thrown.length) exceptions.push(act + ': ' + thrown[0]);
    const toastEl = env.registry.get('#toast');
    const toastText = toastEl ? String(toastEl.textContent || '') : '';
    const appEl = env.registry.get('#app');
    const appGrew = appEl ? String(appEl.innerHTML || '').length !== before.app : false;
    let kind = env.log.calls.length ? 'api' : (env.g.location.hash !== before.hash || env.log.nav.length ? 'nav' : (toastText ? 'toast' : (appGrew ? 'dom' : 'none')));
    if (kind === 'none' && thrown.length) kind = 'exception';
    effects[act] = kind;
    if (kind === 'none') silent.push(act + ' (disabled=' + btn.disabled + ')');
  }
  if (exceptions.length) console.log('إجراءات رمت استثناء في بيئة الاختبار: ' + exceptions.join(' | '));
  if (silent.length) console.log('إجراءات ساكتة: ' + silent.join(', '));
  assert.deepEqual(silent, [], 'كل زر لازم يبان أثره');
});

test('الضغط مرتين بسرعة ما يبعتش الطلب مرتين', async () => {
  const doubled = [];
  const single = [];
  for (const act of ACTS) {
    const env = makeSandbox();
    // الضغطة الأولى بلا انتظار: زي ما المستخدم بيدوس مرتين ورا بعض
    const { btn } = click(env, act);
    if (btn.disabled) { single.push(act); continue; } // المتصفح ما بيبعتش ضغطة على زر مقفول
    click(env, act);
    await settle(); await settle();
    const writes = env.log.calls.filter((c) => c.method === 'POST' || c.method === 'PUT' || c.method === 'DELETE');
    if (writes.length > 1) doubled.push(act + '(' + writes.length + ')');
  }
  console.log('إجراءات اتقفلت أثناء الطلب: ' + single.length + ' · قبلت ضغطة تانية: ' + (doubled.join(', ') || 'مفيش'));
  assert.deepEqual(doubled, [], 'أي إجراء كتابة لازم يتقفل لحد ما يخلص');
});

test('كل إجراء بيكتب: لو الخادم رفض، المستخدم بيشوف رسالة فشل', async () => {
  const silentFail = [];
  const covered = [];
  for (const act of ACTS) {
    const okEnv = makeSandbox();
    click(okEnv, act);
    await settle();
    if (!okEnv.log.calls.some((c) => c.method !== 'GET')) continue; // قراءة/تنقل: مش مطلوب
    covered.push(act);
    // الخروج: الفعل الحقيقي هو مسح الجلسة محليًا والرجوع لشاشة الدخول، حتى لو الخادم ما ردّش.
    if (act === 'logout') {
      const envL = makeSandbox();
      await settle(); await settle();          // نستنى تحميل الصفحة الأول يستقر
      envL.sandboxState.fail = true;
      click(envL, act);
      await settle(); await settle();
      const loggedOut = envL.g.localStorage.getItem('mersad_token') === null;
      const loginShown = String((envL.registry.get('#app') || {}).innerHTML || '').includes('الدخول على مركز القيادة');
      assert.ok(loggedOut && loginShown, 'الخروج لازم يمسح التوكن ويرجّع شاشة الدخول: token=' + envL.g.localStorage.getItem('mersad_token') + ' app=' + String((envL.registry.get('#app') || {}).innerHTML || '').slice(0, 80) + ' calls=' + JSON.stringify(envL.log.calls));
      continue;
    }
    const env = makeSandbox();
    env.sandboxState.fail = true;
    click(env, act);
    await settle(); await settle();
    const toastEl = env.registry.get('#toast');
    const t = toastEl ? String(toastEl.textContent || '') : '';
    const cls = toastEl ? String(toastEl.className || '') : '';
    const panels = ['#cpAi', '#aia', '#caseAccessLog-5', '#forensicDetail-5', '#intelEvidence-5', '#graphEvidence-5']
      .map((s) => env.registry.get(s))
      .filter(Boolean)
      .map((e) => String(e.textContent || '') + String(e.innerHTML || ''));
    const shown = (t && /bad/.test(cls)) || panels.some((x) => x.length > 0);
    if (!shown) silentFail.push(act + ' → toast="' + t + '" class="' + cls + '"');
  }
  if (silentFail.length) console.log('فشل صامت: ' + silentFail.join(' | '));
  console.log('إجراءات كتابة اختبرت مسار الفشل: ' + covered.length);
  assert.ok(covered.length >= 20, 'عدد إجراءات الكتابة المغطاة ' + covered.length);
  assert.deepEqual(silentFail, [], 'الفشل لازم يبان للمستخدم');
});
