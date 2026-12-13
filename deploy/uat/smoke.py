#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""TradeFlow 本地 UAT 业务链冒烟脚本：对已部署实例（默认 http://localhost:8080）走完整业务链验收。

覆盖链路：登录鉴权 → 权限点装配 → 建站绑域 → 首页页面与区块 → 商品上架 → 发布联检与发布
→ Storefront SSR（resolve / 首页渲染）→ 公开询盘受理（含幂等）→ Outbox 任务生产与 Worker 消费
→ 经营看板运维总览。

用法：python3 deploy/uat/smoke.py [前端基址，默认 http://localhost:8080]
退出码：全部通过 0；任一环节失败 1（输出逐项 PASS/FAIL 清单）。
"""
import hashlib
import hmac
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request
import urllib.parse

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080').rstrip('/')
STOREFRONT = os.environ.get('UAT_STOREFRONT_URL', 'http://localhost:3100').rstrip('/')
SIGN_SECRET = 'dev-sign-secret'   # 与 UAT server.env 的 SIGNATURE_SECRET 一致
SEED_USER = ('admin', 'admin123')
SITE_HOST = 'uat-demo.tradeflow.local'

results = []


def check(name, ok, detail=''):
    results.append((name, ok, detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f'  —— {detail}' if detail and not ok else ''))


def request(method, path, body=None, token=None, host_header=None):
    """签名请求：path 传含 /api 前缀的完整路径（与签名串保持一致）。"""
    url = f'{BASE}{path}'
    body_text = '' if body is None else json.dumps(body, separators=(',', ':'), ensure_ascii=False)
    headers = {'Content-Type': 'application/json'}
    if host_header:
        headers['Host'] = host_header
    if token:
        headers['Authorization'] = f'Bearer {token}'
    if method.upper() in ('POST', 'PUT', 'PATCH', 'DELETE'):
        ts = str(int(time.time() * 1000))
        nonce = secrets.token_hex(16)
        sign_str = '\n'.join([method.upper(), path, body_text, ts, nonce])
        headers.update({
            'sign': hmac.new(SIGN_SECRET.encode(), sign_str.encode(), hashlib.sha256).hexdigest(),
            'timestamp': ts,
            'noncestr': nonce,
        })
    req = urllib.request.Request(url, data=(body_text.encode() if body is not None else None), headers=headers, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode())
            return resp.status, payload
    except urllib.error.HTTPError as exc:
        try:
            return exc.code, json.loads(exc.read().decode())
        except Exception:
            return exc.code, {}


def main():
    # ---- 1. 登录鉴权 ----
    status, body = request('POST', '/api/system/auth/login', {'username': SEED_USER[0], 'password': SEED_USER[1]})
    token = (body.get('data') or {}).get('token', '')
    check('登录鉴权（种子账号）', status == 200 and bool(token), f'HTTP {status} code={body.get("code")}')
    if not token:
        return finish()

    # ---- 2. 权限点装配 ----
    status, body = request('GET', '/api/system/auth/get-permission-info', token=token)
    permissions = (body.get('data') or {}).get('permissions') or []
    check('权限点装配（super_admin 全集）', status == 200 and len(permissions) >= 100,
          f'共 {len(permissions)} 项权限点')

    # ---- 3. 建站绑域（幂等：同编码站点复用） ----
    status, body = request('GET', '/api/cms/sites?pageNo=1&keyword=uat-demo&pageSize=50', token=token)
    data = body.get('data') or {}
    rows = data.get('list') or data.get('items') or (data if isinstance(data, list) else [])
    existing = next((r for r in rows if r.get('code') == 'uat-demo'), None)
    if existing and existing.get('id'):
        site_id = existing['id']
        check('建站与主域绑定（复用已有站点）', True, f'复用 {site_id}')
    else:
        status, body = request('POST', '/api/cms/sites', {
            'code': 'uat-demo',
            'name': 'UAT 验收站',
            'locales': ['en', 'zh-CN'],
            'defaultLocale': 'en',
            'primaryHost': SITE_HOST,
            'navigationI18n': {'en': [{'label': 'Products', 'path': '/products'}], 'zh-CN': [{'label': '产品中心', 'path': '/products'}]},
            'seoDefaultsI18n': {'en': {'title': 'UAT Demo Store', 'description': 'TradeFlow UAT smoke site'}},
        }, token=token)
        site = body.get('data') or {}
        site_id = site.get('id', '')
        check('建站与主域绑定', status == 200 and bool(site_id), f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    # ---- 4. 首页页面与区块（建站自动带首页时直接复用） ----
    status, body = request('GET', f'/api/cms/sites/{site_id}/pages', token=token)
    data = body.get('data')
    page_rows = data.get('list') or data.get('items') if isinstance(data, dict) else (data or [])
    home = next((p for p in page_rows if p.get('slug') == '/'), None)
    if home and home.get('id'):
        page_id = home['id']
        check('建首页页面（复用建站自带首页）', True, f'复用 {page_id}')
    else:
        status, body = request('POST', f'/api/cms/sites/{site_id}/pages', {
            'slug': '/',
            'pageType': 1,
            'titleI18n': {'en': 'Home', 'zh-CN': '首页'},
            'isEnabled': True,
        }, token=token)
        page = body.get('data') or {}
        page_id = page.get('id', '')
        check('建首页页面', status == 200 and bool(page_id), f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    status, body = request('PUT', f'/api/cms/pages/{page_id}/blocks', {
        'blocks': [
            {
                'blockKey': 'hero',
                'blockType': 'HERO',
                'contentI18n': {
                    'en': {'headline': 'UAT Demo Store', 'subline': 'Smoke verified storefront'},
                    'zh-CN': {'headline': 'UAT 验收站', 'subline': '冒烟验收的独立站首页'},
                },
                'sort': 0,
                'isVisible': True,
            },
            {
                'blockKey': 'products',
                'blockType': 'PRODUCT_GRID',
                'sort': 1,
                'isVisible': True,
            },
            {
                'blockKey': 'inquiry',
                'blockType': 'INQUIRY_FORM',
                'sort': 2,
                'isVisible': True,
            },
        ],
    }, token=token)
    check('保存首页区块（含询盘表单区块）', status == 200, f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    # ---- 5. 商品 + SKU + 站点上架（幂等：同编码复用） ----
    status, body = request('GET', '/api/pim/products?pageNo=1&keyword=SKU-UAT-001&pageSize=50', token=token)
    data = body.get('data') or {}
    product_rows = data.get('list') or data.get('items') or (data if isinstance(data, list) else [])
    existing = next((p for p in product_rows if p.get('spuCode') == 'SKU-UAT-001'), None)
    if existing and existing.get('id'):
        product_id = existing['id']
        check('商品创建（复用已有商品）', True, f'复用 {product_id}')
    else:
        status, body = request('POST', '/api/pim/products', {
            'spuCode': 'SKU-UAT-001',
            'nameI18n': {'en': 'UAT Demo Product', 'zh-CN': 'UAT 验收商品'},
            'summaryI18n': {'en': 'Smoke test item', 'zh-CN': '冒烟测试商品'},
            'status': 1,
        }, token=token)
        created = body.get('data')
        product_id = created.get('id') if isinstance(created, dict) else created
        check('商品创建', status == 200 and bool(product_id), f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    status, body = request('GET', f'/api/pim/skus?pageNo=1&keyword=SKU-UAT-001&pageSize=50', token=token)
    data = body.get('data') or {}
    sku_rows = data.get('list') or data.get('items') or (data if isinstance(data, list) else [])
    existing_sku = next((s for s in sku_rows if s.get('skuCode') == 'SKU-UAT-001-A'), None)
    if not (existing_sku and existing_sku.get('id')):
        status, body = request('POST', '/api/pim/skus', {
            'productId': product_id,
            'skuCode': 'SKU-UAT-001-A',
            'nameI18n': {'en': 'Standard', 'zh-CN': '标准版'},
            'unit': 'PCS',
            'status': 1,
        }, token=token)
        sku_created = body.get('data')
        sku_id = sku_created.get('id') if isinstance(sku_created, dict) else sku_created
        check('创建 SKU（非停用规格）', status == 200 and bool(sku_id), f'HTTP {status} code={body.get("code")} msg={body.get("message")}')
    else:
        sku_id = existing_sku['id']
        if existing_sku.get('status') == 0 and existing_sku.get('productId') == product_id:
            status, body = request('PUT', f'/api/pim/skus/{sku_id}/status', {'status': 1}, token=token)
            check('上架历史 UAT 草稿 SKU', status == 200 and body.get('code') == 0)
        else:
            check('复用本商品的已上架 SKU', existing_sku.get('status') == 1 and existing_sku.get('productId') == product_id)

    status, body = request('POST', '/api/pim/site-products/batch-assign', {
        'siteId': site_id,
        'productIds': [product_id],
        'isPublished': True,
    }, token=token)
    check('产品上架至站点', status == 200, f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    # ---- 6. 发布联检与发布 ----
    status, body = request('POST', f'/api/cms/sites/{site_id}/publish/precheck', {'skipMailRouteCheck': True}, token=token)
    items = ((body.get('data') or {}).get('items')) or []
    blocking_failed = [i for i in items if not i.get('passed') and i.get('blocking')]
    check('发布前联检（无阻塞项）', status == 200 and not blocking_failed,
          f'联检 {len(items)} 项，阻塞未过：{[(i.get("key"), i.get("message")) for i in blocking_failed]}')

    status, body = request('POST', f'/api/cms/sites/{site_id}/publish', {'skipMailRouteCheck': True, 'releaseNote': 'UAT 冒烟发布'}, token=token)
    published = body.get('data') or {}
    task_id = published.get('outboxTaskId')
    release_id = (published.get('release') or {}).get('id')
    check('站点发布（快照冻结）', status == 200 and bool(task_id and release_id),
          f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    # 等待本次快照真正生效，防止 SSR 读取上一版页面。
    deadline = time.monotonic() + 30
    task_ok = False
    while task_id and release_id and time.monotonic() < deadline:
        status, body = request('GET', f'/api/system/outbox/tasks/{task_id}', token=token)
        task = body.get('data') or {}
        payload = task.get('payload') or {}
        if (status == 200 and task.get('status') == 2 and task.get('id') == task_id
                and task.get('taskType') == 'cms.site.publish' and payload.get('siteId') == site_id
                and payload.get('releaseId') == release_id):
            task_ok = True
            break
        time.sleep(1)
    check('Worker 消费本次站点发布任务', task_ok, f'发布任务 {task_id} 未确认成功，版本 {release_id}')
    if not task_ok:
        return finish()

    status, body = request('PUT', f'/api/cms/sites/{site_id}/status', {'status': 1}, token=token)
    check('站点启用（草稿 → 启用）', status == 200, f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    # ---- 7. Storefront SSR ----
    status, body = request('GET', f'/api/public/storefront/resolve?host={SITE_HOST}', host_header=SITE_HOST)
    resolved = body.get('data') or body
    check('Storefront Host 解析', status == 200 and (resolved.get('site') or {}).get('id') == site_id,
          f'HTTP {status} code={body.get("code")} data={json.dumps(body.get("data"), ensure_ascii=False)[:120] if status == 200 else body.get("message")}')
    status, body = request('GET', f'/api/public/storefront/pages?siteId={site_id}&slug=/', host_header=SITE_HOST)
    page_data = body.get('data') or {}
    check('Storefront 首页数据（含区块）', status == 200 and bool(page_data), f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    import urllib.request as _ur
    try:
        req = _ur.Request(f'{STOREFRONT}/', headers={'Host': SITE_HOST})
        with _ur.urlopen(req, timeout=20) as resp:
            html = resp.read().decode()
        ssr_ok = resp.status == 200 and ('UAT Demo Store' in html or 'UAT 验收站' in html)
        check('Storefront SSR 首页渲染（按 Host）', ssr_ok, f'HTTP {resp.status}，响应 {len(html)} 字节')
    except urllib.error.HTTPError as exc:
        check('Storefront SSR 首页渲染（按 Host）', False, f'HTTP {exc.code}')

    # ---- 8. 公开询盘受理（幂等） ----
    status, body = request('GET', f'/api/public/storefront/products?siteId={site_id}&pageNo=1&pageSize=20&keyword=SKU-UAT-001&locale=en',
                           host_header=SITE_HOST)
    catalog = (body.get('data') or {}).get('list') or []
    product = next((p for p in catalog if p.get('productId') == product_id), {})
    sku = next((s for s in product.get('skus', []) if s.get('id') == sku_id), {})
    catalog_ok = (status == 200 and bool(product_id and sku_id) and sku.get('skuCode') == 'SKU-UAT-001-A'
                  and bool(product.get('siteSlug') and (product.get('titleI18n') or {}).get('en')))
    check('公开目录返回真实商品与可询盘 SKU', catalog_ok, f'HTTP {status} code={body.get("code")}')
    if not catalog_ok:
        return finish()
    slug = urllib.parse.quote(product['siteSlug'], safe='')
    for path, label in [('/products', '商品列表'), (f'/products/{slug}', '商品详情')]:
        try:
            req = _ur.Request(f'{STOREFRONT}{path}', headers={'Host': SITE_HOST})
            with _ur.urlopen(req, timeout=20) as resp:
                html = resp.read().decode().split('</main>')[0]
            check(f'Storefront SSR {label}展示标题与 SKU', resp.status == 200 and 'SKU-UAT-001-A' in html
                  and product['titleI18n']['en'] in html, f'HTTP {resp.status}')
        except urllib.error.URLError as exc:
            check(f'Storefront SSR {label}展示标题与 SKU', False, str(exc))

    idem = f'uat-smoke-{secrets.token_hex(12)}'
    inquiry_body = {
        'siteId': site_id,
        'submissionKey': idem,
        'fullName': 'UAT Buyer',
        'email': 'uat-buyer@example.com',
        'companyName': 'UAT Demo Ltd',
        'countryCode': 'US',
        'items': [{'productId': product['productId'], 'skuId': sku['id'], 'quantity': 100}],
    }
    status, body = request('POST', '/api/public/crm/inquiries', inquiry_body, host_header=SITE_HOST)
    first = body.get('data') or {}
    inquiry_id = first.get('inquiryId')
    inquiry_no = first.get('inquiryNo')
    check('公开询盘受理', status == 200 and bool(inquiry_id and inquiry_no), f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    status, body = request('POST', '/api/public/crm/inquiries', inquiry_body, host_header=SITE_HOST)
    again = body.get('data') or {}
    same = bool(inquiry_id and inquiry_no) and again.get('inquiryId') == inquiry_id and again.get('inquiryNo') == inquiry_no
    check('询盘幂等重放（同键返回原结果）', status == 200 and same, f'HTTP {status} code={body.get("code")}')
    if not same:
        return finish()

    # ---- 9. 后台核对本次询盘快照 ----
    status, body = request('GET', f'/api/crm/inquiries/{inquiry_id}', token=token)
    inquiry = body.get('data') or {}
    lines = inquiry.get('items') or []
    snapshot_ok = (status == 200 and inquiry.get('siteId') == site_id and inquiry.get('inquiryNo') == inquiry_no
                   and len(lines) == 1 and lines[0].get('productId') == product_id and lines[0].get('skuId') == sku_id
                   and lines[0].get('quantity') == 100 and bool(lines[0].get('skuVersionId'))
                   and lines[0].get('skuCodeSnapshot') == sku['skuCode'])
    check('本次询盘的站点、商品、规格版本与数量', snapshot_ok, f'询盘 {inquiry_no} 未匹配预期快照')

    # ---- 10. 经营看板 ----
    status, body = request('GET', '/api/analytics/ops-health', token=token)
    check('经营看板运维总览', status == 200 and body.get('code') == 0, f'HTTP {status} code={body.get("code")} msg={body.get("message")}')

    return finish()


def finish():
    failed = [r for r in results if not r[1]]
    print()
    print(f'UAT 冒烟结果：{len(results) - len(failed)}/{len(results)} 通过')
    if failed:
        for name, _, detail in failed:
            print(f'  未通过：{name} —— {detail}')
        sys.exit(1)
    sys.exit(0)


if __name__ == '__main__':
    main()
