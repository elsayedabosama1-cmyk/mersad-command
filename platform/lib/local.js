// الصحافة المحلية: بلاغات المواطنين، متتبع الخدمات، النبض المحلي.
// البلاغ لا يُنشر إلا بعد تحقق بشري مُسجَّل، والنبض يُحسب من إحداثيات موجودة فعلاً.
import { audit } from './service.js';

const log = (db, actor, action, entity, entityId, detail = null) =>
  audit(db, actor, action, entity, entityId, detail == null ? null : JSON.stringify(detail));
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

const CHANNELS = ['whatsapp', 'telegram', 'web', 'facebook', 'sms', 'in_person'];
const ISSUE_KINDS = ['water', 'sanitation', 'roads', 'electricity', 'garbage', 'transport', 'other'];

export function createReport(db, actor, data = {}) {
  const text = String(data.text || '').trim();
  if (text.length < 10) throw new Error('report text is too short to act on');
  if (!CHANNELS.includes(data.channel)) throw new Error('invalid channel');
  const ref = 'RPT-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const r = db
    .prepare(
      `INSERT INTO citizen_reports (ref, channel, reporter_name, reporter_contact, text, lat, lon, place_label, captured_at)
       VALUES (?,?,?,?,?,?,?,?,?)`
    )
    .run(ref, data.channel, data.reporterName || null, data.reporterContact || null, text,
         data.lat ?? null, data.lon ?? null, data.placeLabel || null, data.capturedAt || null);
  log(db, actor, 'report.create', 'citizen_reports', r.lastInsertRowid, { channel: data.channel });
  return { id: Number(r.lastInsertRowid), ref };
}

export function addReportMedia(db, actor, reportId, { kind, url, caption = null, capturedAt = null }) {
  if (!db.prepare('SELECT id FROM citizen_reports WHERE id = ?').get(reportId)) throw new Error('report not found');
  if (!['photo', 'video', 'document', 'audio'].includes(kind)) throw new Error('invalid media kind');
  if (!url) throw new Error('media url is required');
  const r = db
    .prepare('INSERT INTO report_media (report_id, kind, url, caption, captured_at, added_by) VALUES (?,?,?,?,?,?)')
    .run(reportId, kind, url, caption, capturedAt, actor);
  log(db, actor, 'report.media', 'citizen_reports', reportId, { kind });
  return Number(r.lastInsertRowid);
}

// التحقق البشري: قرار صريح وملاحظة إلزامية، ويُسجَّل من اتخذه ومتى.
export function reviewReport(db, actor, reportId, { decision, note }) {
  const report = db.prepare('SELECT * FROM citizen_reports WHERE id = ?').get(reportId);
  if (!report) throw new Error('report not found');
  if (!['verified', 'rejected', 'needs_info'].includes(decision)) throw new Error('invalid decision');
  if (!note || String(note).trim().length < 5) throw new Error('a review note is required');
  db.prepare('UPDATE citizen_reports SET status = ?, verification = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?')
    .run(decision, String(note).trim(), actor, stamp(), reportId);
  log(db, actor, 'report.review', 'citizen_reports', reportId, { decision });
  return { status: decision };
}

export function listReports(db, { status = null, area = null, limit = 100 } = {}) {
  let sql = 'SELECT * FROM citizen_reports WHERE 1=1';
  const args = [];
  if (status) { sql += ' AND status = ?'; args.push(status); }
  if (area) { sql += ' AND place_label = ?'; args.push(area); }
  sql += ' ORDER BY id DESC LIMIT ?';
  args.push(Number(limit));
  return db.prepare(sql).all(...args).map((r) => ({
    ...r,
    media: db.prepare('SELECT id, kind, url, caption FROM report_media WHERE report_id = ?').all(r.id),
  }));
}

export function createIssue(db, actor, data = {}) {
  if (!ISSUE_KINDS.includes(data.kind)) throw new Error('invalid issue kind');
  if (!data.title) throw new Error('title is required');
  if (data.fromReportId) {
    const rep = db.prepare('SELECT id, status FROM citizen_reports WHERE id = ?').get(data.fromReportId);
    if (!rep) throw new Error('report not found');
    if (rep.status !== 'verified') throw new Error('only a verified report can open a service issue');
  }
  const r = db
    .prepare(
      `INSERT INTO service_issues (kind, title, description, area, lat, lon, severity, from_report_id, created_by)
       VALUES (?,?,?,?,?,?,?,?,?)`
    )
    .run(data.kind, data.title, data.description || '', data.area || null, data.lat ?? null, data.lon ?? null,
         data.severity || 'medium', data.fromReportId || null, actor);
  log(db, actor, 'issue.create', 'service_issues', r.lastInsertRowid, { kind: data.kind });
  return Number(r.lastInsertRowid);
}

