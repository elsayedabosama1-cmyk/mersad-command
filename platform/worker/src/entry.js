// طبقة أمان حوالين العامل (middleware) — ملف مستقل بدل تعديل src/index.js.
// بضيف هيدرز الأمان على كل رد، وبتخلي روابط الدخول تُستخدم مرة واحدة بس.
//
// السبب إنها ملف مستقل: src/index.js ملف كبير وحسّاس، وأي تعديل فيه بيلامس كل المسارات.
// الطبقة دي بتغلف الـfetch الأصلي وبتسيب كل حاجة تانية زي ما هي.
import worker from './index.js';

// ---------- هيدرز الأمان ----------

const BASE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=(), usb=()',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

// الصفحة بتستخدم سكربت وستايل مضمّنين جوه نفس الـHTML، ومبتجيبش أي سكربت من برّه.
// الصور والأفلام بتيجي من مصادر الأخبار (https)، فمسموح https للصور والوسائط بس.
const CSP_PAGE = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' https://www.youtube.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const CSP_API = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";

function secureResponse(res) {
  if (!res || !res.headers || typeof res.status !== 'number') return res;
  if (res.status === 101) return res; // ترقية WebSocket: مش بنعيد بناء الرد
  const headers = new Headers(res.headers);
  for (const k in BASE_HEADERS) headers.set(k, BASE_HEADERS[k]);
  if (!headers.has('content-security-policy')) {
    const ct = (headers.get('content-type') || '').toLowerCase();
    headers.set('content-security-policy', ct.indexOf('text/html') === 0 ? CSP_PAGE : CSP_API);
  }
  const noBody = res.status === 204 || res.status === 304;
  return new Response(noBody ? null : res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

// ---------- روابط الدخول: استخدام مرة واحدة ----------

const enc = new TextEncoder();

const sha256hex = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const LINK_RE = /^ml_[a-f0-9]{48}$/;

const linkJson = (data, status) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

// صلاحية رابط الدخول: ٧ أيام من إنشائه. «مرة واحدة» لوحدها مش كفاية — رابط متسرب
// ولسه مستخدمش كان يفضل شغال للأبد، لأن الجدول مفيهوش تاريخ انتهاء.
const LINK_TTL_DAYS = 7;

// بيحجز الرابط للطلب ده. بيرجع true لو الرابط كان لسه مستخدمش ولسه في مدته.
// julianday بتفهم الصيغتين الموجودتين في الجدول (ISO بالـT وZ، و'YYYY-MM-DD HH:MM:SS').
async function claimLink(env, raw) {
  const hash = await sha256hex(raw);
  const r = await env.DB.prepare(
    "UPDATE login_links SET use_count = 1, last_used_at = datetime('now') WHERE token_hash = ? AND use_count = 0 AND revoked_at IS NULL AND julianday(created_at) >= julianday('now','-" + LINK_TTL_DAYS + " days')"
  )
    .bind(hash)
    .run();
  return !!(r && r.meta && r.meta.changes === 1);
}

// لو الطلب اللي بعده فشل، نرجّع الرابط لحالته بدل ما نحرقه على الفاضي.
async function releaseLink(env, raw) {
  const hash = await sha256hex(raw);
  await env.DB.prepare('UPDATE login_links SET use_count = 0, last_used_at = NULL WHERE token_hash = ? AND use_count = 1')
    .bind(hash)
    .run();
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/api/auth/login-link') {
      let raw = '';
      try {
        const body = await request.clone().json();
        raw = String((body && body.t) || '').trim();
      } catch (e) {
        raw = '';
      }
      if (LINK_RE.test(raw)) {
        let claimed = false;
        try {
          claimed = await claimLink(env, raw);
        } catch (e) {
          // الجدول لسه ما اتعملش أو القاعدة مش جاهزة: نسيب الـhandler الأصلي يتصرف.
          claimed = true;
        }
        if (!claimed) return secureResponse(linkJson({ error: 'invalid or revoked link' }, 401));
        const res = await worker.fetch(request, env, ctx);
        if (res && res.status >= 400) {
          await releaseLink(env, raw).catch(() => {});
        }
        return secureResponse(res);
      }
    }

    const res = await worker.fetch(request, env, ctx);
    return secureResponse(res);
  },

  async scheduled(event, env, ctx) {
    if (worker.scheduled) return worker.scheduled(event, env, ctx);
  },
};
