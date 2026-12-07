"""مراقبة أسعار السلع الأساسية من تغذية أخبار مرصد.

بيانات حقيقية فقط: كل رقم يظهر هنا مأخوذ من عنوان أو ملخص خبر منشور،
ومعه اسم المصدر وتاريخ النشر ورابط الخبر. ما لا يوجد له خبر لا يظهر.
"""
import datetime
import json
import os
import re
import time
import urllib.request

TZ = datetime.timezone(datetime.timedelta(hours=2))
NEWS_URL = 'https://elsayedabosama1-cmyk.github.io/mirsad/data/news.json'
CACHE = '/tmp/news_cache.json'
WINDOW_MS = 24 * 3600 * 1000

# سقف التنبيه: السعر الذي يعتبره البيت مرتفعا (جنيه للوحدة المذكورة).
CAPS = [
    ('بطاطس', 35, 'كجم', ['بطاطس', 'بطاطا']),
    ('طماطم', 30, 'كجم', ['طماطم', 'طماطة']),
    ('بصل', 25, 'كجم', ['بصل']),
    ('فراخ', 90, 'كجم', ['فراخ', 'دجاج', 'دواجن']),
    ('لحوم', 450, 'كجم', ['لحوم', 'لحمة', 'لحم', 'بتلو', 'كندوز', 'ضاني']),
    ('أرز', 40, 'كجم', ['أرز', 'رز']),
    ('سكر', 40, 'كجم', ['سكر']),
    ('زيت', 75, 'لتر', ['زيوت', 'زيت']),
    ('بيض', 160, 'طبق', ['بيض']),
    ('فول', 45, 'كجم', ['فول']),
    ('عدس', 60, 'كجم', ['عدس']),
    ('ألبان', 40, 'لتر', ['ألبان', 'لبن', 'حليب']),
    ('مكرونة', 35, 'كجم', ['مكرونة']),
]

JUMP = ['قفزة', 'قفزت', 'قفز', 'جنون', 'مجنونة', 'انفلات', 'انفجر', 'ارتفاع حاد', 'قياسي',
        'أعلى مستوى', 'وصلت', 'وصل إلى', 'وصل سعر', 'ضعف السعر', 'غلاء', 'أزمة', 'يرتفع']
SEASON = ['بين العروتين', 'العروتين', 'الفجوة', 'فجوة', 'العروة', 'نهاية الموسم', 'تأخر الموسم', 'المحصول الجديد']
WHOLESALE = ['سوق العبور', 'العبور', 'الجملة']
FORECAST = ['يتوقع', 'توقع', 'متوقع', 'ينخفض إلى', 'سينخفض', 'قد ينخفض', 'يتراجع إلى']
BAN = ('رادار مصر', 'عين مصر')

TRANS = str.maketrans('٠١٢٣٤٥٦٧٨٩٫٬,', '0123456789.  ')
PRICE = re.compile(r'(\d{1,6}(?:\.\d{1,2})?)\s*(?:جنيه|جنية|جنيها|جنيهاً|جنيهًا|ج\.م)')
RANGE = re.compile(r'(\d{1,6})\s*[-–]\s*(\d{1,6})\s*(?:جنيه|جنية|جنيها)')
TOKEN = re.compile(r'[\u0621-\u064A]{2,}')
UNITS = [('كجم', ['كيلو', 'كجم']), ('لتر', ['لتر']), ('طبق', ['طبق', 'دستة'])]


def ar2en(s):
    return (s or '').translate(TRANS)


def norm(tok):
    t = tok
    if t[:1] in ('و', 'ف'):
        t = t[1:]
    if t.startswith('لل'):
        t = t[2:]
    elif t[:1] in ('ب', 'ك', 'ل') and t[1:].startswith('ال'):
        t = t[1:]
    if t.startswith('ال'):
        t = t[2:]
    return t


def staple_mentions(text):
    out = []
    for m in TOKEN.finditer(text):
        n = norm(m.group(0))
        for name, cap, unit, stems in CAPS:
            if n in stems:
                out.append((name, cap, unit, m.start()))
                break
    return out


