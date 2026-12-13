/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 交易履约（order）共享常量：报价/订单/履约/资金各域状态枚举、存储前缀与 Outbox 任务类型
 */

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

/** 异常报价审批状态：0=待批，1=通过，2=驳回 */
export const ORDER_QUOTE_APPROVAL_STATUS = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
} as const

/** 买家确认凭证类型：1=邮件回复，2=回签 PI 附件，3=线下凭证 */
export const ORDER_CONFIRMATION_EVIDENCE_TYPE = {
  MAIL_REPLY: 1,
  SIGNED_PI: 2,
  OFFLINE: 3,
} as const

/** 旧版/过期确认复核状态：0=无需/已通过，1=待复核，2=复核通过，3=复核驳回 */
export const ORDER_CONFIRMATION_REVIEW_STATUS = {
  PASSED: 0,
  PENDING_REVIEW: 1,
  REVIEW_APPROVED: 2,
  REVIEW_REJECTED: 3,
} as const

/** 订单履约状态：0=待履约，1=部分履约，2=已交付 */
export const ORDER_FULFILLMENT_STATUS = {
  PENDING: 0,
  PARTIAL: 1,
  DELIVERED: 2,
} as const

/** 订单收款状态：0=未收，1=部分到账，2=已核销，3=有退款 */
export const ORDER_PAYMENT_STATUS = {
  UNPAID: 0,
  PARTIAL: 1,
  SETTLED: 2,
  REFUNDED: 3,
} as const

/** 订单单证状态：0=待补，1=待放单，2=已放单 */
export const ORDER_DOCUMENT_STATUS = {
  PENDING_DOCS: 0,
  READY_TO_RELEASE: 1,
  RELEASED: 2,
} as const

/** 订单主状态：0=进行中，1=已结案，2=已取消 */
export const ORDER_MAIN_STATUS = {
  IN_PROGRESS: 0,
  CLOSED: 1,
  CANCELLED: 2,
} as const

/** 放单资金门槛模式：0=无门槛，1=全款核销后放单，2=按批到账后放单 */
export const ORDER_RELEASE_GATE_MODE = {
  NONE: 0,
  FULL_PAYMENT: 1,
  BATCH_PAYMENT: 2,
} as const

/** 履约批次状态：0=备货中，1=验货完成，2=已出货，3=已交付，4=异常延期 */
export const ORDER_BATCH_STATUS = {
  PREPARING: 0,
  INSPECTED: 1,
  SHIPPED: 2,
  DELIVERED: 3,
  DELAYED: 4,
} as const

/** 外贸单证类型：1=PI，2=CI，3=PL，4=提单 BL，5=产地证/其他 */
export const ORDER_DOCUMENT_TYPE = {
  PI: 1,
  CI: 2,
  PL: 3,
  BL: 4,
  CO_OTHER: 5,
} as const

/** 单证放单状态：0=待审核，1=待放单，2=已放单 */
export const ORDER_DOC_RELEASE_STATUS = {
  PENDING_REVIEW: 0,
  READY_TO_RELEASE: 1,
  RELEASED: 2,
} as const

/** 应收计划状态：0=待收，1=部分核销，2=已结清，3=已逾期 */
export const ORDER_RECEIVABLE_STATUS = {
  PENDING: 0,
  PARTIAL: 1,
  SETTLED: 2,
  OVERDUE: 3,
} as const

/** 实收凭证类型：1=客户汇入，2=退款支出 */
export const ORDER_RECEIPT_TYPE = {
  INCOMING: 1,
  REFUND: 2,
} as const

/** 成本阶段：1=预估成本，2=财务确认成本 */
export const ORDER_COST_STAGE = {
  ESTIMATED: 1,
  CONFIRMED: 2,
} as const

/** 成本分类：1=工厂采购，2=头程物流，3=报关单证，4=业务佣金，5=其他 */
export const ORDER_COST_CATEGORY = {
  PROCUREMENT: 1,
  LOGISTICS: 2,
  CUSTOMS: 3,
  COMMISSION: 4,
  OTHER: 5,
} as const

/** 改单类型：1=数量金额，2=交期，3=取消，4=退款 */
export const ORDER_CHANGE_TYPE = {
  AMOUNT_QTY: 1,
  DELIVERY_DATE: 2,
  CANCEL: 3,
  REFUND: 4,
} as const

/** 改单审批状态：0=待批，1=已批准生效，2=已驳回 */
export const ORDER_CHANGE_APPROVAL_STATUS = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
} as const

/** 报价 PDF 文档种类 */
export const ORDER_PDF_DOC_KIND = {
  QUOTE: 'QUOTE',
  PI: 'PI',
} as const

/** 报价 PDF 模板语言 */
export const ORDER_PDF_TEMPLATE_LANG = {
  BILINGUAL: 'bilingual',
  EN: 'en',
  ZH: 'zh',
} as const

/** 私有存储路径前缀（报价 PDF 与外贸单证） */
export const ORDER_QUOTE_PDF_PREFIX = 'private/order/quotes'
export const ORDER_CONFIRMATION_PREFIX = 'private/order/confirmations'
export const ORDER_EVIDENCE_MAX_BYTES = 5 * 1024 * 1024
export const ORDER_DOCUMENTS_PREFIX = 'private/order/documents'

/** Outbox 任务类型（契约见设计文档 §7） */
export const ORDER_OUTBOX_TASKS = {
  /** 渲染中英文报价/PI PDF（异步通道；当前同步生成走 generate-pdf 接口） */
  QUOTE_PDF: 'order.quote.pdf',
  /** 报价正式发送（MAIL 通道）：经品牌邮箱投递，SMTP 接受后冻结版本（幂等键 order:quote:mail:{quoteId}:{minuteBucket}） */
  QUOTE_MAIL_SEND: 'order.quote.mail_send',
  /** 交付确认后触发 CRM 售后回访待办（幂等键 order:delivered:{orderId}:{batchId}） */
  DELIVERY_CONFIRMED: 'order.delivery.confirmed',
  /** 每日扫描逾期未收应收计划（幂等键 order:ar:check:{dateStr}） */
  RECEIVABLE_OVERDUE_CHECK: 'order.receivable.overdue_check',
} as const

/** 异常报价审批触发阈值：预估毛利率低于该值时必须经主管审批后方可正式发出 */
export const ORDER_QUOTE_MIN_MARGIN_RATE = 0.15

/**
 * 一期口径的放单必需单证类型：形式发票（PI）与商业发票（CI）齐备即视为「必需单证已上传」。
 * PL / BL / 产地证允许事后补传，不阻断进入待放单状态。
 */
export const ORDER_REQUIRED_DOC_TYPES: readonly number[] = [
  ORDER_DOCUMENT_TYPE.PI,
  ORDER_DOCUMENT_TYPE.CI,
]

/** 默认本位币：订单成交锁汇快照与成本折算的兜底币种 */
export const ORDER_DEFAULT_BASE_CURRENCY = 'USD'

/** 数量比较精度容差（numeric(14,4) 折算浮点累计误差容忍） */
export const ORDER_QTY_EPSILON = 1e-6
