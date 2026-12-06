// فتح قاعدة البيانات وتجهيزها. :memory: للاختبارات، وملف للتشغيل.
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.js';

export function openDb(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA journal_mode = WAL');
  migrate(db);
  return db;
}

export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
