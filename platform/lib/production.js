// قصة واحدة → محتوى متعدد: صياغات أولية من قالب، تُنشأ كمسودات في مسار الاعتماد نفسه.
// لا تُنشر تلقائياً، ولا تُقدَّم كأنها مكتوبة بشر: origin = template ويجب تحريرها واعتمادها.
import { audit, createItem } from './service.js';
import { getBrandStyle, checkTerminology } from './editorial.js';

const log = (db, actor, action, entity, entityId, detail = null) =>
  audit(db, actor, action, entity, entityId, detail == null ? null : JSON.stringify(detail));

const KINDS = [
  { kind: 'post', label: 'منشور صفحة' },
  { kind: 'caption', label: 'نص مصاحب' },
  { kind: 'manchette', label: 'مانشيت' },
  { kind: 'reel', label: 'سكربت ريل' },
  { kind: 'scenario', label: 'سكربت فيديو' },
  { kind: 'infographic', label: 'بيانات إنفوجرافيك' },
];

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length <= n ? t : t.slice(0, n - 1).trimEnd() + '…';
};

function bodyFor(kind, item, brand) {
  const title = clip(item.title, 120);
  const gist = clip(item.body, 220);
  const tail = brand && brand.tone ? `\n\nنبرة ${brand.tone}.` : '';
  switch (kind) {
    case 'post':
      return `${title}\n\n${gist}\n\nالمصدر: ${item.source_url}${tail}`;
    case 'caption':
      return `${title} — ${clip(gist, 90)}${tail}`;
    case 'manchette':
      return clip(title, 70);
    case 'reel':
      return `[مشهد 1] لقطة تعريفية: ${title}\n[مشهد 2] شرح: ${clip(gist, 140)}\n[مشهد 3] خاتمة: ما الذي يترتب على ذلك؟\n(نص تعليق صوتي مبدئي، يحتاج تحريراً)${tail}`;
    case 'scenario':
      return `سكربت فيديو — ${title}\n\nالافتتاحية: ${clip(gist, 160)}\nالتفاصيل: ${clip(item.body, 320)}\nالإغلاق: المصدر ${item.source_url}\n\nملاحظة: مسودة قالب تحتاج مراجعة تحريرية قبل التصوير.${tail}`;
    case 'infographic':
      return `عناصر الإنفوجرافيك المقترحة لـ«${clip(title, 80)}»:\n- العنوان\n- رقم أو مقارنة أساسية من النص\n- المصدر: ${item.source_url}\n(المحتوى البصري يُعد يدوياً)`;
    default:
      return `${title}\n\n${gist}`;
  }
}

export function repurposeItem(db, actor, itemId, { kinds = null, brand = null } = {}) {
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  if (!item.source_url) throw new Error('item has no source url: cannot repurpose an unsourced story');
  if (!['approved', 'published'].includes(item.status)) {
    throw new Error('only an approved or published story can be repurposed');
  }
  const style = brand ? getBrandStyle(db, brand) : null;
  const wanted = kinds ? KINDS.filter((k) => kinds.includes(k.kind)) : KINDS;
  if (!wanted.length) throw new Error('no valid kinds requested');

  const created = [];
  for (const k of wanted) {
    const body = bodyFor(k.kind, item, style);
    const check = brand ? checkTerminology(db, brand, body) : null;
    if (check && check.ok === false) {
      throw new Error(`banned terminology for ${brand}: ${check.banned.join(', ')}`);
    }
    const id = createItem(db, actor, {
      storyId: item.story_id || null,
      destinationId: item.destination_id || null,
      kind: k.kind,
      title: `${k.label}: ${clip(item.title, 90)}`,
      body,
    });
    created.push({ id, kind: k.kind, label: k.label });
  }
  log(db, actor, 'content.repurpose', 'content_items', itemId, { kinds: created.map((c) => c.kind) });
  return { sourceItemId: itemId, created, note: 'drafts_only_require_edit_and_approval' };
}

// ما تم إنتاجه من قصة معيّنة، حتى لا يعيد المحرر نفس العمل مرتين.
export function packageFor(db, itemId) {
  const item = db.prepare('SELECT id, story_id, title FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  const variants = item.story_id
    ? db.prepare('SELECT id, kind, title, status FROM content_items WHERE story_id = ? AND id <> ? ORDER BY id').all(item.story_id, itemId)
    : [];
  return { item, variants, note: variants.length ? null : 'no_variants_yet' };
}
