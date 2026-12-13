// واجهة HTTP بلا أي اعتماديات خارجية (node:http + node:sqlite).
import http from 'node:http';
import crypto from 'node:crypto';
import { openDb } from '../lib/db.js';
import * as svc from '../lib/service.js';
import { hashPassword, verifyPassword } from '../lib/auth.js';
import * as ed from '../lib/editorial.js';
import * as lo from '../lib/local.js';
import * as au from '../lib/audience.js';
import * as li from '../lib/listening.js';
import * as se from '../lib/sentiment.js';
import * as pr from '../lib/production.js';
import * as ti from '../lib/timing.js';
import * as ri from '../lib/rights.js';
import * as cb from '../lib/collab.js';
import * as wn from '../lib/warnings.js';
import * as kg from '../lib/graph.js';
import * as fo from '../lib/forensics.js';
import * as gp from '../lib/gaps.js';
import * as fu from '../lib/followups.js';
import * as iv from '../lib/investigations.js';
import * as tw from '../lib/tower.js';
import * as lc from '../lib/licensing.js';
import * as dx from '../lib/distribution.js';
import * as ax from '../lib/accessibility.js';
import * as sy from '../lib/syndication.js';

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(db, userId, ttlHours = 24) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    hashToken(token),
    userId,
    expires
  );
  return token;
}

