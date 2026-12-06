// واجهة HTTP بلا أي اعتماديات خارجية (node:http + node:sqlite).
import http from 'node:http';
import crypto from 'node:crypto';
import { openDb } from '../lib/db.js';
import * as svc from '../lib/service.js';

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

function userFromReq(db, req) {
  const header = req.headers.authorization || '';
  const m = header.match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (!m) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.active, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`
    )
    .get(hashToken(m[1]));
  if (!row || !row.active) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return row;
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
  if (/not found/.test(message)) return 404;
  if (/cannot approve|cannot publish|role /.test(message)) return 403;
  if (/approval required|frozen|draft only|not active|scheduling disabled|immutable|append-only|UNIQUE|CHECK/.test(message))
    return 409;
  return 400;
}

export function createServer({ db }) {
  const routes = [
    ['GET', /^\/api\/health$/, { open: true }, () => ({
      status: 200,
      body: {
        ok: true,
        db: 'sqlite',
        counts: {
          destinations: db.prepare('SELECT count(*) AS n FROM destinations').get().n,
          sources: db.prepare('SELECT count(*) AS n FROM sources').get().n,
          items: db.prepare('SELECT count(*) AS n FROM content_items').get().n,
          alerts: db.prepare('SELECT count(*) AS n FROM alerts').get().n,
          audit: db.prepare('SELECT count(*) AS n FROM audit_log').get().n,
        },
      },
    })],
    ['GET', /^\/api\/destinations$/, {}, () => ({ status: 200, body: { destinations: svc.listDestinations(db) } })],
    ['POST', /^\/api\/destinations$/, { role: ['owner'] }, (c) => ({
      status: 201,
      body: { id: svc.createDestination(db, c.user.email, c.body) },
    })],
    ['GET', /^\/api\/items$/, {}, (c) => {
      const status = c.url.searchParams.get('status');
      const rows = status
        ? db.prepare('SELECT * FROM content_items WHERE status = ? ORDER BY id DESC LIMIT 200').all(status)
        : db.prepare('SELECT * FROM content_items ORDER BY id DESC LIMIT 200').all();
      return { status: 200, body: { items: rows } };
    }],
    ['POST', /^\/api\/items$/, {}, (c) => ({
      status: 201,
      body: { id: svc.createItem(db, c.user.id, c.body) },
    })],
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
    ['GET', /^\/api\/alerts$/, {}, (c) => ({ status: 200, body: { alerts: svc.recentAlerts(db, 50) } })],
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
    if (!opts.open) {
      user = userFromReq(db, req);
      if (!user) return send(401, { error: 'authentication required' });
      if (opts.role && !opts.role.includes(user.role)) return send(403, { error: `role ${user.role} not allowed` });
    }

    try {
      const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : {};
      const params = url.pathname.match(re).slice(1).map(decodeURIComponent);
      const out = handler({ req, url, body, user, params });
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
  createServer({ db }).listen(port, () => {
    console.log(JSON.stringify({ listening: port, db: file }));
  });
}
