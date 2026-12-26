/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多版本报价 DTO 与 VO：草稿/新版本保存、PDF 生成、异常审批、发送、买家确认与复核
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import { ORDER_EVIDENCE_MAX_BYTES, ORDER_PDF_DOC_KIND, ORDER_PDF_TEMPLATE_LANG } from '../../order.constants'

export const ORDER_INCOTERM_VALUES = ['FOB', 'CIF', 'EXW', 'CFR', 'FCA', 'DAP', 'DDP'] as const

/** 阶梯价档位 */
export class OrderTierPriceDto {
  @ApiProperty({ description: '起订数量下限' })
  @Type(() => Number)
  @IsNumber({}, { message: '阶梯起订量必须为数字' })
  @Min(1, { message: '阶梯起订量必须大于 0' })
  minQty: number

  @ApiProperty({ description: '该档单价' })
  @Type(() => Number)
  @IsNumber({}, { message: '阶梯单价必须为数字' })
  @Min(0, { message: '阶梯单价不能为负数' })
  unitPrice: number

  @ApiPropertyOptional({ description: '档位说明' })
  @IsOptional()
  @IsString({ message: '档位说明必须为字符串' })
  @MaxLength(120, { message: '档位说明长度不能超过 120' })
  note?: string
}

/** 报价明细行输入（标准 SKU 行与 OEM 非标行混排） */
export class QuoteItemInputDto {
  @ApiPropertyOptional({ description: '行号，缺省按数组顺序编排' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '行号必须为整数' })
  @Min(1, { message: '行号必须从 1 起' })
  lineNo?: number

  @ApiProperty({ description: '是否非标 OEM 行' })
  @IsBoolean({ message: 'isCustom 必须为布尔值' })
  isCustom: boolean

  @ApiPropertyOptional({ description: '标准 SKU ID（标准行必填）' })
  @IsOptional()
  @IsUUID('4', { message: 'skuId 必须为合法 UUID' })
  skuId?: string | null

  @ApiPropertyOptional({ description: '锁定的 SKU 版本快照 ID（标准行必填）' })
  @IsOptional()
  @IsUUID('4', { message: 'skuVersionId 必须为合法 UUID' })
  skuVersionId?: string | null

  @ApiPropertyOptional({ description: 'OEM 型号（非标行可填）' })
  @IsOptional()
  @IsString({ message: 'skuCodeSnapshot 必须为字符串' })
  @MaxLength(64, { message: 'skuCodeSnapshot 长度不能超过 64' })
  skuCodeSnapshot?: string | null

  @ApiProperty({ description: '品名' })
  @IsString({ message: '品名不能为空' })
  @MinLength(1, { message: '品名不能为空' })
  @MaxLength(200, { message: '品名长度不能超过 200' })
  itemName: string

  @ApiPropertyOptional({ description: '规格快照（标准行自动冻结自 SKU 版本）' })
  @IsOptional()
  specSnapshot?: Record<string, unknown> | null

  @ApiProperty({ description: '计量单位' })
  @IsString({ message: '计量单位不能为空' })
  @MinLength(1, { message: '计量单位不能为空' })
  @MaxLength(32, { message: '计量单位长度不能超过 32' })
  unit: string

  @ApiProperty({ description: '最小起订量' })
  @Type(() => Number)
  @IsInt({ message: '最小起订量必须为整数' })
  @Min(1, { message: '最小起订量必须大于 0' })
  moq: number

  @ApiProperty({ description: '报价数量' })
  @Type(() => Number)
  @IsNumber({}, { message: '数量必须为数字' })
  @Min(0.0001, { message: '数量必须大于 0' })
  quantity: number

  @ApiProperty({ description: '单价' })
  @Type(() => Number)
  @IsNumber({}, { message: '单价必须为数字' })
  @Min(0, { message: '单价不能为负数' })
  unitPrice: number

