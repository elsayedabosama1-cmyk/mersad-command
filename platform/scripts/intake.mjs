#!/usr/bin/env node
// أداة إدخال محلية: تجلب رابطاً (فيسبوك/يوتيوب/تيك توك/إكس) إلى ملف، ثم تسجّله في قاعدة البيانات.
// ليست قدرة داخل العامل على Cloudflare: yt-dlp يعمل هنا فقط. أي رابط يحتاج جلسة يُسجَّل ممنوعاً بسببه.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { recordIntake, recordBlocked, platformOf } from '../lib/intake.js';

const url = process.argv[2];
const actor = process.env.INTAKE_ACTOR || 'intake-cli';
const dbFile = process.env.MIRSAD_DB || new URL('../data/mersad.db', import.meta.url).pathname;
const outDir = process.env.INTAKE_DIR || '/downloads/intake';

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 });
}

function classify(err) {
  const text = String(err.stderr || err.message || err);
  if (/login required|requires authentication|cookies|checkpoint|not available in your country/i.test(text)) return 'needs a session: this link cannot be fetched without a login';
  if (/private video|this video is private|content isn.?t available/i.test(text)) return 'private or removed content';
  if (/unsupported url|no video formats|unable to extract/i.test(text)) return 'no downloadable media on this page';
  return `fetch failed: ${text.split('\n').filter(Boolean).slice(-1)[0] || 'unknown error'}`.slice(0, 300);
}

if (!url) {
  console.error(JSON.stringify({ error: 'usage: node scripts/intake.mjs <url>' }));
  process.exit(2);
}

fs.mkdirSync(outDir, { recursive: true });
const db = openDb(dbFile);
const platform = platformOf(url);

let meta = null;
try {
  meta = JSON.parse(run('yt-dlp', ['--no-warnings', '--dump-json', '--no-playlist', url]));
} catch (err) {
  const blocker = classify(err);
  const row = recordBlocked(db, actor, { url, blocker, detail: { platform } });
  console.log(JSON.stringify({ state: 'blocked', blocker, intake: row.id, platform }, null, 2));
  process.exit(0);
}

const id = meta.id || createHash('sha1').update(url).digest('hex').slice(0, 16);
let mediaPath = null;
let mediaBytes = null;
let probe = {};
try {
  run('yt-dlp', [
    '--no-warnings',
    '-f',
    'bv*+ba/b',
    '--merge-output-format',
    'mp4',
    '-o',
    path.join(outDir, `${id}.%(ext)s`),
    url,
  ]);
  const file = fs.readdirSync(outDir).find((f) => f.startsWith(`${id}.`) && /\.(mp4|mkv|webm)$/.test(f));
  if (file) {
    mediaPath = path.join(outDir, file);
    mediaBytes = fs.statSync(mediaPath).size;
    try {
      const out = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name,width,height', '-of', 'json', mediaPath]);
      const j = JSON.parse(out);
      const v = (j.streams || []).find((s) => s.width) || {};
      probe = { duration: Number(j.format?.duration) || null, width: v.width || null, height: v.height || null, codec: v.codec_name || null };
    } catch {
      probe = {};
    }
  }
} catch {
  mediaPath = null;
}

const sha256 = mediaPath ? createHash('sha256').update(fs.readFileSync(mediaPath)).digest('hex') : null;
const out = recordIntake(db, actor, {
  url,
  platform,
  title: meta.title || null,
  caption: meta.description || meta.title || '',
  publisher: meta.uploader || meta.channel || null,
  publishedAt: meta.timestamp ? new Date(meta.timestamp * 1000).toISOString() : meta.upload_date ? `${meta.upload_date.slice(0, 4)}-${meta.upload_date.slice(4, 6)}-${meta.upload_date.slice(6, 8)}T00:00:00Z` : null,
  thumbnailUrl: meta.thumbnail || null,
  mediaPath,
  mediaBytes,
  sha256,
  durationSeconds: probe.duration ?? meta.duration ?? null,
  width: probe.width ?? meta.width ?? null,
  height: probe.height ?? meta.height ?? null,
  codec: probe.codec || null,
  detail: { extractor: meta.extractor, viewCount: meta.view_count ?? null },
});

console.log(
  JSON.stringify(
    {
      state: out.intake.state,
      duplicate: out.duplicate,
      intake: out.intake.id,
      itemId: out.itemId,
      platform,
      media: mediaPath ? { path: mediaPath, bytes: mediaBytes, ...probe } : null,
      title: out.intake.title,
      publisher: out.intake.publisher,
      publishedAt: out.intake.published_at,
    },
    null,
    2
  )
);
