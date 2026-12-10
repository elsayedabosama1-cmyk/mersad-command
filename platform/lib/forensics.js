// تحقيق الوسائط: تجزئة، بيانات وصفية، بصمة بصرية، وأطر الفيديو.
// الملف الأصلي يُقرأ فقط. كل نتيجة تحمل حدودها، ولا نقول «مفبرك» ولا «أصلي» بثقة.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const LIMITS = {
  hash: 'hash proves the bytes are identical, not that the content is true',
  exif: 'missing metadata is not evidence of manipulation; platforms strip it routinely',
  ahash: 'perceptual hash measures visual similarity only, and is not proof of editing',
  frames: 'extracted frames are samples, not the whole video',
};

export function fileHash(filePath) {
  const buf = fs.readFileSync(filePath);
  return { sha256: createHash('sha256').update(buf).digest('hex'), byteSize: buf.length };
}

export function kindOf(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.heic'].includes(ext)) return 'image';
  if (['.mp4', '.mov', '.mkv', '.avi', '.webm', '.m4v'].includes(ext)) return 'video';
  return 'other';
}

export function metadata(filePath) {
  try {
    const out = execFileSync('exiftool', ['-json', '-n', filePath], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    const [row] = JSON.parse(out);
    const keep = ['Make', 'Model', 'Software', 'DateTimeOriginal', 'CreateDate', 'ModifyDate', 'GPSLatitude', 'GPSLongitude', 'Orientation', 'ImageWidth', 'ImageHeight', 'Duration'];
    const picked = {};
    for (const k of keep) if (row && row[k] !== undefined) picked[k] = row[k];
    return { available: true, fields: picked, fieldCount: Object.keys(picked).length };
  } catch (err) {
    return { available: false, fields: {}, error: String(err.message || err) };
  }
}

// بصمة بصرية 8×8 على التدرج الرمادي: 64 بت، تُقارن بمسافة هامنغ.
export function aHash(filePath) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', filePath, '-vf', 'scale=8:8,format=gray', '-f', 'rawvideo', '-'], {
    maxBuffer: 4 * 1024 * 1024,
  });
  if (raw.length < 64) throw new Error('could not decode image for perceptual hash');
  const px = [...raw.subarray(0, 64)];
  const avg = px.reduce((a, b) => a + b, 0) / 64;
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    let nibble = 0;
    for (let j = 0; j < 4; j += 1) nibble = (nibble << 1) | (px[i + j] > avg ? 1 : 0);
    hex += nibble.toString(16);
  }
  return hex;
}

export function hamming(a, b) {
  if (!a || !b || a.length !== b.length) throw new Error('hashes must be the same length');
  let d = 0;
  for (let i = 0; i < a.length; i += 1) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

export function frames(filePath, outDir, count = 4) {
  fs.mkdirSync(outDir, { recursive: true });
  const info = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', filePath], { encoding: 'utf8' });
  const duration = Number(JSON.parse(info).format?.duration || 0);
  if (!duration) throw new Error('could not read video duration');
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const at = Math.max(0, Math.min(duration - 0.1, (duration / (count + 1)) * (i + 1)));
    const target = path.join(outDir, `frame-${i + 1}.jpg`);
    execFileSync('ffmpeg', ['-v', 'error', '-ss', at.toFixed(2), '-i', filePath, '-frames:v', '1', '-y', target]);
    out.push({ atSeconds: Math.round(at * 100) / 100, path: target });
  }
  return { duration, frames: out };
}

