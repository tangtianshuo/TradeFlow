/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 销售订单 DTO 与 VO：幂等转单、订单列表/全景详情（成本字段权限隔离）、关单检查与关单
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import {
  ORDER_DOCUMENT_STATUS,
  ORDER_FULFILLMENT_STATUS,
  ORDER_MAIN_STATUS,
  ORDER_PAYMENT_STATUS,
  ORDER_RELEASE_GATE_MODE,
} from '../../order.constants'

export class ConvertQuoteToOrderDto {
  @ApiProperty({ description: '源报价版本 ID' })
  @IsUUID('4', { message: 'sourceQuoteId 必须为合法 UUID' })
  sourceQuoteId: string

  @ApiPropertyOptional({ description: '跟单负责人用户 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'merchandiserId 必须为合法 UUID' })
  merchandiserId?: string | null

  @ApiPropertyOptional({ description: '财务负责人用户 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'financeId 必须为合法 UUID' })
  financeId?: string | null

  @ApiPropertyOptional({ description: '放单门槛模式：0=无门槛，1=全款核销后放单，2=按批到账后放单' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'releaseGateMode 必须为整数' })
  @IsIn([ORDER_RELEASE_GATE_MODE.NONE, ORDER_RELEASE_GATE_MODE.FULL_PAYMENT, ORDER_RELEASE_GATE_MODE.BATCH_PAYMENT], {
    message: 'releaseGateMode 仅支持 0/1/2',
  })
  releaseGateMode?: number

  @ApiPropertyOptional({ description: '转单备注（随操作日志留痕）' })
  @IsOptional()
  @IsString({ message: 'remark 必须为字符串' })
  @MaxLength(500, { message: 'remark 长度不能超过 500' })
  remark?: string

  @ApiPropertyOptional({ description: '企业本位币（ISO 4217 三位字母，缺省 USD）' })
  @IsOptional()
  @IsString({ message: 'baseCurrency 必须为字符串' })
  @Matches(/^[A-Za-z]{3}$/, { message: 'baseCurrency 必须为 3 位货币代码' })
  baseCurrency?: string

  @ApiPropertyOptional({ description: '报价币种兑本位币的下单锁定汇率（外币转单必填，须大于 0）' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 }, { message: 'fxRate 最多 6 位小数' })
  @IsPositive({ message: 'fxRate 必须大于 0' })
  fxRate?: number

  @ApiPropertyOptional({ description: '锁汇依据说明（外币转单建议留痕，如「2026-12-13 中行中间价」）' })
  @IsOptional()
  @IsString({ message: 'rateBasisNote 必须为字符串' })
  @MaxLength(200, { message: 'rateBasisNote 长度不能超过 200' })
  rateBasisNote?: string
}

export class SalesOrderPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（订单号）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string

  @ApiPropertyOptional({ description: '按站点过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '订单主状态：0进行中 1已结案 2已取消' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'orderStatus 必须为整数' })
  @IsIn([ORDER_MAIN_STATUS.IN_PROGRESS, ORDER_MAIN_STATUS.CLOSED, ORDER_MAIN_STATUS.CANCELLED], {
    message: 'orderStatus 仅支持 0/1/2',
  })
  orderStatus?: number

  @ApiPropertyOptional({ description: '履约状态：0待履约 1部分履约 2已交付' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'fulfillmentStatus 必须为整数' })
  @IsIn([
    ORDER_FULFILLMENT_STATUS.PENDING,
    ORDER_FULFILLMENT_STATUS.PARTIAL,
    ORDER_FULFILLMENT_STATUS.DELIVERED,
  ], { message: 'fulfillmentStatus 仅支持 0/1/2' })
  fulfillmentStatus?: number

  @ApiPropertyOptional({ description: '收款状态：0未收 1部分到账 2已核销 3有退款' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'paymentStatus 必须为整数' })
  @IsIn([
    ORDER_PAYMENT_STATUS.UNPAID,
    ORDER_PAYMENT_STATUS.PARTIAL,
    ORDER_PAYMENT_STATUS.SETTLED,
    ORDER_PAYMENT_STATUS.REFUNDED,
  ], { message: 'paymentStatus 仅支持 0/1/2/3' })
  paymentStatus?: number

  @ApiPropertyOptional({ description: '单证状态：0待补 1待放单 2已放单' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'documentStatus 必须为整数' })
  @IsIn([
    ORDER_DOCUMENT_STATUS.PENDING_DOCS,
    ORDER_DOCUMENT_STATUS.READY_TO_RELEASE,
    ORDER_DOCUMENT_STATUS.RELEASED,
  ], { message: 'documentStatus 仅支持 0/1/2' })
  documentStatus?: number
}

export class OrderCloseDto {
  @ApiPropertyOptional({ description: '关单备注' })
  @IsOptional()
  @IsString({ message: 'remark 必须为字符串' })
  @MinLength(1, { message: 'remark 不能为空字符串' })
  @MaxLength(500, { message: 'remark 长度不能超过 500' })
  remark?: string
}

// ===== VO 定义（与 web/src/api/order/sales-order.ts 镜像） =====

export interface ConvertQuoteToOrderVo {
  id: string
  orderNo: string
  sourceQuoteId: string
  idempotentReused?: boolean
}

export interface OrderCloseCheckItemVo {
  key: string
  title: string
  passed: boolean
  detail: string
  blockingReason?: string | null
}

export interface OrderCloseCheckResultVo {
  orderId: string
  orderNo: string
  canClose: boolean
  checks: OrderCloseCheckItemVo[]
}

export interface OrderSalesItemVo {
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

export interface OrderSalesOrderVo {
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
  ownerId: string
  ownerName?: string | null
  merchandiserId: string | null
  merchandiserName?: string | null
  financeId: string | null
  financeName?: string | null
  currency: string
  baseCurrency: string
  fxRate: number
  rateDirection: string
  fxLockedAt: Date | null
  totalAmount: number
  totalBaseAmount: number
  paidAmount: number
  refundedAmount: number
  releaseGateMode: number
  fulfillmentStatus: number
  paymentStatus: number
  documentStatus: number
  orderStatus: number
  closedAt: Date | null
  /** 成本与毛利字段：无 order:cost:query 权限时后端返回 null（不返回 0 误导） */
  estimatedCostBaseAmount?: number | null
  confirmedCostBaseAmount?: number | null
  grossProfitBaseAmount?: number | null
  grossMarginRate?: number | null
  costCompletenessRate?: number | null
  items?: OrderSalesItemVo[]
  fulfillmentBatches?: unknown[]
  documents?: unknown[]
  receivablePlans?: unknown[]
  paymentReceipts?: unknown[]
  costItems?: unknown[]
  changeRecords?: unknown[]
  createTime: Date
  updateTime?: Date
}
