// قشرة خفيفة فقط: الصفحة والأيقونات. البيانات (من موقع مرصد) مش بتتخزن أبدا ومفيش أي بيانات خاصة هنا.
const V = 'mcc-shell-v4';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // بيانات المصدر تعدي على الشبكة مباشرة
  // أي مسار API على نفس الأصل ممنوع يتخزن: الردود دي خاصة وممكن تتغير حسب الجلسة.
  if (u.pathname.indexOf('/api/') === 0) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); } return r; }).catch(() => caches.match(e.request).then(m => m || caches.match('./index.html'))));
});
