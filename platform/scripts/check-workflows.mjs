// فحص وقائي لملفات GitHub Actions: بيمنع الخطأ اللي وقعنا فيه فعلًا.
//
// الخطأ: سطر `run: node -e "... : ..."` مكتوب على سطر واحد. النقطتين اللي جوه النص
// بتخلي الـYAML يقرا الجزء اللي بعدها كخريطة، فالملف كله يبقى غير صالح وGitHub يرفضه
// («Invalid workflow file») من غير ما يقول السبب بوضوح. الحل دايمًا: block scalar (|).
//
// الفحص ده مش بديل عن parser كامل، لكنه بيمسك الحالة اللي بتكسر التشغيل بصمت.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function checkWorkflowText(text, name = 'workflow') {
  const problems = [];
  const lines = String(text || '').split(/\r?\n/);
  lines.forEach((line, i) => {
    const m = line.match(/^(\s*)run:\s+(\S.*)$/);
    if (!m) return;
    const value = m[2];
    if (value === '|' || value === '>' || value.startsWith('|') || value.startsWith('>')) return;
    // نقطتين + مسافة جوه قيمة على سطر واحد = YAML بيفسّرها خريطة
    if (/:\s/.test(value)) {
      problems.push({ file: name, line: i + 1, reason: 'سطر run على سطر واحد فيه ": " — لازم block scalar (|)' });
    }
    // تعليق في نص سطر واحد بيقصّ باقي السطر
    if (/\s#/.test(value)) {
      problems.push({ file: name, line: i + 1, reason: 'سطر run على سطر واحد فيه " #" — ممكن يتقص كتعليق' });
    }
  });
  return problems;
}

export function checkWorkflowDir(dir) {
  const out = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.yml') || n.endsWith('.yaml'))) {
    out.push(...checkWorkflowText(readFileSync(join(dir, f), 'utf8'), f));
  }
  return out;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const dir = process.argv[2] || '.github/workflows';
  const problems = checkWorkflowDir(dir);
  if (problems.length) {
    for (const p of problems) console.error('✗ ' + p.file + ':' + p.line + ' — ' + p.reason);
    process.exit(1);
  }
  console.log('✓ كل ملفات الـworkflows سليمة من ناحية سطور run المكتوبة على سطر واحد');
}
