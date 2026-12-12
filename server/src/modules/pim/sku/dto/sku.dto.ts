/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SKU 与不可变版本快照域 DTO 集：检索、创建、编辑、改码、状态更新与版本还原契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import type { I18nText } from '../../pim.constants'

/** SKU 历史编码别名出参 */
export interface SkuCodeAliasVo {
  id: string
  skuId: string
  aliasCode: string
  aliasType: number
  reason: string | null
  createTime: Date
}

/** SKU 列表/基础出参 */
export interface SkuVo {
  id: string
  productId: string
  skuCode: string
  nameI18n: I18nText
  unit: string
  moq: number
  referencePrice: number | null
  currency: string
  hsCode: string | null
  specs: Record<string, unknown>
  images: string[]
  currentVersionId: string | null
  currentVersionNo: number
  status: number
  matchedByAlias: boolean
  matchedAliasCode: string | null
  aliasHint: string | null
  createTime: Date
  updateTime: Date
}

/** 不可变 SKU 版本快照出参 */
export interface SkuVersionVo {
  id: string
  skuId: string
  versionNo: number
  skuCodeSnapshot: string
  nameI18nSnapshot: I18nText
  unitSnapshot: string
  moqSnapshot: number
  referencePriceSnapshot: number | null
  currencySnapshot: string
  hsCodeSnapshot: string | null
  specSnapshot: Record<string, unknown>
  imagesSnapshot: string[]
  contentHash: string
  changeNote: string | null
  createTime: Date
}

/** SKU 详情出参（附历史编码别名与当前版本快照） */
export interface SkuDetailVo extends SkuVo {
  aliases: SkuCodeAliasVo[]
  currentVersion: SkuVersionVo | null
}

