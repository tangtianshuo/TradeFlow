/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点模板域 DTO 集：模板维护、变更影响范围预览与批量站点同步契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import { CMS_ENABLE_STATUS } from '../../cms.constants'
import type { CmsI18nText, TemplatePageSchema } from '../../cms.constants'

export interface TemplateVo {
  id: string
  code: string
  name: string
  description: string | null
  templateVersion: number
  themeTokens: Record<string, unknown>
  defaultPagesSchema: TemplatePageSchema[]
  status: number
  createTime: Date
  updateTime: Date
}

export interface TemplateSiteImpactItemVo {
  siteId: string
  siteCode: string
  siteName: string
  syncedTemplateVersion: number
  latestTemplateVersion: number
  needsSync: boolean
  themeOverridden: boolean
  overriddenBlocks: { pageSlug: string, blockKey: string, blockType: string }[]
  syncableBlocks: { pageSlug: string, blockKey: string, blockType: string }[]
  missingPages: string[]
  missingBlocks: { pageSlug: string, blockKey: string, blockType: string }[]
}

export interface TemplateImpactPreviewVo {
  templateId: string
  templateCode: string
  templateVersion: number
  affectedSiteCount: number
  sites: TemplateSiteImpactItemVo[]
}

export interface TemplateSyncSiteDetailVo {
  siteId: string
  siteCode: string
  addedPages: number
  addedBlocks: number
  updatedBlocks: number
  skippedOverriddenBlocks: number
  themeUpdated: boolean
}

export interface TemplateSyncResultVo {
  templateId: string
  templateVersion: number
  forceOverride: boolean
  syncedSiteCount: number
  details: TemplateSyncSiteDetailVo[]
}

export class TemplateBlockSchemaDto {
  @ApiProperty({ description: '区块稳定标识' })
  @IsString({ message: '区块标识必须为字符串' })
  @IsNotEmpty({ message: '区块标识不能为空' })
  @MaxLength(80, { message: '区块标识不能超过 80 个字符' })
  blockKey: string

  @ApiProperty({ description: '区块组件类型' })
  @IsString({ message: '区块类型必须为字符串' })
  @IsNotEmpty({ message: '区块类型不能为空' })
  @MaxLength(40, { message: '区块类型不能超过 40 个字符' })
  blockType: string

  @ApiPropertyOptional({ description: '区块样式与集合配置' })
  @IsOptional()
  @IsObject({ message: '区块配置必须为对象' })
  config?: Record<string, unknown>

  @ApiPropertyOptional({ description: '双语默认内容' })
  @IsOptional()
  @IsObject({ message: '区块双语内容必须为对象' })
  contentI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '排序权重' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '区块排序必须为整数' })
  @Min(0, { message: '区块排序不能小于 0' })
  sort?: number

  @ApiPropertyOptional({ description: '是否展示' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '展示状态必须为布尔值' })
  isVisible?: boolean
}

export class TemplatePageSchemaDto {
  @ApiProperty({ description: '页面路径标识' })
  @IsString({ message: '页面路径必须为字符串' })
  @IsNotEmpty({ message: '页面路径不能为空' })
  @MaxLength(160, { message: '页面路径不能超过 160 个字符' })
  slug: string

  @ApiProperty({ description: '页面类型：1首页 2产品列表 3关于我们 4联系我们 5落地页' })
  @Type(() => Number)
  @IsInt({ message: '页面类型必须为整数' })
  pageType: number

  @ApiProperty({ description: '双语页面标题' })
  @IsObject({ message: '页面标题必须为多语言对象' })
  titleI18n: CmsI18nText

