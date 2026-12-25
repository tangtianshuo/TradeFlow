/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Storefront 公开解析与 SEO 接口 DTO 集：域名解析、页面读取、公开产品展示与 SEO 输出契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import type { CmsI18nText, CmsUrlLocaleMode, SiteExtendedConfig, SnapshotPageBlock } from '../../cms.constants'

export interface StorefrontHreflangItem {
  locale: string
  url: string
}

export interface StorefrontResolveVo {
  status: 'OK' | 'REDIRECT' | 'NOT_FOUND'
  action: 'RENDER' | 'REDIRECT' | 'NOT_FOUND'
  isPreview: boolean
  noindex: boolean
  reason?: string
  redirectToPrimaryUrl?: string
  primaryHost?: string
  releaseVersion?: number | null
  cacheKey?: string
  site?: {
    id: string
    code: string
    name: string
    locales: string[]
    defaultLocale: string
    urlLocaleMode?: CmsUrlLocaleMode
    siteConfig?: SiteExtendedConfig
    themeConfig: Record<string, unknown>
    contactConfig: Record<string, unknown>
    navigationI18n: Record<string, unknown>
    seoDefaultsI18n: Record<string, unknown>
  }
}

export interface StorefrontPageVo {
  siteId: string
  locale: string
  defaultLocale: string
  slug: string
  pageType: number
  title: string
  titleI18n: CmsI18nText
  seoI18n: Record<string, unknown>
  blocks: SnapshotPageBlock[]
  canonical: string
  hreflang: StorefrontHreflangItem[]
  isPreview: boolean
  noindex: boolean
  releaseVersion: number | null
}

export interface StorefrontPublicSkuVo {
  id: string
  skuCode: string
  nameI18n: Record<string, string>
  unit: string
  moq: number
  referencePrice: string | null
  currency: string
  specs: Record<string, unknown>
  images: string[]
}

export interface StorefrontPublicProductVo {
  id: string
  productId: string
  spuCode: string
  siteSlug: string
  brandName: string | null
  model?: string | null
  manufacturerModel?: string | null
  material?: string | null
  featuresI18n?: Record<string, string>[]
  applications?: string[]
  parameters?: { name: Record<string, string>, value: Record<string, string>, unit?: string }[]
  coverImageKey: string | null
  coverImageUrl: string | null
  gallery?: { url: string, altI18n: Record<string, string>, legacyPublicPath: string | null }[]
  documents?: { url: string, altI18n: Record<string, string>, locale: string | null, version: string | null, legacyPublicPath: string | null }[]
  titleI18n: Record<string, string>
  summaryI18n: Record<string, string>
  descriptionI18n: Record<string, string>
  seoI18n: Record<string, unknown> | null
  publicLocales?: string[]
  faqI18n?: { question: Record<string, string>, answer: Record<string, string> }[]
  homePromoted?: boolean
  whatsappOverride?: string | null
  whatsappOverrideRegion?: string | null
  categoryIds?: string[]
  externalLinks?: { platform: string, kind: string, url: string, skuId: string | null }[]
  sort?: number
  skus: StorefrontPublicSkuVo[]
  canonical?: string
  hreflang?: StorefrontHreflangItem[]
}

export class StorefrontCategoriesQueryDto {
  @ApiProperty({ description: '站点 ID' })
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId: string

  @ApiPropertyOptional({ description: '草稿预览令牌' })
  @IsOptional()
  @IsString({ message: '预览令牌必须为字符串' })
  @MaxLength(255)
  previewToken?: string
}

export class StorefrontPagesQueryDto {
  @ApiProperty({ description: '站点 ID' })
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId: string

  @ApiPropertyOptional({ description: '目标语言编码' })
  @IsOptional()
  @IsString({ message: '语言编码必须为字符串' })
  @MaxLength(16)
  locale?: string

  @ApiPropertyOptional({ description: '页面 slug', default: '/' })
  @IsOptional()
  @IsString({ message: '页面 slug 必须为字符串' })
  @MaxLength(160)
  slug?: string

  @ApiPropertyOptional({ description: '草稿预览令牌' })
  @IsOptional()
  @IsString({ message: '预览令牌必须为字符串' })
  @MaxLength(255)
  previewToken?: string
}

export class StorefrontProductsQueryDto extends PageParamDto {
  @ApiPropertyOptional({ description: '每页条数（独立站目录最多支持 500）', default: 10, minimum: 1, maximum: 500 })
  @Type(() => Number)
  @IsInt({ message: '每页条数必须为整数' })
  @Min(1, { message: '每页条数不能小于 1' })
  @Max(500, { message: '每页条数不能超过 500' })
  @IsOptional()
  override pageSize = 10

  @ApiPropertyOptional({ description: '商品区块选择的产品集合 ID' })
  @IsOptional()
  @IsUUID('all')
  collectionId?: string

  @ApiProperty({ description: '站点 ID' })
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId: string

  @ApiPropertyOptional({ description: '目标语言编码' })
  @IsOptional()
  @IsString({ message: '语言编码必须为字符串' })
  @MaxLength(16)
  locale?: string

  @ApiPropertyOptional({ description: '关键词搜索' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(120)
  keyword?: string

  @ApiPropertyOptional({ description: '草稿预览令牌' })
  @IsOptional()
  @IsString({ message: '预览令牌必须为字符串' })
  @MaxLength(255)
  previewToken?: string
}

export class StorefrontProductDetailQueryDto {
  @ApiProperty({ description: '站点 ID' })
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId: string

  @ApiPropertyOptional({ description: '目标语言编码' })
  @IsOptional()
  @IsString({ message: '语言编码必须为字符串' })
  @MaxLength(16)
  locale?: string

  @ApiPropertyOptional({ description: '草稿预览令牌' })
  @IsOptional()
  @IsString({ message: '预览令牌必须为字符串' })
  @MaxLength(255)
  previewToken?: string
}

export class StorefrontSeoQueryDto {
  @ApiProperty({ description: '访问域名 Host' })
  @IsString({ message: '域名 Host 必须为字符串' })
  @MaxLength(255)
  host: string

  @ApiPropertyOptional({ description: '草稿预览令牌' })
  @IsOptional()
  @IsString({ message: '预览令牌必须为字符串' })
  @MaxLength(255)
  previewToken?: string
}
