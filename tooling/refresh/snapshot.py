#!/usr/bin/env python3
"""Install a Mersad page-data snapshot ZIP as the command center's only data source.

Usage:
  python3 snapshot.py install /downloads/snapshots/xxx.zip [--source URL]
  python3 snapshot.py status

On success the snapshot becomes /downloads/pagedata/current and
/downloads/mersad/src/snapshot.json is rewritten with status ok.
On rejection nothing is installed: the reason is written to
/downloads/pagedata/last_rejected.json and mirrored into snapshot.json as
status rejected, so the page can say plainly what happened.
"""
import datetime, hashlib, json, os, re, shutil, sys, tempfile, zipfile

CUR = '/downloads/pagedata/current'
STATE = '/downloads/pagedata/snapshot.json'
REJ = '/downloads/pagedata/last_rejected.json'
PAGE_STATE = '/downloads/mersad/src/snapshot.json'
TZ = datetime.timezone(datetime.timedelta(hours=2))


AR_D = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩']
AR_M = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']


def ar(n):
    return ''.join(AR_D[int(c)] if c.isdigit() else c for c in str(n))


def ar_dt(dt):
    return '%s %s %s:%s' % (ar(dt.day), AR_M[dt.month - 1], ar('%02d' % dt.hour), ar('%02d' % dt.minute))


def now_iso():
    return datetime.datetime.now(TZ).isoformat(timespec='seconds')


def write_page_state(state):
    with open(PAGE_STATE, 'w') as f:
        json.dump(state, f, ensure_ascii=False, indent=1)


def reject(reason, zip_path, detail=None):
    rec = {'status': 'rejected', 'at': now_iso(), 'zip': os.path.basename(zip_path), 'reason': reason}
    if detail:
        rec['detail'] = detail
    with open(REJ, 'w') as f:
        json.dump(rec, f, ensure_ascii=False, indent=1)
    cur = {}
    try:
        cur = json.load(open(STATE))
    except Exception:
        pass
    cur['status'] = 'ok' if cur.get('collected_cairo') else 'missing'
    cur['rejected'] = rec
    with open(STATE, 'w') as f:
        json.dump(cur, f, ensure_ascii=False, indent=1)
    write_page_state(cur)
    print('REJECTED: ' + reason)
    sys.exit(2)


def installed():
    try:
        return json.load(open(STATE))
    except Exception:
        return {}


def parse_cairo(s):
    return datetime.datetime.strptime(s, '%Y-%m-%d %H:%M').replace(tzinfo=TZ)


def label_cairo(name):
    """Timestamp encoded in the ZIP file name, if any (YYYY-MM-DD-HHMM)."""
    m = re.search(r'(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})', name)
    if not m:
        return None
    y, mo, d, h, mi = m.groups()
    return datetime.datetime(int(y), int(mo), int(d), int(h), int(mi), tzinfo=TZ)


def install(zip_path, source=None):
    if not os.path.isfile(zip_path):
        reject('ملف اللقطة غير موجود', zip_path)
    sha = hashlib.sha256(open(zip_path, 'rb').read()).hexdigest()
    prev = installed()
    tmp = tempfile.mkdtemp(prefix='snap-')
    try:
        with zipfile.ZipFile(zip_path) as z:
            z.extractall(tmp)
        root = None
        for base, dirs, files in os.walk(tmp):
            if 'meta.json' in files and 'pages.json' in files:
                root = base
                break
        if root is None:
            reject('اللقطة لا تحتوي meta.json و pages.json', zip_path)
        meta = json.load(open(os.path.join(root, 'meta.json')))
        gen = meta.get('generated_cairo')
        if not isinstance(gen, str):
            reject('meta.json بلا generated_cairo', zip_path)
        try:
            gen_dt = parse_cairo(gen)
        except Exception:
            reject('generated_cairo غير صالح في meta.json: %r' % (gen,), zip_path)
        pages = json.load(open(os.path.join(root, 'pages.json'))).get('pages') or []
        if not pages:
            reject('pages.json بلا صفحات', zip_path)
        missing = []
        for pg in pages:
            k = pg.get('key')
            for sub in ('posts', 'insights'):
                p = os.path.join(root, sub, '%s.json' % k)
                if not os.path.isfile(p):
                    missing.append('%s/%s.json' % (sub, k))
                    continue
                try:
                    json.load(open(p))
                except Exception as e:
                    missing.append('%s/%s.json غير قابل للقراءة (%s)' % (sub, k, e))
        if missing:
            reject('ملفات ناقصة أو تالفة: ' + '، '.join(missing[:4]), zip_path)
        lbl = label_cairo(os.path.basename(zip_path))
        if lbl and abs((lbl - gen_dt).total_seconds()) > 1800:
            reject('اسم الملف يقول %s لكن بياناته مجموعة في %s' % (ar_dt(lbl), ar_dt(gen_dt)), zip_path)
        if prev.get('sha256') == sha:
            reject('اللقطة مطابقة تماما للقطة المثبتة حاليا (%s)' % prev.get('zip', ''), zip_path)
        if prev.get('collected_cairo'):
            try:
                if gen_dt <= parse_cairo(prev['collected_cairo']):
                    reject('اللقطة أقدم من المثبتة (%s)' % ar_dt(parse_cairo(prev['collected_cairo'])), zip_path)
            except Exception:
                pass
        stamp = gen_dt.strftime('%Y-%m-%d %H:%M')
        old = CUR + '.old'
        shutil.rmtree(old, ignore_errors=True)
        if os.path.isdir(CUR):
            os.rename(CUR, old)
        os.rename(root, CUR)
        files = sum(len(f) for _, _, f in os.walk(CUR))
        state = {'status': 'ok', 'collected_cairo': stamp, 'generated_utc': meta.get('generated_utc'),
                 'installed_at': now_iso(), 'sha256': sha, 'zip': os.path.basename(zip_path),
                 'source': source or '', 'files': files, 'mode': meta.get('mode'),
                 'errors': meta.get('errors') or []}
        with open(STATE, 'w') as f:
            json.dump(state, f, ensure_ascii=False, indent=1)
        write_page_state(state)
        if os.path.exists(REJ):
            os.remove(REJ)
        print('INSTALLED %s (%d files, sha %s)' % (stamp, files, sha[:12]))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def status():
    st = installed()
    print(json.dumps(st, ensure_ascii=False, indent=1))
    if os.path.exists(REJ):
        print('last rejected:', open(REJ).read())


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'status'
    if cmd == 'install':
        if len(sys.argv) < 3:
            sys.exit('usage: snapshot.py install <zip> [--source URL]')
        src = sys.argv[sys.argv.index('--source') + 1] if '--source' in sys.argv else None
        install(sys.argv[2], src)
    else:
        status()
