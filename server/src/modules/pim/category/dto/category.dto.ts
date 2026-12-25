/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品类目域 DTO 集：类目树查询、创建、更新入参与树节点出参契约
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
  Min,
} from 'class-validator'

import type { I18nText } from '../../pim.constants'

/** 类目树节点出参 */
export interface CategoryTreeNodeVo {
  id: string
  parentId: string | null
  code: string
  nameI18n: I18nText
  sort: number
  status: number
  createTime: Date
  children: CategoryTreeNodeVo[]
}

export class CategoryTreeQueryDto {
  @ApiPropertyOptional({ description: '状态过滤（0=停用，1=启用）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '类目状态必须为整数' })
  @IsIn([0, 1], { message: '类目状态只能为 0 或 1' })
  status?: number
}

export class CategoryCreateDto {
  @ApiPropertyOptional({ description: '上级类目 ID（不传或 null 为根类目）' })
  @IsOptional()
  @IsUUID('all', { message: '上级类目 ID 格式不正确' })
  parentId?: string | null

  @ApiProperty({ description: '类目唯一编码', example: 'CAT-LED-001' })
  @IsString({ message: '类目编码必须为字符串' })
  @IsNotEmpty({ message: '类目编码不能为空' })
  @MaxLength(64, { message: '类目编码不能超过 64 个字符' })
  code: string

  @ApiProperty({
    description: '双语类目名称',
    example: { en: 'LED Lighting', 'zh-CN': 'LED 照明' },
  })
  @IsObject({ message: '类目双语名称格式不正确' })
  nameI18n: I18nText

  @ApiPropertyOptional({ description: '排序值', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '排序值必须为整数' })
  @Min(0, { message: '排序值不能小于 0' })
  sort?: number

  @ApiPropertyOptional({ description: '状态（1=启用，0=停用）', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '类目状态必须为整数' })
  @IsIn([0, 1], { message: '类目状态只能为 0 或 1' })
  status?: number
}

export class CategoryUpdateDto {
  @ApiPropertyOptional({ description: '上级类目 ID（传 null 设为根类目）' })
  @IsOptional()
  @IsUUID('all', { message: '上级类目 ID 格式不正确' })
  parentId?: string | null

  @ApiPropertyOptional({ description: '类目唯一编码（不传则保留原编码）' })
  @IsOptional()
  @IsString({ message: '类目编码必须为字符串' })
  @IsNotEmpty({ message: '类目编码不能为空' })
  @MaxLength(64, { message: '类目编码不能超过 64 个字符' })
  code?: string

  @ApiProperty({ description: '双语类目名称' })
  @IsObject({ message: '类目双语名称格式不正确' })
  nameI18n: I18nText

  @ApiPropertyOptional({ description: '排序值' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '排序值必须为整数' })
  @Min(0, { message: '排序值不能小于 0' })
  sort?: number

  @ApiPropertyOptional({ description: '状态（1=启用，0=停用）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '类目状态必须为整数' })
  @IsIn([0, 1], { message: '类目状态只能为 0 或 1' })
  status?: number
}
