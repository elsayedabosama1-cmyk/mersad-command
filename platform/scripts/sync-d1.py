#!/usr/bin/env python3
"""مزامنة محتوى منصة مرصد الحقيقي إلى D1 في العامل المنشور.

المصدران:
  1) قاعدة المنصة المحلية (platform/data/mersad.db): المصادر والوجهات والمحتوى.
  2) أحدث لقطة صفحات مثبّتة (/downloads/pagedata/current): منشورات الصفحات كما هي،
     تُضاف كعناصر draft جديدة فقط إذا لم يكن رابطها موجوداً.

الاستخدام:
  python3 platform/scripts/sync-d1.py --dry-run
  python3 platform/scripts/sync-d1.py --worker https://media-command-center.elsayedabosama1.workers.dev \\
      --email elsayedabosama4@gmail.com --password-file /path/to/pw --replace

--replace يستبدل كل محتوى D1 (التحميل الحقيقي الأول بدل بيانات البذرة).
--prune  يحذف من D1 ما ليس في الحمولة (لإزالة عناصر الاختبار).
"""
import argparse
import json
import re
import sqlite3
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]  # platform/
DEFAULT_DB = ROOT / 'data' / 'mersad.db'
DEFAULT_SNAP = Path('/downloads/pagedata/current')
WORKER = 'https://media-command-center.elsayedabosama1.workers.dev'
CHUNK = 300
SNAPSHOT_ID_BASE = 500000


