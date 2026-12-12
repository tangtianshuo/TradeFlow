/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: AI 模型配置与文案草稿管理 DTO 契约定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import {
  GROWTH_AI_APPLY_TARGET_TYPES,
  GROWTH_AI_DRAFT_STATUS,
  GROWTH_AI_DRAFT_TYPE,
  GROWTH_AI_PROVIDER_TYPE,
  GROWTH_AI_SOURCE_TYPE,
  GROWTH_ENABLE_STATUS,
  type GrowthDraftContentPayload,
} from '../../growth.constants'

const ENABLE_STATUS_VALUES = Object.values(GROWTH_ENABLE_STATUS)
const DRAFT_TYPE_VALUES = Object.values(GROWTH_AI_DRAFT_TYPE)
const DRAFT_STATUS_VALUES = Object.values(GROWTH_AI_DRAFT_STATUS)
const SOURCE_TYPE_VALUES = Object.values(GROWTH_AI_SOURCE_TYPE)

export interface AiProviderVo {
  id: string
  name: string
  providerType: string
  baseUrl: string
  modelName: string
  apiKeyMask: string
  isDefault: boolean
  status: number
  createTime: Date
  updateTime: Date
}

export interface AiDraftVo {
  id: string
  siteId: string
  productId: string | null
  skuVersionId: string | null
  providerId: string | null
  locale: string
  draftType: number
  sourceType: number
  promptInputs: Record<string, unknown>
  aiOutput: GrowthDraftContentPayload | null
  finalContent: GrowthDraftContentPayload | null
  status: number
  lastError: string | null
  appliedTarget: string | null
  appliedAt: Date | null
  createTime: Date
  updateTime: Date
}

export class AiProviderPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '状态：1启用 0停用' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '状态必须为整数' })
  @IsIn(ENABLE_STATUS_VALUES, { message: '状态取值不合法' })
  status?: number
}

export class AiProviderCreateDto {
  @ApiProperty({ description: '配置名称' })
  @IsString({ message: '配置名称不能为空' })
  @MaxLength(80, { message: '配置名称长度不能超过 80' })
  name: string

  @ApiPropertyOptional({ description: '协议类型', default: GROWTH_AI_PROVIDER_TYPE.OPENAI_COMPATIBLE })
  @IsOptional()
  @IsString({ message: '协议类型必须为字符串' })
  @IsIn([GROWTH_AI_PROVIDER_TYPE.OPENAI_COMPATIBLE], { message: '当前仅支持 openai_compatible 协议' })
  providerType?: string

  @ApiProperty({ description: 'OpenAI 兼容 API Base URL' })
  @IsUrl({ require_tld: false, require_protocol: true }, { message: 'Base URL 格式不正确' })
  @MaxLength(255, { message: 'Base URL 长度不能超过 255' })
  baseUrl: string

  @ApiProperty({ description: '模型标识（如 gpt-4o-mini）' })
  @IsString({ message: '模型标识不能为空' })
  @MaxLength(80, { message: '模型标识长度不能超过 80' })
  modelName: string

  @ApiProperty({ description: '明文 API Key（落库 AES-256-GCM 加密，永不回显）' })
  @IsString({ message: 'API Key 不能为空' })
  @MaxLength(500, { message: 'API Key 长度不能超过 500' })
  apiKey: string

  @ApiPropertyOptional({ description: '是否设为默认模型', default: false })
  @IsOptional()
  @IsBoolean({ message: 'isDefault 必须为布尔值' })
  isDefault?: boolean

  @ApiPropertyOptional({ description: '状态：1启用 0停用', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '状态必须为整数' })
  @IsIn(ENABLE_STATUS_VALUES, { message: '状态取值不合法' })
  status?: number
}

export class AiProviderUpdateDto {
  @ApiPropertyOptional({ description: '配置名称' })
  @IsOptional()
  @IsString({ message: '配置名称必须为字符串' })
  @MaxLength(80, { message: '配置名称长度不能超过 80' })
  name?: string

  @ApiPropertyOptional({ description: 'OpenAI 兼容 API Base URL' })
  @IsOptional()
  @IsUrl({ require_tld: false, require_protocol: true }, { message: 'Base URL 格式不正确' })
  @MaxLength(255, { message: 'Base URL 长度不能超过 255' })
  baseUrl?: string

  @ApiPropertyOptional({ description: '模型标识' })
  @IsOptional()
  @IsString({ message: '模型标识必须为字符串' })
  @MaxLength(80, { message: '模型标识长度不能超过 80' })
  modelName?: string

  @ApiPropertyOptional({ description: '新 API Key（不传则保留原密钥）' })
  @IsOptional()
  @IsString({ message: 'API Key 必须为字符串' })
  @MaxLength(500, { message: 'API Key 长度不能超过 500' })
  apiKey?: string

