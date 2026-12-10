// اختبار مدخل الرصد الجديد: مادة واحدة بادعاءاتها وأدلتها في استدعاء واحد،
// مع نوع المادة وحالة «قيد التتبع» وميعاد الفحص والمسؤول وتاريخ صوت المصدر.
// بيشتغل على قاعدة SQLite حقيقية عبر غلاف D1 مصغّر، وبيعدّ الاستعلامات نفسها
// عشان يثبت إن فتح المادة ما بقاش استعلام لكل ادعاء.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import worker from '../worker/src/index.js';

const DDL = `
CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','editor','reviewer','viewer')), password_hash TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL);
CREATE TABLE stories (id INTEGER PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open');
CREATE TABLE destinations (id INTEGER PRIMARY KEY, key TEXT NOT NULL, name TEXT NOT NULL);
CREATE TABLE content_items (id INTEGER PRIMARY KEY, story_id INTEGER, destination_id INTEGER,
  kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
  current_version INTEGER NOT NULL DEFAULT 1, created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  source_url TEXT, source_name TEXT, observed_at TEXT, verification TEXT, story_ref TEXT);
CREATE TABLE content_versions (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL, version INTEGER NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, hash TEXT NOT NULL, created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (item_id, version));
CREATE TABLE intake (id INTEGER PRIMARY KEY, item_id INTEGER, url TEXT NOT NULL, platform TEXT NOT NULL,
  state TEXT NOT NULL, title TEXT, caption TEXT, publisher TEXT, published_at TEXT, thumbnail_url TEXT,
  media_path TEXT, media_bytes INTEGER, duration_seconds REAL, fetched_at TEXT, detail TEXT,
  track_state TEXT, track_reason TEXT, track_updated_at TEXT, material_kind TEXT, track_due_at TEXT,
  track_owner TEXT, source_audio_at TEXT, audio_reused INTEGER);
CREATE TABLE claims (id INTEGER PRIMARY KEY, item_id INTEGER, text TEXT NOT NULL, subject TEXT, predicate TEXT,
  object TEXT, status TEXT NOT NULL DEFAULT 'unverified', origin TEXT NOT NULL DEFAULT 'manual',
  confidence REAL, extracted_at TEXT, reviewed_by INTEGER, reviewed_at TEXT);
CREATE TABLE claim_evidence (id INTEGER PRIMARY KEY, claim_id INTEGER NOT NULL, source_url TEXT NOT NULL,
  excerpt TEXT, stance TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'manual', added_at TEXT);
CREATE TABLE claim_reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, claim_id INTEGER NOT NULL, reviewer INTEGER,
  decision TEXT NOT NULL, note TEXT, at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE audit_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), actor TEXT NOT NULL,
  action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT, detail TEXT);
CREATE TABLE item_checks (id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, ref TEXT NOT NULL,
  item_id INTEGER, page TEXT, platform TEXT, reactions INTEGER, likes INTEGER, comments INTEGER, shares INTEGER,
  clicks INTEGER, views INTEGER, engagements INTEGER, followers INTEGER, price REAL, price_unit TEXT,
  ok INTEGER NOT NULL DEFAULT 1, reason TEXT, source TEXT NOT NULL, checked_at TEXT NOT NULL);
`;

class Stmt {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.db, this.sql, args); }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args) }; }
  async first() { return this.db.prepare(this.sql).get(...this.args) ?? null; }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { success: true, meta: { last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) } };
  }
}

class D1 {
  constructor(db) { this.db = db; this.prepared = 0; }
  prepare(sql) { this.prepared += 1; return new Stmt(this.db, sql); }
  async batch(stmts) { for (const s of stmts) await s.run(); return stmts.map(() => ({ success: true })); }
}

const TOKEN = 'ab12'.repeat(16); // ٦٤ حرفاً سداسياً عشرياً
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

