/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量表格导入域 DTO 集：上传文件契约、列映射配置、预检参数、行查询与执行确认参数
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

/** 上传文件最小抽象（避免依赖 @types/multer 全局命名空间） */
export interface UploadedFile {
  originalname: string
  mimetype: string
  size: number
  buffer: Buffer
}

/** 标准导入列映射契约（键为标准字段，值为表格表头列名） */
export interface ImportColumnMapping {
  skuCode: string
  spuCode?: string
  nameEn?: string
  nameZh?: string
  categoryPath?: string
  unit?: string
  referencePrice?: string
  currency?: string
  moq?: string
  hsCode?: string
  brandName?: string
  specs?: string
  imageUrls?: string
  [key: string]: string | undefined
}

/** 表头提取与样本预览出参 */
export interface ImportParseHeadersVo {
  fileName: string
  headers: string[]
  previewRows: Record<string, string>[]
  totalRows: number
}

/** 导入批次出参 */
export interface ImportBatchVo {
  id: string
  sourceFileName: string
  sourceFileKey: string
  columnMapping: Record<string, string>
  status: number
  totalRows: number
  createCount: number
  updateCount: number
  skipCount: number
  errorCount: number
  executedAt: Date | null
  createTime: Date
  updateTime: Date
}

/** 导入行明细出参 */
export interface ImportRowVo {
  id: string
  batchId: string
  rowNo: number
  skuCode: string | null
  matchedSkuId: string | null
  matchedByAlias: boolean
  aliasHint: string | null
  action: number
  rawData: Record<string, unknown>
  normalizedData: Record<string, unknown> | null
  errorMessages: string[]
  resultStatus: number
}

/** 确认导入执行出参 */
export interface ImportCommitResultVo {
  batch: ImportBatchVo
  appliedCount: number
  mediaTaskCount: number
}

function parseColumnMappingInput(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown
    }
    catch {
      return value
    }
  }
  return value
}

export class ImportColumnMappingDto implements ImportColumnMapping {
  [key: string]: string | undefined

  @ApiProperty({ description: 'SKU 编码对应列名（必填）', example: 'SKU Code' })
  @IsString({ message: 'SKU 编码映射列名必须为字符串' })
  @IsNotEmpty({ message: 'SKU 编码映射列名不能为空' })
  skuCode: string

  @ApiPropertyOptional({ description: 'SPU 编码对应列名（不传默认回落 skuCode）' })
  @IsOptional()
  @IsString()
  spuCode?: string

  @ApiPropertyOptional({ description: '英文名称对应列名' })
  @IsOptional()
  @IsString()
  nameEn?: string

  @ApiPropertyOptional({ description: '中文名称对应列名' })
  @IsOptional()
  @IsString()
  nameZh?: string

  @ApiPropertyOptional({ description: '类目编码/路径对应列名' })
  @IsOptional()
  @IsString()
  categoryPath?: string

  @ApiPropertyOptional({ description: '计量单位对应列名' })
  @IsOptional()
  @IsString()
  unit?: string

  @ApiPropertyOptional({ description: '参考单价对应列名' })
  @IsOptional()
  @IsString()
  referencePrice?: string

  @ApiPropertyOptional({ description: '参考币种对应列名' })
  @IsOptional()
  @IsString()
  currency?: string

  @ApiPropertyOptional({ description: '最小起订量对应列名' })
  @IsOptional()
  @IsString()
  moq?: string

  @ApiPropertyOptional({ description: '海关编码对应列名' })
  @IsOptional()
  @IsString()
  hsCode?: string

  @ApiPropertyOptional({ description: '品牌名称对应列名' })
  @IsOptional()
  @IsString()
  brandName?: string

  @ApiPropertyOptional({ description: '规格参数对应列名' })
  @IsOptional()
  @IsString()
  specs?: string

  @ApiPropertyOptional({ description: '图片 URL 列表对应列名' })
  @IsOptional()
  @IsString()
  imageUrls?: string
}

export class ImportPrecheckDto {
  @ApiProperty({ description: '列映射配置（JSON 对象或 JSON 字符串）' })
  @Transform(({ value }) => parseColumnMappingInput(value))
  @IsObject({ message: '列映射配置必须为合法对象' })
  columnMapping: ImportColumnMapping
}

export class ImportRowPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '按预检动作筛选（1=CREATE, 2=UPDATE, 3=SKIP, 4=ERROR）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '预检动作必须为整数' })
  @IsIn([1, 2, 3, 4], { message: '预检动作只能为 1、2、3 或 4' })
  action?: number

  @ApiPropertyOptional({ description: '按执行结果筛选（0=未执行, 1=成功, 2=失败）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '执行结果状态必须为整数' })
  @IsIn([0, 1, 2], { message: '执行结果状态只能为 0、1 或 2' })
  resultStatus?: number

  @ApiPropertyOptional({ description: '按 SKU 编码模糊检索' })
  @IsOptional()
  @IsString({ message: '检索关键词必须为字符串' })
  @MaxLength(100, { message: '检索关键词长度不能超过 100' })
  keyword?: string
}

export class ImportCommitDto {
  @ApiPropertyOptional({ description: '存在预检错误行时是否跳过错误行继续执行', default: false })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '跳过错误行参数必须为布尔值' })
  skipErrors?: boolean
}
