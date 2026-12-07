// مكتب التحقيقات: الوصول بعضوية القضية، وكل قراءة تُسجَّل، والمصادر المحمية لا تُسرَّب في القوائم.
// «اتهام» و«حقيقة مؤكدة» حقلان مختلفان: لا نرفع اتهاماً إلى حقيقة بلا دليل مسجّل.
import * as ev from './events.js';

function logAccess(db, caseId, userId, action, allowed) {
  db.prepare('INSERT INTO investigation_access_log (case_id, user_id, action, allowed) VALUES (?,?,?,?)').run(caseId, userId, action, allowed ? 1 : 0);
}

export function createCase(db, actor, { code, title, summary = null, sensitivity = 'restricted', owner = null } = {}) {
  if (!code || !title) throw new Error('code and title are required');
  if (!['internal', 'restricted', 'confidential'].includes(sensitivity)) throw new Error('invalid sensitivity');
  const ownerId = owner || actor;
  const info = db
    .prepare('INSERT INTO investigation_cases (code, title, summary, sensitivity, owner) VALUES (?,?,?,?,?)')
    .run(code, title, summary, sensitivity, ownerId);
  const id = Number(info.lastInsertRowid);
  db.prepare("INSERT INTO investigation_members (case_id, user_id, role) VALUES (?,?, 'owner')").run(id, ownerId);
  ev.emit(db, actor, 'case.opened', { entity: 'investigation_cases', entityId: id, payload: { sensitivity } });
  return { id, code, title, sensitivity, owner: ownerId };
}

export function addMember(db, actor, caseId, userId, role = 'collaborator') {
  requireAccess(db, actor, caseId, 'member:add');
  if (!['collaborator', 'viewer'].includes(role)) throw new Error('role must be collaborator or viewer');
  if (!db.prepare('SELECT 1 AS ok FROM users WHERE id = ?').get(userId)) throw new Error('user not found');
  db.prepare('INSERT OR REPLACE INTO investigation_members (case_id, user_id, role) VALUES (?,?,?)').run(caseId, userId, role);
  return { caseId, userId, role };
}

export function requireAccess(db, userId, caseId, action = 'read') {
  const row = db.prepare('SELECT role FROM investigation_members WHERE case_id = ? AND user_id = ?').get(caseId, userId);
  const allowed = Boolean(row);
  logAccess(db, caseId, userId, action, allowed);
  if (!allowed) throw new Error('access denied: not a member of this case');
  return { role: row.role };
}

// القائمة تعرض فقط ما أنا عضو فيه، وبلا أي تفاصيل عن المصادر المحمية.
export function listCases(db, userId) {
  const rows = db
    .prepare(
      `SELECT c.id, c.code, c.title, c.status, c.sensitivity, m.role,
              (SELECT count(*) FROM investigation_evidence e WHERE e.case_id = c.id AND e.protected_source = 0) AS open_evidence,
              (SELECT count(*) FROM investigation_questions q WHERE q.case_id = c.id AND q.status = 'open') AS open_questions
         FROM investigation_cases c JOIN investigation_members m ON m.case_id = c.id AND m.user_id = ?
        ORDER BY c.status, c.id DESC`
    )
    .all(userId);
  return rows;
}

export function caseDetail(db, userId, caseId) {
  requireAccess(db, userId, caseId, 'read:detail');
  const c = db.prepare('SELECT * FROM investigation_cases WHERE id = ?').get(caseId);
  if (!c) throw new Error('case not found');
  const role = db.prepare('SELECT role FROM investigation_members WHERE case_id = ? AND user_id = ?').get(caseId, userId).role;
  const evidence = db
    .prepare(
      `SELECT id, kind, ref, description, protected_source, sha256, created_at FROM investigation_evidence
        WHERE case_id = ? ${role === 'viewer' ? 'AND protected_source = 0' : ''} ORDER BY id`
    )
    .all(caseId);
  return {
    case: c,
    role,
    evidence,
    questions: db.prepare('SELECT id, body, status, answer, answered_at FROM investigation_questions WHERE case_id = ? ORDER BY id').all(caseId),
    timeline: db.prepare('SELECT id, at_time, body, evidence_id FROM investigation_timeline WHERE case_id = ? ORDER BY at_time').all(caseId),
  };
}

export function addEvidence(db, actor, caseId, { kind, ref = null, description, protectedSource = false, sha256 = null } = {}) {
  requireAccess(db, actor, caseId, 'evidence:add');
  if (!['document', 'link', 'photo', 'video', 'note', 'interview'].includes(kind)) throw new Error('invalid evidence kind');
  if (!description) throw new Error('description is required');
  const info = db
    .prepare('INSERT INTO investigation_evidence (case_id, kind, ref, description, protected_source, sha256, added_by) VALUES (?,?,?,?,?,?,?)')
    .run(caseId, kind, ref, description, protectedSource ? 1 : 0, sha256, actor);
  const id = Number(info.lastInsertRowid);
  ev.emit(db, actor, 'case.evidence_added', { entity: 'investigation_evidence', entityId: id, payload: { caseId, kind, protectedSource } });
  return { id, caseId, kind, protectedSource };
}

export function addQuestion(db, actor, caseId, { body } = {}) {
  requireAccess(db, actor, caseId, 'question:add');
  if (!body) throw new Error('question body is required');
  const info = db.prepare('INSERT INTO investigation_questions (case_id, body) VALUES (?,?)').run(caseId, body);
  return { id: Number(info.lastInsertRowid), caseId };
}

export function answerQuestion(db, actor, caseId, questionId, { answer } = {}) {
  requireAccess(db, actor, caseId, 'question:answer');
  if (!answer) throw new Error('answer is required');
  const q = db.prepare('SELECT * FROM investigation_questions WHERE id = ? AND case_id = ?').get(questionId, caseId);
  if (!q) throw new Error('question not found');
  if (q.status !== 'open') throw new Error('question already closed');
  db.prepare("UPDATE investigation_questions SET status = 'answered', answer = ?, answered_by = ?, answered_at = datetime('now') WHERE id = ?").run(answer, actor, questionId);
  return { id: questionId, status: 'answered' };
}

export function addTimeline(db, actor, caseId, { atTime, body, evidenceId = null } = {}) {
  requireAccess(db, actor, caseId, 'timeline:add');
  if (!atTime || !body) throw new Error('atTime and body are required');
  const info = db.prepare('INSERT INTO investigation_timeline (case_id, at_time, body, evidence_id, created_by) VALUES (?,?,?,?,?)').run(caseId, atTime, body, evidenceId, actor);
  return { id: Number(info.lastInsertRowid), caseId };
}

export function accessLog(db, actor, caseId) {
  requireAccess(db, actor, caseId, 'log:read');
  return db.prepare('SELECT user_id, action, allowed, at FROM investigation_access_log WHERE case_id = ? ORDER BY id DESC LIMIT 100').all(caseId);
}
