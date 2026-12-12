/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品主档（SPU）域 DTO 集：分页检索、创建、更新入参与详情出参契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import type { I18nText } from '../../pim.constants'
import type { SkuVo } from '../../sku/dto/sku.dto'

/** 产品列表出参 */
export interface ProductVo {
  id: string
  spuCode: string
  categoryId: string | null
  nameI18n: I18nText
  summaryI18n: I18nText
  descriptionI18n: I18nText
  brandName: string | null
  coverImageKey: string | null
  status: number
  createTime: Date
  updateTime: Date
}

/** 产品详情出参（附下属 SKU 列表） */
export interface ProductDetailVo extends ProductVo {
  skus: SkuVo[]
}

export class ProductPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（匹配 SPU 编码、名称或品牌）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(100)
  keyword?: string

  @ApiPropertyOptional({ description: '所属类目 ID' })
  @IsOptional()
  @IsUUID('all', { message: '类目 ID 格式不正确' })
  categoryId?: string

  @ApiPropertyOptional({ description: '产品状态（0=草稿，1=在售，2=停用）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '产品状态必须为整数' })
  @IsIn([0, 1, 2], { message: '产品状态只能为 0、1 或 2' })
  status?: number
}

export class ProductCreateDto {
  @ApiProperty({ description: '产品 SPU 编码', example: 'SPU-LED-2026' })
  @IsString({ message: '产品编码必须为字符串' })
  @IsNotEmpty({ message: '产品编码不能为空' })
  @MaxLength(64, { message: '产品编码不能超过 64 个字符' })
  spuCode: string

  @ApiPropertyOptional({ description: '所属类目 ID' })
  @IsOptional()
  @IsUUID('all', { message: '类目 ID 格式不正确' })
  categoryId?: string | null

  @ApiProperty({
    description: '双语产品名称',
    example: { en: 'Industrial LED Floodlight', 'zh-CN': '工业级 LED 投光灯' },
  })
  @IsObject({ message: '产品双语名称格式不正确' })
  nameI18n: I18nText

  @ApiPropertyOptional({ description: '双语核心卖点摘要' })
  @IsOptional()
  @IsObject({ message: '核心卖点摘要格式不正确' })
  summaryI18n?: I18nText

  @ApiPropertyOptional({ description: '双语详情描述' })
  @IsOptional()
  @IsObject({ message: '详情描述格式不正确' })
  descriptionI18n?: I18nText

  @ApiPropertyOptional({ description: '品牌或系列名称' })
  @IsOptional()
  @IsString({ message: '品牌名称必须为字符串' })
  @MaxLength(80, { message: '品牌名称不能超过 80 个字符' })
  brandName?: string | null

  @ApiPropertyOptional({ description: '主图存储键（public/...）' })
  @IsOptional()
  @IsString({ message: '主图存储键必须为字符串' })
  @MaxLength(300, { message: '主图存储键不能超过 300 个字符' })
  coverImageKey?: string | null

  @ApiPropertyOptional({ description: '产品状态（0=草稿，1=在售，2=停用）', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '产品状态必须为整数' })
  @IsIn([0, 1, 2], { message: '产品状态只能为 0、1 或 2' })
  status?: number
}

export class ProductUpdateDto {
  @ApiProperty({ description: '产品 SPU 编码' })
  @IsString({ message: '产品编码必须为字符串' })
  @IsNotEmpty({ message: '产品编码不能为空' })
  @MaxLength(64, { message: '产品编码不能超过 64 个字符' })
  spuCode: string

  @ApiPropertyOptional({ description: '所属类目 ID' })
  @IsOptional()
  @IsUUID('all', { message: '类目 ID 格式不正确' })
  categoryId?: string | null

  @ApiProperty({ description: '双语产品名称' })
  @IsObject({ message: '产品双语名称格式不正确' })
  nameI18n: I18nText

  @ApiPropertyOptional({ description: '双语核心卖点摘要' })
  @IsOptional()
  @IsObject({ message: '核心卖点摘要格式不正确' })
  summaryI18n?: I18nText

  @ApiPropertyOptional({ description: '双语详情描述' })
  @IsOptional()
  @IsObject({ message: '详情描述格式不正确' })
  descriptionI18n?: I18nText

  @ApiPropertyOptional({ description: '品牌或系列名称' })
  @IsOptional()
  @IsString({ message: '品牌名称必须为字符串' })
  @MaxLength(80, { message: '品牌名称不能超过 80 个字符' })
  brandName?: string | null

  @ApiPropertyOptional({ description: '主图存储键（public/...）' })
  @IsOptional()
  @IsString({ message: '主图存储键必须为字符串' })
  @MaxLength(300, { message: '主图存储键不能超过 300 个字符' })
  coverImageKey?: string | null

  @ApiPropertyOptional({ description: '产品状态（0=草稿，1=在售，2=停用）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '产品状态必须为整数' })
  @IsIn([0, 1, 2], { message: '产品状态只能为 0、1 或 2' })
  status?: number
}
