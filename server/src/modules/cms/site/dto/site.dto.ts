/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站与域名管理域 DTO 集：站群列表、运维总览、站点维护、启停及域名绑定/探测契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import {
  CMS_DNS_STATUS,
  CMS_SITE_STATUS,
  CMS_TLS_STATUS,
  CMS_URL_LOCALE_MODE,
} from '../../cms.constants'
import type { CmsUrlLocaleMode, SiteExtendedConfig } from '../../cms.constants'

export interface SiteDomainVo {
  id: string
  siteId: string
  host: string
  isPrimary: boolean
  dnsStatus: number
  tlsStatus: number
  tlsExpiresAt: Date | null
  lastCheckedAt: Date | null
  lastCheckError: string | null
  createTime: Date
  updateTime: Date
}

export interface SiteVo {
  id: string
  code: string
  name: string
  templateId: string | null
  syncedTemplateVersion: number
  defaultCollectionId: string | null
  locales: string[]
  defaultLocale: string
  urlLocaleMode: CmsUrlLocaleMode
  siteConfig: SiteExtendedConfig
  themeConfig: Record<string, unknown>
  contactConfig: Record<string, unknown>
  navigationI18n: Record<string, unknown>
  seoDefaultsI18n: Record<string, unknown>
  publishedReleaseId: string | null
  publishedAt: Date | null
  status: number
  domains?: SiteDomainVo[]
  primaryHost?: string | null
  createTime: Date
  updateTime: Date
}

export interface SiteOverviewItemVo {
  site: SiteVo
  primaryDomain: SiteDomainVo | null
  domains: SiteDomainVo[]
  hasPrimaryDomain: boolean
  hasDnsAlert: boolean
  hasTlsAlert: boolean
  isAbnormal: boolean
}

export interface SiteOverviewSummaryVo {
  totalSites: number
  activeSites: number
  draftSites: number
  disabledSites: number
  dnsAbnormalSites: number
  tlsAlertSites: number
  missingPrimarySites: number
}

export interface SiteOverviewResultVo {
  summary: SiteOverviewSummaryVo
  list: SiteOverviewItemVo[]
  total: number
}

export interface DomainVerifyEnqueueVo {
  taskId: string
  domainId: string
  host: string
  idempotencyKey: string
  deduplicated: boolean
}

export class SitePageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（匹配站点编码、名称或域名）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(120)
  keyword?: string

  @ApiPropertyOptional({ description: '站点状态：0草稿 1启用 2停用' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_SITE_STATUS.DRAFT, CMS_SITE_STATUS.ACTIVE, CMS_SITE_STATUS.DISABLED], {
    message: '站点状态值不合法',
  })
  status?: number
}

export class SiteOverviewQueryDto extends SitePageDto {
  @ApiPropertyOptional({ description: 'DNS 状态筛选：0待验 1已验证 2异常' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_DNS_STATUS.PENDING, CMS_DNS_STATUS.VERIFIED, CMS_DNS_STATUS.FAILED], {
    message: 'DNS 状态值不合法',
  })
  dnsStatus?: number

  @ApiPropertyOptional({ description: 'TLS 状态筛选：0未签发 1有效 2临期 3异常' })
  @IsOptional()
  @Type(() => Number)
  @IsIn(
    [
      CMS_TLS_STATUS.UNISSUED,
      CMS_TLS_STATUS.VALID,
      CMS_TLS_STATUS.EXPIRING,
      CMS_TLS_STATUS.ERROR,
    ],
    { message: 'TLS 状态值不合法' },
  )
  tlsStatus?: number

  @ApiPropertyOptional({ description: '仅筛选异常站点（缺主域、DNS异常或TLS临期/异常）' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '异常筛选标识必须为布尔值' })
  abnormalOnly?: boolean
}

export class SiteCreateDto {
  @ApiProperty({ description: '站点唯一业务编码' })
  @IsString({ message: '站点编码必须为字符串' })
  @IsNotEmpty({ message: '站点编码不能为空' })
  @MaxLength(64, { message: '站点编码不能超过 64 个字符' })
  code: string

  @ApiProperty({ description: '站点/品牌显示名称' })
  @IsString({ message: '站点名称必须为字符串' })
  @IsNotEmpty({ message: '站点名称不能为空' })
  @MaxLength(120, { message: '站点名称不能超过 120 个字符' })
  name: string

  @ApiPropertyOptional({ description: '源模板 ID' })
  @IsOptional()
  @IsUUID('all', { message: '模板 ID 格式不正确' })
  templateId?: string | null

  @ApiPropertyOptional({ description: '默认产品集合 ID' })
  @IsOptional()
  @IsUUID('all', { message: '产品集合 ID 格式不正确' })
  defaultCollectionId?: string | null

  @ApiPropertyOptional({ description: '支持语种列表', type: [String], default: ['en', 'zh-CN'] })
  @IsOptional()
  @IsArray({ message: '支持语种列表必须为数组' })
  @ArrayMinSize(1, { message: '至少配置一个支持语种' })
  @IsString({ each: true, message: '语种编码必须为字符串' })
  locales?: string[]

