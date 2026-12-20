// حارس النقر المزدوج في واجهة الإدارة + منع تخزين ردود /api في الـservice worker.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('ok   ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};
const here = dirname(fileURLToPath(import.meta.url));
const sw = readFileSync(join(here, '..', '..', '..', 'sw.js'), 'utf8');
const ui = readFileSync(join(here, '..', 'src', 'ui.js'), 'utf8');

check('sw.js بيستثني مسارات /api', /u\.pathname\.indexOf\('\/api\/'\) === 0\) return;/.test(sw));
check('sw.js لسه بيستثني غير GET والأصل المختلف', /e\.request\.method !== 'GET' \|\| u\.origin !== location\.origin/.test(sw));
check('حارس النقر المزدوج موجود في ui.js', /data-last/.test(ui));
check('الحارس بيرفض النقرة التانية خلال ٨٠٠ مللي', /_now-_last<800/.test(ui));
check('الحارس بيختم الزر بوقت النقرة', /setAttribute\('data-last',String\(_now\)\)/.test(ui));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
