/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 资金与成本 DTO 与 VO：应收计划、实收核销退款锁汇、预估/确认成本、改单变更与毛利汇总
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsBoolean,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator'

import {
  ORDER_CHANGE_TYPE,
  ORDER_COST_CATEGORY,
  ORDER_COST_STAGE,
  ORDER_RECEIPT_TYPE,
} from '../../order.constants'

export class ReceivablePlanCreateDto {
  @ApiProperty({ description: '节点名称（如「30% 定金」「尾款」）' })
  @IsString({ message: 'phaseName 不能为空' })
  @MinLength(1, { message: 'phaseName 不能为空' })
  @MaxLength(64, { message: 'phaseName 长度不能超过 64' })
  phaseName: string

  @ApiPropertyOptional({ description: '关联履约批次 ID（按批到账门槛）' })
  @IsOptional()
  @IsUUID('4', { message: 'batchId 必须为合法 UUID' })
  batchId?: string | null

  @ApiProperty({ description: '到期日（YYYY-MM-DD）' })
  @IsString({ message: 'dueDate 必须为字符串' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dueDate 格式必须为 YYYY-MM-DD' })
  dueDate: string

  @ApiProperty({ description: '应收币种' })
  @IsString({ message: 'currency 不能为空' })
  @MinLength(3, { message: 'currency 长度至少 3 位' })
  @MaxLength(8, { message: 'currency 长度不能超过 8' })
  currency: string

  @ApiProperty({ description: '应收金额' })
  @Type(() => Number)
  @IsNumber({}, { message: '应收金额必须为数字' })
  @Min(0.01, { message: '应收金额必须大于 0' })
  expectedAmount: number
}

/** 核销分配行 */
export class PaymentAllocationInputDto {
  @ApiProperty({ description: '目标应收节点 ID' })
  @IsUUID('4', { message: 'planId 必须为合法 UUID' })
  planId: string

  @ApiProperty({ description: '本次分配核销金额' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '核销金额最多保留两位小数' })
  @Min(0.01, { message: '核销金额必须大于 0' })
  allocatedAmount: number
}

export class PaymentReceiptCreateDto {
  @ApiProperty({ description: '凭证类型：1=客户汇入，2=退款支出' })
  @Type(() => Number)
  @IsInt({ message: 'receiptType 必须为整数' })
  @IsIn([ORDER_RECEIPT_TYPE.INCOMING, ORDER_RECEIPT_TYPE.REFUND], { message: 'receiptType 仅支持 1/2' })
  receiptType: number

  @ApiProperty({ description: '收款原币币种' })
  @IsString({ message: 'currency 不能为空' })
  @MinLength(3, { message: 'currency 长度至少 3 位' })
  @MaxLength(8, { message: 'currency 长度不能超过 8' })
  currency: string

  @ApiProperty({ description: '原币金额' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '原币金额最多保留两位小数' })
  @Min(0.01, { message: '原币金额必须大于 0' })
  originalAmount: number

  @ApiPropertyOptional({ description: '银行扣费（原币）', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '银行扣费最多保留两位小数' })
  @Min(0, { message: '银行扣费不能为负数' })
  bankFee?: number

  @ApiProperty({ description: '锁定汇率（原币 → 本位币，必须大于 0）' })
  @Type(() => Number)
  @IsNumber({}, { message: 'fxRate 必须为数字' })
  fxRate: number

  @ApiPropertyOptional({ description: '锁汇方向串（缺省按 `1 原币 = 汇率 本位币` 生成）' })
  @IsOptional()
  @IsString({ message: 'rateDirection 必须为字符串' })
  @MaxLength(24, { message: 'rateDirection 长度不能超过 24' })
  rateDirection?: string

  @ApiProperty({ description: '到账时刻（毫秒时间戳）' })
  @Type(() => Number)
  @IsNumber({}, { message: 'receivedAt 必须为毫秒时间戳' })
  receivedAt: number

  @ApiPropertyOptional({ description: '银行水单私有存储键' })
  @IsOptional()
  @IsString({ message: 'voucherStorageKey 必须为字符串' })
  @MaxLength(300, { message: 'voucherStorageKey 长度不能超过 300' })
  voucherStorageKey?: string

  @ApiPropertyOptional({ description: '核销分配（分摊到多个应收节点）', type: [PaymentAllocationInputDto] })
  @IsOptional()
  @IsArray({ message: 'allocations 必须为数组' })
  @ArrayMinSize(1, { message: '核销分配至少一行' })
  @ValidateNested({ each: true, message: '核销分配行格式不正确' })
  @Type(() => PaymentAllocationInputDto)
  allocations?: PaymentAllocationInputDto[]
}

export class OrderCostCreateDto {
  @ApiProperty({ description: '成本阶段：1=预估成本，2=财务确认成本' })
  @Type(() => Number)
  @IsInt({ message: 'costStage 必须为整数' })
  @IsIn([ORDER_COST_STAGE.ESTIMATED, ORDER_COST_STAGE.CONFIRMED], { message: 'costStage 仅支持 1/2' })
  costStage: number

  @ApiProperty({ description: '成本分类：1=采购 2=物流 3=报关 4=佣金 5=其他' })
  @Type(() => Number)
  @IsInt({ message: 'costCategory 必须为整数' })
  @IsIn([
    ORDER_COST_CATEGORY.PROCUREMENT,
    ORDER_COST_CATEGORY.LOGISTICS,
    ORDER_COST_CATEGORY.CUSTOMS,
    ORDER_COST_CATEGORY.COMMISSION,
    ORDER_COST_CATEGORY.OTHER,
  ], { message: 'costCategory 仅支持 1~5' })
  costCategory: number

  @ApiPropertyOptional({ description: '供应商/承运商名称' })
  @IsOptional()
  @IsString({ message: 'vendorName 必须为字符串' })
  @MaxLength(120, { message: 'vendorName 长度不能超过 120' })
  vendorName?: string

  @ApiProperty({ description: '成本原币币种' })
  @IsString({ message: 'currency 不能为空' })
  @MinLength(3, { message: 'currency 长度至少 3 位' })
  @MaxLength(8, { message: 'currency 长度不能超过 8' })
  currency: string

  @ApiProperty({ description: '原币金额' })
  @Type(() => Number)
  @IsNumber({}, { message: '原币金额必须为数字' })
  @Min(0.01, { message: '原币金额必须大于 0' })
  originalAmount: number

  @ApiProperty({ description: '锁定汇率（必须大于 0）' })
  @Type(() => Number)
  @IsNumber({}, { message: 'fxRate 必须为数字' })
  fxRate: number

  @ApiPropertyOptional({ description: '锁汇方向串（缺省自动生成）' })
  @IsOptional()
  @IsString({ message: 'rateDirection 必须为字符串' })
  @MaxLength(24, { message: 'rateDirection 长度不能超过 24' })
  rateDirection?: string

  @ApiPropertyOptional({ description: '备注' })
  @IsOptional()
  @IsString({ message: 'remark 必须为字符串' })
  @MaxLength(255, { message: 'remark 长度不能超过 255' })
  remark?: string
}

export class OrderChangeCreateDto {
  @ApiProperty({ description: '改单类型：1=数量金额，2=交期，3=取消，4=退款' })
  @Type(() => Number)
  @IsInt({ message: 'changeType 必须为整数' })
  @IsIn([
    ORDER_CHANGE_TYPE.AMOUNT_QTY,
    ORDER_CHANGE_TYPE.DELIVERY_DATE,
    ORDER_CHANGE_TYPE.CANCEL,
    ORDER_CHANGE_TYPE.REFUND,
  ], { message: 'changeType 仅支持 1~4' })
  changeType: number

  @ApiProperty({ description: '前后差异快照（变更字段、原值/新值）' })
  @IsObject({ message: 'diffSnapshot 必须为对象' })
  diffSnapshot: Record<string, unknown>

  @ApiProperty({ description: '变更原因' })
  @IsString({ message: 'reason 不能为空' })
  @MinLength(1, { message: 'reason 不能为空' })
  @MaxLength(500, { message: 'reason 长度不能超过 500' })
  reason: string
}

export class OrderChangeApproveDto {
  @ApiProperty({ description: '是否批准生效' })
  @IsBoolean({ message: 'approved 必须为布尔值' })
  approved: boolean

  @ApiPropertyOptional({ description: '审批意见' })
  @IsOptional()
  @IsString({ message: 'comment 必须为字符串' })
  @MaxLength(500, { message: 'comment 长度不能超过 500' })
  comment?: string
}

// ===== VO 定义（与 web/src/api/order/sales-order.ts 镜像） =====

export interface OrderReceivablePlanVo {
  id: string
  orderId: string
  phaseName: string
  batchId: string | null
  dueDate: string
  currency: string
  expectedAmount: number
  allocatedAmount: number
  status: number
  createTime: Date
}

export interface OrderPaymentAllocationVo {
  id?: string
  receiptId?: string
  planId: string
  phaseName?: string
  allocatedAmount: number
}

export interface OrderPaymentReceiptVo {
  id: string
  orderId: string
  receiptType: number
  currency: string
  originalAmount: number
  bankFee: number
  baseCurrency: string
  fxRate: number
  rateDirection: string
  baseAmount: number
  fxLockedAt: Date | null
  receivedAt: Date
  voucherStorageKey: string | null
  verifiedBy: string | null
  verifiedByName?: string | null
  allocations?: OrderPaymentAllocationVo[]
  createTime: Date
}

export interface OrderCostItemVo {
  id: string
  orderId: string
  costStage: number
  costCategory: number
  vendorName: string | null
  currency: string
  originalAmount: number
  baseCurrency: string
  fxRate: number
  rateDirection: string
  baseAmount: number
  fxLockedAt: Date | null
  remark: string | null
  createTime: Date
}

export interface OrderCostSummaryVo {
  baseCurrency: string
  estimatedCostBaseAmount: number | null
  confirmedCostBaseAmount: number | null
  totalCostBaseAmount: number | null
  grossProfitBaseAmount: number | null
  grossMarginRate: number | null
  costCompletenessRate: number | null
  items: OrderCostItemVo[]
}

export interface OrderChangeRecordVo {
  id: string
  orderId: string
  changeType: number
  diffSnapshot: Record<string, unknown>
  reason: string
  approvalStatus: number
  approvedBy: string | null
  approvedByName?: string | null
  approvedAt?: Date | null
  createTime: Date
}
