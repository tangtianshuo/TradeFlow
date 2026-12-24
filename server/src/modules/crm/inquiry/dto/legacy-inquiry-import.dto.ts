/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 历史询盘幂等导入 DTO（保留原受理编号、原始时间、下架 SKU 快照与 Poenyhome 定制字段，严禁触发发信或 SLA）
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator'

export class LegacyInquiryItemDto {
  @ApiPropertyOptional({ description: '原 SKU 编码' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  skuCode?: string | null

  @ApiPropertyOptional({ description: '提交时商品名称快照' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  productName?: string | null

  @ApiPropertyOptional({ description: '提交时规格参数快照' })
  @IsOptional()
  parameters?: unknown

  @ApiPropertyOptional({ description: '询价数量' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  quantity?: number | null

  @ApiPropertyOptional({ description: '单位' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  unit?: string | null

  @ApiPropertyOptional({ description: '提交时商品页 URL' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  url?: string | null
}

export class ImportLegacyInquiryDto {
  @ApiProperty({ description: '来源实例标识（如 sentra-payload-prod）' })
  @IsString()
  @MaxLength(64)
  legacyInstance: string

  @ApiProperty({ description: '目标站点 ID' })
  @IsUUID('all')
  siteId: string

  @ApiProperty({ description: '旧系统原始询盘 ID' })
  @IsString()
  @MaxLength(120)
  legacyId: string

  @ApiProperty({ description: '保留的原受理编号（如 POE-20261201-ABCD1234）' })
  @IsString()
  @MaxLength(36)
  inquiryNo: string

  @ApiPropertyOptional({ description: '买家语种', default: 'en' })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  locale?: string

  @ApiProperty({ description: '买家姓名' })
  @IsString()
  @MaxLength(120)
  name: string

  @ApiProperty({ description: '买家邮箱' })
  @IsString()
  @MaxLength(160)
  email: string

  @ApiPropertyOptional({ description: '买家公司' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  company?: string | null

  @ApiPropertyOptional({ description: '国家/地区码' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  countryCode?: string | null

  @ApiPropertyOptional({ description: '联系电话' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  phone?: string | null

  @ApiProperty({ description: '询盘正文' })
  @IsString()
  messageBody: string

  @ApiProperty({ description: '原始受理时间（ISO 8601）' })
  @IsDateString()
  receivedAt: string

  @ApiPropertyOptional({ description: '旧站处理状态', enum: ['pending', 'processed'] })
  @IsOptional()
  @IsIn(['pending', 'processed'])
  processingStatus?: 'pending' | 'processed'

  @ApiPropertyOptional({ description: '原始提交页 URL' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  sourceUrl?: string | null

  @ApiPropertyOptional({ description: '隐私同意时间' })
  @IsOptional()
  @IsDateString()
  consentAt?: string | null

  @ApiPropertyOptional({ description: 'Poenyhome 定制类型', enum: ['oem', 'odm', 'undecided'] })
  @IsOptional()
  @IsIn(['oem', 'odm', 'undecided'])
  customizationType?: 'oem' | 'odm' | 'undecided' | null

  @ApiPropertyOptional({ description: 'Poenyhome 预计采购量' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  estimatedQuantity?: number | null

  @ApiPropertyOptional({ description: '商品/SKU 快照列表', type: [LegacyInquiryItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LegacyInquiryItemDto)
  items?: LegacyInquiryItemDto[]

  @ApiPropertyOptional({ description: '导入批次号' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  importBatchId?: string | null
}

export interface ImportLegacyInquiryResultVo {
  action: 'created' | 'skipped'
  inquiryId: string
  inquiryNo: string
  legacySkuReviewCount: number
  mailEnqueued: false
}
