// إدخال فيديو تيك توك في وحدة الرصد: سجل الإدخال، والمحتوى، والادعاءات وأدلتها.
// التشغيل: node platform/scripts/intake-tiktok.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { recordIntake } from '../lib/intake.js';
import { addClaim, addEvidence, reviewClaim } from '../lib/editorial.js';
import { exportPlatform } from '../db/export.js';

const DIR = '/downloads/tiktok';
const meta = JSON.parse(fs.readFileSync(path.join(DIR, 'tikwm.json'), 'utf8')).data;
const video = path.join(DIR, 'video.mp4');
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(video)).digest('hex');
const transcript = ['t1', 't2', 't3', 't4']
  .map((f) => fs.readFileSync(path.join(DIR, `${f}.txt`), 'utf8').trim())
  .join('\n\n');
const bytes = fs.statSync(video).size;

const db = openDb(process.env.MIRSAD_DB || path.join(import.meta.dirname, '..', 'data', 'mersad.db'));
const ACTOR = 'agent:monitoring';
// claims.reviewed_by و claim_evidence.added_by مفتاحان خارجيان على users، فالسجل البشري المالك.
const USER_ID = 1;

const intake = recordIntake(db, ACTOR, {
  url: `https://www.tiktok.com/@${meta.author.unique_id}/video/${meta.id}`,
  platform: 'tiktok',
  caption: meta.title,
  publisher: meta.author.nickname,
  publishedAt: new Date(meta.create_time * 1000).toISOString(),
  thumbnailUrl: meta.origin_cover || meta.cover,
  mediaPath: video,
  mediaBytes: bytes,
  sha256,
  durationSeconds: meta.duration,
  width: 360,
  height: 640,
  codec: 'h264/aac',
  detail: {
    transcript_ar: transcript,
    transcript_method: 'تفريغ صوتي آلي (Gemini) على أربع مقاطع متتابعة، مراجعة يدوية للنص',
    transcript_note: 'المقطع تعليق صوتي على مشهد ثابت تقريباً (نافذة داخل العقار) ولا تظهر فيه أوراق أو مستندات، فكل ما قيل عن قرار التمكين والترخيص والتحريات مروي بالصوت فقط.',
    stats: {
      plays: meta.play_count, likes: meta.digg_count, comments: meta.comment_count,
      shares: meta.share_count, downloads: meta.download_count,
    },
    account: { handle: meta.author.unique_id, name: meta.author.nickname, region: meta.region },
    findings_ar: [
      'الراوي يتحدث بصيغة المالك ويقول إنه بنى العقار وإن طرفاً آخر يقيم فيه بموجب قرار تمكين ومستندات.',
      'يستشهد بما قرأه من قرار التمكين: ترخيص بناء رقم 12 لسنة 2013 من حي غرب المنصورة، وتحريات مباحث سنة 2016 بمعرفة الرائد شريف أبو النجا تفيد بأن الشاكية خيرات سيد أحمد هي واضعة اليد والحائزة.',
      'لا يعرض الفيديو أي مستند، ولا يذكر رقم القرار ولا جهة إصداره ولا تاريخه، ولا اسم المالك المسجل.',
      'لا يوجد بيان رسمي منشور عن هذه الواقعة بعينها حتى وقت الإدخال؛ التغطية الصحفية الوحيدة المتاحة تعيد سرد الفيديو نفسه.',
      'حالة مماثلة في الدقهلية (مركز المنزلة) في يوليو 2026 نفى فيها بيان لوزارة الداخلية صدور حكم تمكين، وهي واقعة مختلفة ويجب عدم الخلط بينهما.',
    ],
  },
});

console.log(JSON.stringify({ intake: intake.intake.id, itemId: intake.itemId, mediaId: intake.mediaId, duplicate: intake.duplicate, sha256, bytes, duration: meta.duration }, null, 1));

const itemId = intake.itemId || intake.intake.item_id;
const BESRAHA = 'https://besraha.com/290238';
const LAW = 'https://essammagdylawfirm.com/%d9%82%d8%b1%d8%a7%d8%b1-%d8%a7%d9%84%d8%aa%d9%85%d9%83%d9%8a%d9%86-%d9%81%d9%8a-%d8%a7%d9%84%d9%82%d8%a7%d9%86%d9%88%d9%86-%d8%a7%d9%84%d9%85%d8%b5%d8%b1%d9%8a/';

