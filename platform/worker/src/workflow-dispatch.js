// بيشغّل وركفلوهات مستودع mirsad من كرون العامل بدل جدولة GitHub.
// السبب: جدولة GitHub في المستودع ده بتتأخر وبتسقّط تشغيلات — fb-pages بكرون كل
// ساعة اتشغّل ٨ مرات في يومين، وimport-news بكرون كل نص ساعة اتشغّل كام مرة بس.
// المشغّل واحد للاتنين، وبيتأكد الأول إن مفيش تشغيل حصل في نفس النافذة قبل ما يبعت،
// عشان مايبقاش فيه تشغيلين متزامنين لنفس الوركفلو.
//
// محتاج سر MIRSAD_DISPATCH_TOKEN: توكن fine-grained على مستودع mirsad بصلاحية
// Actions: Read and write. من غير السر بيتخطى بهدوء ويسجّل مرة واحدة.

const REPO = 'elsayedabosama1-cmyk/mirsad';
const API = 'https://api.github.com/repos/' + REPO + '/actions/workflows/';

// كل وركفلو: الملف، ونافذة الساعات بتوقيت UTC اللي بيتشغّل فيها (زي الكرون بتاعه).
export const WORKFLOWS = [
  { file: 'import-news.yml', fromHour: 0, toHour: 23 },
  { file: 'gold.yml', fromHour: 7, toHour: 19 },
];

// النافذة اللي بنعتبرها «تشغيل حالًا»: لو فيه تشغيل اتعمل في آخر ٢٥ دقيقة بنتخطاه.
export const DEDUPE_MINUTES = 25;

export function dueSlot(now) {
  const m = now.getUTCMinutes();
  if (m >= 30) return 30;
  if (m < 5) return 0;
  return null;
}

export function inWindow(wf, now) {
  const h = now.getUTCHours();
  return h >= wf.fromHour && h <= wf.toHour;
}

async function latestRun(file, token, fetcher) {
  const res = await fetcher(API + file + '/runs?per_page=1', {
    headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', 'user-agent': 'media-command-center' },
  });
  if (!res.ok) return { unknown: true, status: res.status };
  const body = await res.json().catch(() => null);
  const run = body && Array.isArray(body.workflow_runs) ? body.workflow_runs[0] : null;
  return { run };
}

export async function dispatchScheduledWorkflows(env, now = new Date(), fetcher = fetch) {
  const slot = dueSlot(now);
  if (slot === null) return { skipped: true, reason: 'not_a_slot' };
  if (!env.MIRSAD_DISPATCH_TOKEN) return { skipped: true, reason: 'no_token' };

  const out = [];
  for (const wf of WORKFLOWS) {
    if (!inWindow(wf, now)) { out.push({ file: wf.file, skipped: 'outside_window' }); continue; }
    // لو عرفنا إن فيه تشغيل قريب، مانبعتش تاني — كده لو فيه مشغّل تاني شغال
    // على نفس الوركفلو مش بنعمل نسخة زيادة.
    const last = await latestRun(wf.file, env.MIRSAD_DISPATCH_TOKEN, fetcher);
    if (last.run && last.run.created_at) {
      const ageMin = (now.getTime() - Date.parse(last.run.created_at)) / 60000;
      if (Number.isFinite(ageMin) && ageMin >= 0 && ageMin < DEDUPE_MINUTES) {
        out.push({ file: wf.file, skipped: 'recent_run', run_id: last.run.id, age_min: Math.round(ageMin) });
        continue;
      }
    }
    const res = await fetcher(API + wf.file + '/dispatches', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + env.MIRSAD_DISPATCH_TOKEN,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'user-agent': 'media-command-center',
      },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (!res.ok) console.error('workflow dispatch failed: ' + wf.file + ' HTTP ' + res.status);
    out.push({ file: wf.file, ok: res.ok, status: res.status });
  }
  return { slot, results: out };
}
