// بصمة الأسلوب: تُحسب من نصوصنا المنشورة فعلاً، لا من قائمة تفضيلات مكتوبة باليد.
// المقياس وصفي: كم كلمة في الجملة، كم سؤال في العناوين، أي مفردات تتكرر عندنا أكثر من غيرنا.

const STOP = new Set(['من','في','على','عن','إلى','الى','أن','ان','إن','مع','هذا','هذه','ذلك','التي','الذي','ما','لا','لم','قد','كان','كانت','هو','هي','كما','بعد','قبل','بين','كل','أو','او','ثم','حتى','و','the','a','an','of','to','in','and','for','on','with','at','by','from','is','are','was','were']);

const words = (t) => String(t || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
const sentences = (t) => String(t || '').split(/[.!؟?\n]+/).map((s) => s.trim()).filter((s) => s.length > 1);
const emojiCount = (t) => (String(t || '').match(/\p{Extended_Pictographic}/gu) || []).length;

function metrics(text) {
  const w = words(text);
  const s = sentences(text);
  return {
    words: w.length,
    sentences: s.length,
    wordsPerSentence: s.length ? Math.round((w.length / s.length) * 10) / 10 : 0,
    emojiPerHundred: w.length ? Math.round((emojiCount(text) / w.length) * 1000) / 10 : 0,
    endsWithQuestion: /[؟?]\s*$/.test(String(text || '').trim()),
  };
}

export function buildDna(db, { minSamples = 5 } = {}) {
  const rows = db
    .prepare("SELECT title, body FROM content_items WHERE status IN ('approved','published') AND length(trim(body)) > 0")
    .all();
  if (rows.length < minSamples) {
    return { sample: rows.length, note: 'not_enough_published_content', minSamples };
  }
  const per = rows.map((r) => metrics(`${r.title}\n${r.body}`));
  const avg = (k) => Math.round((per.reduce((a, m) => a + m[k], 0) / per.length) * 10) / 10;
  const freq = new Map();
  for (const r of rows) for (const w of words(`${r.title} ${r.body}`)) if (w.length > 2 && !STOP.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
  const topTerms = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([term, n]) => ({ term, n }));
  return {
    sample: rows.length,
    wordsPerSentence: avg('wordsPerSentence'),
    wordsPerItem: avg('words'),
    emojiPerHundredWords: avg('emojiPerHundred'),
    questionHeadlineShare: Math.round((per.filter((m) => m.endsWithQuestion).length / per.length) * 100),
    topTerms,
    basis: 'approved_and_published_items',
  };
}

// مقارنة مسودة بالبصمة: نعطي فرقاً واضحاً لكل مقياس بدل رقم غامض واحد.
export function scoreDraft(db, text, { dna = null } = {}) {
  const profile = dna || buildDna(db);
  if (profile.note) return { scored: false, note: profile.note, sample: profile.sample };
  const m = metrics(text);
  const deltas = [];
  const gap = (label, got, want, unit) => {
    const diff = Math.round((got - want) * 10) / 10;
    if (Math.abs(diff) > Math.max(2, want * 0.4)) deltas.push({ label, got, expected: want, unit, direction: diff > 0 ? 'longer' : 'shorter' });
  };
  gap('words_per_sentence', m.wordsPerSentence, profile.wordsPerSentence, 'word');
  gap('emoji_per_hundred_words', m.emojiPerHundred, profile.emojiPerHundredWords, 'emoji');
  const used = new Set(words(text));
  const hits = profile.topTerms.filter((t) => used.has(t.term)).length;
  const share = profile.topTerms.length ? Math.round((hits / profile.topTerms.length) * 100) : 0;
  const penalty = deltas.length * 20 + (share < 10 ? 20 : 0);
  return {
    scored: true,
    score: Math.max(0, 100 - penalty),
    metrics: m,
    deltas,
    signatureTermsFound: share,
    sample: profile.sample,
    note: 'descriptive_fingerprint_of_our_own_published_text',
  };
}