  @ApiPropertyOptional({ description: '双语 SEO 配置' })
  @IsOptional()
  @IsObject({ message: '页面 SEO 配置必须为对象' })
  seoI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '是否启用' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '启用状态必须为布尔值' })
  isEnabled?: boolean

  @ApiPropertyOptional({ description: '页面排序' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '页面排序必须为整数' })
  @Min(0, { message: '页面排序不能小于 0' })
  sort?: number

  @ApiPropertyOptional({ description: '默认区块蓝图', type: [TemplateBlockSchemaDto] })
  @IsOptional()
  @IsArray({ message: '默认区块必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => TemplateBlockSchemaDto)
  blocks?: TemplateBlockSchemaDto[]
}

export class TemplatePageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（匹配编码或名称）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(100)
  keyword?: string

  @ApiPropertyOptional({ description: '状态：0停用 1启用' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_ENABLE_STATUS.DISABLED, CMS_ENABLE_STATUS.ENABLED], { message: '模板状态值不合法' })
  status?: number
}

export class TemplateCreateDto {
  @ApiProperty({ description: '模板唯一编码' })
  @IsString({ message: '模板编码必须为字符串' })
  @IsNotEmpty({ message: '模板编码不能为空' })
  @MaxLength(64, { message: '模板编码不能超过 64 个字符' })
  code: string

  @ApiProperty({ description: '模板名称' })
  @IsString({ message: '模板名称必须为字符串' })
  @IsNotEmpty({ message: '模板名称不能为空' })
  @MaxLength(100, { message: '模板名称不能超过 100 个字符' })
  name: string

  @ApiPropertyOptional({ description: '行业与场景说明' })
  @IsOptional()
  @IsString({ message: '模板描述必须为字符串' })
  @MaxLength(500, { message: '模板描述不能超过 500 个字符' })
  description?: string | null

  @ApiPropertyOptional({ description: '主题设计 Token' })
  @IsOptional()
  @IsObject({ message: '主题 Token 必须为对象' })
  themeTokens?: Record<string, unknown>

  @ApiPropertyOptional({ description: '默认页面与区块蓝图', type: [TemplatePageSchemaDto] })
  @IsOptional()
  @IsArray({ message: '默认页面蓝图必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => TemplatePageSchemaDto)
  defaultPagesSchema?: TemplatePageSchemaDto[]

  @ApiPropertyOptional({ description: '状态：0停用 1启用', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_ENABLE_STATUS.DISABLED, CMS_ENABLE_STATUS.ENABLED], { message: '模板状态值不合法' })
  status?: number
}

export class TemplateUpdateDto {
  @ApiPropertyOptional({ description: '模板名称' })
  @IsOptional()
  @IsString({ message: '模板名称必须为字符串' })
  @IsNotEmpty({ message: '模板名称不能为空' })
  @MaxLength(100, { message: '模板名称不能超过 100 个字符' })
  name?: string

  @ApiPropertyOptional({ description: '行业与场景说明' })
  @IsOptional()
  @IsString({ message: '模板描述必须为字符串' })
  @MaxLength(500, { message: '模板描述不能超过 500 个字符' })
  description?: string | null

  @ApiPropertyOptional({ description: '主题设计 Token' })
  @IsOptional()
  @IsObject({ message: '主题 Token 必须为对象' })
  themeTokens?: Record<string, unknown>

  @ApiPropertyOptional({ description: '默认页面与区块蓝图', type: [TemplatePageSchemaDto] })
  @IsOptional()
  @IsArray({ message: '默认页面蓝图必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => TemplatePageSchemaDto)
  defaultPagesSchema?: TemplatePageSchemaDto[]

  @ApiPropertyOptional({ description: '状态：0停用 1启用' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_ENABLE_STATUS.DISABLED, CMS_ENABLE_STATUS.ENABLED], { message: '模板状态值不合法' })
  status?: number
}

export class TemplateSyncSitesDto {
  @ApiProperty({ description: '要同步的目标站点 ID 列表', type: [String] })
  @IsArray({ message: '站点 ID 列表必须为数组' })
  @ArrayMinSize(1, { message: '至少选择一个目标站点' })
  @IsUUID('all', { each: true, message: '站点 ID 格式不正确' })
  siteIds: string[]

  @ApiPropertyOptional({ description: '是否强制覆盖站点已人工覆写的区块/配置', default: false })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '强制覆盖标识必须为布尔值' })
  forceOverride?: boolean
}
