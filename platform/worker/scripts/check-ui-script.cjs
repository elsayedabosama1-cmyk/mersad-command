// فحص إلزامي قبل النشر: السكربت اللي جوه صفحة المنصة لازم يكون صالح.
// غلطة صياغة واحدة جوه السكربت بتوقف المنصة كلها، والـ API بيفضل شغال فمابتنكشفش بالفحص العادي.
const fs = require('fs');
const path = require('path');

const file = process.argv[2] || path.join(__dirname, '..', 'src', 'ui.js');
const src = fs.readFileSync(file, 'utf8');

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