  @ApiPropertyOptional({ description: '阶梯价档位', type: [OrderTierPriceDto] })
  @IsOptional()
  @IsArray({ message: '阶梯价必须为数组' })
  @ValidateNested({ each: true, message: '阶梯价档位格式不正确' })
  @Type(() => OrderTierPriceDto)
  tierPricing?: OrderTierPriceDto[] | null

  @ApiPropertyOptional({ description: '包装说明' })
  @IsOptional()
  @IsString({ message: '包装说明必须为字符串' })
  @MaxLength(255, { message: '包装说明长度不能超过 255' })
  packingNote?: string | null
}

/** 新建报价草稿 / 派生新版本入参 */
export class QuoteSaveDto {
  @ApiProperty({ description: '关联商机 ID' })
  @IsUUID('4', { message: 'opportunityId 必须为合法 UUID' })
  opportunityId: string

  @ApiProperty({ description: '所属站点 ID' })
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId: string

  @ApiPropertyOptional({ description: '买家客户 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'accountId 必须为合法 UUID' })
  accountId?: string | null

  @ApiProperty({ description: '贸易术语', enum: [...ORDER_INCOTERM_VALUES] })
  @IsString({ message: '贸易术语不能为空' })
  @IsIn([...ORDER_INCOTERM_VALUES], { message: 'incoterm 仅支持 FOB/CIF/EXW/CFR/FCA/DAP/DDP' })
  incoterm: string

  @ApiProperty({ description: '贸易术语交货地名' })
  @IsString({ message: 'namedPlace 必须为字符串' })
  @MaxLength(120, { message: 'namedPlace 长度不能超过 120' })
  namedPlace: string

  @ApiProperty({ description: '付款条款' })
  @IsString({ message: 'paymentTerms 必须为字符串' })
  @MaxLength(255, { message: 'paymentTerms 长度不能超过 255' })
  paymentTerms: string

  @ApiProperty({ description: '交货周期（天）' })
  @Type(() => Number)
  @IsInt({ message: '交货周期必须为整数' })
  @Min(0, { message: '交货周期不能为负数' })
  leadTimeDays: number

  @ApiProperty({ description: '报价有效期截止（毫秒时间戳）' })
  @Type(() => Number)
  @IsNumber({}, { message: 'validUntil 必须为毫秒时间戳' })
  validUntil: number

  @ApiProperty({ description: '报价币种（3~8 位字母）' })
  @IsString({ message: 'currency 不能为空' })
  @MinLength(3, { message: 'currency 长度至少 3 位' })
  @MaxLength(8, { message: 'currency 长度不能超过 8' })
  currency: string

  @ApiProperty({ description: '运费' })
  @Type(() => Number)
  @IsNumber({}, { message: '运费必须为数字' })
  @Min(0, { message: '运费不能为负数' })
  freightAmount: number

  @ApiProperty({ description: '打样费' })
  @Type(() => Number)
  @IsNumber({}, { message: '打样费必须为数字' })
  @Min(0, { message: '打样费不能为负数' })
  sampleFee: number

  @ApiPropertyOptional({ description: '预估毛利率 0~1（低于阈值触发异常审批）' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'estimatedMarginRate 必须为数字' })
  @Min(0, { message: '预估毛利率不能为负数' })
  @Max(1, { message: '预估毛利率不能大于 1' })
  estimatedMarginRate?: number | null

  @ApiPropertyOptional({ description: '修改已发出/冻结版本时置 true 以派生 versionNo + 1 新版' })
  @IsOptional()
  @IsBoolean({ message: 'createNewVersion 必须为布尔值' })
  createNewVersion?: boolean

  @ApiProperty({ description: '报价明细行', type: [QuoteItemInputDto] })
  @IsArray({ message: '明细行必须为数组' })
  @ArrayMinSize(1, { message: '至少需要一行报价明细' })
  @ValidateNested({ each: true, message: '报价明细行格式不正确' })
  @Type(() => QuoteItemInputDto)
  items: QuoteItemInputDto[]
}

/** 编辑草稿 / 派生新版本（与保存同构，语义由 createNewVersion 区分） */
export class QuoteUpdateDto extends QuoteSaveDto {}

export class QuotePageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（报价组编号/明细品名）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string

  @ApiPropertyOptional({ description: '按报价组编号精确过滤' })
  @IsOptional()
  @IsString({ message: 'quoteGroupNo 必须为字符串' })
  quoteGroupNo?: string

  @ApiPropertyOptional({ description: '按站点过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '按商机过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'opportunityId 必须为合法 UUID' })
  opportunityId?: string

  @ApiPropertyOptional({ description: '按版本状态过滤：0草稿 1待审批 2待发送 3已正式发出 4已替代 5已过期 6已撤回' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'status 必须为整数' })
  @IsIn([0, 1, 2, 3, 4, 5, 6], { message: 'status 仅支持 0~6' })
  status?: number
}

export class QuoteGeneratePdfDto {
  @ApiPropertyOptional({ description: '文档种类：QUOTE=报价单，PI=形式发票', default: ORDER_PDF_DOC_KIND.QUOTE })
  @IsOptional()
  @IsIn([ORDER_PDF_DOC_KIND.QUOTE, ORDER_PDF_DOC_KIND.PI], { message: 'docKind 仅支持 QUOTE/PI' })
  docKind?: 'QUOTE' | 'PI'

