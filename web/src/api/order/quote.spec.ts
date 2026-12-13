import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { http } from '@/api/http'
import {
  ORDER_CONFIRMATION_EVIDENCE_TYPE,
  ORDER_CONFIRMATION_REVIEW_STATUS,
  ORDER_QUOTE_STATUS,
  approveQuoteApi,
  buildOrderPrivateDownloadUrl,
  canConvertQuoteToOrder,
  canEditQuoteInPlace,
  canRegisterBuyerConfirmation,
  computeQuoteTotals,
  convertQuoteToOrderApi,
  createQuoteApi,
  generateQuotePdfApi,
  getQuotePageApi,
  isQuoteFrozen,
  registerBuyerConfirmationApi,
  requiresManagerReviewForQuote,
  resolveTierUnitPrice,
  reviewBuyerConfirmationApi,
  sendQuoteApi,
  submitQuoteApprovalApi,
  updateQuoteApi,
} from '@/api/order/quote'
import {
  ORDER_BATCH_STATUS,
  ORDER_CHANGE_TYPE,
  ORDER_COST_CATEGORY,
  ORDER_COST_STAGE,
  ORDER_DOCUMENT_TYPE,
  ORDER_RECEIPT_TYPE,
  approveOrderChangeApi,
  canCloseOrderFromCheck,
  closeSalesOrderApi,
  computeBaseAmount,
  createFulfillmentBatchApi,
  createOrderChangeApi,
  createOrderCostApi,
  createPaymentReceiptApi,
  createReceivablePlanApi,
  formatNullableMoney,
  getOrderCloseCheckApi,
  getOrderCostsApi,
  getSalesOrderDetailApi,
  getSalesOrderPageApi,
  hasOrderCostData,
  releaseOrderDocumentApi,
  updateFulfillmentBatchApi,
  uploadOrderDocumentApi,
} from '@/api/order/sales-order'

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

