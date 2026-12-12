import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  GROWTH_AI_DRAFT_STATUS,
  GROWTH_AI_SOURCE_TYPE,
  applyAiDraftApi,
  canApplyAiDraft,
  canEditAiDraft,
  canRetryAiDraft,
  getAiDraftStatusMeta,
  getAiSourceTypeLabel,
  retryAiDraftApi,
} from '@/api/growth/ai-draft'
import {
  GROWTH_CAMPAIGN_STATUS,
  buildStandardUtmUrl,
  createTrackingLinkApi,
  getAttributionSummaryApi,
  getCampaignStatusMeta,
  isValidLandingPath,
} from '@/api/growth/campaign'
import {
  GROWTH_GSC_SYNC_STATUS,
  GROWTH_SEO_TODO_ISSUE_TYPE,
  formatCtrPercent,
  getGscSyncStatusMeta,
  getSeoTodoIssueMeta,
  syncGscConnectionApi,
  updateSeoTodoApi,
} from '@/api/growth/gsc'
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

describe('Growth 增长运营规则与接口契约', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('站内落地路径校验应拦截开放重定向并标准拼装 UTM 与 tf_cid', () => {
    expect(isValidLandingPath('/products/cnc-lathe')).toBe(true)
    expect(isValidLandingPath('https://evil.com/phish')).toBe(false)
    expect(isValidLandingPath('//evil.com/phish')).toBe(false)
    expect(isValidLandingPath('products/no-leading-slash')).toBe(false)

    const url = buildStandardUtmUrl({
      primaryHost: 'https://www.apexcnc.com/',
      landingPath: '/products/cnc-lathe',
      utmSource: 'linkedin',
      utmMedium: 'paid_social',
      utmCampaign: 'q4_launch',
      utmContent: 'video_1',
      linkCode: 'cid_8899',
    })
    expect(url).toBe(
      'https://www.apexcnc.com/products/cnc-lathe?utm_source=linkedin&utm_medium=paid_social&utm_campaign=q4_launch&utm_content=video_1&tf_cid=cid_8899',
    )
    expect(getCampaignStatusMeta(GROWTH_CAMPAIGN_STATUS.ACTIVE).label).toBe('进行中')
  })

  it('AI 草稿失败降级路径：FAILED 状态同时允许重试与直接人工编辑，保存正文后可采纳', () => {
    expect(canRetryAiDraft(GROWTH_AI_DRAFT_STATUS.FAILED)).toBe(true)
    expect(canRetryAiDraft(GROWTH_AI_DRAFT_STATUS.GENERATED)).toBe(false)

    expect(canEditAiDraft(GROWTH_AI_DRAFT_STATUS.FAILED)).toBe(true)
    expect(canEditAiDraft(GROWTH_AI_DRAFT_STATUS.QUEUED)).toBe(false)
    expect(canEditAiDraft(GROWTH_AI_DRAFT_STATUS.APPLIED)).toBe(false)

    expect(
      canApplyAiDraft({
        status: GROWTH_AI_DRAFT_STATUS.EDITED,
        finalContent: { title: 'CNC Lathe X1' },
      }),
    ).toBe(true)
    expect(
      canApplyAiDraft({
        status: GROWTH_AI_DRAFT_STATUS.EDITED,
        finalContent: { title: '   ' },
      }),
    ).toBe(false)

    expect(getAiDraftStatusMeta(GROWTH_AI_DRAFT_STATUS.FAILED).label).toBe('AI 失败待人工')
    expect(getAiSourceTypeLabel(GROWTH_AI_SOURCE_TYPE.MANUAL_FALLBACK)).toBe('纯人工降级撰写')
  })

  it('GSC CTR 百分比格式化与待办/同步元数据准确', () => {
    expect(formatCtrPercent(0.02346)).toBe('2.35%')
    expect(formatCtrPercent(null)).toBe('-')
    expect(getGscSyncStatusMeta(GROWTH_GSC_SYNC_STATUS.ERROR).tagType).toBe('danger')
    expect(getSeoTodoIssueMeta(GROWTH_SEO_TODO_ISSUE_TYPE.HIGH_IMP_LOW_CTR).label).toBe('高展现低 CTR')
  })

  it('UTM 链接生成、归因汇总、AI 草稿重试/采纳与 GSC 同步/待办接口路径正确', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter({})

    await createTrackingLinkApi({
      campaignId: 'cmp-1',
      siteId: 'site-1',
      label: 'LinkedIn #1',
      landingPath: '/products',
      utmSource: 'linkedin',
      utmMedium: 'social',
      utmCampaign: 'q4',
    })
    await getAttributionSummaryApi({ siteId: 'site-1' })
    await retryAiDraftApi('draft-1')
    await applyAiDraftApi('draft-1', { targetType: 'pim_site_product', targetId: 'sp-1' })
    await syncGscConnectionApi('site-1')
    await updateSeoTodoApi('todo-1', { status: 2 })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'POST /growth/tracking-links',
      'GET /growth/attribution/summary',
      'POST /growth/ai-drafts/draft-1/retry',
      'POST /growth/ai-drafts/draft-1/apply',
      'POST /growth/gsc/connections/site-1/sync',
      'PUT /growth/seo-todos/todo-1',
    ])
  })
})
