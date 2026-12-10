// الرسم المعرفي: كيانات، أسماء بديلة، إشارات في النصوص، وعلاقات بدليلها.
// الإشارة ليست حقيقة: مجرد ورود الاسم في نص. العلاقة لا تُسجَّل بلا دليل، ولا نستنتج علاقة حساسة.

const KINDS = ['person', 'organization', 'location', 'event', 'story', 'source'];
const aliasList = (a) => String(a || '').split('|').map((x) => x.trim()).filter(Boolean);

export function addEntity(db, actor, { kind, name, aliases = '', notes = null } = {}) {
  if (!KINDS.includes(kind)) throw new Error('invalid entity kind');
  if (!name || !String(name).trim()) throw new Error('entity name is required');
  const existing = db.prepare('SELECT * FROM knowledge_entities WHERE kind = ? AND name = ?').get(kind, String(name).trim());
  if (existing) return { id: existing.id, created: false };
  const info = db
    .prepare('INSERT INTO knowledge_entities (kind, name, aliases, notes, created_by) VALUES (?,?,?,?,?)')
    .run(kind, String(name).trim(), aliasList(aliases).join('|'), notes, actor);
  return { id: Number(info.lastInsertRowid), created: true };
}

// الدمج يعالج الاسم نفسه بصيغتين: يُنقل كل شيء إلى الكيان الباقي ويُضاف الاسم البديل.
export function mergeEntities(db, actor, keepId, dropId) {
  if (keepId === dropId) throw new Error('cannot merge an entity into itself');
  const keep = db.prepare('SELECT * FROM knowledge_entities WHERE id = ?').get(keepId);
  const drop = db.prepare('SELECT * FROM knowledge_entities WHERE id = ?').get(dropId);
  if (!keep || !drop) throw new Error('entity not found');
  if (keep.kind !== drop.kind) throw new Error('only entities of the same kind can be merged');
  const aliases = new Set([...aliasList(keep.aliases), ...aliasList(drop.aliases), drop.name]);
  aliases.delete(keep.name);
  db.prepare('UPDATE knowledge_entities SET aliases = ? WHERE id = ?').run([...aliases].join('|'), keepId);
  db.prepare('UPDATE knowledge_entities SET merged_into = ? WHERE id = ?').run(keepId, dropId);
  db.prepare('UPDATE OR IGNORE entity_mentions SET entity_id = ? WHERE entity_id = ?').run(keepId, dropId);
  db.prepare('DELETE FROM entity_mentions WHERE entity_id = ?').run(dropId);
  db.prepare('UPDATE knowledge_relationships SET from_id = ? WHERE from_id = ?').run(keepId, dropId);
  db.prepare('UPDATE knowledge_relationships SET to_id = ? WHERE to_id = ?').run(keepId, dropId);
  return { kept: keepId, merged: dropId, aliases: [...aliases] };
}

export function link(db, actor, fromId, toId, kind, { evidenceUrl = null, evidenceItemId = null, note = null } = {}) {
  if (!kind) throw new Error('relationship kind is required');
  if (!evidenceUrl && !evidenceItemId) throw new Error('a relationship needs evidence: a url or an item');
  for (const id of [fromId, toId]) {
    if (!db.prepare('SELECT 1 AS ok FROM knowledge_entities WHERE id = ?').get(id)) throw new Error('entity not found');
  }
  const info = db
    .prepare('INSERT INTO knowledge_relationships (from_id, to_id, kind, evidence_url, evidence_item_id, evidence_note, created_by) VALUES (?,?,?,?,?,?,?)')
    .run(fromId, toId, kind, evidenceUrl, evidenceItemId, note, actor);
  return { id: Number(info.lastInsertRowid) };
}

// استخراج الإشارات بمطابقة الاسم أو الأسماء البديلة داخل النص، ولا شيء غير ذلك.
export function extractMentions(db, actor, itemId) {
  const item = db.prepare('SELECT id, title, body FROM content_items WHERE id = ?').get(itemId);
  if (!item) throw new Error('item not found');
  const text = `${item.title || ''}\n${item.body || ''}`;
  const entities = db.prepare('SELECT id, name, aliases FROM knowledge_entities WHERE merged_into IS NULL').all();
  const found = [];
  for (const e of entities) {
    const forms = [e.name, ...aliasList(e.aliases)];
    const hit = forms.find((f) => f && text.includes(f));
    if (!hit) continue;
    const res = db.prepare('INSERT OR IGNORE INTO entity_mentions (entity_id, item_id, surface) VALUES (?,?,?)').run(e.id, itemId, hit);
    if (res.changes === 1) found.push({ entityId: e.id, surface: hit });
  }
  return { itemId, mentions: found };
}

export function mentionsFor(db, itemId) {
  return db
    .prepare(
      `SELECT m.surface, e.id AS entity_id, e.name, e.kind FROM entity_mentions m
         JOIN knowledge_entities e ON e.id = m.entity_id WHERE m.item_id = ? ORDER BY e.kind, e.name`
    )
    .all(itemId);
}

export function neighbors(db, entityId) {
  const entity = db.prepare('SELECT * FROM knowledge_entities WHERE id = ?').get(entityId);
  if (!entity) throw new Error('entity not found');
  const rels = db
    .prepare(
      `SELECT r.id, r.kind, r.evidence_url, r.evidence_item_id, r.evidence_note,
              f.id AS from_id, f.name AS from_name, t.id AS to_id, t.name AS to_name
         FROM knowledge_relationships r
         JOIN knowledge_entities f ON f.id = r.from_id
         JOIN knowledge_entities t ON t.id = r.to_id
        WHERE r.from_id = ? OR r.to_id = ? ORDER BY r.id`
    )
    .all(entityId, entityId);
  const mentions = db
    .prepare(
      `SELECT m.item_id, m.surface, c.title, c.observed_at FROM entity_mentions m
         JOIN content_items c ON c.id = m.item_id WHERE m.entity_id = ? ORDER BY c.observed_at DESC LIMIT 50`
    )
    .all(entityId);
  return { entity, relationships: rels, mentions };
}