describe('Order 报价、转单与订单履约规则及接口契约', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('报价版本冻结、阶梯价匹配、整单试算与旧版确认主管复核门禁正确', () => {
    expect(isQuoteFrozen(ORDER_QUOTE_STATUS.DRAFT)).toBe(false)
    expect(isQuoteFrozen(ORDER_QUOTE_STATUS.READY_TO_SEND)).toBe(false)
    expect(isQuoteFrozen(ORDER_QUOTE_STATUS.SENT)).toBe(true)
    expect(isQuoteFrozen(ORDER_QUOTE_STATUS.SUPERSEDED)).toBe(true)

    expect(canEditQuoteInPlace(ORDER_QUOTE_STATUS.DRAFT)).toBe(true)
    expect(canEditQuoteInPlace(ORDER_QUOTE_STATUS.SENT)).toBe(false)
    expect(canRegisterBuyerConfirmation(ORDER_QUOTE_STATUS.SENT)).toBe(true)
    expect(canRegisterBuyerConfirmation(ORDER_QUOTE_STATUS.DRAFT)).toBe(false)

    const tiers = [
      { minQty: 100, unitPrice: 12.5 },
      { minQty: 500, unitPrice: 10.8 },
    ]
    expect(resolveTierUnitPrice(tiers, 50, 14)).toBe(14)
    expect(resolveTierUnitPrice(tiers, 150, 14)).toBe(12.5)
    expect(resolveTierUnitPrice(tiers, 600, 14)).toBe(10.8)

    const totals = computeQuoteTotals(
      [
        { quantity: 10, unitPrice: 20 },
        { quantity: 5, unitPrice: 15.5 },
      ],
      100,
      50,
    )
    expect(totals.lineAmounts).toEqual([200, 77.5])
    expect(totals.itemsSubtotal).toBe(277.5)
    expect(totals.totalAmount).toBe(427.5)

    expect(canConvertQuoteToOrder(ORDER_QUOTE_STATUS.SENT, null)).toBe(false)
    const confirmed = {
      quoteId: 'q1',
      requiresManagerReview: false,
      reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.PASSED,
      evidenceType: ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY,
      mailMessageId: 'mail-id',
      evidenceStorageKey: null,
    }
    expect(canConvertQuoteToOrder(ORDER_QUOTE_STATUS.SENT, confirmed)).toBe(true)
    expect(canConvertQuoteToOrder(ORDER_QUOTE_STATUS.SENT, confirmed, 1000, 2000)).toBe(false)
    expect(requiresManagerReviewForQuote(ORDER_QUOTE_STATUS.SUPERSEDED)).toBe(true)
    expect(requiresManagerReviewForQuote(ORDER_QUOTE_STATUS.SENT, 1000, 2000)).toBe(true)
    expect(requiresManagerReviewForQuote(ORDER_QUOTE_STATUS.SENT, 3000, 2000)).toBe(false)

    expect(
      canConvertQuoteToOrder(ORDER_QUOTE_STATUS.SUPERSEDED, {
        quoteId: 'q1',
        requiresManagerReview: true,
        evidenceType: ORDER_CONFIRMATION_EVIDENCE_TYPE.SIGNED_PI,
        mailMessageId: null,
        evidenceStorageKey: 'private/order/confirmations/site/q1/test.pdf',
        reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.PENDING_REVIEW,
      }),
    ).toBe(false)
    expect(
      canConvertQuoteToOrder(ORDER_QUOTE_STATUS.SUPERSEDED, {
        quoteId: 'q1',
        requiresManagerReview: true,
        evidenceType: ORDER_CONFIRMATION_EVIDENCE_TYPE.SIGNED_PI,
        mailMessageId: null,
        evidenceStorageKey: 'private/order/confirmations/site/q1/test.pdf',
        reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_APPROVED,
      }),
    ).toBe(true)

    expect(
      buildOrderPrivateDownloadUrl('private/order/quotes/s1/q1/Q_v1.pdf', 'Q_v1.pdf'),
    ).toBe('/api/system/storage/download?key=private%2Forder%2Fquotes%2Fs1%2Fq1%2FQ_v1.pdf&filename=Q_v1.pdf')
  })

  it('销售订单成本权限降级、多币种锁汇与关单检查规则正确', () => {
    expect(
      hasOrderCostData({
        estimatedCostBaseAmount: null,
        confirmedCostBaseAmount: null,
        grossProfitBaseAmount: null,
      }),
    ).toBe(false)
    expect(
      hasOrderCostData({
        estimatedCostBaseAmount: 12000,
        confirmedCostBaseAmount: null,
        grossProfitBaseAmount: 4500,
      }),
    ).toBe(true)

    expect(formatNullableMoney(null, 'CNY')).toBe('-')
    expect(formatNullableMoney(undefined, 'CNY')).toBe('-')
    expect(formatNullableMoney(0, 'CNY')).toBe('CNY 0.00')
    expect(computeBaseAmount(1000, 7.15)).toBe(7150)
    expect(computeBaseAmount(1000, 0)).toBeNull()

    expect(
      canCloseOrderFromCheck({
        orderId: 'ord-1',
        orderNo: 'SO-001',
        canClose: true,
        checks: [
          { key: 'fulfillment', title: '履约完成', passed: true, detail: '已交付' },
          { key: 'payment', title: '应收结清', passed: true, detail: '已全额核销' },
        ],
      }),
    ).toBe(true)
    expect(
      canCloseOrderFromCheck({
        orderId: 'ord-1',
        orderNo: 'SO-001',
        canClose: false,
        checks: [
          { key: 'fulfillment', title: '履约完成', passed: true, detail: '已交付' },
          { key: 'payment', title: '应收结清', passed: false, detail: '尚余尾款', blockingReason: '未结清' },
        ],
      }),
    ).toBe(false)
  })

  it('多版本报价与订单履约 HTTP 接口路径及方法全部对齐设计契约', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter({ id: 'res-1', orderNo: 'SO-20261211-001' })

    await getQuotePageApi({ pageNo: 1, pageSize: 20 })
    await createQuoteApi({
      opportunityId: 'opp-1',
      siteId: 'site-1',
      incoterm: 'FOB',
      namedPlace: 'Ningbo',
      paymentTerms: '30% T/T',
      leadTimeDays: 20,
      validUntil: 1798000000000,
      currency: 'USD',
      freightAmount: 0,
      sampleFee: 0,
      items: [
        { isCustom: false, skuId: 'sku-1', skuVersionId: 'ver-1', itemName: 'Blade', unit: 'PCS', moq: 10, quantity: 100, unitPrice: 12 },
        { isCustom: true, skuCodeSnapshot: 'OEM-99', itemName: 'Custom Shaft', unit: 'PCS', moq: 1, quantity: 5, unitPrice: 80 },
      ],
    })
    await updateQuoteApi('q-1', {
      opportunityId: 'opp-1',
      siteId: 'site-1',
      incoterm: 'CIF',
      namedPlace: 'Hamburg',
      paymentTerms: '30% T/T',
      leadTimeDays: 25,
      validUntil: 1798000000000,
      currency: 'USD',
      freightAmount: 300,
      sampleFee: 0,
      createNewVersion: true,
      items: [],
    })
    await generateQuotePdfApi('q-1')
    await submitQuoteApprovalApi('q-1', { triggerReason: '低毛利特批' })
    await approveQuoteApi('q-1', { approved: true, comment: '同意' })
    await sendQuoteApi('q-1', { channel: 'MAIL', senderIdentityId: 'sid-1', recipientEmail: 'buyer@test.com' })
    await registerBuyerConfirmationApi('q-1', { evidenceType: ORDER_CONFIRMATION_EVIDENCE_TYPE.SIGNED_PI })
    await reviewBuyerConfirmationApi('conf-1', { approved: true })
    await convertQuoteToOrderApi({ sourceQuoteId: 'q-1', releaseGateMode: 1 })

    await getSalesOrderPageApi({ pageNo: 1, pageSize: 20 })
    await getSalesOrderDetailApi('ord-1')
    await createFulfillmentBatchApi('ord-1', { status: ORDER_BATCH_STATUS.PREPARING, items: [{ orderItemId: 'oi-1', shippedQty: 50 }] })
    await updateFulfillmentBatchApi('bat-1', { status: ORDER_BATCH_STATUS.DELIVERED, deliveryProofKey: 'private/order/proof.pdf' })
    await uploadOrderDocumentApi('ord-1', { docType: ORDER_DOCUMENT_TYPE.BL, fileName: 'bl.pdf', storageKey: 'private/order/docs/bl.pdf' })
    await releaseOrderDocumentApi('doc-1')
    await createReceivablePlanApi('ord-1', { phaseName: '定金', dueDate: '2026-12-20', currency: 'USD', expectedAmount: 3000 })
    await createPaymentReceiptApi('ord-1', {
      receiptType: ORDER_RECEIPT_TYPE.INCOMING,
      currency: 'USD',
      originalAmount: 3000,
      fxRate: 7.15,
      receivedAt: 1797000000000,
    })
    await getOrderCostsApi('ord-1')
    await createOrderCostApi('ord-1', {
      costStage: ORDER_COST_STAGE.CONFIRMED,
      costCategory: ORDER_COST_CATEGORY.PROCUREMENT,
      currency: 'CNY',
      originalAmount: 15000,
      fxRate: 1,
    })
    await createOrderChangeApi('ord-1', {
      changeType: ORDER_CHANGE_TYPE.DELIVERY_DATE,
      diffSnapshot: { leadTimeDays: 30 },
      reason: '船期顺延',
    })
    await approveOrderChangeApi('chg-1', { approved: true })
    await getOrderCloseCheckApi('ord-1')
    await closeSalesOrderApi('ord-1', { remark: '正常结案' })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'GET /order/quotes',
      'POST /order/quotes',
      'PUT /order/quotes/q-1',
      'POST /order/quotes/q-1/generate-pdf',
      'POST /order/quotes/q-1/submit-approval',
      'POST /order/quotes/q-1/approve',
      'POST /order/quotes/q-1/send',
      'POST /order/quotes/q-1/confirmations',
      'POST /order/confirmations/conf-1/review',
      'POST /order/sales-orders/from-quote',
      'GET /order/sales-orders',
      'GET /order/sales-orders/ord-1',
      'POST /order/sales-orders/ord-1/fulfillment-batches',
      'PUT /order/fulfillment-batches/bat-1',
      'POST /order/sales-orders/ord-1/documents',
      'POST /order/documents/doc-1/release',
      'POST /order/sales-orders/ord-1/receivable-plans',
      'POST /order/sales-orders/ord-1/receipts',
      'GET /order/sales-orders/ord-1/costs',
      'POST /order/sales-orders/ord-1/costs',
      'POST /order/sales-orders/ord-1/changes',
      'POST /order/changes/chg-1/approve',
      'GET /order/sales-orders/ord-1/close-check',
      'POST /order/sales-orders/ord-1/close',
    ])
  })
})
