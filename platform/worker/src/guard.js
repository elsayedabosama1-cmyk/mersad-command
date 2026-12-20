// حماية SSRF: أي رابط بييجي من المستخدم أو من قاعدة البيانات (مصدر، رابط فيديو،
// صفحة فيسبوك) لازم يعدّي من هنا قبل أي fetch. القاعدة: http/https بس، مضيف عام بس،
// ومفيش إعادة توجيه لمضيف داخلي — الـredirect بيتم يدويًا وكل خطوة بتتفلتر من جديد.
//
// الحد المعروف: العامل مش بيعمل DNS resolve بنفسه، فالحماية على اسم المضيف والشكل
// الرقمي (IPv4/IPv6/decimal) مش على الـIP الناتج من الـDNS. الهجمات اللي بتعتمد على
// DNS rebinding بتبقى خارج ده، وعشان كده بنمنع كمان المضيفات الداخلية بالاسم.

export class BlockedUrlError extends Error {
  constructor(code, url) {
    super('blocked_url: ' + code);
    this.name = 'BlockedUrlError';
    this.code = code;
    this.url = String(url || '');
  }
}

const ALLOWED_PORTS = ['', '80', '443', '8080', '8443'];
const BLOCKED_SUFFIX = ['.localhost', '.local', '.internal', '.home.arpa', '.lan', '.intranet'];
const BLOCKED_EXACT = ['localhost', 'metadata', 'metadata.google.internal', 'instance-data'];

function ipv4Reason(host) {
  const parts = host.split('.').map((x) => Number(x));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  const [a, b] = parts;
  if (a === 0) return 'private_host';            // 0.0.0.0/8
  if (a === 10) return 'private_host';           // 10/8
  if (a === 127) return 'loopback';              // 127/8
  if (a === 169 && b === 254) return 'link_local'; // 169.254/16 (metadata)
  if (a === 172 && b >= 16 && b <= 31) return 'private_host';
  if (a === 192 && b === 168) return 'private_host';
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat';
  if (a === 192 && b === 0) return 'reserved';
  if (a === 198 && (b === 18 || b === 19)) return 'reserved';
  if (a >= 224) return 'reserved';               // multicast + reserved + broadcast
  return null;
}

function ipv6Reason(host) {
  const h = host.replace(/^\[/, '').replace(/\]$/, '').toLowerCase();
  if (h === '::' || h === '::1') return 'loopback';
  if (/^::ffff:/.test(h)) {
    const tail = h.slice('::ffff:'.length);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(tail)) return ipv4Reason(tail) || 'ipv4_mapped';
    return 'ipv4_mapped';
  }
  if (/^f[cd][0-9a-f]{0,2}:/.test(h)) return 'private_host'; // fc00::/7
  if (/^fe[89ab][0-9a-f]?:/.test(h)) return 'link_local';    // fe80::/10
  return null;
}

// بيرجع كود سبب المنع، أو null لو الرابط مسموح.
export function blockedUrlReason(raw) {
  let u;
  try { u = new URL(String(raw == null ? '' : raw).trim()); } catch (_) { return 'invalid_url'; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'scheme_not_allowed';
  if (u.username || u.password) return 'credentials_in_url';
  if (ALLOWED_PORTS.indexOf(String(u.port || '')) < 0) return 'port_not_allowed';
  const host = String(u.hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host) return 'no_host';
  if (BLOCKED_EXACT.indexOf(host) >= 0) return 'private_host';
  for (const s of BLOCKED_SUFFIX) if (host.length > s.length && host.slice(-s.length) === s) return 'private_host';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return ipv4Reason(host);
  if (/^\d+$/.test(host)) return 'ip_encoded';                 // http://2130706433/
  if (/^0x[0-9a-f]+$/i.test(host)) return 'ip_encoded';        // http://0x7f000001/
  if (host.indexOf(':') >= 0 || host.indexOf('[') === 0) return ipv6Reason(host);
  if (host.indexOf('.') < 0) return 'single_label_host';       // اسم داخلي بلا نطاق
  return null;
}

export function isPublicUrl(raw) {
  return blockedUrlReason(raw) === null;
}

// fetch بيمنع الـSSRF: كل خطوة إعادة توجيه بتتفلتر، والحد الأقصى ٣ خطوات.
export async function safeFetch(input, opts) {
  const options = Object.assign({}, opts || {});
  const maxRedirects = options.maxRedirects == null ? 3 : Number(options.maxRedirects);
  delete options.maxRedirects;
  let current = String(input);
  let o = Object.assign({}, options);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const why = blockedUrlReason(current);
    if (why) throw new BlockedUrlError(why, current);
    const res = await fetch(current, Object.assign({}, o, { redirect: 'manual' }));
    const isRedirect = res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308;
    const loc = isRedirect ? res.headers.get('location') : null;
    if (!loc) return res;
    if (hop === maxRedirects) throw new BlockedUrlError('too_many_redirects', current);
    let next;
    try { next = new URL(loc, current).toString(); } catch (_) { throw new BlockedUrlError('invalid_redirect', current); }
    if (res.body && typeof res.body.cancel === 'function') { try { await res.body.cancel(); } catch (_) {} }
    current = next;
    o = Object.assign({}, o);
    delete o.body;
    if (res.status === 303) o.method = 'GET';
  }
  throw new BlockedUrlError('too_many_redirects', current);
}
