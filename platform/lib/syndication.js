// التوزيع المشترك: مفتاح لكل شريك، وترخيص يحدد ما يجوز، وتغذية تُبنى من المحتوى المعتمد فقط.
// التسليم مطفأ في هذا الإصدار: نجهّز ونفحص ونسجّل، ولا نرسل.
import { createHash, randomBytes } from 'node:crypto';
import { audit } from './service.js';
import { checkUse } from './licensing.js';

export const DELIVERY_ENABLED = false;

function hashKey(key) {
  return createHash('sha256').update(String(key)).digest('hex');
}

function dedupe(partnerId, itemId, version) {
  return createHash('sha256').update(`syn:${partnerId}:${itemId}:${version}`).digest('hex').slice(0, 32);
}

function partnerRow(db, id) {
  const p = db.prepare('SELECT * FROM syndication_partners WHERE id = ?').get(id);
  if (!p) throw new Error('partner not found');
  return p;
}

// المفتاح يظهر مرة واحدة عند الإنشاء. تسليمه للشريك يكون عبر رابط خزنة، لا في محادثة.
export function addPartner(db, actor, input = {}) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('name is required');
  if (!String(input.canonical_base || '').trim()) throw new Error('canonical_base is required');
  if (input.expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(input.expires_on)) throw new Error('expires_on must be YYYY-MM-DD');
  const key = randomBytes(24).toString('hex');
  const info = db
    .prepare(
      `INSERT INTO syndication_partners
        (name, contact, license_id, api_key_hash, api_key_prefix, canonical_base, attribution_text, format, rate_limit_per_hour, expires_on, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      name,
      input.contact || null,
      input.license_id || null,
      hashKey(key),
      key.slice(0, 8),
      String(input.canonical_base).replace(/\/$/, ''),
      input.attribution_text || null,
      input.format || 'rss',
      Number.isFinite(Number(input.rate_limit_per_hour)) ? Number(input.rate_limit_per_hour) : 60,
      input.expires_on || null,
      String(actor)
    );
  const id = Number(info.lastInsertRowid);
  audit(db, actor, 'syndication.partner.add', 'syndication_partners', id, name);
  return { partner: partnerRow(db, id), apiKey: key };
}

export function authenticate(db, apiKey, now = new Date()) {
  const p = db.prepare('SELECT * FROM syndication_partners WHERE api_key_hash = ?').get(hashKey(apiKey));
  if (!p) return { ok: false, reason: 'unknown key' };
  if (!p.active) return { ok: false, reason: 'partner is not active' };
  if (p.expires_on && p.expires_on < now.toISOString().slice(0, 10)) return { ok: false, reason: 'partner agreement expired' };
  const hourAgo = new Date(now.getTime() - 3600000).toISOString();
  // datetime() يوحّد الصيغتين: سجلّات SQLite «YYYY-MM-DD HH:MM:SS» ووقت ISO.
  const recent = db
    .prepare('SELECT COUNT(*) AS n FROM syndication_deliveries WHERE partner_id = ? AND datetime(created_at) >= datetime(?)')
    .get(p.id, hourAgo).n;
  if (recent >= p.rate_limit_per_hour) return { ok: false, reason: 'rate limit reached', partner: p };
  return { ok: true, partner: p };
}

export function revokePartner(db, actor, partnerId, note = null) {
  const p = partnerRow(db, partnerId);
  db.prepare('UPDATE syndication_partners SET active = 0 WHERE id = ?').run(partnerId);
  audit(db, actor, 'syndication.partner.revoke', 'syndication_partners', partnerId, note);
  return { ...p, active: 0 };
}

export function canonicalUrl(partner, item) {
  return `${partner.canonical_base}/news/${item.id}`;
}

// ما يجوز تسليمه: معتمد، وترخيص الشريك يسمح بإعادة النشر إلى وجهته، ولم ينته.
export function eligible(db, partner, { limit = 20, now = new Date() } = {}) {
  if (!partner.license_id) return { items: [], reason: 'partner has no license' };
  const rows = db
    .prepare(
      `SELECT * FROM content_items
        WHERE status = 'approved' AND current_version > 0
        ORDER BY COALESCE(observed_at, updated_at) DESC LIMIT ?`
    )
    .all(limit * 3);
  const out = [];
  for (const item of rows) {
    const check = checkUse(db, partner.license_id, {
      destination: partner.canonical_base,
      usageType: 'redistribute',
      now,
    });
    if (!check.allowed) return { items: out, reason: check.reason };
    out.push(item);
    if (out.length >= limit) break;
  }
  return { items: out, reason: out.length ? null : 'no approved items' };
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function feed(db, { partnerId, limit = 20, now = new Date() } = {}) {
  const partner = partnerRow(db, partnerId);
  const { items, reason } = eligible(db, partner, { limit, now });
  const lines = items.map((item) => {
    const url = canonicalUrl(partner, item);
    return [
      '    <item>',
      `      <title>${esc(item.title)}</title>`,
      `      <link>${esc(url)}</link>`,
      `      <guid isPermaLink="true">${esc(url)}</guid>`,
      `      <description>${esc(String(item.body || '').slice(0, 500))}</description>`,
      partner.attribution_text ? `      <copyright>${esc(partner.attribution_text)}</copyright>` : null,
      item.observed_at ? `      <pubDate>${esc(new Date(item.observed_at).toUTCString())}</pubDate>` : null,
      '    </item>',
    ]
      .filter(Boolean)
      .join('\n');
  });
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    `    <title>${esc(partner.name)}</title>`,
    `    <link>${esc(partner.canonical_base)}</link>`,
    `    <description>${esc(partner.attribution_text || partner.name)}</description>`,
    ...lines,
    '  </channel>',
    '</rss>',
  ].join('\n');
  return { xml, count: items.length, reason };
}

export function deliver(db, actor, partnerId, itemId, { now = new Date() } = {}) {
  const partner = partnerRow(db, partnerId);
  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  const key = dedupe(partnerId, itemId, item.current_version);
  const prior = db.prepare('SELECT * FROM syndication_deliveries WHERE dedupe_key = ?').get(key);
  if (prior) return prior;

  let result = 'queued';
  let reason = null;
  if (!partner.active) {
    result = 'blocked';
    reason = 'partner is not active';
  } else if (partner.expires_on && partner.expires_on < now.toISOString().slice(0, 10)) {
    result = 'blocked';
    reason = 'partner agreement expired';
  } else if (item.status !== 'approved') {
    result = 'blocked';
    reason = 'item is not approved';
  } else if (!partner.license_id) {
    result = 'blocked';
    reason = 'partner has no license';
  } else {
    const check = checkUse(db, partner.license_id, { destination: partner.canonical_base, usageType: 'redistribute', now });
    if (!check.allowed) {
      result = 'blocked';
      reason = check.reason;
    } else if (!DELIVERY_ENABLED) {
      result = 'blocked';
      reason = 'delivery disabled in this build';
    }
  }
  const info = db
    .prepare(
      `INSERT INTO syndication_deliveries (partner_id, item_id, version, dedupe_key, result, reason, canonical_url, delivered_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      partnerId,
      itemId,
      item.current_version,
      key,
      result,
      reason,
      canonicalUrl(partner, item),
      result === 'delivered' ? now.toISOString() : null
    );
  audit(db, actor, 'syndication.deliver', 'syndication_partners', partnerId, `${itemId} ${result}${reason ? `: ${reason}` : ''}`);
  return db.prepare('SELECT * FROM syndication_deliveries WHERE id = ?').get(Number(info.lastInsertRowid));
}

export function usage(db, partnerId) {
  const rows = db
    .prepare('SELECT result, COUNT(*) AS n FROM syndication_deliveries WHERE partner_id = ? GROUP BY result')
    .all(partnerId);
  const last = db
    .prepare('SELECT MAX(created_at) AS at FROM syndication_deliveries WHERE partner_id = ?')
    .get(partnerId).at;
  const items = db
    .prepare('SELECT COUNT(DISTINCT item_id) AS n FROM syndication_deliveries WHERE partner_id = ? AND result = ?')
    .get(partnerId, 'delivered').n;
  return { byResult: rows, lastAt: last, itemsDelivered: items };
}

export function summary(db) {
  const partners = db.prepare('SELECT COUNT(*) AS n FROM syndication_partners').get().n;
  const active = db.prepare('SELECT COUNT(*) AS n FROM syndication_partners WHERE active = 1').get().n;
  const deliveries = db.prepare('SELECT result, COUNT(*) AS n FROM syndication_deliveries GROUP BY result').all();
  return {
    partners,
    activePartners: active,
    deliveries,
    deliveryEnabled: DELIVERY_ENABLED,
    no_source: partners ? null : 'no_syndication_partners',
  };
}
