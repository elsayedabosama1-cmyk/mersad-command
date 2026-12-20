// فحص الطلبات الخارجة: منع SSRF (بما فيه التحويلات) وفحص نوع الملف من محتواه.
import { assertPublicUrl, guardedFetch, sniffKind, mimeForKind } from '../src/net-guard.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};
const blocked = (u) => { try { assertPublicUrl(u); return false; } catch (_) { return true; } };

// ---- عناوين داخلية أو محجوزة ----
for (const u of [
  'http://localhost:8787/api/ops',
  'http://127.0.0.1/',
  'http://127.1.2.3/',
  'http://0.0.0.0/',
  'http://10.1.2.3/',
  'http://172.16.0.9/',
  'http://172.31.255.1/',
  'http://192.168.1.1/',
  'http://169.254.169.254/latest/meta-data/',
  'http://100.64.0.1/',
  'http://198.18.0.1/',
  'http://224.0.0.1/',
  'http://[::1]/',
  'http://[fd00::1]/',
  'http://[fe80::1]/',
  'http://metadata.google.internal/computeMetadata/v1/',
  'http://foo.localhost/',
  'http://intranet.internal/',
]) {
  check('بيمنع ' + u, blocked(u));
}

// ---- عناوين عامة مسموحة ----
for (const u of [
  'https://www.youtube.com/watch?v=abc',
  'https://media-command-center.elsayedabosama1.workers.dev/api/health',
  'https://8.8.8.8/',
  'https://example.com/video.mp4',
]) {
  check('بيسمح ' + u, !blocked(u));
}

// ---- سكيمات وبيانات دخول ----
check('بيمنع ftp://', blocked('ftp://example.com/x'));
check('بيمنع file://', blocked('file:///etc/passwd'));
check('بيمنع رابط فيه يوزر/باسورد', blocked('https://user:pass@example.com/'));
check('بيمنع نص مش URL', blocked('not a url'));

// ---- التحويلات: كل خطوة بتتفحص ----
const calls = [];
globalThis.fetch = async (u, o) => {
  calls.push({ u: String(u), redirect: o && o.redirect });
  if (String(u).indexOf('https://public.example/start') === 0) {
    return new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
  }
  if (String(u).indexOf('https://public.example/ok') === 0) {
    return new Response('', { status: 302, headers: { location: '/next' } });
  }
  if (String(u).indexOf('https://public.example/next') === 0) {
    return new Response('done', { status: 200 });
  }
  if (String(u).indexOf('https://public.example/loop') === 0) {
    return new Response('', { status: 302, headers: { location: 'https://public.example/loop' } });
  }
  return new Response('nope', { status: 404 });
};

let redirectBlocked = false;
try { await guardedFetch('https://public.example/start'); } catch (e) { redirectBlocked = e.message === 'blocked_ip'; }
check('تحويل لعنوان داخلي بيتمنع', redirectBlocked);

calls.length = 0;
const okRes = await guardedFetch('https://public.example/ok');
check('تحويل لعنوان عام بيمشي', okRes.status === 200 && calls.length === 2);
check('كل طلب خارجي بـredirect=manual', calls.every((c) => c.redirect === 'manual'));

let loopBlocked = false;
try { await guardedFetch('https://public.example/loop'); } catch (e) { loopBlocked = e.message === 'too_many_redirects'; }
check('حلقة تحويلات بتتمنع', loopBlocked);

// ---- فحص نوع الملف من المحتوى ----
const ftyp = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0]);
const html = new TextEncoder().encode('<html><body>hi</body></html>');
check('mp4 بيتعرف فيديو', sniffKind(ftyp) === 'video');
check('jpeg بيتعرف صورة', sniffKind(jpeg) === 'image');
check('png بيتعرف صورة', sniffKind(png) === 'image');
check('pdf بيتعرف pdf', sniffKind(pdf) === 'pdf');
check('html مش بيتعرف فيديو', sniffKind(html) === null);
check('الملف الفاضي مش فيديو', sniffKind(new Uint8Array(0)) === null);
check('mime الفيديو mp4', mimeForKind('video') === 'video/mp4');

// ---- service worker مايخزّنش ردود API ----
const here = dirname(fileURLToPath(import.meta.url));
const sw = readFileSync(join(here, '..', '..', '..', 'sw.js'), 'utf8');
check('sw.js فيه استثناء /api/', /indexOf\('\/api\/'\) === 0\) return/.test(sw));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
