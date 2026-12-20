// حماية الطلبات الخارجة من العامل:
// ١) منع الوصول لعناوين داخلية أو محجوزة (SSRF)، مع إعادة الفحص عند كل تحويل (redirect).
// ٢) فحص نوع الملف من محتواه (magic bytes) بدل الثقة في content-type اللي بيقوله السيرفر.
// الملف مستقل عشان الاختبارات تقدر تستورده من غير ما تحمّل index.js كله.

const BLOCKED_HOST_SUFFIX = ['.localhost', '.local', '.internal', '.home.arpa'];
const BLOCKED_HOSTS = ['localhost', 'metadata.google.internal', 'metadata', 'instance-data'];

function ipv4Parts(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((n) => n > 255)) return null;
  return p;
}

function isBlockedIPv4(host) {
  const p = ipv4Parts(host);
  if (!p) return null; // مش IPv4
  const [a, b] = p;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // خاص
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local + metadata 169.254.169.254
  if (a === 172 && b >= 16 && b <= 31) return true; // خاص
  if (a === 192 && b === 168) return true; // خاص
  if (a === 192 && b === 0 && p[2] === 0) return true; // IETF protocol assignments
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast + محجوز + broadcast
  return false;
}

function isBlockedIPv6(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h.indexOf(':') < 0) return null; // مش IPv6
  if (h === '::' || h === '::1') return true;
  if (h.startsWith('fe80') || h.startsWith('fc') || h.startsWith('fd')) return true; // link-local + unique-local
  if (h.startsWith('ff')) return true; // multicast
  const mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (mapped) return isBlockedIPv4(mapped[1]) === true;
  return false;
}

// بيرجع URL صالح أو بيرمي خطأ برسالة واضحة. القاعدة: http/https بس، من غير بيانات دخول،
// ومش عنوان داخلي أو محجوز.
export function assertPublicUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch (_) {
    throw new Error('bad_url');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad_scheme');
  if (u.username || u.password) throw new Error('url_has_credentials');
  const host = String(u.hostname || '').toLowerCase();
  if (!host) throw new Error('bad_host');
  if (BLOCKED_HOSTS.indexOf(host) >= 0) throw new Error('blocked_host');
  if (BLOCKED_HOST_SUFFIX.some((s) => host.endsWith(s))) throw new Error('blocked_host');
  if (isBlockedIPv4(host) === true) throw new Error('blocked_ip');
  if (isBlockedIPv6(host) === true) throw new Error('blocked_ip');
  return u;
}

// fetch بيعيد فحص كل خطوة تحويل بنفسه. maxHops صغير عشان ما نسمحش بسلسلة تحويلات طويلة.
export async function guardedFetch(rawUrl, opts, maxHops) {
  const limit = Number.isFinite(maxHops) ? maxHops : 4;
  let target = assertPublicUrl(rawUrl);
  let o = Object.assign({}, opts || {});
  for (let hop = 0; hop <= limit; hop++) {
    const res = await fetch(target.toString(), Object.assign({}, o, { redirect: 'manual' }));
    const status = res.status;
    const loc = res.headers && res.headers.get ? res.headers.get('location') : null;
    if (!loc || [301, 302, 303, 307, 308].indexOf(status) < 0) return res;
    if (hop === limit) throw new Error('too_many_redirects');
    target = assertPublicUrl(new URL(loc, target).toString());
    // 301/302/303 مع POST معناها GET للوجهة الجديدة، والجسم بيتشال.
    if (status !== 307 && status !== 308 && o.method && o.method !== 'GET' && o.method !== 'HEAD') {
      const next = Object.assign({}, o);
      delete next.body;
      delete next.headers;
      next.method = 'GET';
      o = next;
    }
  }
  throw new Error('too_many_redirects');
}

// فحص نوع الملف من أول بايتات منه. بيرجع 'video' | 'image' | 'pdf' | 'zip' | 'audio' | null.
export function sniffKind(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  if (b.length < 12) return null;
  const at = (i) => b[i];
  const ascii = (from, len) => {
    let s = '';
    for (let i = from; i < from + len && i < b.length; i++) s += String.fromCharCode(b[i]);
    return s;
  };
  // MP4 / MOV / M4V: الحجم بعديه "ftyp"
  if (ascii(4, 4) === 'ftyp') return 'video';
  // Matroska / WebM
  if (at(0) === 0x1a && at(1) === 0x45 && at(2) === 0xdf && at(3) === 0xa3) return 'video';
  // AVI: RIFF....AVI
  if (ascii(0, 4) === 'RIFF' && ascii(8, 3) === 'AVI') return 'video';
  // Ogg (فيديو أو صوت) — بنعتبره فيديو مسموح
  if (ascii(0, 4) === 'OggS') return 'video';
  // MPEG-TS: 0x47 كل 188 بايت
  if (at(0) === 0x47 && at(188) === 0x47) return 'video';
  // صور
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image';
  if (at(0) === 0x89 && ascii(1, 3) === 'PNG') return 'image';
  if (ascii(0, 3) === 'GIF') return 'image';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image';
  // PDF / ZIP
  if (ascii(0, 4) === '%PDF') return 'pdf';
  if (at(0) === 0x50 && at(1) === 0x4b) return 'zip';
  // صوت
  if (ascii(0, 3) === 'ID3') return 'audio';
  if (at(0) === 0xff && (at(1) & 0xe0) === 0xe0) return 'audio';
  return null;
}

// امتداد/نوع MIME مناسب للنوع المكتشف، عشان نبعته لجوجل بدل ما نصدّق هيدر المصدر.
export function mimeForKind(kind) {
  if (kind === 'video') return 'video/mp4';
  if (kind === 'image') return 'image/jpeg';
  if (kind === 'pdf') return 'application/pdf';
  if (kind === 'audio') return 'audio/mpeg';
  if (kind === 'zip') return 'application/zip';
  return 'application/octet-stream';
}
