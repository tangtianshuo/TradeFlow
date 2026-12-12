/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站内双语页面与区块域 DTO 集：页面维护、区块编排保存与覆写状态出参契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'

import { CMS_PAGE_TYPE } from '../../cms.constants'
import type { CmsI18nText } from '../../cms.constants'

export interface PageBlockVo {
  id: string
  siteId: string
  pageId: string
  blockKey: string
  blockType: string
  isOverridden: boolean
  config: Record<string, unknown>
  contentI18n: Record<string, unknown>
  sort: number
  isVisible: boolean
  createTime: Date
  updateTime: Date
}

export interface SitePageVo {
  id: string
  siteId: string
  slug: string
  pageType: number
  titleI18n: CmsI18nText
  seoI18n: Record<string, unknown>
  isEnabled: boolean
  sort: number
  blocks: PageBlockVo[]
  createTime: Date
  updateTime: Date
}

export class CreateSitePageDto {
  @ApiProperty({ description: 'URL 路径标识（首页为 /）' })
  @IsString({ message: '页面路径必须为字符串' })
  @IsNotEmpty({ message: '页面路径不能为空' })
  @MaxLength(160, { message: '页面路径不能超过 160 个字符' })
  slug: string

  @ApiProperty({ description: '页面类型：1首页 2产品列表 3关于我们 4联系我们 5专题落地页' })
  @Type(() => Number)
  @IsIn(
    [
      CMS_PAGE_TYPE.HOME,
      CMS_PAGE_TYPE.PRODUCT_LIST,
      CMS_PAGE_TYPE.ABOUT,
      CMS_PAGE_TYPE.CONTACT,
      CMS_PAGE_TYPE.LANDING,
    ],
    { message: '页面类型值不合法' },
  )
  pageType: number

  @ApiProperty({ description: '双语页面标题' })
  @IsObject({ message: '页面标题必须为多语言对象' })
  titleI18n: CmsI18nText

  @ApiPropertyOptional({ description: '双语 SEO 配置' })
  @IsOptional()
  @IsObject({ message: 'SEO 配置必须为对象' })
  seoI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '是否启用参与发布', default: true })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '启用状态必须为布尔值' })
  isEnabled?: boolean

  @ApiPropertyOptional({ description: '排序', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '排序必须为整数' })
  @Min(0, { message: '排序不能小于 0' })
  sort?: number
}

export class UpdateSitePageDto {
  @ApiPropertyOptional({ description: 'URL 路径标识' })
  @IsOptional()
  @IsString({ message: '页面路径必须为字符串' })
  @IsNotEmpty({ message: '页面路径不能为空' })
  @MaxLength(160, { message: '页面路径不能超过 160 个字符' })
  slug?: string

  @ApiPropertyOptional({ description: '页面类型：1首页 2产品列表 3关于我们 4联系我们 5专题落地页' })
  @IsOptional()
  @Type(() => Number)
  @IsIn(
    [
      CMS_PAGE_TYPE.HOME,
      CMS_PAGE_TYPE.PRODUCT_LIST,
      CMS_PAGE_TYPE.ABOUT,
      CMS_PAGE_TYPE.CONTACT,
      CMS_PAGE_TYPE.LANDING,
    ],
    { message: '页面类型值不合法' },
  )
  pageType?: number

  @ApiPropertyOptional({ description: '双语页面标题' })
  @IsOptional()
  @IsObject({ message: '页面标题必须为多语言对象' })
  titleI18n?: CmsI18nText

  @ApiPropertyOptional({ description: '双语 SEO 配置' })
  @IsOptional()
  @IsObject({ message: 'SEO 配置必须为对象' })
  seoI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '是否启用参与发布' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '启用状态必须为布尔值' })
  isEnabled?: boolean

  @ApiPropertyOptional({ description: '排序' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '排序必须为整数' })
  @Min(0, { message: '排序不能小于 0' })
  sort?: number
}

export class PageBlockInputDto {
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

  @ApiPropertyOptional({ description: '样式/布局/绑定集合配置' })
  @IsOptional()
  @IsObject({ message: '区块配置必须为对象' })
  config?: Record<string, unknown>

  @ApiPropertyOptional({ description: '双语区块内容与图片引用' })
  @IsOptional()
  @IsObject({ message: '区块双语内容必须为对象' })
  contentI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '区块顺序' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '区块顺序必须为整数' })
  @Min(0, { message: '区块顺序不能小于 0' })
  sort?: number

  @ApiPropertyOptional({ description: '是否展示', default: true })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '展示状态必须为布尔值' })
  isVisible?: boolean
}

export class SavePageBlocksDto {
  @ApiProperty({ description: '页面区块有序清单', type: [PageBlockInputDto] })
  @IsArray({ message: '区块列表必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => PageBlockInputDto)
  blocks: PageBlockInputDto[]
}
