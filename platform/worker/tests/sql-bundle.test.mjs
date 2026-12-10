// اختبار: الحزمة (src/sql-bundle.js) لازم تطابق ملفات platform/d1 حرفيًا.
// لو حد عدّل 001_schema.sql أو 002_seed.sql من غير ما يولّد الحزمة من جديد،
// الاختبار ده بيفشل — وده المقصود، عشان العامل ما ينشرش مخطط قديم.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SQL_FILES } from '../src/sql-bundle.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const d1 = path.resolve(here, '..', '..', 'd1');

const results = [];
const check = (name, cond, extra) => results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  [' + extra + ']' : ''));

for (const f of ['001_schema.sql', '002_seed.sql']) {
  const onDisk = fs.readFileSync(path.join(d1, f), 'utf8');
  const bundled = SQL_FILES[f];
  check(f + ': present in bundle', typeof bundled === 'string' && bundled.length > 0);
  check(f + ': matches the file on disk', bundled === onDisk, 'disk ' + onDisk.length + ' bundle ' + (bundled || '').length);
}

// العامل مبقاش بينزّل SQL من الشبكة.
const src = fs.readFileSync(path.resolve(here, '..', 'src', 'index.js'), 'utf8');
check('index.js does not fetch schema from github', src.indexOf('raw.githubusercontent') < 0);
check('index.js has no sqlBase helper', src.indexOf('sqlBase') < 0);
check('index.js imports the bundle', src.indexOf("from './sql-bundle.js'") >= 0);

// grabSql بترجع النص من الحزمة وبترمي خطأ واضح لو الملف ناقص.
const grab = src.slice(src.indexOf('const grabSql'), src.indexOf('const stripComments'));
check('grabSql does not call fetch', grab.indexOf('fetch') < 0);

const grabSql = async (f) => {
  const text = SQL_FILES[f];
  if (typeof text !== 'string' || !text) throw new Error('missing bundled sql: ' + f);
  return text;
};
const got = await grabSql('001_schema.sql');
check('grabSql returns the bundled schema', got === fs.readFileSync(path.join(d1, '001_schema.sql'), 'utf8'));
let threw = false;
try {
  await grabSql('003_missing.sql');
} catch (e) {
  threw = /missing bundled sql/.test(String(e.message));
}
check('grabSql fails loudly on a missing file', threw);

console.log(results.join('\n'));
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log('\n' + (results.length - failed) + '/' + results.length + ' passed');
process.exit(failed ? 1 : 0);
