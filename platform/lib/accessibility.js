// إتاحة المحتوى: نقيس ما يمكن قياسه فعلاً، ونقول صراحةً ما لا يمكن قياسه بلا متصفح.
// الترجمات والأوصاف المولّدة تبقى مسودات حتى يراجعها إنسان.
import { audit } from './service.js';

const TEXT_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

export function contrastRatio(hexA, hexB) {
  const lum = (hex) => {
    const h = String(hex).replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`invalid colour ${hex}`);
    const [r, g, b] = [0, 2, 4].map((i) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [lum(hexA), lum(hexB)].sort((x, y) => y - x);
  return Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100;
}

export function checkContrast(pairs = []) {
  return pairs.map(({ fg, bg, large = false }) => {
    const ratio = contrastRatio(fg, bg);
    const min = large ? 3 : 4.5;
    return { fg, bg, ratio, min, passes: ratio >= min };
  });
}

// ترتيب العناوين: عنوان أول واحد، ولا مستوى يُقفز فوق سابقه.
export function headingCheck(html = '') {
  const issues = [];
  const found = [];
  const re = /<\s*(h[1-6])\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi;
  let m;
  while ((m = re.exec(String(html)))) found.push({ level: Number(m[1][1]), text: m[2].replace(/<[^>]+>/g, '').trim() });
  const h1 = found.filter((f) => f.level === 1);
  if (!found.length) issues.push('no headings at all');
  else if (!h1.length) issues.push('no h1');
  else if (h1.length > 1) issues.push(`${h1.length} h1 headings`);
  for (let i = 1; i < found.length; i += 1) {
    if (found[i].level - found[i - 1].level > 1) {
      issues.push(`heading jumps from h${found[i - 1].level} to h${found[i].level}`);
    }
  }
  return { headings: found, issues };
}

// قراءة عربية: نقيس طول الجملة، وهو أول ما يتعب القارئ على الهاتف.
export function readability(text = '') {
  const clean = String(text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return { words: 0, sentences: 0, avgWordsPerSentence: null, longSentences: 0, score: null };
  const sentences = clean.split(/[.!?؟।]+/).map((s) => s.trim()).filter(Boolean);
  const words = clean.split(/\s+/).filter(Boolean).length;
  const avg = sentences.length ? Math.round((words / sentences.length) * 10) / 10 : null;
  const long = sentences.filter((s) => s.split(/\s+/).filter(Boolean).length > 25).length;
  // درجة من 100: تُخصم عن كل جملة طويلة، وعن متوسط يتجاوز 20 كلمة.
  const score = Math.max(0, Math.min(100, Math.round(100 - long * 8 - Math.max(0, (avg || 0) - 20) * 4)));
  return { words, sentences: sentences.length, avgWordsPerSentence: avg, longSentences: long, score };
}

export function srtFromCues(cues = []) {
  const ts = (sec) => {
    const s = Math.max(0, Number(sec) || 0);
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(Math.floor(s % 60)).padStart(2, '0');
    const ms = String(Math.round((s % 1) * 1000)).padStart(3, '0');
    return `${hh}:${mm}:${ss},${ms}`;
  };
  return cues
    .map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${String(c.text || '').trim()}\n`)
    .join('\n');
}

export function vttFromCues(cues = []) {
  const ts = (sec) => {
    const s = Math.max(0, Number(sec) || 0);
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(Math.floor(s % 60)).padStart(2, '0');
    const ms = String(Math.round((s % 1) * 1000)).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  };
  return `WEBVTT\n\n${cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${String(c.text || '').trim()}\n`).join('\n')}`;
}

function approvedAsset(db, itemId, kind, mediaId = null) {
  const q = mediaId
    ? "SELECT * FROM accessibility_assets WHERE item_id = ? AND kind = ? AND media_id = ? AND state = 'approved' LIMIT 1"
    : "SELECT * FROM accessibility_assets WHERE item_id = ? AND kind = ? AND state = 'approved' LIMIT 1";
  return db.prepare(q).get(...(mediaId ? [itemId, kind, mediaId] : [itemId, kind]));
}

export function analyzeItem(db, actor, itemId, { colours = [] } = {}) {
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  const headings = headingCheck(item.body || '');
  const read = readability(item.body || '');
  const contrast = checkContrast(colours);
  const mediaRows = db.prepare('SELECT * FROM media WHERE id IN (SELECT id FROM media)').all();
  const videos = mediaRows.filter((m) => m.kind === 'video');
  const missingCaptions = videos.filter((v) => !approvedAsset(db, itemId, 'subtitle', v.id)).length;
  const missingDescriptions = mediaRows.filter((m) => !approvedAsset(db, itemId, 'alt_text', m.id)).length;
  const contrastIssues = contrast.filter((c) => !c.passes).length;
  // ما لا يمكن قياسه بلا متصفح يُعلن، ولا يُخترع له رقم.
  const keyboard = { status: 'no_source', reason: 'keyboard navigation needs a browser run' };
  const deductions = headings.issues.length * 10 + contrastIssues * 10 + read.longSentences * 5 + missingCaptions * 15 + missingDescriptions * 5;
  const score = Math.max(0, 100 - deductions);
  const info = db
    .prepare(
      `INSERT INTO accessibility_reports
        (item_id, version, heading_issues, contrast_issues, long_sentences, avg_words_per_sentence,
         missing_captions, missing_descriptions, keyboard_status, score, detail, generated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      itemId,
      item.current_version,
      headings.issues.length,
      contrastIssues,
      read.longSentences,
      read.avgWordsPerSentence,
      missingCaptions,
      missingDescriptions,
      keyboard.status,
      score,
      JSON.stringify({ headingIssues: headings.issues, contrast, readability: read, keyboard }),
      String(actor)
    );
  audit(db, actor, 'accessibility.analyze', 'content_items', itemId, `score ${score}`);
  return db.prepare('SELECT * FROM accessibility_reports WHERE id = ?').get(Number(info.lastInsertRowid));
}

export function draftSubtitle(db, actor, itemId, { cues, lang = 'ar', mediaId = null } = {}) {
  if (!Array.isArray(cues) || !cues.length) throw new Error('cues are required');
  const srt = srtFromCues(cues);
  const vtt = vttFromCues(cues);
  const rows = [
    ['srt', srt],
    ['vtt', vtt],
  ].map(([format, content]) => {
    const r = db
      .prepare(
        `INSERT INTO accessibility_assets (item_id, media_id, kind, lang, format, content, created_by)
         VALUES (?, ?, 'subtitle', ?, ?, ?, ?)`
      )
      .run(itemId, mediaId, lang, format, content, String(actor));
    return Number(r.lastInsertRowid);
  });
  audit(db, actor, 'accessibility.subtitle.draft', 'content_items', itemId, `${lang} ${cues.length} cues`);
  return rows.map((id) => db.prepare('SELECT * FROM accessibility_assets WHERE id = ?').get(id));
}

export function draftAltText(db, actor, itemId, { text, mediaId = null, lang = 'ar' } = {}) {
  if (!String(text || '').trim()) throw new Error('alt text is required');
  const r = db
    .prepare(
      `INSERT INTO accessibility_assets (item_id, media_id, kind, lang, content, created_by)
       VALUES (?, ?, 'alt_text', ?, ?, ?)`
    )
    .run(itemId, mediaId, lang, String(text).trim(), String(actor));
  audit(db, actor, 'accessibility.alt.draft', 'content_items', itemId, String(mediaId || '-'));
  return db.prepare('SELECT * FROM accessibility_assets WHERE id = ?').get(Number(r.lastInsertRowid));
}

// التعديل متاح دائماً، لكن تعديل المعتمَد يعيده إلى المسودة: لا تغيير منشور بلا مراجعة.
export function editAsset(db, actor, assetId, { content } = {}) {
  const asset = db.prepare('SELECT * FROM accessibility_assets WHERE id = ?').get(assetId);
  if (!asset) throw new Error('asset not found');
  if (!String(content || '').trim()) throw new Error('content is required');
  const nextState = asset.state === 'approved' ? 'draft' : asset.state;
  db.prepare("UPDATE accessibility_assets SET content = ?, state = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
    String(content),
    nextState,
    String(actor),
    assetId
  );
  audit(db, actor, 'accessibility.edit', 'accessibility_assets', assetId, `${asset.state}->${nextState}`);
  return db.prepare('SELECT * FROM accessibility_assets WHERE id = ?').get(assetId);
}

export function review(db, actor, assetId, { approve = false } = {}) {
  const asset = db.prepare('SELECT * FROM accessibility_assets WHERE id = ?').get(assetId);
  if (!asset) throw new Error('asset not found');
  if (approve && asset.state === 'draft') throw new Error('review it before approving');
  const state = approve ? 'approved' : 'reviewed';
  db.prepare("UPDATE accessibility_assets SET state = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(state, String(actor), assetId);
  audit(db, actor, `accessibility.${state}`, 'accessibility_assets', assetId, null);
  return db.prepare('SELECT * FROM accessibility_assets WHERE id = ?').get(assetId);
}

export function itemReport(db, itemId) {
  const latest = db
    .prepare('SELECT * FROM accessibility_reports WHERE item_id = ? ORDER BY id DESC LIMIT 1')
    .get(itemId);
  const assets = db.prepare('SELECT * FROM accessibility_assets WHERE item_id = ? ORDER BY id').all(itemId);
  return {
    latest: latest || null,
    assets,
    note: latest ? null : 'no_report_generated',
    keyboard: latest ? JSON.parse(latest.detail).keyboard : { status: 'no_source' },
  };
}

export function summary(db) {
  const items = db.prepare('SELECT COUNT(*) AS n FROM content_items').get().n;
  const reports = db.prepare('SELECT COUNT(*) AS n FROM accessibility_reports').get().n;
  const assets = db.prepare('SELECT state, COUNT(*) AS n FROM accessibility_assets GROUP BY state').all();
  const avg = db.prepare('SELECT AVG(score) AS s FROM accessibility_reports').get().s;
  return {
    items,
    reports,
    avgScore: avg == null ? null : Math.round(avg),
    assets,
    no_source: reports ? null : 'no_accessibility_reports_yet',
  };
}
