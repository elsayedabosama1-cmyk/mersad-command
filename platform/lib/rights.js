// حقوق الوسائط: هل يجوز استخدام هذا الأصل الآن، وهل ينتهي قريباً، وما الذي يجب أن يُكتب تحته.
// الحالة تُحسب من التاريخ الحالي في كل قراءة، ولا تُخزَّن، حتى لا تصبح قديمة بصمت.

const DAY = 86400000;

export function statusOf(asset, now = new Date()) {
  const reasons = [];
  if (asset.expires_on) {
    const end = new Date(`${asset.expires_on}T23:59:59Z`).getTime();
    const left = Math.ceil((end - now.getTime()) / DAY);
    if (left < 0) return { status: 'expired', daysLeft: left, reasons: ['license expired'] };
    if (left <= 30) return { status: 'expiring', daysLeft: left, reasons: [`expires in ${left} day(s)`] };
  }
  if (asset.license_type === 'unknown') reasons.push('license type not recorded');
  if (asset.restrictions && String(asset.restrictions).trim()) reasons.push('has usage restrictions');
  if (reasons.length) return { status: 'needs_review', daysLeft: null, reasons };
  return { status: 'clear', daysLeft: null, reasons: [] };
}

export function addAsset(db, actor, itemId, input) {
  const item = db.prepare('SELECT id FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  if (!input || !input.label || !input.owner_name || !input.license_type) {
    throw new Error('label, owner_name and license_type are required');
  }
  if (input.expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(input.expires_on)) {
    throw new Error('expires_on must be YYYY-MM-DD');
  }
  const info = db
    .prepare(
      `INSERT INTO media_assets (item_id, label, kind, owner_name, license_type, license_ref, territory, attribution, restrictions, starts_on, expires_on, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      itemId,
      input.label,
      input.kind || 'photo',
      input.owner_name,
      input.license_type,
      input.license_ref || null,
      input.territory || 'EG',
      input.attribution || null,
      input.restrictions || null,
      input.starts_on || null,
      input.expires_on || null,
      actor
    );
  return { id: Number(info.lastInsertRowid), ...input };
}

export function assetsFor(db, itemId, now = new Date()) {
  const rows = db.prepare('SELECT * FROM media_assets WHERE item_id = ? ORDER BY id').all(itemId);
  return rows.map((r) => ({ ...r, ...statusOf(r, now) }));
}

// ما يجب أن يعرفه المحرر قبل النشر: ما يمنع، وما ينبّه.
export function publishGate(db, itemId, now = new Date()) {
  const assets = assetsFor(db, itemId, now);
  const blocking = assets.filter((a) => a.status === 'expired');
  const warnings = assets.filter((a) => a.status === 'expiring' || a.status === 'needs_review');
  const missingAttribution = assets.filter((a) => a.attribution && !String(a.attribution).trim());
  return {
    ok: blocking.length === 0,
    assetCount: assets.length,
    blocking: blocking.map((a) => ({ id: a.id, label: a.label, reasons: a.reasons })),
    warnings: warnings.map((a) => ({ id: a.id, label: a.label, status: a.status, reasons: a.reasons })),
    missingAttribution: missingAttribution.map((a) => a.id),
    note: assets.length ? null : 'no_assets_recorded',
  };
}

export function expiringSoon(db, days = 30, now = new Date()) {
  const until = new Date(now.getTime() + days * DAY).toISOString().slice(0, 10);
  const rows = db
    .prepare(
      `SELECT a.*, c.title AS item_title FROM media_assets a
         LEFT JOIN content_items c ON c.id = a.item_id
        WHERE a.expires_on IS NOT NULL AND a.expires_on <= ?
        ORDER BY a.expires_on`
    )
    .all(until);
  return rows.map((r) => ({ ...r, ...statusOf(r, now) }));
}
