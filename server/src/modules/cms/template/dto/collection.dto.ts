/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品集合域 DTO 集：静态选品与规则筛选产品集合的查询、创建与修改契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import { CMS_COLLECTION_MODE, CMS_ENABLE_STATUS } from '../../cms.constants'
import type { CollectionFilterRule } from '../../cms.constants'

export interface CollectionVo {
  id: string
  code: string
  name: string
  selectionMode: number
  productIds: string[]
  filterRule: CollectionFilterRule
  status: number
  matchedProductIds?: string[]
  createTime: Date
  updateTime: Date
}

export class CollectionPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（匹配集合编码或名称）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(100)
  keyword?: string

  @ApiPropertyOptional({ description: '选品模式：1静态选品 2规则筛选' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_COLLECTION_MODE.STATIC, CMS_COLLECTION_MODE.RULE], { message: '选品模式值不合法' })
  selectionMode?: number

  @ApiPropertyOptional({ description: '状态：0停用 1启用' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_ENABLE_STATUS.DISABLED, CMS_ENABLE_STATUS.ENABLED], { message: '集合状态值不合法' })
  status?: number
}

export class CollectionCreateDto {
  @ApiProperty({ description: '集合唯一编码' })
  @IsString({ message: '集合编码必须为字符串' })
  @IsNotEmpty({ message: '集合编码不能为空' })
  @MaxLength(64, { message: '集合编码不能超过 64 个字符' })
  code: string

  @ApiProperty({ description: '集合名称' })
  @IsString({ message: '集合名称必须为字符串' })
  @IsNotEmpty({ message: '集合名称不能为空' })
  @MaxLength(100, { message: '集合名称不能超过 100 个字符' })
  name: string

  @ApiPropertyOptional({ description: '选品模式：1静态选品 2规则筛选', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_COLLECTION_MODE.STATIC, CMS_COLLECTION_MODE.RULE], { message: '选品模式值不合法' })
  selectionMode?: number

  @ApiPropertyOptional({ description: '静态选品产品 UUID 列表', type: [String] })
  @IsOptional()
  @IsArray({ message: '静态产品 ID 列表必须为数组' })
  @IsUUID('all', { each: true, message: '产品 ID 格式不正确' })
  productIds?: string[]

  @ApiPropertyOptional({ description: '规则筛选条件（类目/品牌/关键词）' })
  @IsOptional()
  @IsObject({ message: '筛选规则必须为对象' })
  filterRule?: CollectionFilterRule

  @ApiPropertyOptional({ description: '状态：0停用 1启用', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_ENABLE_STATUS.DISABLED, CMS_ENABLE_STATUS.ENABLED], { message: '集合状态值不合法' })
  status?: number
}

export class CollectionUpdateDto {
  @ApiPropertyOptional({ description: '集合名称' })
  @IsOptional()
  @IsString({ message: '集合名称必须为字符串' })
  @IsNotEmpty({ message: '集合名称不能为空' })
  @MaxLength(100, { message: '集合名称不能超过 100 个字符' })
  name?: string

  @ApiPropertyOptional({ description: '选品模式：1静态选品 2规则筛选' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_COLLECTION_MODE.STATIC, CMS_COLLECTION_MODE.RULE], { message: '选品模式值不合法' })
  selectionMode?: number

  @ApiPropertyOptional({ description: '静态选品产品 UUID 列表', type: [String] })
  @IsOptional()
  @IsArray({ message: '静态产品 ID 列表必须为数组' })
  @IsUUID('all', { each: true, message: '产品 ID 格式不正确' })
  productIds?: string[]

  @ApiPropertyOptional({ description: '规则筛选条件（类目/品牌/关键词）' })
  @IsOptional()
  @IsObject({ message: '筛选规则必须为对象' })
  filterRule?: CollectionFilterRule

  @ApiPropertyOptional({ description: '状态：0停用 1启用' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([CMS_ENABLE_STATUS.DISABLED, CMS_ENABLE_STATUS.ENABLED], { message: '集合状态值不合法' })
  status?: number
}
