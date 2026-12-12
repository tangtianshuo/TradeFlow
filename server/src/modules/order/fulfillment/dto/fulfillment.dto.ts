/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 分批履约与外贸单证 DTO 与 VO：批次创建/更新、出货数量校验、单证上传与放单门槛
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
  ORDER_BATCH_STATUS,
  ORDER_DOCUMENT_TYPE,
} from '../../order.constants'

/** 批次出货行 */
export class FulfillmentItemInputDto {
  @ApiProperty({ description: '目标订单行 ID' })
  @IsUUID('4', { message: 'orderItemId 必须为合法 UUID' })
  orderItemId: string

  @ApiProperty({ description: '本批出货数量' })
  @Type(() => Number)
  @IsNumber({}, { message: '出货数量必须为数字' })
  @Min(0.0001, { message: '出货数量必须大于 0' })
  shippedQty: number
}

export class FulfillmentBatchCreateDto {
  @ApiPropertyOptional({ description: '计划出货日期（YYYY-MM-DD）' })
  @IsOptional()
  @IsString({ message: 'plannedShipDate 必须为字符串' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'plannedShipDate 格式必须为 YYYY-MM-DD' })
  plannedShipDate?: string

  @ApiPropertyOptional({ description: '承运人/物流商名称' })
  @IsOptional()
  @IsString({ message: 'carrierName 必须为字符串' })
  @MaxLength(100, { message: 'carrierName 长度不能超过 100' })
  carrierName?: string

  @ApiPropertyOptional({ description: '运单号' })
  @IsOptional()
  @IsString({ message: 'trackingNo 必须为字符串' })
  @MaxLength(120, { message: 'trackingNo 长度不能超过 120' })
  trackingNo?: string

  @ApiPropertyOptional({ description: '批次状态：0备货中 1验货完成 2已出货 3已交付 4异常延期', default: ORDER_BATCH_STATUS.PREPARING })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'status 必须为整数' })
  @IsIn([ORDER_BATCH_STATUS.PREPARING, ORDER_BATCH_STATUS.INSPECTED, ORDER_BATCH_STATUS.SHIPPED, ORDER_BATCH_STATUS.DELIVERED, ORDER_BATCH_STATUS.DELAYED], {
    message: 'status 仅支持 0~4',
  })
  status?: number

  @ApiProperty({ description: '本批出货行', type: [FulfillmentItemInputDto] })
  @IsArray({ message: 'items 必须为数组' })
  @ArrayMinSize(1, { message: '至少需要一行出货明细' })
  @ValidateNested({ each: true, message: '出货行格式不正确' })
  @Type(() => FulfillmentItemInputDto)
  items: FulfillmentItemInputDto[]
}

export class FulfillmentBatchUpdateDto {
  @ApiPropertyOptional({ description: '计划出货日期（YYYY-MM-DD）' })
  @IsOptional()
  @IsString({ message: 'plannedShipDate 必须为字符串' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'plannedShipDate 格式必须为 YYYY-MM-DD' })
  plannedShipDate?: string

  @ApiPropertyOptional({ description: '实际出货日期（YYYY-MM-DD）' })
  @IsOptional()
  @IsString({ message: 'actualShipDate 必须为字符串' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'actualShipDate 格式必须为 YYYY-MM-DD' })
  actualShipDate?: string

  @ApiPropertyOptional({ description: '实际交付时刻（毫秒时间戳）' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'deliveredAt 必须为毫秒时间戳' })
  deliveredAt?: number

  @ApiPropertyOptional({ description: '承运人/物流商名称' })
  @IsOptional()
  @IsString({ message: 'carrierName 必须为字符串' })
  @MaxLength(100, { message: 'carrierName 长度不能超过 100' })
  carrierName?: string

  @ApiPropertyOptional({ description: '运单号' })
  @IsOptional()
  @IsString({ message: 'trackingNo 必须为字符串' })
  @MaxLength(120, { message: 'trackingNo 长度不能超过 120' })
  trackingNo?: string

  @ApiProperty({ description: '批次状态：0备货中 1验货完成 2已出货 3已交付 4异常延期' })
  @Type(() => Number)
  @IsInt({ message: 'status 必须为整数' })
  @IsIn([ORDER_BATCH_STATUS.PREPARING, ORDER_BATCH_STATUS.INSPECTED, ORDER_BATCH_STATUS.SHIPPED, ORDER_BATCH_STATUS.DELIVERED, ORDER_BATCH_STATUS.DELAYED], {
    message: 'status 仅支持 0~4',
  })
  status: number

