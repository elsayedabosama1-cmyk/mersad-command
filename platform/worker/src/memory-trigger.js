// بيشغّل تحديث ذاكرة الأخبار (Mersad-new-memory) من كرون العامل، لأن جدولة GitHub بتتأخر وبتسقّط تشغيلات.
// محتاج سر MEMORY_DISPATCH_TOKEN: توكن fine-grained على المستودع ده بس، بصلاحية Actions: Read and write.
const DISPATCH_URL =
  'https://api.github.com/repos/elsayedabosama1-cmyk/Mersad-new-memory/actions/workflows/ingest.yml/dispatches';

export async function triggerMemoryIngest(env, fetcher = fetch) {
  if (!env.MEMORY_DISPATCH_TOKEN) return { skipped: true };
  const res = await fetcher(DISPATCH_URL, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.MEMORY_DISPATCH_TOKEN}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'media-command-center',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (!res.ok) console.error(`memory ingest dispatch failed: HTTP ${res.status}`);
  return { ok: res.ok, status: res.status };
}
