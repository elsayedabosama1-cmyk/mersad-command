import test from 'node:test';
import assert from 'node:assert/strict';
import { locate, GEO_NAMES } from '../worker/src/geo.js';

const at = (t) => (locate(t) || {}).name || null;

test('geo: المحلة الكبرى بكل أشكال كتابتها في الأخبار المحلية', () => {
  assert.equal(at('حريق في المحلة الكبرى اليوم'), 'المحلة الكبرى');
  assert.equal(at('حريق بالمحلة الكبرى اليوم'), 'المحلة الكبرى');
  assert.equal(at('أهالي المحلة يشتكون من الزحمة'), 'المحلة الكبرى');
  assert.equal(at('#المحلة_الكبرى زحمة'), 'المحلة الكبرى');
});

test('geo: حروف الجر اللاصقة (بـ، وـ، فـ)', () => {
  assert.equal(at('افتتاح مستشفى بطنطا'), 'طنطا');
  assert.equal(at('وفاة شخص في حادث بالغربية'), 'الغربية');
  assert.equal(at('من طنطا وزفتى'), 'طنطا');
  assert.equal(at('تصادم في كفر الزيات'), 'كفر الزيات');
});

test('geo: المحافظة الضعيفة محتاجة إشارة مكان', () => {
  assert.equal(at('محافظ الغربية يتفقد المدارس'), 'الغربية');
  assert.equal(at('الشرقية للدخان تعلن أرباحها'), null);
  assert.equal(at('لاعب الشرقية للدخان'), null);
});

test('geo: مفيش تخمين — اسم شخص أو خبر عام يفضل من غير موقع', () => {
  assert.equal(at('الحكومة تعلن زيادة المعاشات'), null);
  assert.equal(at('مصر تفوز على غانا'), null);
  assert.equal(at('بسيوني يكتب عن الاقتصاد'), null);
  assert.equal(at('الطنطاوي في مؤتمر'), null);
  assert.equal(locate(''), null);
  assert.equal(locate(null), null);
});

test('geo: كل النتائج إحداثيات داخل مصر، ومراكز الغربية موجودة', () => {
  for (const n of ['زفتى', 'السنطة', 'سمنود', 'قطور', 'بسيون', 'كفر الزيات']) assert.ok(GEO_NAMES.includes(n), n);
  for (const t of ['في المحلة الكبرى', 'في أسوان', 'في العريش', 'في مطروح']) {
    const g = locate(t);
    assert.ok(g && g.lat > 22 && g.lat < 32 && g.lon > 24.5 && g.lon < 37, t);
  }
});
