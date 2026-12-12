import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  CMS_DNS_STATUS,
  CMS_RELEASE_STATUS,
  CMS_SITE_STATUS,
  CMS_TLS_STATUS,
  createPreviewTokenApi,
  generateClientBatchKey,
  getCmsDnsStatusMeta,
  getCmsSiteStatusMeta,
  getCmsTlsStatusMeta,
  getReleaseStatusMeta,
  isPublishPrecheckReady,
  normalizeDomainHost,
  precheckPublishSiteApi,
  retryProvisionBatchFailedApi,
  rollbackSiteReleaseApi,
  verifySiteDomainApi,
} from '@/api/cms/site'
import { getTemplateImpactPreviewApi, syncTemplateToSitesApi } from '@/api/cms/template'
import { http } from '@/api/http'

vi.mock('element-plus', () => ({ ElMessage: { error: vi.fn() } }))

function mockOkAdapter(payload: unknown = { ok: true }) {
  const calls: InternalAxiosRequestConfig[] = []
  http.defaults.adapter = async (config) => {
    calls.push(config)
    return {
      data: { code: 0, data: payload },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  return calls
}

describe('CMS 站群管理规则与接口契约', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('域名归一化应去除协议、路径、端口并转小写', () => {
    expect(normalizeDomainHost('  HTTPS://WWW.Brand-CNC.COM:8443/products  ')).toBe('www.brand-cnc.com')
    expect(normalizeDomainHost('Shop.Example.com')).toBe('shop.example.com')
  })

  it('发布联检判定仅在无阻断项且 passed=true 时放行', () => {
    expect(isPublishPrecheckReady(null)).toBe(false)
    expect(
      isPublishPrecheckReady({
        passed: false,
        blockingCount: 1,
        warningCount: 0,
        items: [],
      }),
    ).toBe(false)
    expect(
      isPublishPrecheckReady({
        passed: true,
        blockingCount: 0,
        warningCount: 1,
        items: [],
      }),
    ).toBe(true)
  })

  it('批量建站客户端幂等键生成格式符合预期且各状态元数据完备', () => {
    const key = generateClientBatchKey('cnc')
    expect(key).toMatch(/^cnc-\d{14}-[a-z0-9]+$/)
    expect(getCmsSiteStatusMeta(CMS_SITE_STATUS.ACTIVE).label).toBe('已启用')
    expect(getCmsDnsStatusMeta(CMS_DNS_STATUS.ERROR).tagType).toBe('danger')
    expect(getCmsTlsStatusMeta(CMS_TLS_STATUS.EXPIRING).tagType).toBe('warning')
    expect(getReleaseStatusMeta(CMS_RELEASE_STATUS.ACTIVE).label).toBe('当前生效')
  })

  it('域名探测、失败续跑、预览令牌、发布预检、版本回滚与模板同步接口路径正确', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter({})

    await verifySiteDomainApi('site-1', 'dom-1')
    await retryProvisionBatchFailedApi('batch-1', { overrides: [{ itemId: 'item-1', siteCode: 'new-code' }] })
    await createPreviewTokenApi('site-1', 30)
    await precheckPublishSiteApi('site-1', { skipMailRoutingCheck: true })
    await rollbackSiteReleaseApi('site-1', 'rel-2')
    await getTemplateImpactPreviewApi('tpl-1')
    await syncTemplateToSitesApi('tpl-1', { siteIds: ['site-1'], forceOverwrite: false })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'POST /cms/sites/site-1/domains/dom-1/verify',
      'POST /cms/provision-batches/batch-1/retry-failed',
      'POST /cms/sites/site-1/preview-tokens',
      'POST /cms/sites/site-1/publish/precheck',
      'POST /cms/sites/site-1/releases/rel-2/rollback',
      'GET /cms/templates/tpl-1/impact-preview',
      'POST /cms/templates/tpl-1/sync-sites',
    ])
  })
})