  @ApiPropertyOptional({ description: '是否设为默认模型' })
  @IsOptional()
  @IsBoolean({ message: 'isDefault 必须为布尔值' })
  isDefault?: boolean

  @ApiPropertyOptional({ description: '状态：1启用 0停用' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '状态必须为整数' })
  @IsIn(ENABLE_STATUS_VALUES, { message: '状态取值不合法' })
  status?: number
}

export class AiDraftPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '目标站点 ID' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string

  @ApiPropertyOptional({ description: '关联产品 ID' })
  @IsOptional()
  @IsUUID('all', { message: '产品 ID 格式不正确' })
  productId?: string

  @ApiPropertyOptional({ description: '草稿状态：0排队 1AI已生成 2AI失败待人工 3人工已编辑 4已采纳' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '草稿状态必须为整数' })
  @IsIn(DRAFT_STATUS_VALUES, { message: '草稿状态取值不合法' })
  status?: number

  @ApiPropertyOptional({ description: '草稿类型：1产品详情 2SEO Meta 3社媒推广包' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '草稿类型必须为整数' })
  @IsIn(DRAFT_TYPE_VALUES, { message: '草稿类型取值不合法' })
  draftType?: number

  @ApiPropertyOptional({ description: '目标语种' })
  @IsOptional()
  @IsString({ message: '语种必须为字符串' })
  @MaxLength(16, { message: '语种长度不能超过 16' })
  locale?: string
}

export class AiDraftGenerateDto {
  @ApiProperty({ description: '目标站点 ID' })
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId: string

  @ApiPropertyOptional({ description: '关联 PIM 产品 ID' })
  @IsOptional()
  @IsUUID('all', { message: '产品 ID 格式不正确' })
  productId?: string | null

  @ApiPropertyOptional({ description: '不可变 SKU 版本 ID' })
  @IsOptional()
  @IsUUID('all', { message: 'SKU 版本 ID 格式不正确' })
  skuVersionId?: string | null

  @ApiPropertyOptional({ description: '指定 AI 提供商 ID（默认使用系统默认启用模型）' })
  @IsOptional()
  @IsUUID('all', { message: 'AI 提供商 ID 格式不正确' })
  providerId?: string | null

  @ApiPropertyOptional({ description: '目标语种', default: 'en' })
  @IsOptional()
  @IsString({ message: '目标语种必须为字符串' })
  @MaxLength(16, { message: '目标语种长度不能超过 16' })
  locale?: string

  @ApiPropertyOptional({ description: '草稿类型：1产品详情 2SEO Meta 3社媒推广包', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '草稿类型必须为整数' })
  @IsIn(DRAFT_TYPE_VALUES, { message: '草稿类型取值不合法' })
  draftType?: number

  @ApiPropertyOptional({ description: '来源类型（传 3 创建纯人工草稿）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '来源类型必须为整数' })
  @IsIn(SOURCE_TYPE_VALUES, { message: '来源类型取值不合法' })
  sourceType?: number

  @ApiPropertyOptional({ description: '是否纯人工创建（不触发 AI 入队）', default: false })
  @IsOptional()
  @IsBoolean({ message: 'manualOnly 必须为布尔值' })
  manualOnly?: boolean

  @ApiPropertyOptional({ description: '补充卖点与提示词上下文快照' })
  @IsOptional()
  @IsObject({ message: 'promptInputs 必须为对象' })
  promptInputs?: Record<string, unknown>

  @ApiPropertyOptional({ description: '纯人工草稿初始内容' })
  @IsOptional()
  @IsObject({ message: 'finalContent 必须为对象' })
  finalContent?: GrowthDraftContentPayload
}

export class AiDraftRetryDto {
  @ApiPropertyOptional({ description: '可选切换重试使用的 AI 提供商 ID' })
  @IsOptional()
  @IsUUID('all', { message: 'AI 提供商 ID 格式不正确' })
  providerId?: string
}

export class AiDraftEditDto {
  @ApiProperty({ description: '人工审核或降级编辑后的结构化正文内容' })
  @IsObject({ message: 'finalContent 必须为对象' })
  finalContent: GrowthDraftContentPayload
}

export class AiDraftApplyDto {
  @ApiProperty({ description: '采纳回写目标类型：pim_site_product 或 cms_page_block' })
  @IsString({ message: '回写目标类型不能为空' })
  @IsIn(GROWTH_AI_APPLY_TARGET_TYPES, { message: '不支持的回写目标类型' })
  targetType: 'pim_site_product' | 'cms_page_block'

  @ApiPropertyOptional({ description: '目标记录 ID（cms_page_block 必传，pim_site_product 可选）' })
  @IsOptional()
  @IsUUID('all', { message: '目标记录 ID 格式不正确' })
  targetId?: string
}