function boot() {
  const db = new DatabaseSync(':memory:');
  db.exec(DDL);
  db.prepare("INSERT INTO users (email,name,role,active) VALUES ('owner@mersad.test','المالك','owner',1)").run();
  db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)')
    .run(sha256(TOKEN), 1, new Date(Date.now() + 86400000).toISOString());
  const d1 = new D1(db);
  const env = { DB: d1 };
  const call = async (method, path, body) => {
    const res = await worker.fetch(
      new Request('https://mersad.test' + path, {
        method,
        headers: { authorization: 'Bearer ' + TOKEN, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
      {},
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  return { db, d1, call };
}

const MATERIAL = {
  url: 'https://www.tiktok.com/@x/video/7716440654477380882?is_from_webapp=1&utm_source=x',
  title: 'سائق نقل على كمين الطاسة',
  caption: '#Meme #CapCut',
  publisher: '@x (الطيار)',
  published_at: '2026-12-07T06:11:00Z',
  material_kind: 'testimony',
  track_state: 'tracking',
  track_due_at: '2026-12-09T19:00:00Z',
  track_owner: 'وحدة الرصد',
  source_audio_at: '2025-12-31T00:00:00Z',
  audio_reused: true,
  duration_seconds: 45.7,
  detail: { transcript_ar: 'احنا واقفين في كمين الطاسة بقالنا أربع أيام', findings_ar: ['الصوت قديم'] },
  claims: [
    {
      text: 'واقفون على الكمين أربعة أيام',
      status: 'unverified',
      evidence: [{ source_url: 'https://example.com/a', excerpt: 'مفيش تغطية مستقلة', stance: 'neutral' }],
    },
    {
      text: 'الصوت والمشهد بيوصفوا اللي بيحصل دلوقتي',
      status: 'refuted',
      evidence: [{ source_url: 'https://example.com/b', excerpt: 'تاريخ الصوت ٣١ ديسمبر ٢٠٢٥', stance: 'refutes' }],
    },
  ],
};

test('مادة واحدة تدخل الرصد بادعاءاتها وأدلتها في استدعاء واحد', async () => {
  const { db, call } = boot();
  const r = await call('POST', '/api/radar/intake', MATERIAL);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.claims, 2);
  assert.equal(r.json.evidence, 2);
  assert.ok(r.json.item_id > 0);

  const intake = db.prepare('SELECT * FROM intake WHERE id = ?').get(r.json.id);
  assert.equal(intake.platform, 'tiktok');
  assert.equal(intake.material_kind, 'testimony');
  assert.equal(intake.track_state, 'tracking');
  assert.equal(intake.track_owner, 'وحدة الرصد');
  assert.equal(intake.source_audio_at, '2025-12-31T00:00:00Z');
  assert.equal(intake.audio_reused, 1);
  assert.equal(intake.url, 'https://www.tiktok.com/@x/video/7716440654477380882', 'معاملات التتبع تتشال');
  assert.match(intake.detail, /transcript_ar/);

  const item = db.prepare('SELECT * FROM content_items WHERE id = ?').get(r.json.item_id);
  assert.equal(item.source_url, intake.url);
  assert.equal(item.kind, 'video');
  assert.equal(db.prepare('SELECT count(*) AS n FROM content_versions WHERE item_id = ?').get(item.id).n, 1);

  const claims = db.prepare('SELECT * FROM claims WHERE item_id = ? ORDER BY id').all(item.id);
  assert.equal(claims.length, 2);
  assert.equal(claims[1].status, 'refuted');
  assert.equal(db.prepare('SELECT count(*) AS n FROM claim_evidence').get().n, 2);
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'radar.intake'").get().n, 1);
});

test('نفس الرابط ما يدخلش مرتين، والتحديث بمفتاح replace', async () => {
  const { call } = boot();
  const first = await call('POST', '/api/radar/intake', MATERIAL);
  assert.equal(first.status, 201);

  const dup = await call('POST', '/api/radar/intake', MATERIAL);
  assert.equal(dup.status, 409);
  assert.equal(dup.json.id, first.json.id);

  const upd = await call('POST', '/api/radar/intake', { ...MATERIAL, replace: true, track_state: 'complete' });
  assert.equal(upd.status, 200);
  assert.equal(upd.json.replaced, true);
});

test('الرابط والعنوان إلزاميان', async () => {
  const { call } = boot();
  assert.equal((await call('POST', '/api/radar/intake', { ...MATERIAL, url: 'not a url' })).status, 400);
  assert.equal((await call('POST', '/api/radar/intake', { ...MATERIAL, title: '  ' })).status, 400);
});

test('قائمة الرصد بتعرض النوع والتتبع وصوت المصدر والعدادات', async () => {
  const { call } = boot();
  await call('POST', '/api/radar/intake', MATERIAL);
  const list = await call('GET', '/api/radar');
  assert.equal(list.status, 200);
  const row = list.json.items[0];
  assert.equal(row.material_kind, 'testimony');
  assert.equal(row.track_state, 'tracking');
  assert.equal(row.track_due_at, '2026-12-09T19:00:00Z');
  assert.equal(row.track_owner, 'وحدة الرصد');
  assert.equal(row.source_audio_at, '2025-12-31T00:00:00Z');
  assert.equal(row.audio_reused, 1);
  assert.equal(row.claims, 2);
  assert.equal(row.evidence, 2);
});

test('فتح المادة ما بيعملش استعلام لكل ادعاء', async () => {
  const { call, d1 } = boot();
  const claims = [];
  for (let i = 0; i < 12; i += 1) {
    claims.push({
      text: 'ادعاء رقم ' + i,
      status: i % 2 ? 'verified' : 'unverified',
      evidence: [
        { source_url: 'https://example.com/' + i, excerpt: 'دليل ' + i, stance: 'supports' },
        { source_url: 'https://example.com/b' + i, excerpt: 'دليل تاني ' + i, stance: 'neutral' },
      ],
    });
  }
  const created = await call('POST', '/api/radar/intake', { ...MATERIAL, claims });
  assert.equal(created.status, 201);
  assert.equal(created.json.claims, 12);
  assert.equal(created.json.evidence, 24);

  d1.prepared = 0;
  const one = await call('GET', '/api/radar/' + created.json.id);
  assert.equal(one.status, 200);
  assert.equal(one.json.claims.length, 12);
  assert.equal(one.json.claims.reduce((n, c) => n + c.evidence.length, 0), 24);
  assert.equal(one.json.claims[0].evidence[0].stance, 'supports');
  assert.ok(d1.prepared <= 6, 'عدد الاستعلامات في فتح المادة: ' + d1.prepared + ' (لازم يفضل ثابت مهما زادت الادعاءات)');
});

test('الجلسة إلزامية والصلاحية ممنوعة للمشاهد', async () => {
  const { db, call } = boot();
  const noAuth = await worker.fetch(new Request('https://mersad.test/api/radar/intake', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(MATERIAL),
  }), { DB: new D1(db) }, {});
  assert.equal(noAuth.status, 401);

  db.prepare("INSERT INTO users (email,name,role,active) VALUES ('v@mersad.test','مشاهد','viewer',1)").run();
  db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)')
    .run(sha256('cd34'.repeat(16)), 2, new Date(Date.now() + 86400000).toISOString());
  const res = await worker.fetch(new Request('https://mersad.test/api/radar/intake', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + 'cd34'.repeat(16), 'content-type': 'application/json' },
    body: JSON.stringify(MATERIAL),
  }), { DB: new D1(db) }, {});
  assert.equal(res.status, 403);
});