  @ApiPropertyOptional({ description: '模板语言：bilingual/en/zh', default: ORDER_PDF_TEMPLATE_LANG.BILINGUAL })
  @IsOptional()
  @IsIn([ORDER_PDF_TEMPLATE_LANG.BILINGUAL, ORDER_PDF_TEMPLATE_LANG.EN, ORDER_PDF_TEMPLATE_LANG.ZH], {
    message: 'templateLang 仅支持 bilingual/en/zh',
  })
  templateLang?: 'bilingual' | 'en' | 'zh'
}

export class QuoteSubmitApprovalDto {
  @ApiProperty({ description: '触发原因或主动申请说明' })
  @IsString({ message: 'triggerReason 不能为空' })
  @MinLength(1, { message: 'triggerReason 不能为空' })
  @MaxLength(255, { message: 'triggerReason 长度不能超过 255' })
  triggerReason: string
}

export class QuoteApproveDto {
  @ApiProperty({ description: '是否审批通过' })
  @IsBoolean({ message: 'approved 必须为布尔值' })
  approved: boolean

  @ApiPropertyOptional({ description: '审批意见' })
  @IsOptional()
  @IsString({ message: 'comment 必须为字符串' })
  @MaxLength(500, { message: 'comment 长度不能超过 500' })
  comment?: string
}

export class QuoteSendDto {
  @ApiProperty({ description: '发送通道：MAIL=邮件，OFFLINE=线下发送补录' })
  @IsIn(['MAIL', 'OFFLINE'], { message: 'channel 仅支持 MAIL/OFFLINE' })
  channel: 'MAIL' | 'OFFLINE'

  @ApiPropertyOptional({ description: 'Mail 发信身份 ID（MAIL 通道）' })
  @IsOptional()
  @IsString({ message: 'senderIdentityId 必须为字符串' })
  senderIdentityId?: string

  @ApiPropertyOptional({ description: '买家收件邮箱（MAIL 通道）' })
  @IsOptional()
  @IsEmail({}, { message: 'recipientEmail 必须为合法邮箱' })
  recipientEmail?: string

  @ApiPropertyOptional({ description: '邮件主题' })
  @IsOptional()
  @IsString({ message: 'subject 必须为字符串' })
  @MaxLength(200, { message: 'subject 长度不能超过 200' })
  subject?: string

  @ApiPropertyOptional({ description: '邮件正文 HTML' })
  @IsOptional()
  @IsString({ message: 'bodyHtml 必须为字符串' })
  bodyHtml?: string

  @ApiPropertyOptional({ description: '线下发送凭证说明（OFFLINE 通道建议填写）' })
  @IsOptional()
  @IsString({ message: 'offlineProofNote 必须为字符串' })
  @MaxLength(255, { message: 'offlineProofNote 长度不能超过 255' })
  offlineProofNote?: string

