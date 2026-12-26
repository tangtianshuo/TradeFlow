/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 询盘统一受理 DTO 与出参 VO 定义（含公开独立站表单、双触点快照与私有附件上传）
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'

import type { CrmInquiryCustomizationMeta } from '../../crm.constants'

export class PublicInquiryCustomizationMetaDto implements CrmInquiryCustomizationMeta {
  @ApiPropertyOptional({ description: 'OEM/ODM 定制模式', enum: ['oem', 'odm', 'undecided'] })
  @IsOptional()
  @IsIn(['oem', 'odm', 'undecided'], { message: 'customizationType 仅支持 oem/odm/undecided' })
  customizationType?: 'oem' | 'odm' | 'undecided'

  @ApiPropertyOptional({ description: '预估定制采购数量' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'estimatedQuantity 必须为数字' })
  @Min(0, { message: 'estimatedQuantity 不能小于 0' })
  estimatedQuantity?: number

  @ApiPropertyOptional({ description: '目标销售市场' })
  @IsOptional()
  @IsString({ message: 'targetMarket 必须为字符串' })
  @MaxLength(120, { message: 'targetMarket 长度不能超过 120' })
  targetMarket?: string

  @ApiPropertyOptional({ description: '补充定制要求说明' })
  @IsOptional()
  @IsString({ message: 'customNotes 必须为字符串' })
  @MaxLength(2000, { message: 'customNotes 长度不能超过 2000' })
  customNotes?: string
}

