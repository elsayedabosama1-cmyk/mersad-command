// فحص هدف الاستعادة: ربط البيئة المطلوبة هو اللي هيستقبل الكتابة، ومش قاعدة الإنتاج.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseWranglerBindings, checkRestoreTarget, resolveTargetBinding, PRODUCTION_DB_NAME } from '../scripts/wrangler-target.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const realConfig = readFileSync(join(repoRoot, 'd1-backup.wrangler.toml'), 'utf8');

test('إعداد النسخ الاحتياطي فيه ربط staging صريح بقاعدة staging', () => {
  const parsed = parseWranglerBindings(realConfig);
  const staging = parsed.byEnv.staging || [];
  assert.equal(staging.length, 1, 'لازم ربط واحد لبيئة staging');
  assert.equal(staging[0].database_name, 'mirsad_db_staging');
  assert.ok(staging[0].database_id && staging[0].database_id.length >= 30);
});

test('id قاعدة staging مختلف عن id قاعدة الإنتاج', () => {
  const parsed = parseWranglerBindings(realConfig);
  const prod = parsed.default.find((b) => b.database_name === PRODUCTION_DB_NAME);
  const staging = parsed.byEnv.staging[0];
  assert.ok(prod, 'لازم ربط الإنتاج موجود للمقارنة');
  assert.notEqual(staging.database_id, prod.database_id);
});

test('الهدف staging بيعدّي الفحص على الملف الحقيقي', () => {
  const r = checkRestoreTarget({ tomlText: realConfig, envName: 'staging', target: 'mirsad_db_staging' });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.resolved.database_name, 'mirsad_db_staging');
});

test('بيئة مش موجودة = رفض (مفيش سقوط صامت على الإنتاج)', () => {
  const r = checkRestoreTarget({ tomlText: realConfig, envName: 'production', target: 'mirsad_db_staging' });
  assert.equal(r.ok, false);
  assert.match(r.error, /مفيش ربط D1/);
});

test('ربط staging بيشاور على id الإنتاج = رفض', () => {
  const bad = realConfig.replace('87f5dbf1-78ff-4744-a5b7-2094a965e073', 'ffb2ca2a-a4cb-4de9-a9ef-2758fcfc34d7');
  const r = checkRestoreTarget({ tomlText: bad, envName: 'staging', target: 'mirsad_db_staging' });
  assert.equal(r.ok, false);
  assert.match(r.error, /نفس id قاعدة الإنتاج/);
});

test('اسم الهدف مش زي الربط = رفض', () => {
  const r = checkRestoreTarget({ tomlText: realConfig, envName: 'staging', target: 'mirsad_db' });
  assert.equal(r.ok, false);
});

test('الهدف الإنتاج بدون allow-production = رفض', () => {
  const r = checkRestoreTarget({ tomlText: realConfig, envName: null, target: 'mirsad_db' });
  assert.equal(r.ok, false);
  assert.match(r.error, /allow-production/);
});

test('ملف فاضي = رفض', () => {
  assert.equal(checkRestoreTarget({ tomlText: '', envName: 'staging', target: 'mirsad_db_staging' }).ok, false);
});

test('resolveTargetBinding بيرجّع ربط البيئة مش المستوى الأعلى', () => {
  const b = resolveTargetBinding(realConfig, 'staging');
  assert.equal(b.database_name, 'mirsad_db_staging');
  const top = resolveTargetBinding(realConfig, null);
  assert.equal(top.database_name, PRODUCTION_DB_NAME);
});
