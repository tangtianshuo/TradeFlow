/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 交易履约（Order）多版本报价、标准 SKU 与 OEM 非标行、双语 PDF、异常审批、买家确认复核与幂等转单接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

export interface OrderStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

/** 报价版本状态：0=草稿，1=待审批，2=待发送，3=已正式发出，4=已替代，5=已过期，6=已撤回 */
export const ORDER_QUOTE_STATUS = {
  DRAFT: 0,
  PENDING_APPROVAL: 1,
  READY_TO_SEND: 2,
  SENT: 3,
  SUPERSEDED: 4,
  EXPIRED: 5,
  WITHDRAWN: 6,
} as const

export type OrderQuoteStatus = (typeof ORDER_QUOTE_STATUS)[keyof typeof ORDER_QUOTE_STATUS]

export const ORDER_QUOTE_STATUS_OPTIONS: readonly { value: OrderQuoteStatus, label: string }[] = [
  { value: ORDER_QUOTE_STATUS.DRAFT, label: '草稿' },
  { value: ORDER_QUOTE_STATUS.PENDING_APPROVAL, label: '待审批' },
  { value: ORDER_QUOTE_STATUS.READY_TO_SEND, label: '待发送' },
  { value: ORDER_QUOTE_STATUS.SENT, label: '已正式发出' },
  { value: ORDER_QUOTE_STATUS.SUPERSEDED, label: '已替代' },
  { value: ORDER_QUOTE_STATUS.EXPIRED, label: '已过期' },
  { value: ORDER_QUOTE_STATUS.WITHDRAWN, label: '已撤回' },
]

export function getQuoteStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_QUOTE_STATUS.DRAFT:
      return { label: '草稿', tagType: 'info' }
    case ORDER_QUOTE_STATUS.PENDING_APPROVAL:
      return { label: '待审批', tagType: 'warning' }
    case ORDER_QUOTE_STATUS.READY_TO_SEND:
      return { label: '待发送', tagType: 'primary' }
    case ORDER_QUOTE_STATUS.SENT:
      return { label: '已正式发出', tagType: 'success' }
    case ORDER_QUOTE_STATUS.SUPERSEDED:
      return { label: '已替代', tagType: 'info' }
    case ORDER_QUOTE_STATUS.EXPIRED:
      return { label: '已过期', tagType: 'danger' }
    case ORDER_QUOTE_STATUS.WITHDRAWN:
      return { label: '已撤回', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 异常报价审批状态：0=待批，1=通过，2=驳回 */
export const ORDER_QUOTE_APPROVAL_STATUS = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
} as const