export class PublicInquiryItemDto {
  @ApiPropertyOptional({ description: 'PIM 产品 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'productId 必须为合法 UUID' })
  productId?: string

  @ApiPropertyOptional({ description: 'PIM SKU ID' })
  @IsOptional()
  @IsUUID('4', { message: 'skuId 必须为合法 UUID' })
  skuId?: string

  @ApiPropertyOptional({ description: '自定义/参考 SKU 编码文本' })
  @IsOptional()
  @IsString({ message: 'skuCode 必须为字符串' })
  @MaxLength(64, { message: 'skuCode 长度不能超过 64' })
  skuCode?: string

  @ApiPropertyOptional({ description: '自定义产品名称' })
  @IsOptional()
  @IsString({ message: 'productName 必须为字符串' })
  @MaxLength(200, { message: 'productName 长度不能超过 200' })
  productName?: string

  @ApiPropertyOptional({ description: '询价数量' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: '数量必须为数字' })
  @Min(0.0001, { message: '数量必须大于 0' })
  quantity?: number

  @ApiPropertyOptional({ description: '计量单位' })
  @IsOptional()
  @IsString({ message: 'unit 必须为字符串' })
  @MaxLength(32, { message: 'unit 长度不能超过 32' })
  unit?: string

  @ApiPropertyOptional({ description: '无 SKU 场景下的买家自定义需求文本' })
  @IsOptional()
  @IsString({ message: 'customRequirement 必须为字符串' })
  @MaxLength(2000, { message: 'customRequirement 长度不能超过 2000' })
  customRequirement?: string
}

export class PublicInquiryAttachmentDto {
  @ApiProperty({ description: '原始文件名' })
  @IsString({ message: '文件名不能为空' })
  @MaxLength(200, { message: '文件名长度不能超过 200' })
  fileName: string

  @ApiProperty({ description: 'MIME 类型' })
  @IsString({ message: 'MIME 类型不能为空' })
  @MaxLength(100, { message: 'MIME 类型长度不能超过 100' })
  mimeType: string

  @ApiProperty({ description: 'Base64 编码文件内容' })
  @IsString({ message: '附件内容不能为空' })
  contentBase64: string
}

export class PublicInquirySubmitDto {
  @ApiProperty({ description: '来源独立站 ID' })
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId: string

  @ApiPropertyOptional({ description: '表单幂等提交键' })
  @IsOptional()
  @IsString({ message: 'submissionKey 必须为字符串' })
  @MaxLength(120, { message: 'submissionKey 长度不能超过 120' })
  submissionKey?: string

  @ApiProperty({ description: '买家联系人姓名' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '联系人姓名不能为空' })
  @IsNotEmpty({ message: '联系人姓名不能为空' })
  @MaxLength(120, { message: '联系人姓名长度不能超过 120' })
  fullName: string

  @ApiPropertyOptional({ description: '买家邮箱' })
  @IsOptional()
  @IsEmail({}, { message: '邮箱格式不正确' })
  @MaxLength(160, { message: '邮箱长度不能超过 160' })
  email?: string

  @ApiPropertyOptional({ description: '买家电话' })
  @IsOptional()
  @IsString({ message: '电话必须为字符串' })
  @MaxLength(40, { message: '电话长度不能超过 40' })
  phone?: string

  @ApiPropertyOptional({ description: '买家 WhatsApp 号码' })
  @IsOptional()
  @IsString({ message: 'WhatsApp 必须为字符串' })
  @MaxLength(80, { message: 'WhatsApp 长度不能超过 80' })
  whatsapp?: string

  @ApiPropertyOptional({ description: '买家公司名称' })
  @IsOptional()
  @IsString({ message: '公司名称必须为字符串' })
  @MaxLength(180, { message: '公司名称长度不能超过 180' })
  companyName?: string

  @ApiPropertyOptional({ description: '买家国家/地区名称或 ISO 码' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString({ message: '国家编码必须为字符串' })
  @MaxLength(80, { message: '国家或地区长度不能超过 80' })
  countryCode?: string

  @ApiPropertyOptional({ description: '买家职位' })
  @IsOptional()
  @IsString({ message: '职位必须为字符串' })
  @MaxLength(80, { message: '职位长度不能超过 80' })
  jobTitle?: string

  @ApiPropertyOptional({ description: '买家语种', default: 'en' })
  @IsOptional()
  @IsString({ message: '语种必须为字符串' })
  @MaxLength(16, { message: '语种长度不能超过 16' })
  locale?: string

  @ApiPropertyOptional({ description: '项目名称或采购上下文标题' })
  @IsOptional()
  @IsString({ message: '项目名称必须为字符串' })
  @MaxLength(180, { message: '项目名称长度不能超过 180' })
  projectTitle?: string

  @ApiPropertyOptional({ description: '询盘留言正文' })
  @IsOptional()
  @IsString({ message: '留言正文必须为字符串' })
  @MaxLength(10000, { message: '留言正文长度不能超过 10000' })
  messageBody?: string

  @ApiPropertyOptional({ description: '询盘产品明细行', type: [PublicInquiryItemDto] })
  @IsOptional()
  @IsArray({ message: 'items 必须为数组' })
  @ArrayMaxSize(50, { message: '询盘产品明细不能超过 50 条' })
  @ValidateNested({ each: true })
  @Type(() => PublicInquiryItemDto)
  items?: PublicInquiryItemDto[]

  @ApiPropertyOptional({ description: '私有附件列表', type: [PublicInquiryAttachmentDto] })
  @IsOptional()
  @IsArray({ message: 'attachments 必须为数组' })
  @ArrayMaxSize(5, { message: '询盘附件数量不能超过 5 个' })
  @ValidateNested({ each: true })
  @Type(() => PublicInquiryAttachmentDto)
  attachments?: PublicInquiryAttachmentDto[]

  @ApiPropertyOptional({ description: '结构化 OEM/ODM 定制诉求元数据', type: PublicInquiryCustomizationMetaDto })
  @IsOptional()
  @IsObject({ message: 'customizationMeta 必须为对象' })
  @ValidateNested()
  @Type(() => PublicInquiryCustomizationMetaDto)
  customizationMeta?: PublicInquiryCustomizationMetaDto

  @ApiPropertyOptional({ description: '补充归因或地域原始信息' })
  @IsOptional()
  @IsObject({ message: 'attribution 必须为对象' })
  attribution?: Record<string, unknown>

  @ApiPropertyOptional({ description: 'Growth 透传首触点归因信息' })
  @IsOptional()
  @IsObject({ message: 'firstTouch 必须为对象' })
  firstTouch?: Record<string, unknown>

  @ApiPropertyOptional({ description: 'Growth 透传末触点归因信息' })
  @IsOptional()
  @IsObject({ message: 'submitTouch 必须为对象' })
  submitTouch?: Record<string, unknown>
}

export interface PublicInquirySubmitVo {
  inquiryId: string
  inquiryNo: string
  assignmentStatus: number
  deduplicated: boolean
  accountId?: string | null
  contactId?: string | null
  opportunityId?: string | null
  ownerId?: string | null
}