export function addIssueUpdate(db, actor, issueId, { kind, note, url = null }) {
  const issue = db.prepare('SELECT * FROM service_issues WHERE id = ?').get(issueId);
  if (!issue) throw new Error('issue not found');
  if (!['report', 'response', 'escalation', 'resolution', 'reopen'].includes(kind)) throw new Error('invalid update kind');
  if (!note || String(note).trim().length < 3) throw new Error('note is required');
  const actorEmail = db.prepare('SELECT email FROM users WHERE id = ?').get(actor)?.email || null;
  const r = db
    .prepare('INSERT INTO service_updates (issue_id, kind, note, url, actor) VALUES (?,?,?,?,?)')
    .run(issueId, kind, String(note).trim(), url, actorEmail);
  if (kind === 'resolution') {
    db.prepare("UPDATE service_issues SET status = 'resolved', resolved_at = ? WHERE id = ?").run(stamp(), issueId);
  } else if (kind === 'reopen') {
    db.prepare("UPDATE service_issues SET status = 'reopened', resolved_at = NULL WHERE id = ?").run(issueId);
  } else if (kind === 'response' && issue.status === 'open') {
    db.prepare("UPDATE service_issues SET status = 'acknowledged', acknowledged_at = ? WHERE id = ?").run(stamp(), issueId);
  }
  log(db, actor, 'issue.update', 'service_issues', issueId, { kind });
  return Number(r.lastInsertRowid);
}

export function listIssues(db, { status = null, kind = null, area = null, limit = 100 } = {}) {
  let sql = 'SELECT * FROM service_issues WHERE 1=1';
  const args = [];
  if (status) { sql += ' AND status = ?'; args.push(status); }
  if (kind) { sql += ' AND kind = ?'; args.push(kind); }
  if (area) { sql += ' AND area = ?'; args.push(area); }
  sql += ' ORDER BY id DESC LIMIT ?';
  args.push(Number(limit));
  return db.prepare(sql).all(...args);
}

export function issueDetail(db, issueId) {
  const issue = db.prepare('SELECT * FROM service_issues WHERE id = ?').get(issueId);
  if (!issue) throw new Error('issue not found');
  const updates = db.prepare('SELECT kind, note, url, actor, at FROM service_updates WHERE issue_id = ? ORDER BY id').all(issueId);
  const daysOpen = issue.resolved_at
    ? null
    : Math.floor((Date.now() - new Date(issue.first_reported_at.replace(' ', 'T') + 'Z').getTime()) / 86400000);
  return { issue, updates, daysOpen };
}

// النبض المحلي: عدّ حقيقي داخل نصف قطر. من لا إحداثيات له لا يُحسب، ولا يُخمَّن موقعه.
const haversineKm = (aLat, aLon, bLat, bLon) => {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

export function localPulse(db, { lat, lon, radiusKm = 25, days = 7 }) {
  if (typeof lat !== 'number' || typeof lon !== 'number') throw new Error('lat and lon are required for a local pulse');
  const since = `-${Number(days)} days`;
  const within = (row) =>
    typeof row.lat === 'number' && typeof row.lon === 'number' && haversineKm(lat, lon, row.lat, row.lon) <= radiusKm;

  const reports = db.prepare("SELECT id, ref, text, lat, lon, place_label, status, received_at FROM citizen_reports WHERE received_at >= datetime('now', ?)").all(since).filter(within);
  const issues = db.prepare("SELECT id, kind, title, area, lat, lon, status, severity, first_reported_at FROM service_issues WHERE first_reported_at >= datetime('now', ?)").all(since).filter(within);
  const items = db
    .prepare("SELECT id, title, source_name, observed_at FROM content_items WHERE observed_at >= datetime('now', ?) AND source_url IS NOT NULL")
    .all(since);

  const byKind = {};
  for (const i of issues) byKind[i.kind] = (byKind[i.kind] || 0) + 1;
  const openIssues = issues.filter((i) => i.status !== 'resolved').length;
  return {
    center: { lat, lon },
    radiusKm,
    days: Number(days),
    reports: { total: reports.length, verified: reports.filter((r) => r.status === 'verified').length, items: reports },
    issues: { total: issues.length, open: openIssues, byKind, items: issues },
    // أخبار المنطقة لا تُنسب جغرافياً بلا إحداثيات، فنُعيد عدد ما رُصد في الفترة فقط ونقول ذلك صراحة.
    news: { recent: items.length, geoTagged: 0, note: 'items carry no coordinates; not attributed to the area' },
  };
}
