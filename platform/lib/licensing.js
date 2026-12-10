// ترخيص محتوى «مرصد» لجهات خارجية: طلب، ثم قرار، ثم استخدام مراقَب، ثم انتهاء.
// لا نفترض الملكية: كل ترخيص يحمل أساسه ومستنده، وكل استخدام يُسجَّل قبل أن يُسمح به.
import { audit } from './service.js';

const DAY = 86400000;
const USAGE_TYPES = ['publish', 'broadcast', 'archive', 'translate', 'redistribute'];
const BASIS = ['owned', 'authorized', 'agency'];

function parseList(value, field) {
  let list = value;
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value);
    } catch {
      list = value.split(',').map((s) => s.trim());
    }
  }
  if (!Array.isArray(list) || !list.length || list.some((v) => !String(v || '').trim())) {
    throw new Error(`${field} must be a non-empty list`);
  }
  return JSON.stringify(list.map((v) => String(v).trim()));
}

function readList(value) {
  try {
    const list = JSON.parse(value || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function nextCode(db, now = new Date()) {
  const year = now.getUTCFullYear();
  const row = db.prepare("SELECT COUNT(*) AS n FROM content_licenses WHERE code LIKE ?").get(`LIC-${year}-%`);
  return `LIC-${year}-${String(row.n + 1).padStart(3, '0')}`;
}

export function createRequest(db, actor, input = {}) {
  const { client_name, ownership_basis } = input;
  if (!client_name || !String(client_name).trim()) throw new Error('client_name is required');
  if (!BASIS.includes(ownership_basis)) throw new Error(`ownership_basis must be one of ${BASIS.join(', ')}`);
  if (ownership_basis !== 'owned' && !String(input.ownership_evidence || '').trim()) {
    throw new Error('ownership_evidence is required unless the content is owned');
  }
  if (input.expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(input.expires_on)) throw new Error('expires_on must be YYYY-MM-DD');
  if (input.starts_on && !/^\d{4}-\d{2}-\d{2}$/.test(input.starts_on)) throw new Error('starts_on must be YYYY-MM-DD');
  if (input.expires_on && input.starts_on && input.expires_on < input.starts_on) {
    throw new Error('expires_on is before starts_on');
  }
  const usage = parseList(input.permitted_usage, 'permitted_usage');
  const bad = readList(usage).filter((u) => !USAGE_TYPES.includes(u));
  if (bad.length) throw new Error(`unknown usage type(s): ${bad.join(', ')}`);

  const code = input.code || nextCode(db);
  const info = db
    .prepare(
      `INSERT INTO content_licenses
        (code, client_name, client_contact, package_name, item_id, ownership_basis, ownership_evidence,
         permitted_usage, permitted_destinations, territory, exclusivity, attribution_required, restrictions,
         starts_on, expires_on, fee_amount, currency, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      code,
      String(client_name).trim(),
      input.client_contact || null,
      input.package_name || null,
      input.item_id || null,
      ownership_basis,
      input.ownership_evidence || null,
      usage,
      parseList(input.permitted_destinations, 'permitted_destinations'),
      input.territory || 'EG',
      input.exclusivity || 'non_exclusive',
      input.attribution_required || null,
      input.restrictions || null,
      input.starts_on || null,
      input.expires_on || null,
      Number.isFinite(Number(input.fee_amount)) ? Number(input.fee_amount) : null,
      input.currency || 'EGP',
      String(actor)
    );
  const id = Number(info.lastInsertRowid);
  audit(db, actor, 'license.request', 'content_licenses', id, `${code} ${client_name}`);
  return get(db, id);
}

export function get(db, id) {
  const row = db.prepare('SELECT * FROM content_licenses WHERE id = ?').get(id);
  if (!row) throw new Error('license not found');
  return row;
}

export function decide(db, actor, id, { approve, note = null } = {}) {
  const lic = get(db, id);
  if (lic.approval_state !== 'requested') throw new Error(`license is already ${lic.approval_state}`);
  if (typeof approve !== 'boolean') throw new Error('approve must be true or false');
  db.prepare(
    "UPDATE content_licenses SET approval_state = ?, decision_note = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?"
  ).run(approve ? 'approved' : 'rejected', note, String(actor), id);
  audit(db, actor, approve ? 'license.approve' : 'license.reject', 'content_licenses', id, note);
  return get(db, id);
}

export function revoke(db, actor, id, note = null) {
  const lic = get(db, id);
  if (lic.approval_state !== 'approved') throw new Error(`cannot revoke a ${lic.approval_state} license`);
  db.prepare("UPDATE content_licenses SET approval_state = 'revoked', decision_note = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?").run(
    note,
    String(actor),
    id
  );
  audit(db, actor, 'license.revoke', 'content_licenses', id, note);
  return get(db, id);
}

// الحالة تُحسب من التاريخ عند كل قراءة، فلا تصبح قديمة بصمت.
export function statusOf(lic, now = new Date()) {
  if (lic.approval_state === 'rejected') return { status: 'rejected', daysLeft: null };
  if (lic.approval_state === 'revoked') return { status: 'revoked', daysLeft: null };
  if (lic.approval_state === 'requested') return { status: 'requested', daysLeft: null };
  const today = now.toISOString().slice(0, 10);
  if (lic.starts_on && lic.starts_on > today) return { status: 'not_started', daysLeft: null };
  if (lic.expires_on) {
    const end = new Date(`${lic.expires_on}T23:59:59Z`).getTime();
    const left = Math.ceil((end - now.getTime()) / DAY);
    if (left < 0) return { status: 'expired', daysLeft: left };
    if (left <= 30) return { status: 'expiring', daysLeft: left };
  }
  return { status: 'active', daysLeft: null };
}

export function checkUse(db, id, { destination, usageType, now = new Date() } = {}) {
  const lic = get(db, id);
  const { status } = statusOf(lic, now);
  if (!destination) throw new Error('destination is required');
  if (!usageType) throw new Error('usageType is required');
  const blocked = (reason) => ({ allowed: false, reason, status });
  if (lic.approval_state === 'requested') return blocked('license not approved yet');
  if (lic.approval_state === 'rejected') return blocked('license request was rejected');
  if (lic.approval_state === 'revoked') return blocked('license was revoked');
  if (status === 'not_started') return blocked(`license starts on ${lic.starts_on}`);
  if (status === 'expired') return blocked(`license expired on ${lic.expires_on}`);
  const dests = readList(lic.permitted_destinations).map((d) => d.toLowerCase());
  if (!dests.includes('*') && !dests.includes(String(destination).toLowerCase())) {
    return blocked(`destination "${destination}" is not permitted by this license`);
  }
  const usage = readList(lic.permitted_usage);
  if (!usage.includes(usageType)) return blocked(`usage "${usageType}" is not permitted by this license`);
  return { allowed: true, reason: null, status };
}

// الاستخدام المرفوض يُسجَّل أولاً ثم يُرمى الخطأ: لا محاولة تختفي من السجل.
export function recordUsage(db, actor, id, { destination, usageType, note = null, now = new Date() } = {}) {
  const check = checkUse(db, id, { destination, usageType, now });
  db.prepare(
    `INSERT INTO license_usage_records (license_id, used_at, destination, usage_type, allowed, block_reason, note, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, now.toISOString(), String(destination), String(usageType), check.allowed ? 1 : 0, check.reason, note, String(actor));
  audit(db, actor, check.allowed ? 'license.use' : 'license.use_blocked', 'content_licenses', id, check.reason || `${destination}/${usageType}`);
  if (!check.allowed) throw new Error(check.reason);
  return { allowed: true, status: check.status };
}

export function usageHistory(db, id) {
  return db.prepare('SELECT * FROM license_usage_records WHERE license_id = ? ORDER BY id').all(id);
}

export function renewals(db, days = 30, now = new Date()) {
  const until = new Date(now.getTime() + days * DAY).toISOString().slice(0, 10);
  const rows = db
    .prepare(
      `SELECT * FROM content_licenses
        WHERE approval_state = 'approved' AND expires_on IS NOT NULL AND expires_on <= ?
        ORDER BY expires_on`
    )
    .all(until);
  return rows.map((r) => ({ ...r, ...statusOf(r, now) }));
}

export function revenue(db, { from = null, to = null } = {}) {
  const rows = db
    .prepare(
      `SELECT currency, COUNT(*) AS licenses, COALESCE(SUM(fee_amount), 0) AS total
         FROM content_licenses
        WHERE approval_state IN ('approved','revoked') AND fee_amount IS NOT NULL
          AND (? IS NULL OR COALESCE(starts_on, substr(created_at,1,10)) >= ?)
          AND (? IS NULL OR COALESCE(starts_on, substr(created_at,1,10)) <= ?)
        GROUP BY currency`
    )
    .all(from, from, to, to);
  return { byCurrency: rows, total: rows.reduce((s, r) => s + Number(r.total || 0), 0) };
}

export function summary(db, now = new Date()) {
  const rows = db.prepare('SELECT * FROM content_licenses').all();
  const counts = { requested: 0, active: 0, expiring: 0, expired: 0, not_started: 0, rejected: 0, revoked: 0 };
  for (const r of rows) counts[statusOf(r, now).status] += 1;
  const blocked = db.prepare('SELECT COUNT(*) AS n FROM license_usage_records WHERE allowed = 0').get().n;
  return {
    total: rows.length,
    counts,
    pendingRequests: counts.requested,
    usageAllowed: db.prepare('SELECT COUNT(*) AS n FROM license_usage_records WHERE allowed = 1').get().n,
    usageBlocked: blocked,
    revenue: revenue(db),
    no_source: rows.length ? null : 'no_licenses_recorded',
  };
}
