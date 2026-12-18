// backup-crypto.mjs — تشفير وفك تشفير نسخة قاعدة البيانات.
//
// ليه التشفير جزء من النسخة نفسها: المستودع عام (public)، وأي artifact بيتحفظ فيه
// بيتحول لملف قابل للتنزيل من أي شخص. النسخة الكاملة فيها محتوى وسجلات وحسابات،
// فمينفعش تتحفظ صريحة. بنحفظها مشفّرة بمفتاح AES-256-GCM، ومفتاح التشفير سرّ في
// GitHub Secrets (D1_BACKUP_PASSPHRASE) وما بيتسجلش في أي ملف ولا في أي log.
//
// الصيغة: MAGIC(8) | version(1) | salt(16) | iv(12) | tag(16) | ciphertext
// المفتاح بيتولد من العبارة السرية بـscrypt (N=2^15) مع salt عشوائي لكل نسخة.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const MAGIC = Buffer.from('MIRSADD1');
const VERSION = 1;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };

function keyFrom(passphrase, salt) {
  if (typeof passphrase !== 'string' || passphrase.length < 16) {
    throw new Error('عبارة التشفير لازم 16 حرفًا على الأقل (سر D1_BACKUP_PASSPHRASE).');
  }
  return scryptSync(passphrase, salt, 32, SCRYPT);
}

export function encryptBuffer(plain, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(passphrase, salt), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, Buffer.from([VERSION]), salt, iv, cipher.getAuthTag(), body]);
}

export function decryptBuffer(enc, passphrase) {
  if (enc.length < MAGIC.length + 1 + 16 + 12 + 16) throw new Error('الملف المشفّر أقصر من إنه يكون نسخة صالحة.');
  const magic = enc.subarray(0, MAGIC.length);
  if (!timingSafeEqual(magic, MAGIC)) throw new Error('الملف مش نسخة مشفّرة من مرصد (الترويسة غلط).');
  const version = enc[MAGIC.length];
  if (version !== VERSION) throw new Error('إصدار تشفير غير معروف: ' + version);
  let o = MAGIC.length + 1;
  const salt = enc.subarray(o, o + 16); o += 16;
  const iv = enc.subarray(o, o + 12); o += 12;
  const tag = enc.subarray(o, o + 16); o += 16;
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  // فشل الوسم معناه: العبارة السرية غلط أو الملف اتغيّر.
  return Buffer.concat([decipher.update(enc.subarray(o)), decipher.final()]);
}

export function encryptFile(inPath, outPath, passphrase) {
  const enc = encryptBuffer(readFileSync(inPath), passphrase);
  writeFileSync(outPath, enc);
  return enc.length;
}

export function decryptFile(inPath, outPath, passphrase) {
  const plain = decryptBuffer(readFileSync(inPath), passphrase);
  writeFileSync(outPath, plain);
  return plain.length;
}