  @ApiPropertyOptional({ description: '交付凭证私有存储键' })
  @IsOptional()
  @IsString({ message: 'deliveryProofKey 必须为字符串' })
  @MaxLength(300, { message: 'deliveryProofKey 长度不能超过 300' })
  deliveryProofKey?: string

  @ApiPropertyOptional({ description: '异常延期原因' })
  @IsOptional()
  @IsString({ message: 'delayReason 必须为字符串' })
  @MaxLength(255, { message: 'delayReason 长度不能超过 255' })
  delayReason?: string

  @ApiPropertyOptional({ description: '调整后的本批出货行（覆盖式更新）', type: [FulfillmentItemInputDto] })
  @IsOptional()
  @IsArray({ message: 'items 必须为数组' })
  @ArrayMinSize(1, { message: '至少需要一行出货明细' })
  @ValidateNested({ each: true, message: '出货行格式不正确' })
  @Type(() => FulfillmentItemInputDto)
  items?: FulfillmentItemInputDto[]
}

export class OrderDocumentCreateDto {
  @ApiPropertyOptional({ description: '关联履约批次 ID（按批单证）' })
  @IsOptional()
  @IsUUID('4', { message: 'batchId 必须为合法 UUID' })
  batchId?: string | null

  @ApiProperty({ description: '单证类型：1=PI，2=CI，3=PL，4=提单BL，5=产地证/其他' })
  @Type(() => Number)
  @IsInt({ message: 'docType 必须为整数' })
  @IsIn([ORDER_DOCUMENT_TYPE.PI, ORDER_DOCUMENT_TYPE.CI, ORDER_DOCUMENT_TYPE.PL, ORDER_DOCUMENT_TYPE.BL, ORDER_DOCUMENT_TYPE.CO_OTHER], {
    message: 'docType 仅支持 1~5',
  })
  docType: number

  @ApiProperty({ description: '原始文件名' })
  @IsString({ message: 'fileName 不能为空' })
  @MinLength(1, { message: 'fileName 不能为空' })
  @MaxLength(200, { message: 'fileName 长度不能超过 200' })
  fileName: string

  @ApiProperty({ description: '私有存储键（先经 /system/storage/upload 上传取得）' })
  @IsString({ message: 'storageKey 不能为空' })
  @MinLength(1, { message: 'storageKey 不能为空' })
  @MaxLength(300, { message: 'storageKey 长度不能超过 300' })
  storageKey: string
}

export class OrderDocumentReleaseDto {
  @ApiPropertyOptional({ description: '是否特批放单（MANAGER_OVERRIDE，须同时填写 overrideReason）' })
  @IsOptional()
  @IsBoolean({ message: 'managerOverride 必须为布尔值' })
  managerOverride?: boolean

  @ApiPropertyOptional({ description: '特批放单原因' })
  @IsOptional()
  @IsString({ message: 'overrideReason 必须为字符串' })
  @MinLength(1, { message: 'overrideReason 不能为空字符串' })
  @MaxLength(255, { message: 'overrideReason 长度不能超过 255' })
  overrideReason?: string
}

// ===== VO 定义（与 web/src/api/order/sales-order.ts 镜像） =====

export interface OrderFulfillmentItemVo {
  id?: string
  batchId?: string
  orderItemId: string
  itemName?: string
  skuCodeSnapshot?: string | null
  shippedQty: number
}

export interface OrderFulfillmentBatchVo {
  id: string
  orderId: string
  batchNo: number
  plannedShipDate: string | null
  actualShipDate: string | null
  deliveredAt: Date | null
  carrierName: string | null
  trackingNo: string | null
  status: number
  deliveryProofKey: string | null
  delayReason: string | null
  items: OrderFulfillmentItemVo[]
  createTime: Date
}

export interface OrderDocumentVo {
  id: string
  orderId: string
  batchId: string | null
  docType: number
  fileName: string
  storageKey: string
  releaseStatus: number
  releasedBy: string | null
  releasedByName?: string | null
  releasedAt: Date | null
  createTime: Date
}

export interface OrderDocumentReleaseResultVo {
  released: boolean
  document?: OrderDocumentVo
  blockedReason?: string | null
  shortfallAmount?: number | null
  currency?: string | null
  responsibleRole?: string | null
}
