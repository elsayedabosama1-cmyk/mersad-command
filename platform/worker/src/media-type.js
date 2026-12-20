// نوع الملف من بايتاته الحقيقية، مش من الاسم ولا من content-type اللي بيبعته العميل.
// النوع المعلن سهل التزوير: ملف نصي اسمه "logo.png" كان بيعدّي على أنه صورة.

const hex = (u8, at, s) => {
  for (let i = 0; i < s.length; i++) if (u8[at + i] !== s.charCodeAt(i)) return false;
  return true;
};
const ascii = (u8, at, s) => hex(u8, at, s);

export function sniffMedia(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const none = { kind: 'other', mime: 'application/octet-stream', ext: '' };
  if (!u8 || u8.length < 12) return none;
  if (u8[0] === 0x89 && ascii(u8, 1, 'PNG') && u8[4] === 0x0d && u8[5] === 0x0a) return { kind: 'image', mime: 'image/png', ext: 'png' };
  if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
  if (ascii(u8, 0, 'GIF87a') || ascii(u8, 0, 'GIF89a')) return { kind: 'image', mime: 'image/gif', ext: 'gif' };
  if (ascii(u8, 0, 'RIFF') && ascii(u8, 8, 'WEBP')) return { kind: 'image', mime: 'image/webp', ext: 'webp' };
  if (ascii(u8, 0, 'RIFF') && ascii(u8, 8, 'AVI ')) return { kind: 'video', mime: 'video/x-msvideo', ext: 'avi' };
  if ((u8[0] === 0x49 && u8[1] === 0x49 && u8[2] === 0x2a && u8[3] === 0x00) ||
      (u8[0] === 0x4d && u8[1] === 0x4d && u8[2] === 0x00 && u8[3] === 0x2a)) return { kind: 'image', mime: 'image/tiff', ext: 'tiff' };
  if (ascii(u8, 4, 'ftyp')) {
    const brand = String.fromCharCode(u8[8], u8[9], u8[10], u8[11]).toLowerCase();
    if (brand.indexOf('hei') === 0 || brand === 'mif1' || brand === 'msf1') return { kind: 'image', mime: 'image/heic', ext: 'heic' };
    if (brand === 'qt  ') return { kind: 'video', mime: 'video/quicktime', ext: 'mov' };
    return { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  }
  if (u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3) return { kind: 'video', mime: 'video/webm', ext: 'webm' };
  return none;
}

// هل البايتات دي صورة مسموح بيها فعلًا؟ (بيستخدم في اللوجو وصور المنشور)
export function sniffImage(input) {
  const s = sniffMedia(input);
  if (s.kind !== 'image') return null;
  if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].indexOf(s.mime) < 0) return null;
  return s;
}