export function analyze(db, actor, { itemId = null, filePath, frameDir = null } = {}) {
  if (!filePath || !fs.existsSync(filePath)) throw new Error('file not found');
  const kind = kindOf(filePath);
  const { sha256, byteSize } = fileHash(filePath);
  const jobInfo = db
    .prepare('INSERT INTO media_forensic_jobs (item_id, source_path, kind, sha256, byte_size, created_by) VALUES (?,?,?,?,?,?)')
    .run(itemId, filePath, kind, sha256, byteSize, actor);
  const jobId = Number(jobInfo.lastInsertRowid);
  const save = db.prepare('INSERT INTO media_analysis_results (job_id, method, result, confidence, limitations) VALUES (?,?,?,?,?)');
  const findings = [];
  try {
    save.run(jobId, 'sha256', JSON.stringify({ sha256, byteSize }), null, LIMITS.hash);
    const duplicates = db
      .prepare('SELECT id, source_path FROM media_forensic_jobs WHERE sha256 = ? AND id <> ?')
      .all(sha256, jobId);
    if (duplicates.length) findings.push({ kind: 'duplicate', detail: `${duplicates.length} ملف سابق بنفس البصمة`, refs: duplicates.map((d) => d.id) });
    save.run(jobId, 'duplicate_check', JSON.stringify({ duplicates: duplicates.length }), null, LIMITS.hash);

    if (kind === 'image' || kind === 'video') {
      const meta = metadata(filePath);
      save.run(jobId, 'exif', JSON.stringify(meta), null, LIMITS.exif);
      if (!meta.available || meta.fieldCount === 0) findings.push({ kind: 'metadata_missing', detail: 'لا توجد بيانات وصفية قابلة للقراءة؛ هذا لا يعني تعديلاً' });
      try {
        const ah = aHash(filePath);
        save.run(jobId, 'ahash', JSON.stringify({ ahash: ah }), null, LIMITS.ahash);
        const prior = db
          .prepare("SELECT r.job_id, r.result FROM media_analysis_results r JOIN media_forensic_jobs j ON j.id = r.job_id WHERE r.method = 'ahash' AND j.id <> ? ORDER BY r.id DESC LIMIT 200")
          .all(jobId);
        const near = [];
        for (const p of prior) {
          const other = JSON.parse(p.result).ahash;
          if (!other || other.length !== ah.length) continue;
          const d = hamming(ah, other);
          if (d <= 6) near.push({ jobId: p.job_id, distance: d });
        }
        if (near.length) findings.push({ kind: 'visually_similar', detail: `${near.length} ملف قريب بصرياً`, refs: near });
      } catch (e) {
        save.run(jobId, 'ahash', JSON.stringify({ error: String(e.message || e) }), null, LIMITS.ahash);
      }
    }
    if (kind === 'video') {
      try {
        const dir = frameDir || path.join('/tmp', `forensic-${jobId}`);
        const fr = frames(filePath, dir);
        save.run(jobId, 'frames', JSON.stringify(fr), null, LIMITS.frames);
      } catch (e) {
        save.run(jobId, 'frames', JSON.stringify({ error: String(e.message || e) }), null, LIMITS.frames);
      }
    }
    db.prepare("UPDATE media_forensic_jobs SET status = 'done', completed_at = datetime('now') WHERE id = ?").run(jobId);
    return report(db, jobId);
  } catch (err) {
    db.prepare("UPDATE media_forensic_jobs SET status = 'failed', failure = ?, completed_at = datetime('now') WHERE id = ?").run(String(err.message || err).slice(0, 500), jobId);
    throw err;
  }
}

// التحقق من السلامة: هل الملف على القرص ما زال بنفس البصمة المسجّلة؟
export function integrity(db, jobId) {
  const job = db.prepare('SELECT * FROM media_forensic_jobs WHERE id = ?').get(jobId);
  if (!job) throw new Error('job not found');
  if (!fs.existsSync(job.source_path)) return { jobId, intact: false, reason: 'file_missing' };
  const { sha256 } = fileHash(job.source_path);
  return { jobId, intact: sha256 === job.sha256, recorded: job.sha256, current: sha256 };
}

export function report(db, jobId) {
  const job = db.prepare('SELECT * FROM media_forensic_jobs WHERE id = ?').get(jobId);
  if (!job) throw new Error('job not found');
  const results = db.prepare('SELECT method, result, confidence, limitations FROM media_analysis_results WHERE job_id = ? ORDER BY id').all(jobId);
  const findings = [];
  for (const r of results) {
    if (r.method === 'duplicate_check') {
      const n = JSON.parse(r.result).duplicates;
      if (n) findings.push({ kind: 'duplicate', detail: `${n} ملف سابق بنفس البصمة` });
    }
    if (r.method === 'exif') {
      const v = JSON.parse(r.result);
      if (!v.available || v.fieldCount === 0) findings.push({ kind: 'metadata_missing', detail: 'لا بيانات وصفية؛ ليست دليلاً على تعديل' });
    }
    if (r.method === 'ahash' && JSON.parse(r.result).ahash) findings.push({ kind: 'perceptual_hash', detail: JSON.parse(r.result).ahash });
  }
  return {
    jobId,
    itemId: job.item_id,
    kind: job.kind,
    sha256: job.sha256,
    byteSize: job.byte_size,
    status: job.status,
    methods: results.map((r) => ({ method: r.method, limitations: r.limitations, result: JSON.parse(r.result) })),
    findings,
    conclusion: 'descriptive_only',
    note: 'هذا تقرير وصفي: لا يصنّف المحتوى مفبركاً ولا أصلياً، والقرار للمراجع البشري.',
  };
}
