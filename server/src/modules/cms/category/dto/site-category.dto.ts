/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点独立分类树与商品分类关联 DTO
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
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

import type { CmsI18nText } from '../../cms.constants'

export class CreateSiteCategoryDto {
  @ApiProperty({ description: '所属站点 ID' })
  @IsUUID('all')
  siteId: string

  @ApiPropertyOptional({ description: '上级分类 ID（顶级为 null）' })
  @IsOptional()
  @IsUUID('all')
  parentId?: string | null

  @ApiProperty({ description: '站内唯一分类 URL slug' })
  @IsString()
  @MaxLength(120)
  slug: string

  @ApiProperty({ description: '双语分类名称' })
  @IsObject()
  nameI18n: CmsI18nText

  @ApiPropertyOptional({ description: '双语分类描述' })
  @IsOptional()
  @IsObject()
  descriptionI18n?: CmsI18nText

  @ApiPropertyOptional({ description: '分类封面素材资产 ID' })
  @IsOptional()
  @IsUUID('all')
  imageAssetId?: string | null

  @ApiPropertyOptional({ description: '双语 SEO 覆写' })
  @IsOptional()
  @IsObject()
  seoI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '双语选购指南正文' })
  @IsOptional()
  @IsObject()
  buyingGuideI18n?: CmsI18nText

  @ApiPropertyOptional({ description: '双语型号对比参数名称清单' })
  @IsOptional()
  @IsObject()
  comparisonParametersI18n?: CmsI18nText

  @ApiPropertyOptional({ description: '排序权重', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sort?: number

  @ApiPropertyOptional({ description: '是否启用', default: true })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isEnabled?: boolean
}

export class UpdateSiteCategoryDto {
  @ApiPropertyOptional({ description: '上级分类 ID（顶级为 null）' })
  @IsOptional()
  @IsUUID('all')
  parentId?: string | null

  @ApiPropertyOptional({ description: '站内唯一分类 URL slug' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  slug?: string

  @ApiPropertyOptional({ description: '双语分类名称' })
  @IsOptional()
  @IsObject()
  nameI18n?: CmsI18nText

  @ApiPropertyOptional({ description: '双语分类描述' })
  @IsOptional()
  @IsObject()
  descriptionI18n?: CmsI18nText

  @ApiPropertyOptional({ description: '分类封面素材资产 ID' })
  @IsOptional()
  @IsUUID('all')
  imageAssetId?: string | null

  @ApiPropertyOptional({ description: '双语 SEO 覆写' })
  @IsOptional()
  @IsObject()
  seoI18n?: Record<string, unknown>

  @ApiPropertyOptional({ description: '双语选购指南正文' })
  @IsOptional()
  @IsObject()
  buyingGuideI18n?: CmsI18nText

  @ApiPropertyOptional({ description: '双语型号对比参数名称清单' })
  @IsOptional()
  @IsObject()
  comparisonParametersI18n?: CmsI18nText

  @ApiPropertyOptional({ description: '排序权重' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sort?: number

  @ApiPropertyOptional({ description: '是否启用' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isEnabled?: boolean
}

export class BindSiteProductCategoriesDto {
  @ApiProperty({ description: '所属站点 ID' })
  @IsUUID('all')
  siteId: string

  @ApiProperty({ description: '站点上架商品 ID' })
  @IsUUID('all')
  siteProductId: string

  @ApiProperty({ description: '绑定的本站启用分类 ID 列表', type: [String] })
  @IsArray()
  @IsUUID('all', { each: true })
  categoryIds: string[]
}
