/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 交易履约（order）纯工具函数：金额/数量折算、报价合计、毛利计算、锁汇方向串与单号生成
 */
import { randomBytes } from 'node:crypto'

import { ORDER_CONFIRMATION_EVIDENCE_TYPE, ORDER_CONFIRMATION_PREFIX, ORDER_QTY_EPSILON, ORDER_QUOTE_MIN_MARGIN_RATE } from './order.constants'
import { normalizeStorageKey } from '../../common/storage/storage.interface'

/** 生成业务单号（如 QT-20261211-XXXXXX / SO-20261211-XXXXXX） */
export function generateOrderBizNo(prefix: string, date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const suffix = randomBytes(3).toString('hex').toUpperCase()
  return `${prefix}-${y}${m}${d}-${suffix}`
}

/** PG numeric 读出为 string，统一转数值出口（null 安全） */
export function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') {
    return 0
  }
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

/** 金额写入实体前的字符串化（numeric(16,2)） */
export function toMoneyString(value: number, scale: 2 | 4 | 6 = 2): string {
  return Number(value || 0).toFixed(scale)
}

/** 单行金额 = 数量 × 单价（四舍五入到分） */
export function computeLineAmount(quantity: number, unitPrice: number): number {
  return Number((toNumber(quantity) * toNumber(unitPrice)).toFixed(2))
}

/** 报价合计：行金额列表、行小计与整单合计（行小计 + 运费 + 打样费） */
export function computeQuoteTotals(
  items: { quantity: number, unitPrice: number }[],
  freightAmount = 0,
  sampleFee = 0,
): { lineAmounts: number[], itemsSubtotal: number, totalAmount: number } {
  const lineAmounts = items.map(item => computeLineAmount(item.quantity, item.unitPrice))
  const itemsSubtotal = Number(lineAmounts.reduce((sum, val) => sum + val, 0).toFixed(2))
  const totalAmount = Number(
    (itemsSubtotal + toNumber(freightAmount) + toNumber(sampleFee)).toFixed(2),
  )
  return { lineAmounts, itemsSubtotal, totalAmount }
}

/** 汇率折算本位币：汇率必须大于 0，非法输入返回 null */
export function computeBaseAmount(originalAmount: number, fxRate: number): number | null {
  if (!Number.isFinite(originalAmount) || !Number.isFinite(fxRate) || fxRate <= 0) {
    return null
  }
  return Number((originalAmount * fxRate).toFixed(2))
}

/** 锁汇方向串（如 `1 USD = 7.150000 CNY`） */
export function formatRateDirection(currency: string, fxRate: number, baseCurrency: string): string {
  return `1 ${currency.toUpperCase()} = ${toNumber(fxRate).toFixed(6)} ${baseCurrency.toUpperCase()}`
}

/**
 * 毛利计算：毛利 = 订单本位币金额 − 成本本位币合计；毛利率 = 毛利 / 订单本位币金额。
 * 订单金额为 0 或成本缺失（null）时毛利率返回 null，避免把无数据渲染成 0 误导。
 */
export function computeGrossMargin(
  totalBaseAmount: number | null,
  totalCostBaseAmount: number | null,
): { grossProfitBaseAmount: number | null, grossMarginRate: number | null } {
  if (totalCostBaseAmount === null) {
    return { grossProfitBaseAmount: null, grossMarginRate: null }
  }
  const revenue = toNumber(totalBaseAmount)
  const grossProfitBaseAmount = Number((revenue - totalCostBaseAmount).toFixed(2))
  const grossMarginRate = revenue > 0
    ? Number((grossProfitBaseAmount / revenue).toFixed(4))
    : null
  return { grossProfitBaseAmount, grossMarginRate }
}

/**
 * 成本完整率 = 财务确认成本 / 预估成本（不封顶，超支如实呈现大于 1）；
 * 预估成本为 0 时无法评估，返回 null。
 */
export function computeCostCompleteness(
  estimatedCostBaseAmount: number | null,
  confirmedCostBaseAmount: number | null,
): number | null {
  if (estimatedCostBaseAmount === null || confirmedCostBaseAmount === null) {
    return null
  }
  const estimated = toNumber(estimatedCostBaseAmount)
  if (estimated <= 0) {
    return null
  }
  return Number((confirmedCostBaseAmount / estimated).toFixed(4))
}

/** 数量累计是否超限（带 numeric 精度容差） */
export function exceedsQuantity(total: number, limit: number): boolean {
  return total - toNumber(limit) > ORDER_QTY_EPSILON
}

/**
 * 报价版本是否已冻结不可原地覆盖：已正式发出 / 已替代 / 已过期 / 已撤回。
 * 与前端 isQuoteFrozen 保持同一口径。
 */
export function isQuoteVersionFrozen(status: number): boolean {
  return status === 3 || status === 4 || status === 5 || status === 6
}

/**
 * 是否触发异常报价审批：预估毛利率已评估且低于阈值（其他超额折扣 / 赊销账期由销售主动提交）。
 */
export function requiresQuoteApproval(estimatedMarginRate: number | null | undefined): boolean {
  if (estimatedMarginRate === null || estimatedMarginRate === undefined) {
    return false
  }
  return estimatedMarginRate < ORDER_QUOTE_MIN_MARGIN_RATE
}

/**
 * 买家确认的目标报价是否触发旧版/过期主管复核：
 * 已替代 / 已过期 / 已撤回版本，或已正式发出但已超报价有效期，均须主管复核。
 * 与前端 requiresManagerReviewForQuote 保持同一口径。
 */
export function requiresManagerReviewForQuote(
  status: number,
  validUntil: Date | null | undefined,
  now = Date.now(),
): boolean {
  if (status === 4 || status === 5 || status === 6) {
    return true
  }
  if (validUntil && validUntil.getTime() < now) {
    return true
  }
  return false
}

/** 允许历史记录读取，但缺少对应凭证的记录不能用于成交。 */
export function hasBuyerEvidence(record: {
  evidenceType: number
  mailMessageId?: string | null
  evidenceStorageKey?: string | null
}, quote: { siteId: string, id: string }): boolean {
  if (record.evidenceType === ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY)
    return Boolean(record.mailMessageId?.trim())
  const key = record.evidenceStorageKey?.trim()
  if (record.evidenceType !== ORDER_CONFIRMATION_EVIDENCE_TYPE.SIGNED_PI && record.evidenceType !== ORDER_CONFIRMATION_EVIDENCE_TYPE.OFFLINE)
    return false
  if (!key?.startsWith(`${ORDER_CONFIRMATION_PREFIX}/${quote.siteId}/${quote.id}/`))
    return false
  try {
    return normalizeStorageKey(key) === key
  }
  catch {
    return false
  }
}
