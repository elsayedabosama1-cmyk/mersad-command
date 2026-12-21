// حماية من الخطأ اللي منع تشغيل النسخ الاحتياطي فعلًا: سطر run على سطر واحد فيه ": ".
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { checkWorkflowDir, checkWorkflowText } from '../scripts/check-workflows.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const workflows = join(here, '..', '..', '.github', 'workflows');

test('كل ملفات الـworkflows مفيهاش سطر run واحد فيه ": "', () => {
  const problems = checkWorkflowDir(workflows);
  assert.deepEqual(problems, [], JSON.stringify(problems, null, 2));
});

test('الفحص بيمسك الحالة اللي كسرت الملف قبل كده', () => {
  const bad = [
    'jobs:',
    '  a:',
    '    steps:',
    '      - name: x',
    '        run: node -e "console.log(\'  \'+k+\': \'+v)"',
  ].join('\n');
  const problems = checkWorkflowText(bad, 'bad.yml');
  assert.equal(problems.length, 1);
  assert.match(problems[0].reason, /block scalar/);
});

test('الفحص بيقبل block scalar والسطور العادية', () => {
  const good = [
    'jobs:',
    '  a:',
    '    steps:',
    '      - name: x',
    '        run: |',
    '          node -e "console.log(\'جداول:\', 1)"',
    '      - name: y',
    '        run: node script.mjs --out backups',
  ].join('\n');
  assert.deepEqual(checkWorkflowText(good, 'good.yml'), []);
});