  @ApiPropertyOptional({ description: '默认主语种', default: 'en' })
  @IsOptional()
  @IsString({ message: '默认主语种必须为字符串' })
  @MaxLength(16, { message: '默认主语种编码不能超过 16 个字符' })
  defaultLocale?: string

  @ApiPropertyOptional({ description: '主域 Host（可选，同步绑定为主域）' })
  @IsOptional()
  @IsString({ message: '主域 Host 必须为字符串' })
  @MaxLength(255, { message: '主域 Host 不能超过 255 个字符' })
  primaryHost?: string

  @ApiPropertyOptional({ description: '品牌主题配置' })
  @IsOptional()
  @IsObject({ message: '品牌主题配置必须为对象' })
  themeConfig?: Record<string, unknown>

  @ApiPropertyOptional({ description: '联系方式与社媒配置' })
  @IsOptional()
  @IsObject({ message: '联系方式配置必须为对象' })
  contactConfig?: Record<string, unknown>

  @ApiPropertyOptional({ description: '顶部/页脚双语导航配置' })
  @IsOptional()
  @IsObject({ message: '双语导航配置必须为对象' })
  navigationI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '站级默认 SEO 配置' })
  @IsOptional()
  @IsObject({ message: '站级 SEO 配置必须为对象' })
  seoDefaultsI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: 'URL 多语言模式', enum: ['prefix', 'query'] })
  @IsOptional()
  @IsIn([CMS_URL_LOCALE_MODE.PREFIX, CMS_URL_LOCALE_MODE.QUERY])
  urlLocaleMode?: CmsUrlLocaleMode

  @ApiPropertyOptional({ description: '站点扩展业务配置（信任域名、店铺浮标、OEM/ODM 等）' })
  @IsOptional()
  @IsObject({ message: '站点扩展配置必须为对象' })
  siteConfig?: SiteExtendedConfig
}

export class SiteUpdateDto {
  @ApiPropertyOptional({ description: '站点/品牌显示名称' })
  @IsOptional()
  @IsString({ message: '站点名称必须为字符串' })
  @IsNotEmpty({ message: '站点名称不能为空' })
  @MaxLength(120, { message: '站点名称不能超过 120 个字符' })
  name?: string

  @ApiPropertyOptional({ description: '源模板 ID' })
  @IsOptional()
  @IsUUID('all', { message: '模板 ID 格式不正确' })
  templateId?: string | null

  @ApiPropertyOptional({ description: '默认产品集合 ID' })
  @IsOptional()
  @IsUUID('all', { message: '产品集合 ID 格式不正确' })
  defaultCollectionId?: string | null

  @ApiPropertyOptional({ description: '支持语种列表', type: [String] })
  @IsOptional()
  @IsArray({ message: '支持语种列表必须为数组' })
  @ArrayMinSize(1, { message: '至少配置一个支持语种' })
  @IsString({ each: true, message: '语种编码必须为字符串' })
  locales?: string[]

  @ApiPropertyOptional({ description: '默认主语种' })
  @IsOptional()
  @IsString({ message: '默认主语种必须为字符串' })
  @MaxLength(16, { message: '默认主语种编码不能超过 16 个字符' })
  defaultLocale?: string

  @ApiPropertyOptional({ description: '品牌主题配置' })
  @IsOptional()
  @IsObject({ message: '品牌主题配置必须为对象' })
  themeConfig?: Record<string, unknown>

  @ApiPropertyOptional({ description: '联系方式与社媒配置' })
  @IsOptional()
  @IsObject({ message: '联系方式配置必须为对象' })
  contactConfig?: Record<string, unknown>

  @ApiPropertyOptional({ description: '顶部/页脚双语导航配置' })
  @IsOptional()
  @IsObject({ message: '双语导航配置必须为对象' })
  navigationI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '站级默认 SEO 配置' })
  @IsOptional()
  @IsObject({ message: '站级 SEO 配置必须为对象' })
  seoDefaultsI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: 'URL 多语言模式', enum: ['prefix', 'query'] })
  @IsOptional()
  @IsIn([CMS_URL_LOCALE_MODE.PREFIX, CMS_URL_LOCALE_MODE.QUERY])
  urlLocaleMode?: CmsUrlLocaleMode

  @ApiPropertyOptional({ description: '站点扩展业务配置（信任域名、店铺浮标、OEM/ODM 等）' })
  @IsOptional()
  @IsObject({ message: '站点扩展配置必须为对象' })
  siteConfig?: SiteExtendedConfig
}

export class SiteStatusUpdateDto {
  @ApiProperty({ description: '目标站点状态：0草稿 1启用 2停用' })
  @Type(() => Number)
  @IsIn([CMS_SITE_STATUS.DRAFT, CMS_SITE_STATUS.ACTIVE, CMS_SITE_STATUS.DISABLED], {
    message: '站点状态值不合法',
  })
  status: number
}

export class SiteDomainBindDto {
  @ApiProperty({ description: '域名 Host（如 www.brand.com）' })
  @IsString({ message: '域名 Host 必须为字符串' })
  @IsNotEmpty({ message: '域名 Host 不能为空' })
  @MaxLength(255, { message: '域名 Host 不能超过 255 个字符' })
  host: string

  @ApiPropertyOptional({ description: '是否为主域', default: false })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '主域标识必须为布尔值' })
  isPrimary?: boolean
}
