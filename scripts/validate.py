#!/usr/bin/env python3
"""يراجع بنية بيانات وصفحة مركز القيادة. بيفشل (exit 1) لو فيه مشكلة. بدون أي مكتبات خارجية."""
import base64, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
errs = []


def err(m):
    errs.append(m)
    print('X', m)


def load(rel):
    try:
        with open(os.path.join(ROOT, rel), encoding='utf-8') as f:
            return json.load(f)
    except Exception as e:
        err(f'{rel}: JSON غير صالح ({e})')


def b64ok(x):
    try:
        base64.b64decode(x, validate=True)
        return True
    except Exception:
        return False


# data/enc.json: غلاف التشفير فقط (مش بنفك التشفير)
enc = load('data/enc.json')
if isinstance(enc, dict):
    for k in ('v', 'iter', 'salt', 'iv', 'ct'):
        if k not in enc:
            err(f'enc.json: الحقل {k} ناقص')
    if int(enc.get('iter', 0) or 0) < 600000:
        err('enc.json: عدد دورات PBKDF2 أقل من 600000')
    for k in ('salt', 'iv', 'ct'):
        if k in enc and not b64ok(enc[k]):
            err(f'enc.json: {k} مش base64')

# data/videos.json
vid = load('data/videos.json')
if isinstance(vid, dict):
    if not str(vid.get('url', '')).startswith('https://www.youtube.com/'):
        err('videos.json: رابط القناة لازم يبدأ بـ https://www.youtube.com/')
    vs = vid.get('videos')
    if not isinstance(vs, list):
        err('videos.json: videos لازم تكون قائمة')
    else:
        for i, v in enumerate(vs):
            if not re.fullmatch(r'[\w-]{11}', str(v.get('id', ''))):
                err(f'videos.json[{i}]: id غير صالح')
            if not v.get('t'):
                err(f'videos.json[{i}]: العنوان ناقص')
            if not isinstance(v.get('at'), int):
                err(f'videos.json[{i}]: at لازم يكون رقم (ميلي ثانية)')

# manifest + service worker + icons
man = load('manifest.webmanifest')
if isinstance(man, dict):
    for k in ('name', 'start_url', 'icons'):
        if k not in man:
            err(f'manifest: {k} ناقص')
    for ic in man.get('icons', []):
        if not os.path.exists(os.path.join(ROOT, ic['src'])):
            err(f"manifest: الأيقونة {ic['src']} مش موجودة")
for f in ('sw.js', 'icon-192.png', 'icon-512.png'):
    if not os.path.exists(os.path.join(ROOT, f)):
        err(f'{f} مش موجود')

# index.html: الـscript لازم يتحلل (node --check) ومفيش أسرار
html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
m = re.search(r'<script>(.*?)</script>', html, re.S)
if not m:
    err('index.html: مفيش script')
else:
    tmp = os.path.join(ROOT, '.check.js')
    open(tmp, 'w', encoding='utf-8').write(m.group(1))
    try:
        r = subprocess.run(['node', '--check', tmp], capture_output=True, text=True)
        if r.returncode:
            err('index.html: خطأ في الـJavaScript: ' + r.stderr.strip()[:300])
    except FileNotFoundError:
        print('! node مش موجود، اتخطى فحص الـJS')
    finally:
        os.remove(tmp)
SECRET = re.compile(r'(ghp_[A-Za-z0-9]{20,}|github_pat_|AIza[0-9A-Za-z_-]{20,}|EAA[A-Za-z0-9]{40,}|sk-[A-Za-z0-9]{20,})')
for rel in ('index.html', 'sw.js', 'manifest.webmanifest', 'README.md'):
    p = os.path.join(ROOT, rel)
    if os.path.exists(p) and SECRET.search(open(p, encoding='utf-8', errors='ignore').read()):
        err(f'{rel}: شكله فيه مفتاح/توكن')

print('OK' if not errs else f'{len(errs)} مشكلة')
sys.exit(1 if errs else 0)
