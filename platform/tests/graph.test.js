import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as co from '../lib/service.js';
import * as kg from '../lib/graph.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = Number(db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','Editor','owner')").run().lastInsertRowid);
  return { db, u };
}

test('entities are unique per kind and keep their aliases', () => {
  const { db, u } = fresh();
  const a = kg.addEntity(db, u, { kind: 'organization', name: 'شركة المحلة للغزل', aliases: 'غزل المحلة|المحلة للغزل' });
  const b = kg.addEntity(db, u, { kind: 'organization', name: 'شركة المحلة للغزل' });
  assert.equal(a.created, true);
  assert.equal(b.created, false);
  assert.equal(a.id, b.id);
});

test('a relationship without evidence is refused', () => {
  const { db, u } = fresh();
  const a = kg.addEntity(db, u, { kind: 'person', name: 'أحمد' }).id;
  const b = kg.addEntity(db, u, { kind: 'organization', name: 'شركة' }).id;
  assert.throws(() => kg.link(db, u, a, b, 'works_for'), /needs evidence/);
  const ok = kg.link(db, u, a, b, 'works_for', { evidenceUrl: 'https://example.org/report' });
  assert.ok(ok.id);
});

test('mentions come only from the text of the item, and are marked as surface matches', () => {
  const { db, u } = fresh();
  kg.addEntity(db, u, { kind: 'location', name: 'المحلة الكبرى', aliases: 'المحلة' });
  const id = co.createItem(db, u, { title: 'تطوير شبكة الكهرباء في المحلة', body: 'تفاصيل' });
  const out = kg.extractMentions(db, u, id);
  assert.equal(out.mentions.length, 1);
  assert.equal(out.mentions[0].surface, 'المحلة');
  assert.equal(kg.mentionsFor(db, id).length, 1);
});

test('merging keeps the survivor and moves its mentions and relationships', () => {
  const { db, u } = fresh();
  const keep = kg.addEntity(db, u, { kind: 'organization', name: 'شركة المحلة للغزل' }).id;
  const drop = kg.addEntity(db, u, { kind: 'organization', name: 'غزل المحلة' }).id;
  const person = kg.addEntity(db, u, { kind: 'person', name: 'محمود' }).id;
  const item = co.createItem(db, u, { title: 'غزل المحلة تعلن خطة', body: 'نص' });
  kg.extractMentions(db, u, item);
  kg.link(db, u, person, drop, 'spokesperson_for', { evidenceUrl: 'https://example.org/a' });
  const merged = kg.mergeEntities(db, u, keep, drop);
  assert.ok(merged.aliases.includes('غزل المحلة'));
  const n = kg.neighbors(db, keep);
  assert.equal(n.relationships.length, 1);
  assert.equal(n.mentions.length, 1);
  assert.equal(kg.neighbors(db, drop).entity.merged_into, keep);
});

test('an entity detail carries every relationship with its evidence reference', () => {
  const { db, u } = fresh();
  const a = kg.addEntity(db, u, { kind: 'person', name: 'سامي' }).id;
  const b = kg.addEntity(db, u, { kind: 'event', name: 'افتتاح المعرض' }).id;
  kg.link(db, u, a, b, 'attended', { evidenceUrl: 'https://example.org/event' });
  const n = kg.neighbors(db, a);
  assert.equal(n.relationships[0].evidence_url, 'https://example.org/event');
  assert.equal(n.relationships[0].to_name, 'افتتاح المعرض');
});
