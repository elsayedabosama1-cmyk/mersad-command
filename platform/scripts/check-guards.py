#!/usr/bin/env python3
"""إثبات حمايات النشر على العامل المنشور ببيانات حقيقية.

ينشئ عنصرين اختباريين ووجهة اختبارية (مسودة فقط)، ثم:
  1) نشر عنصر مجمّد            → يجب أن يُرفض
  2) نشر إلى وجهة مسودة فقط     → يجب أن يُرفض
  3) نشر نسخة غير معتمدة        → يجب أن يُرفض
  4) اعتماد النسخة ثم النشر     → يجب أن ينجح (الحمايات لا ترفض كل شيء)
ثم يحذف كل آثار الاختبار ويعيد أعداد الصحة.

الاستخدام: python3 platform/scripts/check-guards.py --token-file /tmp/mersad_token
"""
import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

WORKER = 'https://media-command-center.elsayedabosama1.workers.dev'
TEST_DEST = {
    'id': 9001, 'key': 'test-draft-only', 'name': 'اختبار الحماية: وجهة مسودة فقط',
    'kind': 'facebook_page', 'url': None, 'publish_mode': 'draft_only',
    'approval_required': 1, 'content_review': 1, 'notifications': 0, 'scheduling': 0, 'active': 1,
}
FROZEN_ITEM = {
    'id': 9001, 'kind': 'post', 'title': 'اختبار الحماية: عنصر مجمّد (يُحذف بعد الاختبار)',
    'body': 'عنصر اختباري للتحقق من رفض نشر المحتوى المجمّد.', 'status': 'frozen', 'current_version': 1,
    'source_url': None, 'source_name': 'اختبار', 'verification': 'checking', 'story_ref': 'test:guard',
}
DRAFT_ITEM = {
    'id': 9002, 'kind': 'post', 'title': 'اختبار الحماية: عنصر غير معتمد (يُحذف بعد الاختبار)',
    'body': 'عنصر اختباري للتحقق من رفض النشر قبل الموافقة.', 'status': 'draft', 'current_version': 1,
    'source_url': None, 'source_name': 'اختبار', 'verification': 'checking', 'story_ref': 'test:guard',
}


def call(worker, path, body=None, method=None, token=None, timeout=90):
    data = None if body is None else json.dumps(body).encode('utf-8')
    req = urllib.request.Request(worker + path, data=data, method=method or ('POST' if data else 'GET'))
    req.add_header('content-type', 'application/json')
    req.add_header('user-agent', 'mersad-guard-check/1.0')
    if token:
        req.add_header('authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode('utf-8') or '{}')
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf-8', 'replace')
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {'raw': raw[:300]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--worker', default=WORKER)
    ap.add_argument('--token-file', required=True)
    ap.add_argument('--out')
    a = ap.parse_args()
    token = Path(a.token_file).read_text(encoding='utf-8').strip()
    steps = []

    def step(name, expect, status, body):
        ok = status == expect
        steps.append({'step': name, 'expect': expect, 'status': status, 'ok': ok, 'body': body})
        print(f"[{'PASS' if ok else 'FAIL'}] {name}: HTTP {status} (expected {expect}) :: {json.dumps(body, ensure_ascii=False)[:220]}")
        return ok

    # 0) دليل على أن المحتوى الحقيقي وصل: أحد منشورات اليوم من اللقطة
    st, items = call(a.worker, '/api/items?q=' + urllib.parse.quote('الذهب النهاردة'), token=token)
    found = [i for i in items.get('items', []) if 'الذهب النهاردة' in (i.get('title') or '')]
    steps.append({'step': 'real content readable through the API', 'status': st,
                  'found': found[:2], 'items_returned': len(items.get('items', []))})
    print(f"[{'PASS' if st == 200 and found else 'FAIL'}] real content: HTTP {st}, gold-price post found: {bool(found)}")
    if found:
        print('   ', json.dumps(found[0], ensure_ascii=False))

    # تجهيز العناصر الاختبارية
    st, r = call(a.worker, '/api/sync', {'items': [FROZEN_ITEM, DRAFT_ITEM], 'destinations': [TEST_DEST]}, token=token)
    step('fixtures created', 200, st, r)

    # 1) عنصر مجمّد
    st, r = call(a.worker, '/api/items/9001/publish', {'destinationId': 2}, token=token)
    step('frozen item rejected', 409, st, r)

    # 2) وجهة مسودة فقط
    st, r = call(a.worker, '/api/items/9002/publish', {'destinationId': TEST_DEST['id']}, token=token)
    step('draft-only destination rejected', 409, st, r)

    # 3) نسخة غير معتمدة على وجهة تطلب موافقة
    st, r = call(a.worker, '/api/items/9002/publish', {'destinationId': 2}, token=token)
    step('unapproved version rejected', 409, st, r)

    # 4) اعتماد ثم نشر: يجب أن ينجح
    st, r = call(a.worker, '/api/items/9002/decisions', {'decision': 'approved', 'reason': 'اختبار الحماية'}, token=token)
    step('approval recorded', 200, st, r)
    st, r = call(a.worker, '/api/items/9002/publish', {'destinationId': 2}, token=token)
    step('publish succeeds after approval', 201, st, r)

    # تنظيف كامل
    st1, r1 = call(a.worker, '/api/items/9001', method='DELETE', token=token)
    st2, r2 = call(a.worker, '/api/items/9002', method='DELETE', token=token)
    st3, r3 = call(a.worker, '/api/destinations/9001', method='DELETE', token=token)
    steps.append({'step': 'cleanup', 'items': [st1, st2], 'destination': st3, 'bodies': [r1, r2, r3]})
    print(f"cleanup: item9001 {st1}, item9002 {st2}, destination9001 {st3}")

    st, health = call(a.worker, '/api/health')
    steps.append({'step': 'final health', 'status': st, 'counts': health.get('counts')})
    print('final health:', st, json.dumps(health.get('counts'), ensure_ascii=False))

    payload = {'worker': a.worker, 'steps': steps}
    if a.out:
        Path(a.out).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
    failed = [s for s in steps if s.get('ok') is False]
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