  @ApiPropertyOptional({ description: '单人模式下若当前操作人持有审批权限则合并自审直发' })
  @IsOptional()
  @IsBoolean({ message: 'autoApproveIfPermitted 必须为布尔值' })
  autoApproveIfPermitted?: boolean
}

export class BuyerConfirmationCreateDto {
  @ApiProperty({ description: '凭证类型：1=邮件回复，2=回签 PI 附件，3=线下凭证' })
  @Type(() => Number)
  @IsInt({ message: 'evidenceType 必须为整数' })
  @IsIn([1, 2, 3], { message: 'evidenceType 仅支持 1/2/3' })
  evidenceType: number

  @ApiPropertyOptional({ description: '关联邮件消息 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'mailMessageId 必须为合法 UUID' })
  mailMessageId?: string

  @ApiPropertyOptional({ description: '凭证附件私有存储键' })
  @IsOptional()
  @IsString({ message: 'evidenceStorageKey 必须为字符串' })
  @MaxLength(300, { message: 'evidenceStorageKey 长度不能超过 300' })
  evidenceStorageKey?: string

  @ApiPropertyOptional({ description: '回签 PI 或线下凭证的 Base64 内容，PDF/JPEG/PNG，最多 5 MiB' })
  @IsOptional()
  @IsString()
  @MaxLength(Math.ceil(ORDER_EVIDENCE_MAX_BYTES / 3) * 4)
  evidenceBase64?: string

  @ApiPropertyOptional({ description: '买家确认时刻（毫秒时间戳，缺省当前时间）' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'confirmedAt 必须为毫秒时间戳' })
  confirmedAt?: number

  @ApiPropertyOptional({ description: '备注（随操作日志留痕）' })
  @IsOptional()
  @IsString({ message: 'note 必须为字符串' })
  @MaxLength(500, { message: 'note 长度不能超过 500' })
  note?: string
}

export class ConfirmationReviewDto {
  @ApiProperty({ description: '是否复核放行' })
  @IsBoolean({ message: 'approved 必须为布尔值' })
  approved: boolean

  @ApiPropertyOptional({ description: '复核意见' })
  @IsOptional()
  @IsString({ message: 'comment 必须为字符串' })
  @MaxLength(500, { message: 'comment 长度不能超过 500' })
  comment?: string
}

// ===== VO 定义（与 web/src/api/order/quote.ts 镜像） =====

export interface OrderQuoteItemVo {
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
  tierPricing: { minQty: number, unitPrice: number, note?: string }[] | null
  packingNote: string | null
}

export interface OrderQuoteApprovalVo {
  id: string
  quoteId: string
  triggerReason: string
  approverId: string | null
  approverName?: string | null
  status: number
  comment: string | null
  decidedAt: Date | null
  createTime: Date
}

export interface OrderBuyerConfirmationVo {
  id: string
  quoteId: string
  evidenceType: number
  mailMessageId: string | null
  evidenceStorageKey: string | null
  requiresManagerReview: boolean
  reviewedBy: string | null
  reviewedByName?: string | null
  reviewStatus: number
  reviewComment?: string | null
  confirmedAt: Date
  createTime: Date
}

export interface OrderQuoteVo {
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
  validUntil: Date | null
  currency: string
  freightAmount: number
  sampleFee: number
  totalAmount: number
  estimatedMarginRate: number | null
  status: number
  pdfStorageKey: string | null
  pdfSha256?: string | null
  mailMessageId: string | null
  sentAt: Date | null
  frozenAt: Date | null
  convertedOrderId?: string | null
  convertedOrderNo?: string | null
  items?: OrderQuoteItemVo[]
  approvals?: OrderQuoteApprovalVo[]
  confirmations?: OrderBuyerConfirmationVo[]
  latestConfirmation?: OrderBuyerConfirmationVo | null
  siblings?: OrderQuoteVo[]
  createTime: Date
  updateTime?: Date
}

export interface OrderQuoteGeneratePdfResultVo {
  quoteId: string
  pdfStorageKey: string
  pdfSha256: string | null
}