export function getQuoteApprovalStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_QUOTE_APPROVAL_STATUS.PENDING:
      return { label: '待审批', tagType: 'warning' }
    case ORDER_QUOTE_APPROVAL_STATUS.APPROVED:
      return { label: '审批通过', tagType: 'success' }
    case ORDER_QUOTE_APPROVAL_STATUS.REJECTED:
      return { label: '审批驳回', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 买家确认凭证类型：1=邮件回复，2=回签PI附件，3=线下凭证 */
export const ORDER_CONFIRMATION_EVIDENCE_TYPE = {
  MAIL_REPLY: 1,
  SIGNED_PI: 2,
  OFFLINE: 3,
} as const

export type OrderConfirmationEvidenceType =
  (typeof ORDER_CONFIRMATION_EVIDENCE_TYPE)[keyof typeof ORDER_CONFIRMATION_EVIDENCE_TYPE]

export const ORDER_CONFIRMATION_EVIDENCE_OPTIONS: readonly {
  value: OrderConfirmationEvidenceType
  label: string
}[] = [
  { value: ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY, label: '邮件回复确认' },
  { value: ORDER_CONFIRMATION_EVIDENCE_TYPE.SIGNED_PI, label: '回签 PI 附件' },
  { value: ORDER_CONFIRMATION_EVIDENCE_TYPE.OFFLINE, label: '线下书面凭证' },
]

export function getConfirmationEvidenceLabel(evidenceType: number | undefined): string {
  const matched = ORDER_CONFIRMATION_EVIDENCE_OPTIONS.find(item => item.value === evidenceType)
  return matched ? matched.label : '-'
}

/** 旧版/过期确认复核状态：0=无需/已通过，1=待复核，2=复核通过，3=复核驳回 */
export const ORDER_CONFIRMATION_REVIEW_STATUS = {
  PASSED: 0,
  PENDING_REVIEW: 1,
  REVIEW_APPROVED: 2,
  REVIEW_REJECTED: 3,
} as const

export function getConfirmationReviewStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_CONFIRMATION_REVIEW_STATUS.PASSED:
      return { label: '无需/已通过', tagType: 'success' }
    case ORDER_CONFIRMATION_REVIEW_STATUS.PENDING_REVIEW:
      return { label: '待主管复核', tagType: 'warning' }
    case ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_APPROVED:
      return { label: '复核放行', tagType: 'success' }
    case ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_REJECTED:
      return { label: '复核驳回', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

export const ORDER_INCOTERM_OPTIONS: readonly string[] = [
  'FOB',
  'CIF',
  'EXW',
  'CFR',
  'FCA',
  'DAP',
  'DDP',
]

export const ORDER_CURRENCY_OPTIONS: readonly string[] = [
  'USD',
  'EUR',
  'GBP',
  'CNY',
  'JPY',
  'AUD',
]

export interface OrderQuoteTierPrice {
  minQty: number
  unitPrice: number
  note?: string
}

export interface OrderQuoteItemVO {
  id: string
  quoteId: string
  lineNo: number
  isCustom: boolean
  skuId: string | null
  skuVersionId: string | null
  skuCodeSnapshot: string | null
  itemName: string
  specSnapshot: Record<string, unknown> | null
  unit: string
  moq: number
  quantity: number
  unitPrice: number
  lineAmount: number
  tierPricing: OrderQuoteTierPrice[] | null
  packingNote: string | null
}

export interface OrderQuoteItemInput {
  lineNo?: number
  isCustom: boolean
  skuId?: string | null
  skuVersionId?: string | null
  skuCodeSnapshot?: string | null
  itemName: string
  specSnapshot?: Record<string, unknown> | null
  unit: string
  moq: number
  quantity: number
  unitPrice: number
  tierPricing?: OrderQuoteTierPrice[] | null
  packingNote?: string | null
}

export interface OrderQuoteApprovalVO {
  id: string
  quoteId: string
  triggerReason: string
  approverId: string | null
  approverName?: string | null
  status: number
  comment: string | null
  decidedAt: number | null
  createTime: number
}

export interface OrderBuyerConfirmationVO {
  id: string
  quoteId: string
  evidenceType: OrderConfirmationEvidenceType
  mailMessageId: string | null
  evidenceStorageKey: string | null
  requiresManagerReview: boolean
  reviewedBy: string | null
  reviewedByName?: string | null
  reviewStatus: number
  reviewComment?: string | null
  confirmedAt: number
  createTime: number
}

export interface OrderQuoteVO {
  id: string
  quoteGroupNo: string
  versionNo: number
  opportunityId: string
  oppNo?: string | null
  siteId: string
  siteName?: string | null
  accountId: string | null
  companyName?: string | null
  ownerId: string | null
  ownerName?: string | null
  incoterm: string
  namedPlace: string
  paymentTerms: string
  leadTimeDays: number
  validUntil: number | null
  currency: string
  freightAmount: number
  sampleFee: number
  totalAmount: number
  /** 无成本查看权限或未评估时可为 null */
  estimatedMarginRate: number | null
  status: OrderQuoteStatus
  pdfStorageKey: string | null
  pdfSha256?: string | null
  mailMessageId: string | null
  sentAt: number | null
  frozenAt: number | null
  convertedOrderId?: string | null
  convertedOrderNo?: string | null
  items?: OrderQuoteItemVO[]
  approvals?: OrderQuoteApprovalVO[]
  confirmations?: OrderBuyerConfirmationVO[]
  latestConfirmation?: OrderBuyerConfirmationVO | null
  siblings?: OrderQuoteVO[]
  createTime: number
  updateTime?: number
}

export interface OrderQuotePageParam extends Partial<PageParam> {
  keyword?: string
  quoteGroupNo?: string
  siteId?: string
  opportunityId?: string
  status?: OrderQuoteStatus
}

export interface OrderQuoteSaveData {
  opportunityId: string
  siteId: string
  accountId?: string | null
  incoterm: string
  namedPlace: string
  paymentTerms: string
  leadTimeDays: number
  validUntil: number
  currency: string
  freightAmount: number
  sampleFee: number
  estimatedMarginRate?: number | null
  /** 修改已发出/冻结版本时设为 true 以派生 versionNo + 1 新版 */
  createNewVersion?: boolean
  items: OrderQuoteItemInput[]
}

export interface OrderQuoteGeneratePdfData {
  docKind?: 'QUOTE' | 'PI'
  templateLang?: 'bilingual' | 'en' | 'zh'
}

export interface OrderQuoteGeneratePdfResult {
  quoteId: string
  pdfStorageKey: string
  pdfSha256?: string | null
}

export interface OrderQuoteSubmitApprovalData {
  triggerReason: string
}

export interface OrderQuoteApproveData {
  approved: boolean
  comment?: string
}

export interface OrderQuoteSendData {
  channel: 'MAIL' | 'OFFLINE'
  senderIdentityId?: string
  recipientEmail?: string
  subject?: string
  bodyHtml?: string
  offlineProofNote?: string
  autoApproveIfPermitted?: boolean
}

export interface OrderBuyerConfirmationData {
  evidenceType: OrderConfirmationEvidenceType
  mailMessageId?: string
  evidenceStorageKey?: string
  evidenceBase64?: string
  confirmedAt?: number
  note?: string
}

export interface OrderConfirmationReviewData {
  approved: boolean
  comment?: string
}

export interface ConvertQuoteToOrderData {
  baseCurrency?: string
  fxRate?: number
  rateBasisNote?: string
  sourceQuoteId: string
  merchandiserId?: string
  financeId?: string
  releaseGateMode?: number
  remark?: string
}

export interface ConvertQuoteToOrderResult {
  id: string
  orderNo: string
  sourceQuoteId: string
  idempotentReused?: boolean
}

/** 正式发出、已替代、已过期、已撤回版本的报价均已冻结，不可原地覆盖 */
export function isQuoteFrozen(status: number): boolean {
  return (
    status === ORDER_QUOTE_STATUS.SENT
    || status === ORDER_QUOTE_STATUS.SUPERSEDED
    || status === ORDER_QUOTE_STATUS.EXPIRED
    || status === ORDER_QUOTE_STATUS.WITHDRAWN
  )
}

/** 仅草稿/待发送允许原地编辑 */
export function canEditQuoteInPlace(status: number): boolean {
  return (
    status === ORDER_QUOTE_STATUS.DRAFT
    || status === ORDER_QUOTE_STATUS.READY_TO_SEND
  )
}

/** 提交异常审批：仅草稿 */
export function canSubmitQuoteApproval(status: number): boolean {
  return status === ORDER_QUOTE_STATUS.DRAFT
}

/** 主管审批：仅待审批 */
export function canApproveQuote(status: number): boolean {
  return status === ORDER_QUOTE_STATUS.PENDING_APPROVAL
}

/** 正式发送：草稿（无异常）或已审批通过待发送 */
export function canSendQuote(status: number): boolean {
  return (
    status === ORDER_QUOTE_STATUS.DRAFT
    || status === ORDER_QUOTE_STATUS.READY_TO_SEND
  )
}

/** 登记买家确认：已正式发出、已替代或已过期版本 */
export function canRegisterBuyerConfirmation(status: number): boolean {
  return (
    status === ORDER_QUOTE_STATUS.SENT
    || status === ORDER_QUOTE_STATUS.SUPERSEDED
    || status === ORDER_QUOTE_STATUS.EXPIRED
  )
}

/** 判定买家确认的目标报价是否触发旧版/过期主管复核 */
export function requiresManagerReviewForQuote(
  status: number,
  validUntil?: number | null,
  now = Date.now(),
): boolean {
  if (
    status === ORDER_QUOTE_STATUS.SUPERSEDED
    || status === ORDER_QUOTE_STATUS.EXPIRED
    || status === ORDER_QUOTE_STATUS.WITHDRAWN
  ) {
    return true
  }
  if (validUntil && validUntil < now) {
    return true
  }
  return false
}

/** 判定当前报价版本及确认复核态是否允许转单 */
export function canConvertQuoteToOrder(
  status: number,
  latestConfirmation?: Pick<OrderBuyerConfirmationVO, 'quoteId' | 'requiresManagerReview' | 'reviewStatus' | 'evidenceType' | 'mailMessageId' | 'evidenceStorageKey'> | null,
  validUntil?: number | null,
  now = Date.now(),
): boolean {
  if (!canRegisterBuyerConfirmation(status) || !latestConfirmation)
    return false
  const evidence = latestConfirmation.evidenceType === ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY
    ? latestConfirmation.mailMessageId?.trim()
    : latestConfirmation.evidenceStorageKey?.trim().startsWith('private/order/confirmations/')
      && latestConfirmation.evidenceStorageKey.trim().split('/')[4] === latestConfirmation.quoteId
  if (!evidence)
    return false
  const requiresReview = latestConfirmation.requiresManagerReview || requiresManagerReviewForQuote(status, validUntil, now)
  return latestConfirmation.reviewStatus === (requiresReview
    ? ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_APPROVED
    : ORDER_CONFIRMATION_REVIEW_STATUS.PASSED)
}

/** 按数量匹配阶梯单价（取满足 minQty <= quantity 的最高档） */
export function resolveTierUnitPrice(
  tierPricing: OrderQuoteTierPrice[] | null | undefined,
  quantity: number,
  fallbackUnitPrice: number,
): number {
  if (!tierPricing || tierPricing.length === 0 || quantity <= 0) {
    return fallbackUnitPrice
  }
  const matched = [...tierPricing]
    .filter(tier => Number.isFinite(tier.minQty) && Number.isFinite(tier.unitPrice) && quantity >= tier.minQty)
    .sort((a, b) => b.minQty - a.minQty)[0]
  return matched ? Number(matched.unitPrice) : fallbackUnitPrice
}

/** 计算报价明细行与整单合计金额 */
export function computeQuoteTotals(
  items: Pick<OrderQuoteItemInput, 'quantity' | 'unitPrice'>[],
  freightAmount = 0,
  sampleFee = 0,
): { lineAmounts: number[], itemsSubtotal: number, totalAmount: number } {
  const lineAmounts = items.map(item =>
    Number((Number(item.quantity || 0) * Number(item.unitPrice || 0)).toFixed(2)),
  )
  const itemsSubtotal = Number(lineAmounts.reduce((sum, val) => sum + val, 0).toFixed(2))
  const totalAmount = Number(
    (itemsSubtotal + Number(freightAmount || 0) + Number(sampleFee || 0)).toFixed(2),
  )
  return { lineAmounts, itemsSubtotal, totalAmount }
}

/** 拼装私有存储受控下载链接 */
export function buildOrderPrivateDownloadUrl(storageKey: string, filename?: string): string {
  const params = new URLSearchParams({ key: storageKey })
  if (filename?.trim()) {
    params.set('filename', filename.trim())
  }
  return `/api/system/storage/download?${params.toString()}`
}

/** 携带鉴权头下载私有文件（报价 PDF / 确认附件 / 外贸单证） */
export async function downloadOrderPrivateFileApi(
  storageKey: string,
  filename?: string,
): Promise<Blob> {
  const response = await http.get<Blob>('/system/storage/download', {
    params: {
      key: storageKey,
      ...(filename ? { filename } : {}),
    },
    responseType: 'blob',
  })
  return response.data
}

/** 分页查询多版本报价 */
export async function getQuotePageApi(
  params: OrderQuotePageParam,
): Promise<PageResult<OrderQuoteVO>> {
  const { data } = await http.get<PageResult<OrderQuoteVO>>('/order/quotes', { params })
  return data
}

/** 获取报价版本详情（含明细行、审批记录、买家确认、同组历史版本） */
export async function getQuoteDetailApi(id: string): Promise<OrderQuoteVO> {
  const { data } = await http.get<OrderQuoteVO>(`/order/quotes/${id}`)
  return data!
}

/** 新建报价草稿（支持标准 SKU 行与 OEM 非标行混排） */
export async function createQuoteApi(payload: OrderQuoteSaveData): Promise<OrderQuoteVO> {
  const { data } = await http.post<OrderQuoteVO>('/order/quotes', payload)
  return data!
}

/** 编辑草稿或基于已发出报价派生新版本 */
export async function updateQuoteApi(
  id: string,
  payload: OrderQuoteSaveData,
): Promise<OrderQuoteVO> {
  const { data } = await http.put<OrderQuoteVO>(`/order/quotes/${id}`, payload)
  return data!
}

/** 生成中英文双语正式报价 / 形式发票 PDF 存入私有存储 */
export async function generateQuotePdfApi(
  id: string,
  payload: OrderQuoteGeneratePdfData = { docKind: 'QUOTE', templateLang: 'bilingual' },
): Promise<OrderQuoteGeneratePdfResult> {
  const { data } = await http.post<OrderQuoteGeneratePdfResult>(
    `/order/quotes/${id}/generate-pdf`,
    payload,
  )
  return data!
}

/** 提交异常报价审批 */
export async function submitQuoteApprovalApi(
  id: string,
  payload: OrderQuoteSubmitApprovalData,
): Promise<void> {
  await http.post<null>(`/order/quotes/${id}/submit-approval`, payload)
}

/** 主管审批异常报价 */
export async function approveQuoteApi(
  id: string,
  payload: OrderQuoteApproveData,
): Promise<void> {
  await http.post<null>(`/order/quotes/${id}/approve`, payload)
}

/** 正式发送报价（关联 Mail 模块发信身份或补录线下发送凭证） */
export async function sendQuoteApi(
  id: string,
  payload: OrderQuoteSendData,
): Promise<void> {
  await http.post<null>(`/order/quotes/${id}/send`, payload)
}

/** 登记买家确认凭证 */
export async function registerBuyerConfirmationApi(
  id: string,
  payload: OrderBuyerConfirmationData,
): Promise<OrderBuyerConfirmationVO> {
  const { data } = await http.post<OrderBuyerConfirmationVO>(
    `/order/quotes/${id}/confirmations`,
    payload,
  )
  return data!
}

/** 主管复核旧版或过期报价的买家确认记录 */
export async function reviewBuyerConfirmationApi(
  confirmationId: string,
  payload: OrderConfirmationReviewData,
): Promise<void> {
  await http.post<null>(`/order/confirmations/${confirmationId}/review`, payload)
}

/** 确认报价同事务幂等转为销售订单 */
export async function convertQuoteToOrderApi(
  payload: ConvertQuoteToOrderData,
): Promise<ConvertQuoteToOrderResult> {
  const { data } = await http.post<ConvertQuoteToOrderResult>('/order/sales-orders/from-quote', payload)
  return data!
}
