// ناقل الأحداث: إصدار، واستهلاك مرة واحدة، وإعادة عند الفشل مع تسجيل الخطأ.
// لا نُعلن نجاح استهلاك قبل أن يُغلق صف الحدث فعلاً.

const TYPE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

export function emit(db, actor, type, { entity = null, entityId = null, payload = null } = {}) {
  if (!TYPE.test(String(type || ''))) throw new Error('event type must look like module.action');
  const info = db
    .prepare('INSERT INTO platform_events (type, entity, entity_id, payload, actor) VALUES (?,?,?,?,?)')
    .run(type, entity, entityId == null ? null : String(entityId), payload == null ? null : JSON.stringify(payload), actor == null ? null : String(actor));
  return { id: Number(info.lastInsertRowid), type };
}

export function pending(db, { type = null, limit = 50 } = {}) {
  const args = [];
  let clause = 'consumed_at IS NULL';
  if (type) { clause += ' AND type = ?'; args.push(type); }
  args.push(limit);
  return db
    .prepare(`SELECT * FROM platform_events WHERE ${clause} ORDER BY id LIMIT ?`)
    .all(...args)
    .map((r) => ({ ...r, payload: r.payload ? JSON.parse(r.payload) : null }));
}

// الاستهلاك يُسجَّل باسم المستهلك، ثم يُعاد الحدث إن رفع المستهلك خطأً.
export function claim(db, consumer, { type = null, limit = 50 } = {}) {
  if (!consumer) throw new Error('consumer is required');
  const rows = pending(db, { type, limit });
  const mark = db.prepare("UPDATE platform_events SET consumed_at = datetime('now'), consumer = ? WHERE id = ? AND consumed_at IS NULL");
  const taken = [];
  for (const r of rows) {
    const res = mark.run(consumer, r.id);
    if (res.changes === 1) taken.push(r);
  }
  return taken;
}

export function fail(db, eventId, error) {
  const row = db.prepare('SELECT attempts FROM platform_events WHERE id = ?').get(eventId);
  if (!row) throw new Error('event not found');
  db.prepare("UPDATE platform_events SET consumed_at = NULL, consumer = NULL, attempts = attempts + 1, last_error = ? WHERE id = ?").run(
    String(error || 'unknown error').slice(0, 500),
    eventId
  );
  return { id: eventId, attempts: row.attempts + 1 };
}

export function recent(db, limit = 50) {
  return db
    .prepare('SELECT * FROM platform_events ORDER BY id DESC LIMIT ?')
    .all(limit)
    .map((r) => ({ ...r, payload: r.payload ? JSON.parse(r.payload) : null }));
}
