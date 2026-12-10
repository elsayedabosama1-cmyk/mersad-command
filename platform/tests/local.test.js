import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';
import * as lo from '../lib/local.js';

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const u = db.prepare("INSERT INTO users (email, name, role) VALUES ('e@x.y','E','editor')").run();
  return { db, uid: Number(u.lastInsertRowid) };
}

test('citizen report: stored as received, published only after a human review with a note', () => {
  const { db, uid } = fresh();
  const r = lo.createReport(db, uid, { channel: 'whatsapp', text: 'مياه الصرف تغرق شارع الترعة منذ يومين', lat: 30.97, lon: 31.16, placeLabel: 'المحلة' });
  assert.match(r.ref, /^RPT-/);
  assert.equal(lo.listReports(db, {})[0].status, 'received');
  assert.throws(() => lo.reviewReport(db, uid, r.id, { decision: 'verified' }), /review note/);
  assert.equal(lo.reviewReport(db, uid, r.id, { decision: 'verified', note: 'تأكدنا ميدانياً' }).status, 'verified');
  const row = db.prepare('SELECT reviewed_by, reviewed_at FROM citizen_reports WHERE id = ?').get(r.id);
  assert.equal(row.reviewed_by, uid);
  assert.ok(row.reviewed_at);
});

test('media needs a real url and is attached to the report', () => {
  const { db, uid } = fresh();
  const r = lo.createReport(db, uid, { channel: 'web', text: 'صورة لتراكم القمامة أمام المدرسة' });
  assert.throws(() => lo.addReportMedia(db, uid, r.id, { kind: 'photo' }), /media url/);
  lo.addReportMedia(db, uid, r.id, { kind: 'photo', url: 'https://cdn.example/p1.jpg' });
  assert.equal(lo.listReports(db, {})[0].media.length, 1);
});

test('service issue: opens only from a verified report, and resolution stamps the time', () => {
  const { db, uid } = fresh();
  const r = lo.createReport(db, uid, { channel: 'sms', text: 'انقطاع الكهرباء عن الحي منذ ساعات' });
  assert.throws(() => lo.createIssue(db, uid, { kind: 'electricity', title: 'انقطاع', fromReportId: r.id }), /verified report/);
  lo.reviewReport(db, uid, r.id, { decision: 'verified', note: 'بلاغ مؤكد' });
  const id = lo.createIssue(db, uid, { kind: 'electricity', title: 'انقطاع الكهرباء', fromReportId: r.id, area: 'المحلة' });
  lo.addIssueUpdate(db, uid, id, { kind: 'response', note: 'الشركة أبلغت بموعد الإصلاح' });
  assert.equal(lo.issueDetail(db, id).issue.status, 'acknowledged');
  lo.addIssueUpdate(db, uid, id, { kind: 'resolution', note: 'عاد التيار' });
  const d = lo.issueDetail(db, id);
  assert.equal(d.issue.status, 'resolved');
  assert.ok(d.issue.resolved_at);
  lo.addIssueUpdate(db, uid, id, { kind: 'reopen', note: 'انقطع مرة أخرى' });
  assert.equal(lo.issueDetail(db, id).issue.status, 'reopened');
  assert.equal(lo.issueDetail(db, id).issue.resolved_at, null);
});

test('local pulse counts only what has coordinates and says so about news', () => {
  const { db, uid } = fresh();
  lo.createReport(db, uid, { channel: 'web', text: 'حادث في الطريق الدائري قرب المدخل', lat: 30.97, lon: 31.16 });
  lo.createReport(db, uid, { channel: 'web', text: 'بلاغ بلا موقع جغرافي على الإطلاق' });
  const id = lo.createIssue(db, uid, { kind: 'roads', title: 'حفرة كبيرة', lat: 30.98, lon: 31.17, area: 'المحلة' });
  lo.addIssueUpdate(db, uid, id, { kind: 'response', note: 'تم التبليغ' });
  const pulse = lo.localPulse(db, { lat: 30.97, lon: 31.16, radiusKm: 5, days: 30 });
  assert.equal(pulse.reports.total, 1);
  assert.equal(pulse.issues.total, 1);
  assert.equal(pulse.issues.open, 1);
  assert.equal(pulse.issues.byKind.roads, 1);
  assert.equal(pulse.news.geoTagged, 0);
  assert.throws(() => lo.localPulse(db, {}), /lat and lon/);
});
