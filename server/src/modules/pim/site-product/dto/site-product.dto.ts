/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点上架与内容覆写域 DTO 集：按站查询、批量分配与双语/SEO/Slug覆写契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import type { I18nText, SiteProductFaqItem, SiteSeoI18n } from '../../pim.constants'

/** 站点上架商品出参 */
export interface SiteProductVo {
  id: string
  siteId: string
  productId: string
  spuCode: string | null
  productStatus: number | null
  isPublished: boolean
  publishedAt: Date | null
  overrideTitleI18n: I18nText | null
  overrideSummaryI18n: I18nText | null
  overrideDescriptionI18n: I18nText | null
  overrideSeoI18n: SiteSeoI18n | null
  resolvedTitleI18n: I18nText
  siteSlug: string | null
  publicLocales: string[]
  faqI18n: SiteProductFaqItem[]
  homePromoted: boolean
  whatsappOverride: string | null
  whatsappOverrideRegion: string | null
  extraConfig: Record<string, unknown>
  enabledSkuIds: string[]
  sort: number
  createTime: Date
  updateTime: Date
}

/** 批量分配站点商品出参 */
export interface SiteProductBatchAssignResultVo {
  assignedCount: number
  skippedCount: number
  items: SiteProductVo[]
}

export class SiteProductPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '目标站点 ID（传值时校验站点访问范围）' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string

  @ApiPropertyOptional({ description: '是否已上架' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '上架状态必须为布尔值' })
  isPublished?: boolean

  @ApiPropertyOptional({ description: '关键词（匹配 SPU 编码、产品名称或站内 Slug）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(120)
  keyword?: string
}

export class SiteProductBatchAssignDto {
  @ApiProperty({ description: '目标站点 ID' })
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId: string

  @ApiProperty({ description: '要分配的产品 ID 列表', type: [String] })
  @IsArray({ message: '产品 ID 列表必须为数组' })
  @ArrayMinSize(1, { message: '至少选择一个产品' })
  @IsUUID('all', { each: true, message: '产品 ID 格式不正确' })
  productIds: string[]

  @ApiPropertyOptional({ description: '分配后是否立即上架', default: false })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '上架状态必须为布尔值' })
  isPublished?: boolean
}

export class SiteProductUpdateDto {
  @ApiPropertyOptional({ description: '是否上架展示' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '上架状态必须为布尔值' })
  isPublished?: boolean

  @ApiPropertyOptional({ description: '站内覆写双语标题' })
  @IsOptional()
  @IsObject({ message: '站内覆写标题格式不正确' })
  overrideTitleI18n?: I18nText | null

  @ApiPropertyOptional({ description: '站内覆写双语卖点' })
  @IsOptional()
  @IsObject({ message: '站内覆写卖点格式不正确' })
  overrideSummaryI18n?: I18nText | null

  @ApiPropertyOptional({ description: '站内覆写双语详情' })
  @IsOptional()
  @IsObject({ message: '站内覆写详情格式不正确' })
  overrideDescriptionI18n?: I18nText | null

  @ApiPropertyOptional({ description: '站内 SEO 覆写（title/description/keywords/slug）' })
  @IsOptional()
  @IsObject({ message: '站内 SEO 覆写格式不正确' })
  overrideSeoI18n?: SiteSeoI18n | null

  @ApiPropertyOptional({ description: '站内产品详情页 URL slug' })
  @IsOptional()
  @IsString({ message: '站内 URL slug 必须为字符串' })
  @MaxLength(120, { message: '站内 URL slug 不能超过 120 个字符' })
  siteSlug?: string | null

  @ApiPropertyOptional({ description: '站内排序权重' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '排序权重必须为整数' })
  @Min(0, { message: '排序权重不能小于 0' })
  sort?: number

  @ApiPropertyOptional({ description: '本站白名单 SKU ID 列表（按数组顺序展示）', type: [String] })
  @IsOptional()
  @IsArray({ message: '白名单 SKU 列表必须为数组' })
  @IsUUID('all', { each: true, message: 'SKU ID 格式不正确' })
  enabledSkuIds?: string[]

  @ApiPropertyOptional({ description: '站内允许公开的语种列表', type: [String] })
  @IsOptional()
  @IsArray({ message: '公开语种列表必须为数组' })
  @IsString({ each: true, message: '语种代码必须为字符串' })
  publicLocales?: string[]

  @ApiPropertyOptional({ description: '单品双语 FAQ 列表' })
  @IsOptional()
  @IsArray({ message: 'FAQ 列表必须为数组' })
  faqI18n?: SiteProductFaqItem[]

  @ApiPropertyOptional({ description: '是否首页主推产品' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '主推标记必须为布尔值' })
  homePromoted?: boolean

  @ApiPropertyOptional({ description: '单品 WhatsApp 号码覆写' })
  @IsOptional()
  @IsString({ message: 'WhatsApp 号码必须为字符串' })
  @MaxLength(32)
  whatsappOverride?: string | null

  @ApiPropertyOptional({ description: '单品 WhatsApp 地区覆写' })
  @IsOptional()
  @IsString({ message: 'WhatsApp 地区必须为字符串' })
  @MaxLength(16)
  whatsappOverrideRegion?: string | null

  @ApiPropertyOptional({ description: '站点级扩展配置' })
  @IsOptional()
  @IsObject({ message: '扩展配置格式不正确' })
  extraConfig?: Record<string, unknown>
}
