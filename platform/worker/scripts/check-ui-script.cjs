// فحص إلزامي قبل النشر: السكربت اللي جوه صفحة المنصة لازم يكون صالح.
// غلطة صياغة واحدة جوه السكربت بتوقف المنصة كلها، والـ API بيفضل شغال فمابتنكشفش بالفحص العادي.
const fs = require('fs');
const path = require('path');

const arg = process.argv[2] || '';
const isUrl = /^https?:\/\//i.test(arg);
const file = isUrl ? '' : (arg || path.join(__dirname, '..', 'src', 'ui.js'));

function loadText() {
  if (!isUrl) return fs.readFileSync(file, 'utf8');
  // الفحص على الصفحة المنزّلة نفسها: بنجيب الـ HTML الحقيقي من الموقع
  const { execFileSync } = require('child_process');
  return execFileSync('curl', ['-sS', '-m', '25', arg], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
}

let src = '';
if (isUrl) {
  // الصفحة المنزّلة HTML جاهز، فالسكربت بيتاخد منها مباشرة
  const html = loadText();
  const i = html.indexOf('<script>');
  const j = html.indexOf('</script>', i);
  if (i < 0 || j < 0) { console.error('الصفحة المنزّلة مافيهاش سكربت — غالباً مش راجعة من السيرفر'); process.exit(1); }
  const code = html.slice(i + '<script>'.length, j);
  try { new Function(code); } catch (e) { console.error('سكربت الصفحة المنزّلة فيه خطأ صياغة: ' + e.message); process.exit(1); }
  console.log('سكربت الصفحة المنزّلة سليم (' + code.length + ' حرف) من ' + arg);
  process.exit(0);
}
src = loadText();

const marker = 'export const PAGE = String.raw`';
const start = src.indexOf(marker);
if (start < 0) { console.error('مافيش قالب الصفحة (PAGE) في ' + file); process.exit(1); }
const from = start + marker.length;
const end = src.lastIndexOf('`;');
if (end <= from) { console.error('قالب الصفحة مش مقفول صح'); process.exit(1); }
const html = src.slice(from, end);

const i = html.indexOf('<script>');
const j = html.indexOf('</script>', i);
if (i < 0 || j < 0) { console.error('مافيش سكربت جوه الصفحة'); process.exit(1); }
const code = html.slice(i + '<script>'.length, j);

try {
  new Function(code);
} catch (e) {
  console.error('سكربت الصفحة فيه خطأ صياغة: ' + e.message);
  process.exit(1);
}
console.log('سكربت الصفحة سليم (' + code.length + ' حرف)');