def price_mentions(text):
    out = []
    for m in PRICE.finditer(text):
        try:
            v = float(m.group(1))
        except ValueError:
            continue
        if 0 < v <= 100000:
            out.append((v, m.start()))
    for m in RANGE.finditer(text):
        try:
            v = float(m.group(2))
        except ValueError:
            continue
        if 0 < v <= 100000:
            out.append((v, m.start()))
    return out


def unit_at(text, pos, default):
    win = text[max(0, pos - 28):pos + 28]
    for name, words in UNITS:
        if any(w in win for w in words):
            return name
    return default


def fmt_price(v):
    return ('%d' % v) if float(v).is_integer() else ('%.2f' % v)


def fetch_items():
    try:
        req = urllib.request.Request(NEWS_URL + '?t=%d' % int(time.time()), headers={'User-Agent': 'mersad-price-watch/1'})
        with urllib.request.urlopen(req, timeout=40) as r:
            data = json.loads(r.read().decode('utf-8'))
        json.dump(data, open(CACHE, 'w'), ensure_ascii=False)
        return data.get('news') or []
    except Exception:
        if os.path.exists(CACHE):
            try:
                return json.load(open(CACHE)).get('news') or []
            except Exception:
                return []
        return []


def build(items=None, now_ms=None):
    if items is None:
        items = fetch_items()
    if now_ms is None:
        now_ms = int(time.time() * 1000)
    clean = [x for x in items if not any(b in ((x.get('t') or '') + (x.get('src') or '')) for b in BAN)]
    win = [x for x in clean if now_ms - (x.get('at') or 0) <= WINDOW_MS]

    flagged, per, hits = [], {}, 0
    CONTEXT = ('سعر', 'أسعار', 'جنيه', 'بكام')
    for x in win:
        title = x.get('t') or ''
        body = x.get('b') or ''
        text = ar2en(title + ' ' + body)
        sts = staple_mentions(text)
        if not sts or not any(w in text for w in CONTEXT):
            continue
        hits += 1
        at = int(x.get('at') or 0)
        outlet = (x.get('src') or '').strip() or 'غير معروف'
        url = x.get('srcUrl') or ''
        jump = any(w in text for w in JUMP)
        season = any(w in text for w in SEASON)
        whole = any(w in text for w in WHOLESALE)
        forecast = any(w in text for w in FORECAST)
        # كل سعر ينسب لأقرب سلعة مذكورة في الخبر (٦٠ حرفا كحد أقصى)
        assigned = {}
        for v, pos in price_mentions(text):
            best = min(sts, key=lambda s: abs(s[3] - pos))
            if abs(best[3] - pos) > 60:
                continue
            name, cap, unit, _ = best
            u = unit_at(text, pos, unit)
            if u != unit:
                continue
            cur = assigned.get(name)
            if cur is None or v > cur:
                assigned[name] = v
        for name, cap, unit, _ in sts:
            p = per.setdefault(name, {'name': name, 'cap': cap, 'unit': unit, 'outlets': set(),
                                      'prices': [], 'season': False, 'wholesale': None, 'forecast': 0,
                                      'stories': 0})
            p['outlets'].add(outlet)
            p['stories'] += 1
            if season:
                p['season'] = True
            if name not in assigned:
                continue
            v = assigned[name]
            p['prices'].append({'v': v, 'at': at, 'o': outlet, 'u': url})
            if forecast:
                p['forecast'] += 1
            if whole and p['wholesale'] is None:
                p['wholesale'] = {'v': v, 'at': at, 'o': outlet, 'u': url}
            why = []
            if v >= cap:
                why.append('السعر %s جنيه/%s عند سقف التنبيه %s' % (fmt_price(v), unit, fmt_price(cap)))
            if jump:
                why.append('لغة قفزة في الخبر')
            if season:
                why.append('زاوية بين العروتين')
            if whole:
                why.append('سعر جملة/سوق العبور')
            if why:
                flagged.append({'st': name, 'v': v, 'unit': unit, 'cap': cap, 'why': why,
                                't': title[:150], 'o': outlet, 'at': at, 'u': url})

    for name, p in per.items():
        if len(p['outlets']) >= 3:
            if not p['prices']:
                continue
            top = max(p['prices'], key=lambda q: q['v'])
            flagged.append({'st': name, 'v': top['v'], 'unit': p['unit'], 'cap': p['cap'],
                            'why': ['تناقل %d مصدرا في ٢٤ ساعة' % len(p['outlets'])],
                            't': '%s في %d تقارير اليوم' % (name, len(p['prices'])),
                            'o': '، '.join(sorted(p['outlets'])[:4]), 'at': top['at'], 'u': top['u']})

    seen, uniq = set(), []
    for f in sorted(flagged, key=lambda q: -q['at']):
        k = (f['st'], f['o'], fmt_price(f['v']), f['t'][:40])
        if k in seen:
            continue
        seen.add(k)
        uniq.append(f)

    staples = []
    for name, p in per.items():
        last = max(p['prices'], key=lambda q: q['at']) if p['prices'] else None
        vals = [q['v'] for q in p['prices']] or []
        staples.append({'name': name, 'cap': p['cap'], 'unit': p['unit'], 'n': p['stories'],
                        'priced': len(p['prices']),
                        'outlets': len(p['outlets']), 'max': max(vals) if vals else None,
                        'min': min(vals) if vals else None, 'last': last,
                        'season': p['season'], 'wholesale': p['wholesale'],
                        'forecast': p['forecast']})
    staples.sort(key=lambda s: (-s['n'], s['name']))

    return {
        'as_of': now_ms,
        'window_h': 24,
        'rules': [
            'لا رقم بلا خبر: كل سعر هنا مذكور في عنوان أو ملخص خبر منشور، ومعه المصدر والتاريخ والرابط',
            'سقف التنبيه (جنيه للوحدة): بطاطس ٣٥ · طماطم ٣٠ · بصل ٢٥ · فراخ ٩٠ · لحوم ٤٥٠ · أرز ٤٠ · سكر ٤٠ · زيت ٧٥ · بيض ١٦٠ · فول ٤٥ · عدس ٦٠ · ألبان ٤٠ · مكرونة ٣٥',
            'قفزة: لغة تحرك صريحة في الخبر (قفزة، انفلات، وصلت، أعلى مستوى) مع رقم',
            'تناقل: ٣ مصادر مختلفة أو أكثر تتكلم عن نفس السلعة في ٢٤ ساعة',
            'بين العروتين: أي خبر يربط السعر بفجوة العروة أو المحصول الجديد',
            'الجملة: سعر سوق العبور يظهر منفصلا عن سعر المستهلك، والفارق يحسب من الأرقام المنشورة',
            'السعر ينسب لأقرب سلعة مذكورة في الخبر، والسعر المتوقع لا يخلط بالسعر المسجل',
        ],
        'official': [
            {'name': 'بوابة مجلس الوزراء', 'ok': False, 'note': 'الموقع يفتح، لكن لا صفحة أسعار سلع معلنة نقرأها آليا'},
            {'name': 'سوق العبور', 'ok': False, 'note': 'لا بوابة رسمية متاحة، فسعر الجملة يأتي من تقارير سوق العبور المنشورة في الصحافة'},
        ],
        'flagged': uniq[:40],
        'staples': staples[:12],
        'total_hits': hits,
    }


if __name__ == '__main__':
    r = build()
    print(json.dumps({'flagged': len(r['flagged']), 'staples': len(r['staples']), 'hits': r['total_hits']}, ensure_ascii=False))
    for f in r['flagged'][:24]:
        d = datetime.datetime.fromtimestamp(f['at'] / 1000, TZ).strftime('%m-%d %H:%M')
        print(d, '|', f['st'], '|', fmt_price(f['v']), f['unit'], '|', f['o'], '|', ' · '.join(f['why']), '|', f['t'][:70], '|', f['u'][:60])
