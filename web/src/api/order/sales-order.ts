/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 交易履约（Order）销售订单、分批履约与交付、外贸单证与放单门槛、应收实收锁汇核销、预估/确认成本、改单变更与关单检查接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'
import type { OrderStatusMeta } from '@/api/order/quote'

/** 履约状态：0=待履约，1=部分履约，2=已交付 */
export const ORDER_FULFILLMENT_STATUS = {
  PENDING: 0,
  PARTIAL: 1,
  DELIVERED: 2,
} as const

export type OrderFulfillmentStatus =
  (typeof ORDER_FULFILLMENT_STATUS)[keyof typeof ORDER_FULFILLMENT_STATUS]

export const ORDER_FULFILLMENT_STATUS_OPTIONS: readonly {
  value: OrderFulfillmentStatus
  label: string
}[] = [
  { value: ORDER_FULFILLMENT_STATUS.PENDING, label: '待履约' },
  { value: ORDER_FULFILLMENT_STATUS.PARTIAL, label: '部分履约' },
  { value: ORDER_FULFILLMENT_STATUS.DELIVERED, label: '已交付' },
]

export function getOrderFulfillmentStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_FULFILLMENT_STATUS.PENDING:
      return { label: '待履约', tagType: 'info' }
    case ORDER_FULFILLMENT_STATUS.PARTIAL:
      return { label: '部分履约', tagType: 'warning' }
    case ORDER_FULFILLMENT_STATUS.DELIVERED:
      return { label: '已交付', tagType: 'success' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 收款状态：0=未收，1=部分到账，2=已核销，3=有退款 */
export const ORDER_PAYMENT_STATUS = {
  UNPAID: 0,
  PARTIAL: 1,
  SETTLED: 2,
  REFUNDED: 3,
} as const

export type OrderPaymentStatus =
  (typeof ORDER_PAYMENT_STATUS)[keyof typeof ORDER_PAYMENT_STATUS]

export const ORDER_PAYMENT_STATUS_OPTIONS: readonly {
  value: OrderPaymentStatus
  label: string
}[] = [
  { value: ORDER_PAYMENT_STATUS.UNPAID, label: '未收款' },
  { value: ORDER_PAYMENT_STATUS.PARTIAL, label: '部分到账' },
  { value: ORDER_PAYMENT_STATUS.SETTLED, label: '已核销' },
  { value: ORDER_PAYMENT_STATUS.REFUNDED, label: '有退款' },
]

export function getOrderPaymentStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_PAYMENT_STATUS.UNPAID:
      return { label: '未收款', tagType: 'info' }
    case ORDER_PAYMENT_STATUS.PARTIAL:
      return { label: '部分到账', tagType: 'warning' }
    case ORDER_PAYMENT_STATUS.SETTLED:
      return { label: '已核销', tagType: 'success' }
    case ORDER_PAYMENT_STATUS.REFUNDED:
      return { label: '有退款', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 单证状态：0=待补，1=待放单，2=已放单 */
export const ORDER_DOCUMENT_STATUS = {
  PENDING_DOCS: 0,
  READY_TO_RELEASE: 1,
  RELEASED: 2,
} as const

export type OrderDocumentStatus =
  (typeof ORDER_DOCUMENT_STATUS)[keyof typeof ORDER_DOCUMENT_STATUS]

export const ORDER_DOCUMENT_STATUS_OPTIONS: readonly {
  value: OrderDocumentStatus
  label: string
}[] = [
  { value: ORDER_DOCUMENT_STATUS.PENDING_DOCS, label: '待补单证' },
  { value: ORDER_DOCUMENT_STATUS.READY_TO_RELEASE, label: '待放单' },
  { value: ORDER_DOCUMENT_STATUS.RELEASED, label: '已放单' },
]

export function getOrderDocumentStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_DOCUMENT_STATUS.PENDING_DOCS:
      return { label: '待补单证', tagType: 'info' }
    case ORDER_DOCUMENT_STATUS.READY_TO_RELEASE:
      return { label: '待放单', tagType: 'warning' }
    case ORDER_DOCUMENT_STATUS.RELEASED:
      return { label: '已放单', tagType: 'success' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 订单主状态：0=进行中，1=已结案，2=已取消 */
export const ORDER_MAIN_STATUS = {
  IN_PROGRESS: 0,
  CLOSED: 1,
  CANCELLED: 2,
} as const

export type OrderMainStatus = (typeof ORDER_MAIN_STATUS)[keyof typeof ORDER_MAIN_STATUS]

export const ORDER_MAIN_STATUS_OPTIONS: readonly {
  value: OrderMainStatus
  label: string
}[] = [
  { value: ORDER_MAIN_STATUS.IN_PROGRESS, label: '进行中' },
  { value: ORDER_MAIN_STATUS.CLOSED, label: '已结案' },
  { value: ORDER_MAIN_STATUS.CANCELLED, label: '已取消' },
]

export function getOrderMainStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_MAIN_STATUS.IN_PROGRESS:
      return { label: '进行中', tagType: 'primary' }
    case ORDER_MAIN_STATUS.CLOSED:
      return { label: '已结案', tagType: 'success' }
    case ORDER_MAIN_STATUS.CANCELLED:
      return { label: '已取消', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 放单门槛模式：0=无门槛，1=全款核销后放单，2=按批到账后放单 */
export const ORDER_RELEASE_GATE_MODE = {
  NONE: 0,
  FULL_PAYMENT: 1,
  BATCH_PAYMENT: 2,
} as const

export type OrderReleaseGateMode =
  (typeof ORDER_RELEASE_GATE_MODE)[keyof typeof ORDER_RELEASE_GATE_MODE]

export const ORDER_RELEASE_GATE_OPTIONS: readonly {
  value: OrderReleaseGateMode
  label: string
}[] = [
  { value: ORDER_RELEASE_GATE_MODE.NONE, label: '无资金门槛（直接放单）' },
  { value: ORDER_RELEASE_GATE_MODE.FULL_PAYMENT, label: '100% 全款核销后放单' },
  { value: ORDER_RELEASE_GATE_MODE.BATCH_PAYMENT, label: '按批次对应货款到账后放单' },
]

export function getReleaseGateLabel(mode: number | undefined): string {
  const matched = ORDER_RELEASE_GATE_OPTIONS.find(item => item.value === mode)
  return matched ? matched.label : '-'
}

/** 履约批次状态：0=备货中，1=验货完成，2=已出货，3=已交付，4=异常延期 */
export const ORDER_BATCH_STATUS = {
  PREPARING: 0,
  INSPECTED: 1,
  SHIPPED: 2,
  DELIVERED: 3,
  DELAYED: 4,
} as const

export type OrderBatchStatus = (typeof ORDER_BATCH_STATUS)[keyof typeof ORDER_BATCH_STATUS]

export const ORDER_BATCH_STATUS_OPTIONS: readonly {
  value: OrderBatchStatus
  label: string
}[] = [
  { value: ORDER_BATCH_STATUS.PREPARING, label: '备货中' },
  { value: ORDER_BATCH_STATUS.INSPECTED, label: '验货完成' },
  { value: ORDER_BATCH_STATUS.SHIPPED, label: '已出货' },
  { value: ORDER_BATCH_STATUS.DELIVERED, label: '已交付' },
  { value: ORDER_BATCH_STATUS.DELAYED, label: '异常延期' },
]

export function getBatchStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_BATCH_STATUS.PREPARING:
      return { label: '备货中', tagType: 'info' }
    case ORDER_BATCH_STATUS.INSPECTED:
      return { label: '验货完成', tagType: 'primary' }
    case ORDER_BATCH_STATUS.SHIPPED:
      return { label: '已出货', tagType: 'warning' }
    case ORDER_BATCH_STATUS.DELIVERED:
      return { label: '已交付', tagType: 'success' }
    case ORDER_BATCH_STATUS.DELAYED:
      return { label: '异常延期', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 外贸单证类型：1=PI，2=CI，3=PL，4=提单BL，5=产地证/其他 */
export const ORDER_DOCUMENT_TYPE = {
  PI: 1,
  CI: 2,
  PL: 3,
  BL: 4,
  CO_OTHER: 5,
} as const

export type OrderDocumentType = (typeof ORDER_DOCUMENT_TYPE)[keyof typeof ORDER_DOCUMENT_TYPE]

export const ORDER_DOCUMENT_TYPE_OPTIONS: readonly {
  value: OrderDocumentType
  label: string
}[] = [
  { value: ORDER_DOCUMENT_TYPE.PI, label: '形式发票 (PI)' },
  { value: ORDER_DOCUMENT_TYPE.CI, label: '商业发票 (CI)' },
  { value: ORDER_DOCUMENT_TYPE.PL, label: '装箱单 (PL)' },
  { value: ORDER_DOCUMENT_TYPE.BL, label: '海运/空运提单 (BL)' },
  { value: ORDER_DOCUMENT_TYPE.CO_OTHER, label: '产地证 / 其他单证' },
]

export function getDocumentTypeLabel(docType: number | undefined): string {
  const matched = ORDER_DOCUMENT_TYPE_OPTIONS.find(item => item.value === docType)
  return matched ? matched.label : '-'
}

/** 单证放单状态：0=待审核，1=待放单，2=已放单 */
export const ORDER_DOC_RELEASE_STATUS = {
  PENDING_REVIEW: 0,
  READY_TO_RELEASE: 1,
  RELEASED: 2,
} as const

export function getDocReleaseStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_DOC_RELEASE_STATUS.PENDING_REVIEW:
      return { label: '待审核', tagType: 'info' }
    case ORDER_DOC_RELEASE_STATUS.READY_TO_RELEASE:
      return { label: '待放单', tagType: 'warning' }
    case ORDER_DOC_RELEASE_STATUS.RELEASED:
      return { label: '已放单', tagType: 'success' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 应收计划状态：0=待收，1=部分核销，2=已结清，3=已逾期 */
export const ORDER_RECEIVABLE_STATUS = {
  PENDING: 0,
  PARTIAL: 1,
  SETTLED: 2,
  OVERDUE: 3,
} as const

export function getReceivableStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_RECEIVABLE_STATUS.PENDING:
      return { label: '待收款', tagType: 'info' }
    case ORDER_RECEIVABLE_STATUS.PARTIAL:
      return { label: '部分核销', tagType: 'warning' }
    case ORDER_RECEIVABLE_STATUS.SETTLED:
      return { label: '已结清', tagType: 'success' }
    case ORDER_RECEIVABLE_STATUS.OVERDUE:
      return { label: '已逾期', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 实收/退款凭证类型：1=客户汇入，2=退款支出 */
export const ORDER_RECEIPT_TYPE = {
  INCOMING: 1,
  REFUND: 2,
} as const

export type OrderReceiptType = (typeof ORDER_RECEIPT_TYPE)[keyof typeof ORDER_RECEIPT_TYPE]

/** 成本阶段：1=预估成本，2=财务确认成本 */
export const ORDER_COST_STAGE = {
  ESTIMATED: 1,
  CONFIRMED: 2,
} as const

export type OrderCostStage = (typeof ORDER_COST_STAGE)[keyof typeof ORDER_COST_STAGE]

export const ORDER_COST_STAGE_OPTIONS: readonly { value: OrderCostStage, label: string }[] = [
  { value: ORDER_COST_STAGE.ESTIMATED, label: '预估成本' },
  { value: ORDER_COST_STAGE.CONFIRMED, label: '财务确认成本' },
]

/** 成本分类：1=工厂采购，2=头程物流，3=报关单证，4=业务佣金，5=其他 */
export const ORDER_COST_CATEGORY = {
  PROCUREMENT: 1,
  LOGISTICS: 2,
  CUSTOMS: 3,
  COMMISSION: 4,
  OTHER: 5,
} as const

export type OrderCostCategory = (typeof ORDER_COST_CATEGORY)[keyof typeof ORDER_COST_CATEGORY]

export const ORDER_COST_CATEGORY_OPTIONS: readonly {
  value: OrderCostCategory
  label: string
}[] = [
  { value: ORDER_COST_CATEGORY.PROCUREMENT, label: '工厂采购' },
  { value: ORDER_COST_CATEGORY.LOGISTICS, label: '头程物流' },
  { value: ORDER_COST_CATEGORY.CUSTOMS, label: '报关单证' },
  { value: ORDER_COST_CATEGORY.COMMISSION, label: '业务佣金' },
  { value: ORDER_COST_CATEGORY.OTHER, label: '其他费用' },
]

export function getCostCategoryLabel(category: number | undefined): string {
  const matched = ORDER_COST_CATEGORY_OPTIONS.find(item => item.value === category)
  return matched ? matched.label : '-'
}

/** 改单类型：1=数量金额，2=交期，3=取消，4=退款 */
export const ORDER_CHANGE_TYPE = {
  AMOUNT_QTY: 1,
  DELIVERY_DATE: 2,
  CANCEL: 3,
  REFUND: 4,
} as const

export type OrderChangeType = (typeof ORDER_CHANGE_TYPE)[keyof typeof ORDER_CHANGE_TYPE]

export const ORDER_CHANGE_TYPE_OPTIONS: readonly { value: OrderChangeType, label: string }[] = [
  { value: ORDER_CHANGE_TYPE.AMOUNT_QTY, label: '数量与金额变更' },
  { value: ORDER_CHANGE_TYPE.DELIVERY_DATE, label: '交期变更' },
  { value: ORDER_CHANGE_TYPE.CANCEL, label: '订单取消' },
  { value: ORDER_CHANGE_TYPE.REFUND, label: '退款冲正' },
]

export function getChangeTypeLabel(changeType: number | undefined): string {
  const matched = ORDER_CHANGE_TYPE_OPTIONS.find(item => item.value === changeType)
  return matched ? matched.label : '-'
}

/** 改单审批状态：0=待批，1=已批准生效，2=已驳回 */
export const ORDER_CHANGE_APPROVAL_STATUS = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
} as const

export function getChangeApprovalStatusMeta(status: number | undefined): OrderStatusMeta {
  switch (status) {
    case ORDER_CHANGE_APPROVAL_STATUS.PENDING:
      return { label: '待审批', tagType: 'warning' }
    case ORDER_CHANGE_APPROVAL_STATUS.APPROVED:
      return { label: '已批准生效', tagType: 'success' }
    case ORDER_CHANGE_APPROVAL_STATUS.REJECTED:
      return { label: '已驳回', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

export interface OrderSalesItemVO {
  id: string
  orderId: string
  quoteItemId: string
  isCustom: boolean
  skuId: string | null
  skuVersionId: string | null
  skuCodeSnapshot: string | null
  itemName: string
  specSnapshot: Record<string, unknown> | null
  unit: string
  orderedQty: number
  deliveredQty: number
  unitPrice: number
  lineAmount: number
}

export interface OrderFulfillmentItemVO {
  id?: string
  batchId?: string
  orderItemId: string
  itemName?: string
  skuCodeSnapshot?: string | null
  shippedQty: number
}

export interface OrderFulfillmentBatchVO {
  id: string
  orderId: string
  batchNo: number
  plannedShipDate: string | null
  actualShipDate: string | null
  deliveredAt: number | null
  carrierName: string | null
  trackingNo: string | null
  status: OrderBatchStatus
  deliveryProofKey: string | null
  delayReason: string | null
  items: OrderFulfillmentItemVO[]
  createTime: number
}

export interface OrderFulfillmentBatchCreateData {
  plannedShipDate?: string
  carrierName?: string
  trackingNo?: string
  status?: OrderBatchStatus
  items: { orderItemId: string, shippedQty: number }[]
}

export interface OrderFulfillmentBatchUpdateData {
  plannedShipDate?: string
  actualShipDate?: string
  deliveredAt?: number
  carrierName?: string
  trackingNo?: string
  status: OrderBatchStatus
  deliveryProofKey?: string
  delayReason?: string
  items?: { orderItemId: string, shippedQty: number }[]
}

export interface OrderDocumentVO {
  id: string
  orderId: string
  batchId: string | null
  docType: OrderDocumentType
  fileName: string
  storageKey: string
  releaseStatus: number
  releasedBy: string | null
  releasedByName?: string | null
  releasedAt: number | null
  createTime: number
}

export interface OrderDocumentCreateData {
  batchId?: string | null
  docType: OrderDocumentType
  fileName: string
  storageKey: string
}

export interface OrderDocumentReleaseData {
  managerOverride?: boolean
  overrideReason?: string
}

export interface OrderDocumentReleaseResult {
  released: boolean
  document?: OrderDocumentVO
  blockedReason?: string | null
  shortfallAmount?: number | null
  currency?: string | null
  responsibleRole?: string | null
}

export interface OrderReceivablePlanVO {
  id: string
  orderId: string
  phaseName: string
  batchId: string | null
  dueDate: string
  currency: string
  expectedAmount: number
  allocatedAmount: number
  status: number
  createTime: number
}

export interface OrderReceivablePlanCreateData {
  phaseName: string
  batchId?: string | null
  dueDate: string
  currency: string
  expectedAmount: number
}

export interface OrderPaymentAllocationVO {
  id?: string
  receiptId?: string
  planId: string
  phaseName?: string
  allocatedAmount: number
}

export interface OrderPaymentReceiptVO {
  id: string
  orderId: string
  receiptType: OrderReceiptType
  currency: string
  originalAmount: number
  bankFee: number
  baseCurrency: string
  fxRate: number
  rateDirection: string
  baseAmount: number
  fxLockedAt: number
  receivedAt: number
  voucherStorageKey: string | null
  verifiedBy: string | null
  verifiedByName?: string | null
  allocations?: OrderPaymentAllocationVO[]
  createTime: number
}

export interface OrderPaymentReceiptCreateData {
  receiptType: OrderReceiptType
  currency: string
  originalAmount: number
  bankFee?: number
  fxRate: number
  rateDirection?: string
  receivedAt: number
  voucherStorageKey?: string
  allocations?: { planId: string, allocatedAmount: number }[]
}

export interface OrderCostItemVO {
  id: string
  orderId: string
  costStage: OrderCostStage
  costCategory: OrderCostCategory
  vendorName: string | null
  currency: string
  originalAmount: number
  baseCurrency: string
  fxRate: number
  rateDirection: string
  baseAmount: number
  fxLockedAt: number
  remark: string | null
  createTime: number
}

export interface OrderCostCreateData {
  costStage: OrderCostStage
  costCategory: OrderCostCategory
  vendorName?: string
  currency: string
  originalAmount: number
  fxRate: number
  rateDirection?: string
  remark?: string
}

export interface OrderCostSummaryVO {
  baseCurrency: string
  estimatedCostBaseAmount: number | null
  confirmedCostBaseAmount: number | null
  totalCostBaseAmount: number | null
  grossProfitBaseAmount: number | null
  grossMarginRate: number | null
  costCompletenessRate: number | null
  items: OrderCostItemVO[]
}

export interface OrderChangeRecordVO {
  id: string
  orderId: string
  changeType: OrderChangeType
  diffSnapshot: Record<string, unknown>
  reason: string
  approvalStatus: number
  approvedBy: string | null
  approvedByName?: string | null
  approvedAt?: number | null
  createTime: number
}

export interface OrderChangeCreateData {
  changeType: OrderChangeType
  diffSnapshot: Record<string, unknown>
  reason: string
}

export interface OrderChangeApproveData {
  approved: boolean
  comment?: string
}

export interface OrderCloseCheckItemVO {
  key: string
  title: string
  passed: boolean
  detail: string
  blockingReason?: string | null
}

export interface OrderCloseCheckResultVO {
  orderId: string
  orderNo: string
  canClose: boolean
  checks: OrderCloseCheckItemVO[]
}

export interface OrderSalesOrderVO {
  id: string
  orderNo: string
  sourceQuoteId: string
  quoteGroupNo?: string | null
  quoteVersionNo?: number | null
  siteId: string
  siteName?: string | null
  opportunityId: string
  oppNo?: string | null
  accountId: string | null
  companyName?: string | null
  contactId: string | null
  contactName?: string | null
  ownerId: string | null
  ownerName?: string | null
  merchandiserId: string | null
  merchandiserName?: string | null
  financeId: string | null
  financeName?: string | null
  currency: string
  baseCurrency: string
  fxRate: number
  rateDirection: string
  fxLockedAt: number
  totalAmount: number
  totalBaseAmount: number
  paidAmount: number
  refundedAmount: number
  releaseGateMode: OrderReleaseGateMode
  fulfillmentStatus: OrderFulfillmentStatus
  paymentStatus: OrderPaymentStatus
  documentStatus: OrderDocumentStatus
  orderStatus: OrderMainStatus
  closedAt: number | null
  /** 成本与毛利字段：无 order:cost:query 权限时后端返回 null 或省略 */
  estimatedCostBaseAmount?: number | null
  confirmedCostBaseAmount?: number | null
  grossProfitBaseAmount?: number | null
  grossMarginRate?: number | null
  costCompletenessRate?: number | null
  items?: OrderSalesItemVO[]
  fulfillmentBatches?: OrderFulfillmentBatchVO[]
  documents?: OrderDocumentVO[]
  receivablePlans?: OrderReceivablePlanVO[]
  paymentReceipts?: OrderPaymentReceiptVO[]
  costItems?: OrderCostItemVO[]
  changeRecords?: OrderChangeRecordVO[]
  createTime: number
  updateTime?: number
}

export interface OrderSalesOrderPageParam extends Partial<PageParam> {
  keyword?: string
  siteId?: string
  orderStatus?: OrderMainStatus
  fulfillmentStatus?: OrderFulfillmentStatus
  paymentStatus?: OrderPaymentStatus
  documentStatus?: OrderDocumentStatus
}

/** 安全判断订单详情是否携带有效成本/毛利字段（null/undefined 一律视作无权限或不可用） */
export function hasOrderCostData(
  order: Partial<Pick<
    OrderSalesOrderVO,
    'estimatedCostBaseAmount' | 'confirmedCostBaseAmount' | 'grossProfitBaseAmount'
  >> | null | undefined,
): boolean {
  if (!order) {
    return false
  }
  return (
    order.estimatedCostBaseAmount != null
    || order.confirmedCostBaseAmount != null
    || order.grossProfitBaseAmount != null
  )
}

/** 可空金额格式化：null/undefined 返回 '-'，严禁把无权限剔除的 null 渲染为 0 */
export function formatNullableMoney(
  amount: number | string | null | undefined,
  currency = '',
): string {
  if (amount === null || amount === undefined || amount === '') {
    return '-'
  }
  const num = Number(amount)
  if (Number.isNaN(num)) {
    return '-'
  }
  const formatted = num.toFixed(2)
  return currency ? `${currency} ${formatted}` : formatted
}

/** 多币种锁汇折算本位币 */
export function computeBaseAmount(originalAmount: number, fxRate: number): number | null {
  if (!Number.isFinite(originalAmount) || !Number.isFinite(fxRate) || fxRate <= 0) {
    return null
  }
  return Number((originalAmount * fxRate).toFixed(2))
}

/** 判断关单前置四项检查是否全部通过 */
export function canCloseOrderFromCheck(
  checkResult: OrderCloseCheckResultVO | null | undefined,
): boolean {
  if (!checkResult) {
    return false
  }
  return checkResult.canClose && checkResult.checks.every(item => item.passed)
}

/** 分页查询销售订单 */
export async function getSalesOrderPageApi(
  params: OrderSalesOrderPageParam,
): Promise<PageResult<OrderSalesOrderVO>> {
  const { data } = await http.get<PageResult<OrderSalesOrderVO>>('/order/sales-orders', { params })
  return data
}

/** 获取销售订单全景详情（无 order:cost:query 时服务端剔除成本与毛利字段） */
export async function getSalesOrderDetailApi(id: string): Promise<OrderSalesOrderVO> {
  const { data } = await http.get<OrderSalesOrderVO>(`/order/sales-orders/${id}`)
  return data!
}

/** 创建分批履约批次 */
export async function createFulfillmentBatchApi(
  orderId: string,
  payload: OrderFulfillmentBatchCreateData,
): Promise<OrderFulfillmentBatchVO> {
  const { data } = await http.post<OrderFulfillmentBatchVO>(
    `/order/sales-orders/${orderId}/fulfillment-batches`,
    payload,
  )
  return data!
}

/** 更新履约批次状态（备货/验货/出货/交付凭证/延期） */
export async function updateFulfillmentBatchApi(
  batchId: string,
  payload: OrderFulfillmentBatchUpdateData,
): Promise<OrderFulfillmentBatchVO> {
  const { data } = await http.put<OrderFulfillmentBatchVO>(
    `/order/fulfillment-batches/${batchId}`,
    payload,
  )
  return data!
}

/** 上传外贸单证（PI/CI/PL/BL 等，支持 FormData 文件上传或元数据登记） */
export async function uploadOrderDocumentApi(
  orderId: string,
  payload: FormData | OrderDocumentCreateData,
): Promise<OrderDocumentVO> {
  const { data } = await http.post<OrderDocumentVO>(
    `/order/sales-orders/${orderId}/documents`,
    payload,
  )
  return data!
}

/** 校验放单门槛并执行单证放单 */
export async function releaseOrderDocumentApi(
  docId: string,
  payload: OrderDocumentReleaseData = {},
): Promise<OrderDocumentReleaseResult> {
  const { data } = await http.post<OrderDocumentReleaseResult>(
    `/order/documents/${docId}/release`,
    payload,
  )
  return data!
}

/** 新增应收款计划节点 */
export async function createReceivablePlanApi(
  orderId: string,
  payload: OrderReceivablePlanCreateData,
): Promise<OrderReceivablePlanVO> {
  const { data } = await http.post<OrderReceivablePlanVO>(
    `/order/sales-orders/${orderId}/receivable-plans`,
    payload,
  )
  return data!
}

/** 登记实收核销或退款支出（锁定收款汇率） */
export async function createPaymentReceiptApi(
  orderId: string,
  payload: OrderPaymentReceiptCreateData,
): Promise<OrderPaymentReceiptVO> {
  const { data } = await http.post<OrderPaymentReceiptVO>(
    `/order/sales-orders/${orderId}/receipts`,
    payload,
  )
  return data!
}

/** 查询订单成本明细与毛利汇总（需 order:cost:query） */
export async function getOrderCostsApi(orderId: string): Promise<OrderCostSummaryVO> {
  const { data } = await http.get<OrderCostSummaryVO>(`/order/sales-orders/${orderId}/costs`)
  return data!
}

/** 录入预估或财务确认成本（需 order:cost:manage） */
export async function createOrderCostApi(
  orderId: string,
  payload: OrderCostCreateData,
): Promise<OrderCostItemVO> {
  const { data } = await http.post<OrderCostItemVO>(
    `/order/sales-orders/${orderId}/costs`,
    payload,
  )
  return data!
}

/** 提交订单改单变更申请 */
export async function createOrderChangeApi(
  orderId: string,
  payload: OrderChangeCreateData,
): Promise<OrderChangeRecordVO> {
  const { data } = await http.post<OrderChangeRecordVO>(
    `/order/sales-orders/${orderId}/changes`,
    payload,
  )
  return data!
}

/** 主管审批订单变更单 */
export async function approveOrderChangeApi(
  changeId: string,
  payload: OrderChangeApproveData,
): Promise<void> {
  await http.post<null>(`/order/changes/${changeId}/approve`, payload)
}

/** 逐项检查关单前置条件 */
export async function getOrderCloseCheckApi(orderId: string): Promise<OrderCloseCheckResultVO> {
  const { data } = await http.get<OrderCloseCheckResultVO>(
    `/order/sales-orders/${orderId}/close-check`,
  )
  return data!
}

/** 执行销售订单结案关单 */
export async function closeSalesOrderApi(
  orderId: string,
  payload: { remark?: string } = {},
): Promise<void> {
  await http.post<null>(`/order/sales-orders/${orderId}/close`, payload)
}
