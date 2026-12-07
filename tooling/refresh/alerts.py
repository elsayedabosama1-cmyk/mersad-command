"""Staple-price alerting on top of the prices track.

Reads the prices block built by price_watch.py, keeps a persistent dedupe/cap
state, and writes an outbox text file with the message to send to main.
Nothing here touches the page.
"""
import json
import os
import datetime

BASE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(BASE, 'price_alerts_state.json')
OUTBOX = os.path.join(BASE, 'alerts_outbox.txt')
CAIRO = datetime.timezone(datetime.timedelta(hours=2))
AR = '٠١٢٣٤٥٦٧٨٩'
MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
CAP_PER_DAY = 3
UNIT_WORD = {'كجم': 'كيلو', 'لتر': 'لتر', 'طبق': 'طبق'}


def ar(x):
    return ''.join(AR[int(c)] if c.isdigit() else c for c in str(x))


def day_of(ms):
    return datetime.datetime.fromtimestamp(ms / 1000, CAIRO).strftime('%Y-%m-%d')


def dhm(ms):
    d = datetime.datetime.fromtimestamp(ms / 1000, CAIRO)
    return f"{ar(d.day)} {MONTHS[d.month - 1]} {ar(d.strftime('%H:%M'))}"


def load():
    try:
        with open(STATE, encoding='utf-8') as fh:
            s = json.load(fh)
    except Exception:
        s = {}
    s.setdefault('seen', {})
    s.setdefault('sent_by_day', {})
    s.setdefault('digest_sent', {})
    s.setdefault('pending', [])
    return s


def save(s):
    tmp = STATE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        json.dump(s, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, STATE)


def key_of(f, day):
    return f"{f['st']}|{day}|{int(round(float(f['v'])))}"


def ratio(f):
    try:
        return float(f['v']) / float(f['cap']) if f['cap'] else 1.0
    except Exception:
        return 1.0


def line(f):
    unit = UNIT_WORD.get(f.get('unit', 'كجم'), 'وحدة')
    link = f.get('u') or ''
    txt = (f"{f['st']}: {ar(int(round(float(f['v']))))} جنيه لل{unit} في {f['o']}، "
           f"{dhm(f['at'])}، والسقف {ar(int(round(float(f['cap']))))} جنيه.")
    return (txt + ' ' + link).strip()


def write_outbox(s):
    if not s['pending']:
        if os.path.exists(OUTBOX):
            os.remove(OUTBOX)
        return False
    lines = [line(f) for f in s['pending']]
    with open(OUTBOX, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(lines) + '\n')
    return True


def build(prices, now_ms):
    """Queue new flags. Returns True when an outbox message is waiting."""
    flags = [f for f in (prices.get('flagged') or []) if f.get('st') and f.get('v') is not None]
    if not flags:
        return write_outbox(load())
    s = load()
    day = day_of(now_ms)
    sent_today = int(s['sent_by_day'].get(day, 0))
    queued = {key_of(f, day) for f in s['pending']}
    fresh = []
    for f in sorted(flags, key=lambda x: -x['at']):
        k = key_of(f, day)
        if k in s['seen'] or k in queued:
            continue
        s['seen'][k] = {'at': f['at'], 'o': f.get('o'), 'v': f['v']}
        fresh.append(f)
    suppressed = []
    for f in fresh:
        if sent_today < CAP_PER_DAY:
            s['pending'].append(f)
            sent_today += 1
            s['sent_by_day'][day] = sent_today
        else:
            suppressed.append(f)
    s['sent_by_day'][day] = sent_today
    # Digest: once a day, when the fourth crossing would be suppressed.
    if suppressed and not s['digest_sent'].get(day):
        top = sorted(suppressed, key=ratio, reverse=True)[:2]
        rest = len(suppressed) - len(top)
        body = [line(f) for f in top]
        if rest == 1:
            body.append('وسلعة أخرى تجاوزت سقف التنبيه اليوم.')
        elif rest > 1:
            body.append(f"و{ar(rest)} سلع أخرى تجاوزت سقف التنبيه اليوم.")
        digest = '\n'.join(body)
        s['digest_sent'][day] = True
        # digest rides the same outbox, after the capped alerts
        with open(OUTBOX + '.digest', 'w', encoding='utf-8') as fh:
            fh.write(digest + '\n')
    save(s)
    ok = write_outbox(s)
    if os.path.exists(OUTBOX + '.digest'):
        main = ''
        if ok:
            main = open(OUTBOX, encoding='utf-8').read()
        dig = open(OUTBOX + '.digest', encoding='utf-8').read()
        with open(OUTBOX, 'w', encoding='utf-8') as fh:
            fh.write((main + dig).strip() + '\n')
        os.remove(OUTBOX + '.digest')
        ok = True
    return ok


def confirm_sent():
    """Called after the message went out: drop the pending queue."""
    s = load()
    s['pending'] = []
    save(s)
    for p in (OUTBOX, OUTBOX + '.digest'):
        if os.path.exists(p):
            os.remove(p)
    return True


def seed(prices, now_ms):
    """Mark everything already reported as seen, without queueing alerts."""
    s = load()
    day = day_of(now_ms)
    n = 0
    for f in (prices.get('flagged') or []):
        if not f.get('st') or f.get('v') is None:
            continue
        k = key_of(f, day)
        if k not in s['seen']:
            s['seen'][k] = {'at': f['at'], 'o': f.get('o'), 'v': f['v'], 'seeded': True}
            n += 1
    save(s)
    return n


def run(prices, now_ms):
    """Called from gen.py each cycle."""
    try:
        if build(prices, now_ms):
            print('ALERT-QUEUED')
    except Exception as e:  # never break the page build because of alerting
        print('alerts error:', e)


if __name__ == '__main__':
    import sys
    p = os.path.join(BASE, '..', 'mersad', 'src', 'pages.json')
    p = '/downloads/mersad/src/pages.json'
    pg = json.load(open(p, encoding='utf-8'))
    prices = pg.get('prices') or {}
    now = prices.get('as_of') or int(datetime.datetime.now(CAIRO).timestamp() * 1000)
    if '--seed' in sys.argv:
        print('seeded', seed(prices, now))
    elif '--confirm-sent' in sys.argv:
        print('confirmed', confirm_sent())
    elif '--test' in sys.argv:
        fake = {'st': 'طماطم', 'v': 42, 'unit': 'كجم', 'cap': 30, 'o': 'بوابة الشروق',
                'at': now, 'why': ['السعر 42 جنيه/كجم عند سقف التنبيه 30'],
                'u': 'https://news.google.com/rss/articles/TEST'}
        fake2 = dict(fake, st='فراخ', v=120, at=now - 3600000, o='المصري اليوم')
        fake3 = dict(fake, st='بصل', v=31, at=now - 7200000, o='الوطن')
        print('queued', build({'flagged': [fake, fake2, fake3]}, now))
        print(open(OUTBOX, encoding='utf-8').read() if os.path.exists(OUTBOX) else 'no outbox')
    else:
        print('queued', build(prices, now))
        print(open(OUTBOX, encoding='utf-8').read() if os.path.exists(OUTBOX) else 'no outbox')