export class SkuPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（联合匹配现行 sku_code、历史 alias_code 与名称）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(100)
  keyword?: string

  @ApiPropertyOptional({ description: '所属产品 ID' })
  @IsOptional()
  @IsUUID('all', { message: '产品 ID 格式不正确' })
  productId?: string

  @ApiPropertyOptional({ description: 'SKU 状态（0=草稿，1=在售，2=停用）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'SKU 状态必须为整数' })
  @IsIn([0, 1, 2], { message: 'SKU 状态只能为 0、1 或 2' })
  status?: number
}

export class SkuCreateDto {
  @ApiProperty({ description: '所属产品 ID' })
  @IsUUID('all', { message: '产品 ID 格式不正确' })
  productId: string

  @ApiProperty({ description: '企业唯一 SKU 编码', example: 'SKU-LED-100W-CW' })
  @IsString({ message: 'SKU 编码必须为字符串' })
  @IsNotEmpty({ message: 'SKU 编码不能为空' })
  @MaxLength(64, { message: 'SKU 编码不能超过 64 个字符' })
  skuCode: string

  @ApiProperty({
    description: '双语 SKU 名称/规格标题',
    example: { en: '100W Cool White', 'zh-CN': '100W 冷白光' },
  })
  @IsObject({ message: 'SKU 双语名称格式不正确' })
  nameI18n: I18nText

  @ApiProperty({ description: '计量单位', example: 'PCS' })
  @IsString({ message: '计量单位必须为字符串' })
  @IsNotEmpty({ message: '计量单位不能为空' })
  @MaxLength(32, { message: '计量单位不能超过 32 个字符' })
  unit: string

  @ApiPropertyOptional({ description: '最小起订量', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '最小起订量必须为整数' })
  @Min(1, { message: '最小起订量不能小于 1' })
  moq?: number

  @ApiPropertyOptional({ description: '参考 FOB 单价' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 }, { message: '参考单价最多四位小数' })
  @Min(0, { message: '参考单价不能为负数' })
  referencePrice?: number | null

  @ApiPropertyOptional({ description: '参考币种', default: 'USD' })
  @IsOptional()
  @IsString({ message: '币种必须为字符串' })
  @MaxLength(8, { message: '币种代码不能超过 8 个字符' })
  currency?: string

  @ApiPropertyOptional({ description: '海关编码 HS Code' })
  @IsOptional()
  @IsString({ message: '海关编码必须为字符串' })
  @MaxLength(32, { message: '海关编码不能超过 32 个字符' })
  hsCode?: string | null

  @ApiPropertyOptional({ description: '规格属性键值对' })
  @IsOptional()
  @IsObject({ message: '规格属性必须为对象' })
  specs?: Record<string, unknown>

  @ApiPropertyOptional({ description: '图集存储键或远程图片 URL 列表' })
  @IsOptional()
  @IsArray({ message: '图集必须为数组' })
  @IsString({ each: true, message: '图集元素必须为字符串' })
  images?: string[]

  @ApiPropertyOptional({ description: 'SKU 状态（0=草稿，1=在售，2=停用）', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'SKU 状态必须为整数' })
  @IsIn([0, 1, 2], { message: 'SKU 状态只能为 0、1 或 2' })
  status?: number

  @ApiPropertyOptional({ description: '版本变更备注' })
  @IsOptional()
  @IsString({ message: '变更备注必须为字符串' })
  @MaxLength(255, { message: '变更备注不能超过 255 个字符' })
  changeNote?: string
}

export class SkuUpdateDto {
  @ApiPropertyOptional({ description: '双语 SKU 名称/规格标题' })
  @IsOptional()
  @IsObject({ message: 'SKU 双语名称格式不正确' })
  nameI18n?: I18nText

  @ApiPropertyOptional({ description: '计量单位' })
  @IsOptional()
  @IsString({ message: '计量单位必须为字符串' })
  @IsNotEmpty({ message: '计量单位不能为空' })
  @MaxLength(32, { message: '计量单位不能超过 32 个字符' })
  unit?: string

  @ApiPropertyOptional({ description: '最小起订量' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '最小起订量必须为整数' })
  @Min(1, { message: '最小起订量不能小于 1' })
  moq?: number

  @ApiPropertyOptional({ description: '参考 FOB 单价' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 }, { message: '参考单价最多四位小数' })
  @Min(0, { message: '参考单价不能为负数' })
  referencePrice?: number | null

  @ApiPropertyOptional({ description: '参考币种' })
  @IsOptional()
  @IsString({ message: '币种必须为字符串' })
  @MaxLength(8, { message: '币种代码不能超过 8 个字符' })
  currency?: string

  @ApiPropertyOptional({ description: '海关编码 HS Code' })
  @IsOptional()
  @IsString({ message: '海关编码必须为字符串' })
  @MaxLength(32, { message: '海关编码不能超过 32 个字符' })
  hsCode?: string | null

  @ApiPropertyOptional({ description: '规格属性键值对' })
  @IsOptional()
  @IsObject({ message: '规格属性必须为对象' })
  specs?: Record<string, unknown>

  @ApiPropertyOptional({ description: '图集存储键或远程图片 URL 列表' })
  @IsOptional()
  @IsArray({ message: '图集必须为数组' })
  @IsString({ each: true, message: '图集元素必须为字符串' })
  images?: string[]

  @ApiPropertyOptional({ description: 'SKU 状态（0=草稿，1=在售，2=停用）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'SKU 状态必须为整数' })
  @IsIn([0, 1, 2], { message: 'SKU 状态只能为 0、1 或 2' })
  status?: number

  @ApiPropertyOptional({ description: '版本变更备注' })
  @IsOptional()
  @IsString({ message: '变更备注必须为字符串' })
  @MaxLength(255, { message: '变更备注不能超过 255 个字符' })
  changeNote?: string
}

export class SkuRenameCodeDto {
  @ApiProperty({ description: '新的 SKU 编码', example: 'SKU-LED-100W-CW-V2' })
  @IsString({ message: '新 SKU 编码必须为字符串' })
  @IsNotEmpty({ message: '新 SKU 编码不能为空' })
  @MaxLength(64, { message: '新 SKU 编码不能超过 64 个字符' })
  newSkuCode: string

  @ApiPropertyOptional({ description: '改码说明' })
  @IsOptional()
  @IsString({ message: '改码说明必须为字符串' })
  @MaxLength(255, { message: '改码说明不能超过 255 个字符' })
  reason?: string
}

export class SkuUpdateStatusDto {
  @ApiProperty({ description: '目标状态（0=草稿，1=在售，2=停用）' })
  @Type(() => Number)
  @IsInt({ message: 'SKU 状态必须为整数' })
  @IsIn([0, 1, 2], { message: 'SKU 状态只能为 0、1 或 2' })
  status: number
}
