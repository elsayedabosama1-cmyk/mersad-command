// صفحة لوحة الإدارة (console.js): كل عنصر بيربط عليه مستمع لازم يكون موجود في الصفحة،
// ومفيش زر بيعرض رسالة «مش متاح» بدل ما يعمل حاجة.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONSOLE_HTML } from '../src/console.js';

const ids = new Set([...CONSOLE_HTML.matchAll(/id="([A-Za-z0-9_-]+)"/g)].map((m) => m[1]));
const wired = new Set([...CONSOLE_HTML.matchAll(/el\('([A-Za-z0-9_-]+)'\)/g)].map((m) => m[1]));

test('كل عنصر بيتربط عليه مستمع موجود فعلًا في الصفحة', () => {
  const missing = [...wired].filter((id) => !ids.has(id));
  assert.deepEqual(missing, [], 'عناصر مربوطة ومش موجودة: ' + missing.join(', '));
});

test('مفيش أزرار ديكورية بتعرض «مش متاح» بدل الفعل', () => {
  const dead = [...CONSOLE_HTML.matchAll(/alert\('([^']*مش متاح[^']*)'\)/g)].map((m) => m[1]);
  assert.deepEqual(dead, [], 'أزرار بلا فعل: ' + dead.join(' | '));
  assert.equal(CONSOLE_HTML.includes('id="fp"'), false, 'زر البصمة اتشال');
  assert.equal(CONSOLE_HTML.includes('id="msg"'), false, 'زر الرسائل اتشال');
});

test('عناصر التحكم الحقيقية موجودة ومربوطة', () => {
  for (const id of ['mnav', 'set', 'bell', 'dm', 'sf', 'sq']) assert.ok(ids.has(id), 'ناقص: ' + id);
  for (const id of ['mnav', 'set', 'bell', 'dm', 'sf']) assert.ok(wired.has(id), 'غير مربوط: ' + id);
});

test('روابط «قريبًا» معلّمة صراحةً ومش بتتنكر كصفحة شغالة', () => {
  assert.ok(CONSOLE_HTML.includes('data-soon="1"'), 'الوسم موجود');
  assert.ok(CONSOLE_HTML.includes("alert('الوحدة دي لسه مش موجودة"), 'بتقول إنها مش موجودة');
});
