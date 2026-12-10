// أداة تشغيل: تُنشئ حسابًا إن لم يكن موجودًا وتطبع رمز جلسة صالحًا.
// تُستخدم الآن للتطوير والاختبار؛ تسجيل الدخول بكلمة سر يأتي في المرحلة C.
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { createUser } from '../lib/service.js';
import { createSession } from '../api/server.js';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), arr[i + 1]]);
    return acc;
  }, [])
);

const file = process.env.MIRSAD_DB || path.join(import.meta.dirname, '..', 'data', 'mersad.db');
fs.mkdirSync(path.dirname(file), { recursive: true });
const db = openDb(file);
const email = args.email || 'owner@mersad.local';
const role = args.role || 'owner';
let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
if (!user) {
  const id = createUser(db, { email, name: args.name || email, role });
  user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}
const token = createSession(db, user.id, Number(args.hours || 24));
db.close();
console.log(JSON.stringify({ email, role: user.role, token }));