function authFromReq(db, req) {
  const header = req.headers.authorization || '';
  const m = header.match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (!m) return null;
  const tokenHash = hashToken(m[1]);
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.active, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`
    )
    .get(tokenHash);
  if (!row || !row.active) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return { user: row, tokenHash };
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function statusFor(message) {
  if (/invalid credentials|authentication required/.test(message)) return 401;
  if (/not found/.test(message)) return 404;
  if (/cannot approve|cannot publish|role |not allowed/.test(message)) return 403;
  if (/approval required|frozen|draft only|not active|scheduling disabled|immutable|append-only|UNIQUE|CHECK/.test(message))
    return 409;
  return 400;
}

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, active: u.active });

export function createServer({ db }) {
  const routes = [
    ['GET', /^\/api\/health$/, { open: true }, () => ({
      status: 200,
      body: {
        ok: true,
        db: 'sqlite',
        counts: {
          users: db.prepare('SELECT count(*) AS n FROM users').get().n,
          destinations: db.prepare('SELECT count(*) AS n FROM destinations').get().n,
          sources: db.prepare('SELECT count(*) AS n FROM sources').get().n,
          items: db.prepare('SELECT count(*) AS n FROM content_items').get().n,
          alerts: db.prepare('SELECT count(*) AS n FROM alerts').get().n,
          audit: db.prepare('SELECT count(*) AS n FROM audit_log').get().n,
        },
      },
    })],

    // الجلسات
    ['POST', /^\/api\/sessions$/, { open: true }, (c) => {
      const email = String(c.body.email || '').trim().toLowerCase();
      const password = String(c.body.password || '');
      const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
      if (!user || !user.active || !verifyPassword(user.password_hash, password)) {
        throw new Error('invalid credentials');
      }
      const token = createSession(db, user.id);
      svc.audit(db, user.email, 'auth.login', 'users', user.id, null);
      return { status: 200, body: { token, user: publicUser(user) } };
    }],
    ['DELETE', /^\/api\/sessions$/, {}, (c) => {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(c.tokenHash);
      svc.audit(db, c.user.email, 'auth.logout', 'users', c.user.id, null);
      return { status: 200, body: { ok: true } };
    }],
    // التهيئة الأولى: تُقبل مرة واحدة فقط، وبرمز تهيئة، وعندما لا يكون للمالك كلمة سر بعد.
    ['POST', /^\/api\/setup$/, { open: true }, (c) => {
      const expected = process.env.MIRSAD_SETUP_TOKEN || '';
      if (!expected) throw new Error('setup is disabled: MIRSAD_SETUP_TOKEN is not set');
      const given = String(c.body.token || '');
      const same = given.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
      if (!same) throw new Error('invalid setup token');
      const ownerEmail = String(c.body.email || '').trim().toLowerCase();
      const owner = db.prepare("SELECT * FROM users WHERE lower(email) = ? AND role = 'owner'").get(ownerEmail);
      if (!owner) throw new Error('owner not found');
      if (owner.password_hash) throw new Error('owner already has a password');
      const hash = hashPassword(String(c.body.password || ''));
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, owner.id);
      svc.audit(db, owner.email, 'auth.setup', 'users', owner.id, null);
      return { status: 200, body: { ok: true } };
    }],
    ['GET', /^\/api\/me$/, {}, (c) => ({ status: 200, body: { user: publicUser(c.user) } })],

    // المستخدمون (المالك فقط)
    ['GET', /^\/api\/users$/, { role: ['owner'] }, () => ({
      status: 200,
      body: { users: db.prepare('SELECT id, email, name, role, active, created_at FROM users ORDER BY id').all() },
    })],
    ['POST', /^\/api\/users$/, { role: ['owner'] }, (c) => {
      const { email, name, role = 'editor', password } = c.body;
      if (!email || !password) throw new Error('email and password are required');
      const id = svc.createUser(db, { email, name: name || email, role, passwordHash: hashPassword(password) });
      return { status: 201, body: { id } };
    }],
    ['POST', /^\/api\/users\/(\d+)\/password$/, {}, (c) => {
      const target = Number(c.params[0]);
      if (c.user.role !== 'owner' && c.user.id !== target) throw new Error('role not allowed');
      const hash = hashPassword(String(c.body.password || ''));
      const r = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, target);
      if (r.changes !== 1) throw new Error('user not found');
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target);
      svc.audit(db, c.user.email, 'auth.password', 'users', target, null);
      return { status: 200, body: { ok: true } };
    }],

    // الوجهات
    ['GET', /^\/api\/destinations$/, {}, () => ({ status: 200, body: { destinations: svc.listDestinations(db) } })],
    ['POST', /^\/api\/destinations$/, { role: ['owner'] }, (c) => ({
      status: 201,
      body: { id: svc.createDestination(db, c.user.email, c.body) },
    })],

    // المحتوى
    ['GET', /^\/api\/items$/, {}, (c) => {
      const status = c.url.searchParams.get('status');
      const rows = status
        ? db.prepare('SELECT * FROM content_items WHERE status = ? ORDER BY id DESC LIMIT 200').all(status)
        : db.prepare('SELECT * FROM content_items ORDER BY id DESC LIMIT 200').all();
      return { status: 200, body: { items: rows } };
    }],
    ['POST', /^\/api\/items$/, {}, (c) => ({ status: 201, body: { id: svc.createItem(db, c.user.id, c.body) } })],
    ['PATCH', /^\/api\/items\/(\d+)$/, {}, (c) => ({
      status: 200,
      body: { version: svc.updateItem(db, c.user.id, Number(c.params[0]), c.body) },
    })],
    ['POST', /^\/api\/items\/(\d+)\/submit$/, {}, (c) => {
      svc.submitForApproval(db, c.user.id, Number(c.params[0]));
      return { status: 200, body: { ok: true } };
    }],
    ['POST', /^\/api\/items\/(\d+)\/decisions$/, {}, (c) => {
      svc.decide(db, c.user.id, Number(c.params[0]), c.body);
      return { status: 200, body: { ok: true } };
    }],
    ['POST', /^\/api\/items\/(\d+)\/publish$/, {}, (c) => ({
      status: 201,
      body: { postId: svc.publish(db, c.user.id, Number(c.params[0]), c.body) },
    })],
    ['POST', /^\/api\/items\/(\d+)\/queue$/, {}, (c) => ({
      status: 201,
      body: { queueId: svc.enqueue(db, c.user.id, Number(c.params[0]), c.body.destinationId, c.body.runAt) },
    })],


    // الذكاء التحريري — رادار القصص
    ['GET', /^\/api\/topics$/, {}, (c) => ({ status: 200, body: { topics: ed.listTopics(db, { status: c.url.searchParams.get('status') }) } })],
    ['POST', /^\/api\/topics$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.createTopic(db, c.user.id, c.body) } })],
    ['GET', /^\/api\/topics\/(\d+)$/, {}, (c) => ({ status: 200, body: ed.topicDetail(db, Number(c.params[0])) })],
    ['POST', /^\/api\/topics\/(\d+)\/items$/, { role: ['owner', 'editor'] }, (c) => { ed.linkItemToTopic(db, c.user.id, Number(c.params[0]), Number(c.body.itemId)); return { status: 201, body: { ok: true } }; }],
    ['POST', /^\/api\/topics\/(\d+)\/snapshot$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: { ...ed.snapshotTopic(db, Number(c.params[0]), Number(c.body.windowHours || 24)), ...ed.computeTrend(db, Number(c.params[0])) } })],
    ['POST', /^\/api\/topics\/refresh$/, { role: ['owner', 'editor'] }, () => ({ status: 200, body: { refreshed: ed.refreshTopics(db) } })],
    // ذكاء المصادر
    ['GET', /^\/api\/sources\/leaderboard$/, {}, () => ({ status: 200, body: { sources: ed.sourceLeaderboard(db, 30) } })],
    ['GET', /^\/api\/sources\/(\d+)\/profile$/, {}, (c) => ({ status: 200, body: ed.sourceProfile(db, Number(c.params[0])) })],
    ['POST', /^\/api\/sources\/(\d+)\/events$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.recordSourceEvent(db, c.user.id, Number(c.params[0]), c.body) } })],
    ['POST', /^\/api\/source-relations$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.addSourceRelation(db, c.user.id, c.body) } })],
    // مدقق الادعاءات
    ['GET', /^\/api\/claims$/, {}, (c) => ({ status: 200, body: { claims: ed.listClaims(db, { status: c.url.searchParams.get('status'), itemId: c.url.searchParams.get('itemId') ? Number(c.url.searchParams.get('itemId')) : null }) } })],
    ['POST', /^\/api\/claims$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.addClaim(db, c.user.id, c.body) } })],
    ['POST', /^\/api\/items\/(\d+)\/claims$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: ed.extractClaims(db, c.user.id, Number(c.params[0])) })],
    ['GET', /^\/api\/claims\/(\d+)$/, {}, (c) => ({ status: 200, body: ed.claimDetail(db, Number(c.params[0])) })],
    ['POST', /^\/api\/claims\/(\d+)\/evidence$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.addEvidence(db, c.user.id, Number(c.params[0]), c.body) } })],
    ['POST', /^\/api\/claims\/(\d+)\/review$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: ed.reviewClaim(db, c.user.id, Number(c.params[0]), c.body) })],
    // عقل التحرير
    ['GET', /^\/api\/brands\/([^/]+)\/style$/, {}, (c) => ({ status: 200, body: { style: ed.getBrandStyle(db, decodeURIComponent(c.params[0])) } })],
    ['PUT', /^\/api\/brands\/([^/]+)\/style$/, { role: ['owner'] }, (c) => ({ status: 200, body: { style: ed.setBrandStyle(db, c.user.id, decodeURIComponent(c.params[0]), c.body) } })],
    ['POST', /^\/api\/terminology\/check$/, {}, (c) => ({ status: 200, body: ed.checkTerminology(db, String(c.body.brand || ''), String(c.body.text || '')) })],

    // Editorial intelligence - story radar
    ['GET', /^\/api\/topics$/, {}, (c) => ({ status: 200, body: { topics: ed.listTopics(db, { status: c.url.searchParams.get('status') }) } })],
    ['POST', /^\/api\/topics$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.createTopic(db, c.user.id, c.body) } })],
    ['GET', /^\/api\/topics\/(\d+)$/, {}, (c) => ({ status: 200, body: ed.topicDetail(db, Number(c.params[0])) })],
    ['POST', /^\/api\/topics\/(\d+)\/items$/, { role: ['owner', 'editor'] }, (c) => { ed.linkItemToTopic(db, c.user.id, Number(c.params[0]), Number(c.body.itemId)); return { status: 201, body: { ok: true } }; }],
    ['POST', /^\/api\/topics\/(\d+)\/snapshot$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: { ...ed.snapshotTopic(db, Number(c.params[0]), Number(c.body.windowHours || 24)), ...ed.computeTrend(db, Number(c.params[0])) } })],
    ['POST', /^\/api\/topics\/refresh$/, { role: ['owner', 'editor'] }, () => ({ status: 200, body: { refreshed: ed.refreshTopics(db) } })],
    // Source intelligence
    ['GET', /^\/api\/sources\/leaderboard$/, {}, () => ({ status: 200, body: { sources: ed.sourceLeaderboard(db, 30) } })],
    ['GET', /^\/api\/sources\/(\d+)\/profile$/, {}, (c) => ({ status: 200, body: ed.sourceProfile(db, Number(c.params[0])) })],
    ['POST', /^\/api\/sources\/(\d+)\/events$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.recordSourceEvent(db, c.user.id, Number(c.params[0]), c.body) } })],
    ['POST', /^\/api\/source-relations$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.addSourceRelation(db, c.user.id, c.body) } })],
    // Claim checker
    ['GET', /^\/api\/claims$/, {}, (c) => ({ status: 200, body: { claims: ed.listClaims(db, { status: c.url.searchParams.get('status'), itemId: c.url.searchParams.get('itemId') ? Number(c.url.searchParams.get('itemId')) : null }) } })],
    ['POST', /^\/api\/claims$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.addClaim(db, c.user.id, c.body) } })],
    ['POST', /^\/api\/items\/(\d+)\/claims$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: ed.extractClaims(db, c.user.id, Number(c.params[0])) })],
    ['GET', /^\/api\/claims\/(\d+)$/, {}, (c) => ({ status: 200, body: ed.claimDetail(db, Number(c.params[0])) })],
    ['POST', /^\/api\/claims\/(\d+)\/evidence$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: { id: ed.addEvidence(db, c.user.id, Number(c.params[0]), c.body) } })],
    ['POST', /^\/api\/claims\/(\d+)\/review$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: ed.reviewClaim(db, c.user.id, Number(c.params[0]), c.body) })],
    // Editorial brain
    ['GET', /^\/api\/brands\/([^/]+)\/style$/, {}, (c) => ({ status: 200, body: { style: ed.getBrandStyle(db, decodeURIComponent(c.params[0])) } })],
    ['PUT', /^\/api\/brands\/([^/]+)\/style$/, { role: ['owner'] }, (c) => ({ status: 200, body: { style: ed.setBrandStyle(db, c.user.id, decodeURIComponent(c.params[0]), c.body) } })],
    ['POST', /^\/api\/terminology\/check$/, {}, (c) => ({ status: 200, body: ed.checkTerminology(db, String(c.body.brand || ''), String(c.body.text || '')) })],

    // التنبيهات وسجل التدقيق
    // Local journalism - citizen reports
    ['GET', /^\/api\/reports$/, {}, (c) => ({ status: 200, body: { reports: lo.listReports(db, { status: c.url.searchParams.get('status'), area: c.url.searchParams.get('area') }) } })],
    ['POST', /^\/api\/reports$/, {}, (c) => ({ status: 201, body: lo.createReport(db, c.user.id, c.body) })],
    ['POST', /^\/api\/reports\/(\d+)\/media$/, {}, (c) => ({ status: 201, body: { id: lo.addReportMedia(db, c.user.id, Number(c.params[0]), c.body) } })],
    ['POST', /^\/api\/reports\/(\d+)\/review$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: lo.reviewReport(db, c.user.id, Number(c.params[0]), c.body) })],
    // Public service tracker
    ['GET', /^\/api\/issues$/, {}, (c) => { const q = c.url.searchParams; return { status: 200, body: { issues: lo.listIssues(db, { status: q.get('status'), kind: q.get('kind'), area: q.get('area') }) } }; }],
    ['POST', /^\/api\/issues$/, {}, (c) => ({ status: 201, body: { id: lo.createIssue(db, c.user.id, c.body) } })],
    ['GET', /^\/api\/issues\/(\d+)$/, {}, (c) => ({ status: 200, body: lo.issueDetail(db, Number(c.params[0])) })],
    ['POST', /^\/api\/issues\/(\d+)\/updates$/, {}, (c) => ({ status: 201, body: { id: lo.addIssueUpdate(db, c.user.id, Number(c.params[0]), c.body) } })],
    // Local pulse
    ['GET', /^\/api\/local\/pulse$/, {}, (c) => { const q = c.url.searchParams; return { status: 200, body: lo.localPulse(db, { lat: Number(q.get('lat')), lon: Number(q.get('lon')), radiusKm: Number(q.get('radius') || 25), days: Number(q.get('days') || 7) }) }; }],

    // Audience intelligence - comment intelligence
    ['GET', /^\/api\/comments$/, {}, (c) => { const q = c.url.searchParams; return { status: 200, body: { comments: au.listComments(db, { page: q.get('page'), category: q.get('category'), limit: Number(q.get('limit') || 100) }) } }; }],
    ['GET', /^\/api\/comments\/stats$/, {}, (c) => ({ status: 200, body: au.commentStats(db, { page: c.url.searchParams.get('page') }) })],
    ['POST', /^\/api\/comments\/ingest$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: au.ingestComments(db, c.user.id, String(c.body.pageKey || ''), c.body.payload || c.body) })],
    ['POST', /^\/api\/comments\/(\d+)\/category$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: au.setCommentCategory(db, c.user.id, Number(c.params[0]), String(c.body.category || '')) })],


    // Audience intelligence - metrics
    ['GET', /^\/api\/audience\/summary$/, {}, (c) => { const q = c.url.searchParams; return { status: 200, body: au.audienceSummary(db, { page: q.get('page'), metric: q.get('metric') }) }; }],
    ['POST', /^\/api\/audience\/ingest$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: au.ingestInsights(db, c.user.id, String(c.body.pageKey || ''), c.body.payload || {}) })],


    // Social listening on the local corpus
    ['GET', /^\/api\/listening\/emerging$/, {}, (c) => { const q = c.url.searchParams; return { status: 200, body: li.emergingTopics(db, { page: q.get('page'), days: Number(q.get('days') || 7), minCount: Number(q.get('min') || 3), limit: Number(q.get('limit') || 20) }) }; }],
    ['GET', /^\/api\/listening\/questions$/, {}, (c) => { const q = c.url.searchParams; return { status: 200, body: li.audienceQuestions(db, { page: q.get('page'), days: Number(q.get('days') || 30), limit: Number(q.get('limit') || 20) }) }; }],


    // Trend sentiment (rule signal + human review)
    ['POST', /^\/api\/sentiment\/run$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: se.runSentiment(db, c.user.id, { page: c.body.page || null, limit: Number(c.body.limit || 500) }) })],
    ['GET', /^\/api\/sentiment\/summary$/, {}, (c) => { const q = c.url.searchParams; return { status: 200, body: se.sentimentSummary(db, { page: q.get('page'), minConfidence: Number(q.get('minConfidence') || 0) }) }; }],
    ['POST', /^\/api\/comments\/(\d+)\/sentiment$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: se.reviewSentiment(db, c.user.id, Number(c.params[0]), c.body) })],


    // One story, multi content
    ['POST', /^\/api\/items\/(\d+)\/repurpose$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: pr.repurposeItem(db, c.user.id, Number(c.params[0]), { kinds: c.body.kinds || null, brand: c.body.brand || null }) })],
    ['GET', /^\/api\/items\/(\d+)\/package$/, {}, (c) => ({ status: 200, body: pr.packageFor(db, Number(c.params[0])) })],
    ['GET', /^\/api\/items\/(\d+)\/assets$/, {}, (c) => ({ status: 200, body: { assets: ri.assetsFor(db, Number(c.params[0])), gate: ri.publishGate(db, Number(c.params[0])) } })],
    ['POST', /^\/api\/items\/(\d+)\/assets$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: ri.addAsset(db, c.user.id, Number(c.params[0]), c.body) })],
    ['GET', /^\/api\/rights\/expiring$/, {}, (c) => ({ status: 200, body: { days: Number(c.url.searchParams.get('days') || 30), assets: ri.expiringSoon(db, Number(c.url.searchParams.get('days') || 30)) } })],
    ['GET', /^\/api\/items\/(\d+)\/collab$/, {}, (c) => ({ status: 200, body: { assignments: cb.assignmentsFor(db, Number(c.params[0])), comments: cb.commentsFor(db, Number(c.params[0])), activity: cb.activityFor(db, Number(c.params[0])) } })],
    ['POST', /^\/api\/items\/(\d+)\/assignments$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: cb.assign(db, c.user.id, Number(c.params[0]), { assignee: Number(c.body.assignee), note: c.body.note || null, dueOn: c.body.due_on || null }) })],
    ['POST', /^\/api\/assignments\/(\d+)\/close$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: cb.closeAssignment(db, c.user.id, Number(c.params[0]), c.body.status || 'done') })],
    ['POST', /^\/api\/items\/(\d+)\/comments$/, {}, (c) => ({ status: 201, body: cb.comment(db, c.user.id, Number(c.params[0]), { body: c.body.body, kind: c.body.kind || 'note' }) })],
    ['POST', /^\/api\/comments\/(\d+)\/resolve$/, {}, (c) => ({ status: 200, body: cb.resolveComment(db, c.user.id, Number(c.params[0])) })],
    ['GET', /^\/api\/work\/mine$/, {}, (c) => ({ status: 200, body: cb.myWork(db, c.user.id) })],
    ['GET', /^\/api\/warnings$/, {}, (c) => ({ status: 200, body: { warnings: wn.listWarnings(db, { status: c.url.searchParams.get('status') || 'pending_review' }), accuracy: wn.accuracy(db) } })],
    ['GET', /^\/api\/warnings\/accuracy$/, {}, () => ({ status: 200, body: wn.accuracy(db) })],
    ['GET', /^\/api\/warnings\/(\d+)\/evidence$/, {}, (c) => ({ status: 200, body: { evidence: wn.evidenceFor(db, Number(c.params[0])) } })],
    ['POST', /^\/api\/topics\/(\d+)\/warn$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: wn.raise(db, c.user.id, Number(c.params[0]), { windowHours: Number(c.body.window_hours || 24) }) })],
    ['POST', /^\/api\/warnings\/(\d+)\/review$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: wn.review(db, c.user.id, Number(c.params[0]), { decision: c.body.decision, note: c.body.note || null }) })],
    ['POST', /^\/api\/entities$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: kg.addEntity(db, c.user.id, c.body) })],
    ['POST', /^\/api\/entities\/merge$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: kg.mergeEntities(db, c.user.id, Number(c.body.keep_id), Number(c.body.drop_id)) })],
    ['GET', /^\/api\/entities\/(\d+)$/, {}, (c) => ({ status: 200, body: kg.neighbors(db, Number(c.params[0])) })],
    ['POST', /^\/api\/entities\/link$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: kg.link(db, c.user.id, Number(c.body.from_id), Number(c.body.to_id), c.body.kind, { evidenceUrl: c.body.evidence_url || null, evidenceItemId: c.body.evidence_item_id ? Number(c.body.evidence_item_id) : null, note: c.body.note || null }) })],
    ['POST', /^\/api\/items\/(\d+)\/mentions$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: kg.extractMentions(db, c.user.id, Number(c.params[0])) })],
    ['GET', /^\/api\/items\/(\d+)\/mentions$/, {}, (c) => ({ status: 200, body: { mentions: kg.mentionsFor(db, Number(c.params[0])) } })],
    ['POST', /^\/api\/forensics$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: fo.analyze(db, c.user.id, { itemId: c.body.item_id ? Number(c.body.item_id) : null, filePath: c.body.file_path }) })],
    ['GET', /^\/api\/forensics\/(\d+)$/, {}, (c) => ({ status: 200, body: fo.report(db, Number(c.params[0])) })],
    ['GET', /^\/api\/forensics\/(\d+)\/integrity$/, {}, (c) => ({ status: 200, body: fo.integrity(db, Number(c.params[0])) })],
    ['GET', /^\/api\/gaps$/, {}, (c) => ({ status: 200, body: { gaps: gp.listGaps(db, { status: c.url.searchParams.get('status') || 'open' }) } })],
    ['POST', /^\/api\/gaps\/detect$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: gp.detect(db, c.user.id, { windowHours: Number(c.body.window_hours || 24) }) })],
    ['POST', /^\/api\/gaps\/(\d+)\/convert$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: gp.convert(db, c.user.id, Number(c.params[0]), { status: c.body.status || 'converted' }) })],
    ['GET', /^\/api\/followups$/, {}, (c) => ({ status: 200, body: { tasks: fu.listTasks(db, { status: c.url.searchParams.get('status') || 'open', itemId: c.url.searchParams.get('item_id') ? Number(c.url.searchParams.get('item_id')) : null }) } })],
    ['POST', /^\/api\/items\/(\d+)\/followups$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: fu.generate(db, c.user.id, { itemId: Number(c.params[0]), gapId: c.body.gap_id ? Number(c.body.gap_id) : null, event: c.body.event || null, eventRef: c.body.event_ref || null, body: c.body.body || null, kind: c.body.kind || null }) })],
    ['POST', /^\/api\/followups\/(\d+)\/assign$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: fu.assignTask(db, c.user.id, Number(c.params[0]), { assignee: Number(c.body.assignee), dueOn: c.body.due_on || null }) })],
    ['POST', /^\/api\/followups\/(\d+)\/advance$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: fu.advance(db, c.user.id, Number(c.params[0]), { to: c.body.to, response: c.body.response || null }) })],
    ['GET', /^\/api\/cases$/, {}, (c) => ({ status: 200, body: { cases: iv.listCases(db, c.user.id) } })],
    ['POST', /^\/api\/cases$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: iv.createCase(db, c.user.id, c.body) })],
    ['GET', /^\/api\/cases\/(\d+)$/, {}, (c) => ({ status: 200, body: iv.caseDetail(db, c.user.id, Number(c.params[0])) })],
    ['POST', /^\/api\/cases\/(\d+)\/members$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: iv.addMember(db, c.user.id, Number(c.params[0]), Number(c.body.user_id), c.body.role || 'collaborator') })],
    ['POST', /^\/api\/cases\/(\d+)\/evidence$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: iv.addEvidence(db, c.user.id, Number(c.params[0]), c.body) })],
    ['POST', /^\/api\/cases\/(\d+)\/questions$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: iv.addQuestion(db, c.user.id, Number(c.params[0]), c.body) })],
    ['POST', /^\/api\/cases\/(\d+)\/questions\/(\d+)\/answer$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: iv.answerQuestion(db, c.user.id, Number(c.params[0]), Number(c.params[1]), c.body) })],
    ['POST', /^\/api\/cases\/(\d+)\/timeline$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: iv.addTimeline(db, c.user.id, Number(c.params[0]), c.body) })],
    ['GET', /^\/api\/cases\/(\d+)\/access-log$/, { role: ['owner', 'editor'] }, (c) => ({ status: 200, body: { log: iv.accessLog(db, c.user.id, Number(c.params[0])) } })],
    ['GET', /^\/api\/tower$/, {}, () => ({ status: 200, body: tw.tower(db) })],

    // ترخيص المحتوى للخارج: طلب، قرار، واستخدام لا يمر بلا فحص.
    ['GET', /^\/api\/licenses$/, {}, () => ({ status: 200, body: lc.summary(db) })],
    ['GET', /^\/api\/licenses\/renewals$/, {}, (c) => ({ status: 200, body: { renewals: lc.renewals(db, Number(c.url.searchParams.get('days') || 30)) } })],
    ['POST', /^\/api\/licenses$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: lc.createRequest(db, c.user.id, c.body) })],
    ['POST', /^\/api\/licenses\/(\d+)\/decide$/, { role: ['owner'] }, (c) => ({ status: 200, body: lc.decide(db, c.user.id, Number(c.params[0]), c.body) })],
    ['POST', /^\/api\/licenses\/(\d+)\/use$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: lc.recordUsage(db, c.user.id, Number(c.params[0]), c.body) })],

    // محرك التوزيع: يجهّز ويوقف، ولا ينشر.
    ['GET', /^\/api\/distribution$/, {}, () => ({ status: 200, body: dx.summary(db) })],
    ['GET', /^\/api\/distribution\/report$/, {}, (c) => ({ status: 200, body: dx.report(db, { from: c.url.searchParams.get('from'), to: c.url.searchParams.get('to') }) })],
    ['POST', /^\/api\/distribution\/enqueue$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: dx.enqueue(db, c.user.id, Number(c.body.item_id), Number(c.body.destination_id), { scheduledFor: c.body.scheduled_for || null }) })],
    ['POST', /^\/api\/distribution\/run$/, { role: ['owner'] }, (c) => ({ status: 200, body: dx.runDue(db, c.user.id) })],

    // الإتاحة: تقرير لكل خبر، ومسودات تحتاج مراجعة.
    ['GET', /^\/api\/accessibility\/(\d+)$/, {}, (c) => ({ status: 200, body: ax.itemReport(db, Number(c.params[0])) })],
    ['POST', /^\/api\/accessibility\/(\d+)\/analyze$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: ax.analyzeItem(db, c.user.id, Number(c.params[0]), c.body || {}) })],
    ['POST', /^\/api\/accessibility\/(\d+)\/alt-text$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: ax.draftAltText(db, c.user.id, Number(c.params[0]), c.body) })],
    ['POST', /^\/api\/accessibility\/(\d+)\/subtitle$/, { role: ['owner', 'editor'] }, (c) => ({ status: 201, body: ax.draftSubtitle(db, c.user.id, Number(c.params[0]), c.body) })],

    // التوزيع المشترك: تغذية لكل شريك، وتسليم مطفأ.
    ['GET', /^\/api\/syndication$/, {}, () => ({ status: 200, body: sy.summary(db) })],
    ['POST', /^\/api\/syndication\/partners$/, { role: ['owner'] }, (c) => ({ status: 201, body: sy.addPartner(db, c.user.id, c.body) })],
    ['GET', /^\/api\/syndication\/feed$/, { open: true }, (c) => {
      const auth = sy.authenticate(db, c.req.headers['x-api-key'] || c.url.searchParams.get('key') || '');
      if (!auth.ok) return { status: 401, body: { error: auth.reason } };
      const out = sy.feed(db, { partnerId: auth.partner.id, limit: Number(c.url.searchParams.get('limit') || 20) });
      return { status: 200, body: out };
    }],


    // Best time predictor (real comment engagement by hour)
    ['GET', /^\/api\/timing\/best$/, {}, (c) => { const q = c.url.searchParams; return { status: 200, body: ti.engagementByHour(db, { page: q.get('page'), days: Number(q.get('days') || 28) }) }; }],

    ['GET', /^\/api\/alerts$/, {}, () => ({ status: 200, body: { alerts: svc.recentAlerts(db, 50) } })],
    ['GET', /^\/api\/audit\/([a-z_]+)\/([^/]+)$/, {}, (c) => ({
      status: 200,
      body: { entries: svc.auditTrail(db, c.params[0], c.params[1]) },
    })],
  ];

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      const payload = JSON.stringify(body);
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(payload);
    };
    const route = routes.find(([method, re]) => method === req.method && re.test(url.pathname));
    if (!route) return send(404, { error: 'not found' });
    const [, re, opts, handler] = route;

    let user = null;
    let tokenHash = null;
    if (!opts.open) {
      const auth = authFromReq(db, req);
      if (!auth) return send(401, { error: 'authentication required' });
      user = auth.user;
      tokenHash = auth.tokenHash;
      if (opts.role && !opts.role.includes(user.role)) return send(403, { error: `role ${user.role} not allowed` });
    }

    try {
      const body = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) ? await readBody(req) : {};
      const params = url.pathname.match(re).slice(1).map(decodeURIComponent);
      const out = handler({ req, url, body, user, tokenHash, params });
      send(out.status, out.body);
    } catch (err) {
      send(statusFor(err.message), { error: err.message });
    }
  });
}

if (process.argv[1] && process.argv[1].endsWith('server.js')) {
  const file = process.env.MIRSAD_DB || new URL('../data/mersad.db', import.meta.url).pathname;
  const db = openDb(file);
  const port = Number(process.env.PORT || 8787);
  // المحلي افتراضيًا: القاعدة دي على جهاز المالك، ومفيش سبب تبقى مفتوحة على الشبكة.
  // لو محتاج تفتحها لجهاز تاني على نفس الشبكة، حدّد MIRSAD_API_HOST صراحةً.
  const host = process.env.MIRSAD_API_HOST || '127.0.0.1';
  const server = createServer({ db }).listen(port, host, () => {
    const addr = server.address();
    console.log(JSON.stringify({ listening: addr.port, host: addr.address, db: file }));
  });
  server.on('error', (err) => {
    console.error(JSON.stringify({ listen_failed: err.message, host, port }));
    process.exit(1);
  });
}