def http_json(url, payload=None, token=None, timeout=120):
    data = None if payload is None else json.dumps(payload).encode('utf-8')
    req = urllib.request.Request(url, data=data, method='POST' if data is not None else 'GET')
    req.add_header('content-type', 'application/json')
    # Cloudflare يحجب وكيل urllib الافتراضي (error 1010) فيجب وكيل صريح.
    req.add_header('user-agent', 'mersad-sync/1.0')
    if token:
        req.add_header('authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode('utf-8') or '{}')
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8', 'replace')
        try:
            return e.code, json.loads(body)
        except Exception:
            return e.code, {'error': body[:400]}


def iso_z(value):
    """'2026-12-07 05:40:41' أو ISO → '2026-12-07T05:40:41Z'."""
    if not value:
        return None
    s = str(value).strip()
    s2 = s[:-1] + '+00:00' if s.endswith('Z') else s
    m = re.search(r'([+-]\d{2})(\d{2})$', s2)
    if m:
        s2 = s2[:m.start()] + m.group(1) + ':' + m.group(2)
    try:
        dt = datetime.fromisoformat(s2)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    except ValueError:
        pass
    s = s.replace('T', ' ')
    for fmt in ('%Y-%m-%d %H:%M:%S', '%Y-%m-%d %H:%M', '%Y-%m-%d'):
        try:
            return datetime.strptime(s[:len(fmt) + 4].strip(), fmt).strftime('%Y-%m-%dT%H:%M:%SZ')
        except ValueError:
            continue
    return s


def sql_dt(value):
    """ISO → 'YYYY-MM-DD HH:MM:SS' كما يخزّنه المخطط."""
    z = iso_z(value)
    return z.replace('T', ' ').replace('Z', '') if z else None


def load_local(db_path):
    db = sqlite3.connect(str(db_path))
    db.row_factory = sqlite3.Row
    sources = [dict(r) for r in db.execute(
        'SELECT id,name,url,kind,trust_score,active,created_at FROM sources ORDER BY id')]
    destinations = [dict(r) for r in db.execute(
        'SELECT id,key,name,kind,url,publish_mode,approval_required,content_review,notifications,scheduling,active '
        'FROM destinations ORDER BY id')]
    items = [dict(r) for r in db.execute(
        'SELECT id,story_id,destination_id,kind,title,body,status,current_version,created_by,created_at,updated_at,'
        'source_url,source_name,observed_at,verification,story_ref FROM content_items ORDER BY id')]
    db.close()
    return sources, destinations, items


def load_modules(db_path):
    """وحدات المنصة: الرصد، الادعاءات وأدلتها ومراجعاتها، المهام، وسجل الحقوق.

    سجل الحقوق يُبنى من مكتبة الوسائط الحقيقية: كل مقطع بحالته الفعلية، ولا يُدّعى
    ترخيص غير مسجل — الحالة الافتراضية «قيد المراجعة» حتى يبرئها المالك بنفسه.
    """
    db = sqlite3.connect(str(db_path))
    db.row_factory = sqlite3.Row
    intake = [dict(r) for r in db.execute(
        'SELECT id,item_id,url,platform,state,title,caption,publisher,published_at,thumbnail_url,'
        'media_path,media_bytes,duration_seconds,fetched_at,detail FROM manual_intake ORDER BY id')]
    claims = [dict(r) for r in db.execute(
        'SELECT id,item_id,text,subject,predicate,object,status,origin,confidence,extracted_at,'
        'reviewed_at FROM claims ORDER BY id')]
    evidence = [dict(r) for r in db.execute(
        'SELECT id,claim_id,source_url,excerpt,stance,origin,added_at FROM claim_evidence ORDER BY id')]
    reviews = [dict(r) for r in db.execute(
        'SELECT id,claim_id,reviewer,decision,note,at FROM claim_reviews ORDER BY id')]
    tasks = [dict(r) for r in db.execute(
        'SELECT id,item_id,kind,body,reason,assignee,due_on,status,response,created_at,closed_at '
        'FROM follow_up_tasks ORDER BY id')]
    media = [dict(r) for r in db.execute('SELECT id,path,sha256 FROM media ORDER BY id')]
    by_path = {r['media_path']: r.get('item_id') for r in intake if r.get('media_path')}
    rights = [{
        'ref': Path(m['path']).name,
        'media_sha256': m['sha256'],
        'item_id': by_path.get(m['path']),
        'holder': None,
        'basis': None,
        'status': 'pending',
        'note': 'لا يوجد مستند ترخيص مسجل لهذا المقطع',
    } for m in media]
    db.close()
    return {'intake': intake, 'claims': claims, 'evidence': evidence,
            'reviews': reviews, 'tasks': tasks, 'rights': rights}


def load_command(db_path):
    """أصول المنظومة ووحدات الذكاء الصناعي، من لقطة الصفحات ومن قاعدة المنصة.

    ما لا يوجد له قياس حقيقي يُترك None ويُشرح في note، حتى تعرضه الواجهة
    «غير متاح» بدل صفر يبدو رقماً.
    """
    D = Path('/downloads/pagedata/current')
    meta = json.loads((D / 'meta.json').read_text(encoding='utf-8'))
    checked = meta.get('generated_cairo')
    pages = json.loads((D / 'pages.json').read_text(encoding='utf-8'))['pages']
    assets = []
    for pg in pages:
        k = pg['key']
        try:
            ins = json.loads((D / 'insights' / (k + '.json')).read_text(encoding='utf-8'))['last_28_days']
        except Exception:
            ins = {}

        def tot(metric):
            return sum(x['value'] for x in ins.get(metric, []) if isinstance(x.get('value'), (int, float)))

        try:
            posts = json.loads((D / 'posts' / (k + '.json')).read_text(encoding='utf-8'))['posts']
        except Exception:
            posts = []
        last = max(posts, key=lambda p: p['created_cairo']) if posts else None
        assets.append({
            'key': k,
            'name': pg.get('name') or k,
            'kind': 'facebook_page',
            'url': 'https://www.facebook.com/' + str(pg.get('id')),
            'followers': pg.get('followers'),
            'eng28': tot('page_post_engagements'),
            'views28': tot('page_media_view'),
            'posts14': len(posts),
            'last_post_at': (last['created_cairo'] + ':00+02:00') if last else None,
            'last_post_text': (last.get('message') or '')[:180] if last else None,
            'last_post_url': last.get('permalink') if last else None,
            'checked_at': checked,
            'health': 'ok' if posts else 'no_posts',
            'note': None,
        })
    assets.append({
        'key': 'yt-mirsad', 'name': 'قناة مرصد الاقتصادية', 'kind': 'youtube', 'url': 'https://www.youtube.com/@mirsad.economy',
        'followers': None, 'eng28': None, 'views28': None, 'posts14': None, 'last_post_at': None,
        'last_post_text': None, 'last_post_url': None, 'checked_at': None, 'health': 'unknown',
        'note': 'لا يوجد قياس من يوتيوب في اللقطة الحالية',
    })
    assets.append({
        'key': 'grp-mahalla', 'name': 'المحلة الكبرى وناسها', 'kind': 'facebook_group', 'url': None,
        'followers': None, 'eng28': None, 'views28': None, 'posts14': None, 'last_post_at': None,
        'last_post_text': None, 'last_post_url': None, 'checked_at': None, 'health': 'unknown',
        'note': 'المجموعات لا تعطي قياسات في Facebook Graph API',
    })

    db = sqlite3.connect(str(db_path))
    db.row_factory = sqlite3.Row

    def one(sql):
        try:
            r = db.execute(sql).fetchone()
            return r[0] if r else None
        except Exception:
            return None

    def count(table):
        try:
            return db.execute('SELECT count(*) FROM ' + table).fetchone()[0]
        except Exception:
            return None

    alert_state = Path('/downloads/refresh/price_alerts_state.json')
    alert_at = None
    if alert_state.exists():
        alert_at = datetime.fromtimestamp(alert_state.stat().st_mtime, timezone.utc).isoformat()

    modules = [
        {'key': 'radar', 'name': 'رادار القصص', 'last_run_at': one('SELECT max(fetched_at) FROM manual_intake'),
         'detail': 'آخر مادة دخلت وحدة الرصد', 'count': count('manual_intake'), 'status': 'يعمل', 'note': None},
        {'key': 'sources', 'name': 'استخبارات المصادر', 'last_run_at': checked,
         'detail': 'آخر لقطة صفحات مثبّتة', 'count': count('sources'), 'status': 'يعمل', 'note': None},
        {'key': 'claims', 'name': 'مدقق الادعاءات', 'last_run_at': one('SELECT max(reviewed_at) FROM claims'),
         'detail': 'ادعاء مستخرج من المواد', 'count': count('claims'), 'status': 'يعمل', 'note': None},
        {'key': 'comments', 'name': 'ذكاء التعليقات', 'last_run_at': one('SELECT max(created_cairo) FROM audience_comments'),
         'detail': 'تعليق محفوظ للتحليل', 'count': count('audience_comments'), 'status': 'يعمل', 'note': None},
        {'key': 'rights', 'name': 'سجل الحقوق', 'last_run_at': one('SELECT max(created_at) FROM media'),
         'detail': 'مقطع مسجل في مكتبة الوسائط', 'count': count('media'), 'status': 'يعمل',
         'note': 'لا يوجد مستند ترخيص مسجل لأي مقطع'},
        {'key': 'prices', 'name': 'مراقبة الأسعار', 'last_run_at': alert_at,
         'detail': 'آخر تشغيل لمراقب أسعار السلع', 'count': None, 'status': 'يعمل' if alert_at else 'غير متاح',
         'note': None if alert_at else 'لم يعمل بعد'},
    ]
    db.close()
    return {'assets': assets, 'modules': modules}


def load_snapshot(snap_dir, items, extra_known=None, min_id=0):
    """منشورات اللقطة التي لم يُرصد رابطها بعد، كعناصر draft جديدة."""
    meta_path = snap_dir / 'meta.json'
    pages_path = snap_dir / 'pages.json'
    if not (meta_path.exists() and pages_path.exists()):
        return [], {'ok': False, 'reason': 'لا توجد لقطة مثبّتة'}
    meta = json.loads(meta_path.read_text(encoding='utf-8'))
    pages = {p['key']: p for p in json.loads(pages_path.read_text(encoding='utf-8'))['pages']}
    known = {i['source_url'] for i in items if i.get('source_url')}
    known |= set(extra_known or ())
    # معرّفات عناصر اللقطات تبدأ من 500000 حتى لا تصطدم بمعرّفات قاعدة المنصة المحلية
    # التي تنمو من 1 صعوداً (وإلا كتب عنصر محلي جديد فوق منشور لقطة).
    next_id = max(SNAPSHOT_ID_BASE, max((i['id'] for i in items), default=0) + 1, min_id + 1)
    added, skipped = [], 0
    posts_dir = snap_dir / 'posts'
    for f in sorted(posts_dir.glob('*.json')) if posts_dir.exists() else []:
        data = json.loads(f.read_text(encoding='utf-8'))
        key = data.get('page') or f.stem
        page = pages.get(key, {})
        for post in data.get('posts', []):
            link = post.get('permalink')
            if not link or link in known:
                skipped += 1
                continue
            message = (post.get('message') or '').strip()
            title = message.split('\n')[0].strip()[:140] or '(بلا عنوان)'
            created = post.get('created_utc')
            added.append({
                'id': next_id,
                'story_id': None,
                'destination_id': None,
                'kind': 'post',
                'title': title,
                'body': message,
                'status': 'draft',
                'current_version': 1,
                'created_by': None,
                'created_at': sql_dt(created),
                'updated_at': sql_dt(created),
                'source_url': link,
                'source_name': page.get('name') or key,
                'observed_at': iso_z(created),
                'verification': 'checking',
                'story_ref': 'snapshot:' + key,
            })
            known.add(link)
            next_id += 1
    return added, {'ok': True, 'snapshot_generated_cairo': meta.get('generated_cairo'),
                   'snapshot_mode': meta.get('mode'), 'posts_skipped_already_known': skipped}



def load_intel(db_path):
    """لقطة المركز الاستخباراتي: التعليقات بمزاجها، إنتاج كل مصدر، وأفضل ساعة تفاعل.

    لا رقم مخترع هنا: إنتاج المصدر يُحسب من عناصر المنصة الفعلية، وأفضل ساعة من
    توقيتات التعليقات الحقيقية (بتوقيت القاهرة) مرجّحة بعدد التفاعلات.
    """
    db = sqlite3.connect(str(db_path))
    db.row_factory = sqlite3.Row
    rows = [dict(r) for r in db.execute(
        'SELECT c.id, c.page_key, c.message, c.likes, c.replies, c.created_cairo, c.created_at, c.category, '
        's.polarity FROM audience_comments c LEFT JOIN comment_sentiment s ON s.comment_id = c.id ORDER BY c.id')]
    comments = []
    for r in rows:
        hour = None
        try:
            hour = int(str(r.get('created_cairo') or '')[11:13])
        except Exception:
            hour = None
        comments.append({'id': r['id'], 'page_key': r['page_key'], 'message': (r['message'] or '')[:400],
                         'likes': r['likes'], 'replies': r['replies'], 'created_at': r['created_at'],
                         'hour': hour, 'polarity': r['polarity'], 'category': r['category']})
    srcs = [dict(r) for r in db.execute('SELECT id, name FROM sources ORDER BY id')]
    prod = {}
    for r in db.execute('SELECT source_name, count(*) AS n, max(created_at) AS last FROM content_items '
                        'WHERE source_name IS NOT NULL GROUP BY source_name'):
        prod[(r['source_name'] or '').strip()] = (r['n'], r['last'])
    source_stats = []
    for s_ in srcs:
        n, last = prod.get((s_['name'] or '').strip(), (0, None))
        source_stats.append({'id': s_['id'], 'produced': n, 'last_at': last})
    weights = {}
    for c in comments:
        if c['hour'] is None:
            continue
        k = (c['page_key'], c['hour'])
        weights[k] = weights.get(k, 0) + 1 + int(c['likes'] or 0)
    best = {}
    for (page, h), w in weights.items():
        if page not in best or w > best[page][1]:
            best[page] = (h, w)
    page_hours = [{'page': page, 'hour': h, 'n': weights[(page, h)]} for page, (h, w) in best.items()]
    db.close()
    return {'comments': comments, 'source_stats': source_stats, 'page_hours': page_hours,
            'generated_at': datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')}


def apply_overrides(worker, token, db_path):
    """أوامر المالك على المصادر (إضافة/إيقاف/حذف) تُنفَّذ على القاعدة المحلية قبل الجمع."""
    st, res = http_json(worker + '/api/intel/source-overrides', token=token)
    if st != 200:
        return {'ok': False, 'status': st}
    ov = res.get('overrides') or []
    if not ov:
        return {'ok': True, 'applied': 0}
    db = sqlite3.connect(str(db_path))
    ids = []
    for o in ov:
        op, sid = o.get('op'), o.get('source_id')
        try:
            pl = json.loads(o.get('payload') or '{}')
        except Exception:
            pl = {}
        if op == 'delete':
            db.execute('DELETE FROM sources WHERE id = ?', (sid,))
        elif op == 'state':
            db.execute('UPDATE sources SET active = ? WHERE id = ?', (int(pl.get('active', 1)), sid))
        elif op == 'add':
            db.execute('INSERT OR REPLACE INTO sources (id,name,url,kind,trust_score,active,created_at) '
                       'VALUES (?,?,?,?,NULL,1,?)',
                       (sid, pl.get('name'), pl.get('url'), pl.get('kind', 'rss'),
                        datetime.now(timezone.utc).isoformat(' ')))
        ids.append(o['id'])
    db.commit()
    db.close()
    http_json(worker + '/api/intel/source-overrides/ack', {'ids': ids}, token=token)
    return {'ok': True, 'applied': len(ids)}



PRICE_HISTORY = Path('/downloads/refresh/price_history.json')


def cairo_day(iso):
    try:
        d = datetime.fromisoformat(str(iso).replace('Z', '+00:00'))
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return d.astimezone(timezone(timedelta(hours=2))).date().isoformat()
    except Exception:
        return str(iso)[:10]


def record_price_points(worker, token):
    """نقطة سعر يومية لكل عائلة (ذهب ٢١/٢٤، الدولار، البورصة).

    التاريخ يُحفظ في ملف محلي (/downloads/refresh/price_history.json) ويُرفع لجدول
    price_points في D1. الملف هو الأصل: لو القاعدة اتصفّرت يرجع التاريخ منه.
    """
    st, res = http_json(worker + '/api/prices', token=token)
    if st != 200:
        return {'ok': False, 'status': st}
    hist = {}
    if PRICE_HISTORY.exists():
        try:
            for x in json.loads(PRICE_HISTORY.read_text(encoding='utf-8')):
                hist[(x['kind'], x['day'])] = x
        except Exception:
            hist = {}
    for x in res.get('prices', []):
        if x.get('value') is None or not x.get('at'):
            continue
        day = cairo_day(x['at'])
        hist[(x['key'], day)] = {'kind': x['key'], 'day': day, 'value': x['value'],
                                 'unit': x.get('unit'), 'source': x.get('source_name'),
                                 'url': x.get('source_url'), 'at': x['at']}
    pts = sorted(hist.values(), key=lambda y: (y['kind'], y['day']))
    PRICE_HISTORY.parent.mkdir(parents=True, exist_ok=True)
    PRICE_HISTORY.write_text(json.dumps(pts, ensure_ascii=False, indent=1), encoding='utf-8')
    st2, res2 = http_json(worker + '/api/sync/prices', {'points': pts}, token=token)
    return {'ok': st2 == 200, 'points': len(pts),
            'stored': res2 if st2 != 200 else res2.get('stored')}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', default=str(DEFAULT_DB))
    ap.add_argument('--snapshot', default=str(DEFAULT_SNAP))
    ap.add_argument('--worker', default=WORKER)
    ap.add_argument('--email')
    ap.add_argument('--password-file')
    ap.add_argument('--token-file')
    ap.add_argument('--token-out')
    ap.add_argument('--replace', action='store_true')
    ap.add_argument('--prune', action='store_true')
    ap.add_argument('--prune-destinations', action='store_true')
    ap.add_argument('--no-snapshot', action='store_true')
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()

    sources, destinations, items = load_local(a.db)

    token = None
    if a.token_file:
        token = Path(a.token_file).read_text(encoding='utf-8').strip()
    if not token and not a.dry_run:
        if not (a.email and a.password_file):
            print(json.dumps({'error': 'يلزم --token-file أو --email مع --password-file'}, ensure_ascii=False))
            return 2
        pw = Path(a.password_file).read_text(encoding='utf-8').strip()
        st, body = http_json(a.worker + '/api/sessions', {'email': a.email, 'password': pw})
        if st != 200 or not body.get('token'):
            print(json.dumps({'error': 'login failed', 'status': st, 'body': body}, ensure_ascii=False))
            return 3
        token = body['token']
        if a.token_out:
            Path(a.token_out).write_text(token, encoding='utf-8')
            Path(a.token_out).chmod(0o600)

    overrides = apply_overrides(a.worker, token, a.db) if token else {'ok': False, 'reason': 'no token'}
    summary_overrides = overrides
    sources, destinations, items = load_local(a.db)

    # حالة D1: أعلى معرّف موجود وروابط المحتوى المعروفة، حتى لا تتكرر عناصر اللقطات
    d1_max, d1_urls = 0, set()
    if token:
        # كل العناصر لا أول ٥٠٠ فقط: رابط المصدر فريد في القاعدة، فلا بد من معرفة
        # كل الروابط الموجودة قبل إضافة عناصر اللقطة.
        offset = 0
        while True:
            st, res = http_json(a.worker + '/api/items?limit=500&offset=%d' % offset, token=token)
            if st != 200:
                break
            batch = res.get('items', [])
            for it in batch:
                d1_max = max(d1_max, int(it.get('id') or 0))
                if it.get('source_url'):
                    d1_urls.add(it['source_url'])
            offset += len(batch)
            if not batch or offset >= int(res.get('total') or 0):
                break

    snap_items, snap_info = ([], {'ok': False, 'reason': 'مُعطّل'})
    if not a.no_snapshot:
        snap_items, snap_info = load_snapshot(Path(a.snapshot), items, extra_known=d1_urls, min_id=d1_max)
    # إزالة التكرار برابط المصدر: العنصر المحلي يسبق نظيره من اللقطة.
    seen_urls, deduped = set(), []
    for it in items + snap_items:
        u = it.get('source_url')
        if u:
            if u in seen_urls:
                continue
            seen_urls.add(u)
        deduped.append(it)
    dropped_dupes = len(items) + len(snap_items) - len(deduped)
    payload_items = deduped

    summary = {
        'worker': a.worker,
        'local': {'items': len(items), 'sources': len(sources), 'destinations': len(destinations)},
        'snapshot': snap_info,
        'snapshot_items_added': len(snap_items),
        'duplicate_source_urls_dropped': dropped_dupes,
        'payload': {'items': len(payload_items), 'sources': len(sources), 'destinations': len(destinations)},
        'flags': {'replace': a.replace, 'prune': a.prune, 'prune_destinations': a.prune_destinations},
    }
    mods = load_modules(a.db)
    summary['modules'] = {k: len(v) for k, v in mods.items()}
    if a.dry_run:
        summary['dry_run'] = True
        if snap_items:
            summary['sample_snapshot_item'] = {k: snap_items[0][k] for k in ('id', 'title', 'source_name', 'source_url', 'observed_at')}
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    # أول دفعة تحمل المصادر والوجهات وأعلام الاستبدال، ثم بقية العناصر.
    first = True
    total_statements = 0
    results = []
    for start in range(0, len(payload_items), CHUNK):
        chunk = payload_items[start:start + CHUNK]
        body = {'items': chunk}
        if first:
            body['sources'] = sources
            body['destinations'] = destinations
            body['replace'] = bool(a.replace)
            body['prune'] = bool(a.prune)
            body['prune_destinations'] = bool(a.prune_destinations)
        st, res = http_json(a.worker + '/api/sync', body, token=token)
        results.append({'status': st, 'items': len(chunk), 'response': res if st != 200 else {k: res.get(k) for k in ('ok', 'statements', 'totals')}})
        if st != 200:
            print(json.dumps({'error': 'sync failed', 'chunk_start': start, 'status': st, 'body': res}, ensure_ascii=False, indent=2))
            return 4
        total_statements += res.get('statements', 0)
        first = False

    summary['sync'] = {'chunks': len(results), 'statements': total_statements, 'last': results[-1]['response'] if results else None}

    intel = load_intel(a.db)
    st, res = http_json(a.worker + '/api/sync/intel', intel, token=token)
    summary['intel'] = res if st == 200 else {'status': st, 'body': res}
    summary['source_overrides'] = summary_overrides
    summary['price_points'] = record_price_points(a.worker, token)

    # وحدات المنصة (الرصد والادعاءات والمهام والحقوق) في طلب واحد.
    cmd = load_command(a.db)
    summary['command'] = {k: len(v) for k, v in cmd.items()}
    st2, cres = http_json(a.worker + '/api/sync/command', cmd, token=token)
    if st2 != 200:
        print(json.dumps({'error': 'command sync failed', 'status': st2, 'body': cres}, ensure_ascii=False, indent=2))
        return 6
    summary['command_sync'] = cres.get('totals')

    st, mres = http_json(a.worker + '/api/sync/modules', mods, token=token)
    if st != 200:
        print(json.dumps({'error': 'modules sync failed', 'status': st, 'body': mres}, ensure_ascii=False, indent=2))
        return 5
    summary['modules_sync'] = mres.get('totals')
    st, health = http_json(a.worker + '/api/health')
    summary['health'] = {'status': st, 'counts': health.get('counts')}
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
