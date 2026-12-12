import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  CRM_OPPORTUNITY_STAGE,
  canReopenOpportunity,
  mergeAccountApi,
  reopenOpportunityApi,
} from '@/api/crm/account'
import {
  CRM_INQUIRY_ASSIGNMENT_STATUS,
  buildPrivateStorageDownloadUrl,
  canClaimInquiry,
  canDownloadInquiryAttachment,
  claimInquiryApi,
  getInquiryPageApi,
  reassignInquiryApi,
  resolveMatchReviewApi,
} from '@/api/crm/inquiry'
import {
  CRM_AFTER_SALES_ISSUE_STATUS,
  CRM_RECOMMENDATION_STATUS,
  canCancelRecommendation,
  canCloseAfterSalesTask,
  canDispatchRecommendation,
  cancelRecommendationApi,
  createRepurchaseOpportunityApi,
  sendRecommendationApi,
} from '@/api/crm/lifecycle'
import { executeHandoverApi, isValidHandoverUsers } from '@/api/crm/routing'
import { getCrmWorkbenchApi } from '@/api/crm/workbench'
import { http } from '@/api/http'

vi.mock('element-plus', () => ({ ElMessage: { error: vi.fn() } }))

function mockOkAdapter(payload: unknown = { list: [], total: 0 }) {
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

describe('CRM 询盘、分单与客户经营规则与接口契约', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('询盘认领状态、私有附件安全扫描门禁与受控下载链接拼装正确', () => {
    expect(canClaimInquiry(CRM_INQUIRY_ASSIGNMENT_STATUS.UNASSIGNED)).toBe(true)
    expect(canClaimInquiry(CRM_INQUIRY_ASSIGNMENT_STATUS.PENDING_ACCEPT)).toBe(true)
    expect(canClaimInquiry(CRM_INQUIRY_ASSIGNMENT_STATUS.ACCEPTED)).toBe(false)
    expect(canClaimInquiry(CRM_INQUIRY_ASSIGNMENT_STATUS.DISPUTED)).toBe(false)

    expect(canDownloadInquiryAttachment(1)).toBe(true)
    expect(canDownloadInquiryAttachment(0)).toBe(false)
    expect(canDownloadInquiryAttachment(2)).toBe(false)

    expect(
      buildPrivateStorageDownloadUrl('private/crm/inquiries/s1/i1/spec.pdf', 'spec.pdf'),
    ).toBe(
      '/api/system/storage/download?key=private%2Fcrm%2Finquiries%2Fs1%2Fi1%2Fspec.pdf&filename=spec.pdf',
    )
  })

  it('商机丢单重开、离职交接防同人、售后关闭门禁与推荐五重抑制规则正确', () => {
    expect(canReopenOpportunity(CRM_OPPORTUNITY_STAGE.LOST)).toBe(true)
    expect(canReopenOpportunity(CRM_OPPORTUNITY_STAGE.WON)).toBe(false)

    expect(isValidHandoverUsers('u1', 'u2')).toBe(true)
    expect(isValidHandoverUsers('u1', 'u1')).toBe(false)
    expect(isValidHandoverUsers('', 'u2')).toBe(false)

    expect(canCloseAfterSalesTask([{ status: CRM_AFTER_SALES_ISSUE_STATUS.RESOLVED }])).toBe(true)
    expect(canCloseAfterSalesTask([{ status: CRM_AFTER_SALES_ISSUE_STATUS.OPEN }])).toBe(false)

    expect(
      canDispatchRecommendation([
        { layer: 1, layerName: '未解决售后问题', blocked: false, reason: null },
        { layer: 2, layerName: '全局退订抑制', blocked: false, reason: null },
      ]),
    ).toBe(true)
    expect(
      canDispatchRecommendation([
        { layer: 1, layerName: '未解决售后问题', blocked: true, reason: '存在未处理客诉' },
      ]),
    ).toBe(false)

    expect(canCancelRecommendation(CRM_RECOMMENDATION_STATUS.QUEUED)).toBe(true)
    expect(canCancelRecommendation(CRM_RECOMMENDATION_STATUS.SENT)).toBe(false)
  })

  it('CRM 工作台、询盘认领/改派/裁决、客户合并、交接与复购推荐接口路径正确', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter({ ok: true })

    await getCrmWorkbenchApi({ pageNo: 1, pageSize: 10 })
    await getInquiryPageApi({ pageNo: 1, pageSize: 20, keyword: 'INQ' })
    await claimInquiryApi('inq-1')
    await reassignInquiryApi('inq-1', { ownerId: 'user-2', reason: '负载调整' })
    await resolveMatchReviewApi('rev-1', { action: 'MERGE', targetAccountId: 'acc-1', decisionNote: '同企业' })
    await mergeAccountApi({ sourceAccountId: 'acc-2', targetAccountId: 'acc-1', reason: '重复建档' })
    await reopenOpportunityApi('opp-1', { reason: '客户重启预算' })
    await executeHandoverApi({ fromUserId: 'u1', toUserId: 'u2', handoverReason: '离职交接' })
    await sendRecommendationApi({
      accountId: 'acc-1',
      contactId: 'con-1',
      siteId: 'site-1',
      recommendedSkus: [{ skuId: 'sku-1', skuCode: 'CNC-01', productName: '刀片', siteAvailable: true, reason: '补货' }],
      reasonText: '周期补货',
      senderIdentityId: 'sid-1',
      emailSubject: 'Consumable Restock',
      emailBodyHtml: '<p>Hello</p>',
    })
    await cancelRecommendationApi('rec-1')
    await createRepurchaseOpportunityApi({
      accountId: 'acc-1',
      originOrderId: 'ord-1',
      activeSiteId: 'site-1',
      title: '季度复购',
    })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'GET /crm/workbench',
      'GET /crm/inquiries',
      'POST /crm/inquiries/inq-1/claim',
      'POST /crm/inquiries/inq-1/reassign',
      'POST /crm/match-reviews/rev-1/resolve',
      'POST /crm/accounts/merge',
      'POST /crm/opportunities/opp-1/reopen',
      'POST /crm/handovers',
      'POST /crm/recommendations/send',
      'POST /crm/recommendations/rec-1/cancel',
      'POST /crm/repurchase/opportunities',
    ])
  })
})