const claims = [
  {
    text: 'المتحدث هو مالك العقار الذي بناه، وأنشأ بوابته وجراجاته وتحمّل تكاليفه.',
    evidence: [{ url: BESRAHA, stance: 'neutral', excerpt: 'إعادة سرد الفيديو نفسه دون أي مستند ملكية أو تحقق مستقل.' }],
  },
  {
    text: 'صدر قرار تمكين لطرف آخر على العقار، وبموجبه يقيم أشخاص داخل المنزل.',
    evidence: [{ url: BESRAHA, stance: 'neutral', excerpt: 'الموقع ينقل الرواية نفسها ولا ينشر القرار ولا رقمه ولا جهة إصداره.' }],
  },
  {
    text: 'قرار التمكين نفسه يذكر صدور ترخيص بناء رقم 12 لسنة 2013 من حي غرب المنصورة للعين.',
    evidence: [{ url: BESRAHA, stance: 'neutral', excerpt: 'الموقع يكرر الإشارة إلى ترخيص رقم 12 لسنة 2013 دون نشر صورة الترخيص أو القرار.' }],
  },
  {
    text: 'تحريات المباحث المحررة سنة 2016 بمعرفة الرائد شريف أبو النجا أثبتت أن الشاكية خيرات سيد أحمد هي واضعة اليد والحائزة قبل النزاع.',
    evidence: [{ url: BESRAHA, stance: 'neutral', excerpt: 'لا يتضمن المقال أسماء الضباط ولا أرقام المحاضر ولا صورة التحريات.' }],
  },
  {
    text: 'من يقيم في العقار "حرامي" استولى على البيت، والتحريات وشهود الإثبات زور ومليئة بالفساد.',
    evidence: [{ url: BESRAHA, stance: 'neutral', excerpt: 'المقال ينقل الاتهام دون أي دليل، والمتحدث نفسه يقول إنه لا يعرف من يقيم في العقار ولا يخاصمه شخصياً.' }],
  },
  {
    text: 'العقار المجاور مملوك للدكتور محمد عبد اللطيف غانم، والقطعتان كانتا أرضاً واحدة قُسمت، واشتُريتا من مالك واحد في تاريخ واحد بأرقام مساحية متكاملة.',
    evidence: [{ url: BESRAHA, stance: 'neutral', excerpt: 'المقال يذكر وجود عقار مجاور وعقود متشابهة دون أسماء أو أرقام أو صور عقود.' }],
  },
  {
    text: 'في القانون المصري الحيازة محمية ولو لم يكن الحائز مالكاً، والتمكين أداة قضائية لا قرار إداري من الحي.',
    evidence: [{ url: LAW, stance: 'supports', excerpt: 'قرار التمكين قرار قضائي يُخوّل صاحبه الحيازة الفعلية للعين، ويستند إلى قانون المرافعات 13 لسنة 1968 وقانون الأحوال الشخصية 1 لسنة 2000.' }],
  },
];

const out = [];
const existing = new Map(db.prepare('SELECT id, text FROM claims WHERE item_id = ?').all(itemId).map((r) => [r.text, r.id]));
for (const c of claims) {
  const id = existing.get(c.text) || addClaim(db, USER_ID, { itemId, text: c.text, origin: 'manual' });
  const haveEv = new Set(db.prepare('SELECT source_url FROM claim_evidence WHERE claim_id = ?').all(id).map((r) => r.source_url));
  const evIds = c.evidence.filter((e) => !haveEv.has(e.url)).map((e) => addEvidence(db, USER_ID, id, { sourceUrl: e.url, excerpt: e.excerpt, stance: e.stance, origin: 'manual' }));
  let review = null;
  const supports = c.evidence.filter((e) => e.stance === 'supports').length;
  if (supports && db.prepare('SELECT status FROM claims WHERE id = ?').get(id).status === 'unverified') review = reviewClaim(db, USER_ID, id, { decision: 'verify', note: 'مصدر قانوني يشرح الأداة، لا يثبت واقعة بعينها.' });
  out.push({ claimId: id, evidence: evIds, status: review ? review.status : db.prepare('SELECT status FROM claims WHERE id = ?').get(id).status, text: c.text.slice(0, 60) });
}

const exported = exportPlatform(db);
db.close();
console.log(JSON.stringify({ claims: out, export: exported }, null, 1));
