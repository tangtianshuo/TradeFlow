/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量建站域 DTO 集：幂等建站入参、失败项修正重试入参与批次明细出参契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator'

export interface ProvisionItemVo {
  id: string
  batchId: string
  siteCode: string
  primaryHost: string
  inputPayload: Record<string, unknown>
  createdSiteId: string | null
  status: number
  errorMessage: string | null
  createTime: Date
  updateTime: Date
}

export interface ProvisionBatchVo {
  id: string
  clientBatchKey: string
  templateId: string
  collectionId: string | null
  locales: string[]
  status: number
  totalCount: number
  successCount: number
  failedCount: number
  deduplicated: boolean
  items: ProvisionItemVo[]
  createTime: Date
  updateTime: Date
}

export class ProvisionSiteItemInputDto {
  @ApiProperty({ description: '目标站点编码' })
  @IsString({ message: '站点编码必须为字符串' })
  @IsNotEmpty({ message: '站点编码不能为空' })
  @MaxLength(64, { message: '站点编码不能超过 64 个字符' })
  siteCode: string

  @ApiProperty({ description: '目标站点名称' })
  @IsString({ message: '站点名称必须为字符串' })
  @IsNotEmpty({ message: '站点名称不能为空' })
  @MaxLength(120, { message: '站点名称不能超过 120 个字符' })
  siteName: string

  @ApiProperty({ description: '目标主域 Host' })
  @IsString({ message: '主域 Host 必须为字符串' })
  @IsNotEmpty({ message: '主域 Host 不能为空' })
  @MaxLength(255, { message: '主域 Host 不能超过 255 个字符' })
  primaryHost: string

  @ApiPropertyOptional({ description: '默认主语种（缺省取批次第一个语言）' })
  @IsOptional()
  @IsString({ message: '默认语种必须为字符串' })
  @MaxLength(16)
  defaultLocale?: string

  @ApiPropertyOptional({ description: '站级主题覆盖配置' })
  @IsOptional()
  @IsObject({ message: '主题配置必须为对象' })
  themeConfig?: Record<string, unknown>

  @ApiPropertyOptional({ description: '联系方式配置' })
  @IsOptional()
  @IsObject({ message: '联系方式配置必须为对象' })
  contactConfig?: Record<string, unknown>

  @ApiPropertyOptional({ description: '导航配置' })
  @IsOptional()
  @IsObject({ message: '导航配置必须为对象' })
  navigationI18n?: Record<string, unknown>
}

export class CreateProvisionBatchDto {
  @ApiProperty({ description: '客户端幂等批次键' })
  @IsString({ message: '幂等批次键必须为字符串' })
  @IsNotEmpty({ message: '幂等批次键不能为空' })
  @MaxLength(120, { message: '幂等批次键不能超过 120 个字符' })
  clientBatchKey: string

  @ApiProperty({ description: '源站点模板 ID' })
  @IsUUID('all', { message: '模板 ID 格式不正确' })
  templateId: string

  @ApiPropertyOptional({ description: '产品集合 ID' })
  @IsOptional()
  @IsUUID('all', { message: '产品集合 ID 格式不正确' })
  collectionId?: string | null

  @ApiProperty({ description: '批建启用语言列表', type: [String] })
  @IsArray({ message: '启用语言列表必须为数组' })
  @ArrayMinSize(1, { message: '至少配置一个启用语言' })
  @IsString({ each: true, message: '语言编码必须为字符串' })
  locales: string[]

  @ApiProperty({ description: '批量站点明细清单', type: [ProvisionSiteItemInputDto] })
  @IsArray({ message: '站点清单必须为数组' })
  @ArrayMinSize(1, { message: '至少包含一个待建站点' })
  @ValidateNested({ each: true })
  @Type(() => ProvisionSiteItemInputDto)
  sites: ProvisionSiteItemInputDto[]
}

export class ProvisionRetryItemOverrideDto {
  @ApiProperty({ description: '待重试子项 ID' })
  @IsUUID('all', { message: '子项 ID 格式不正确' })
  itemId: string

  @ApiPropertyOptional({ description: '修正后的站点编码' })
  @IsOptional()
  @IsString({ message: '站点编码必须为字符串' })
  @IsNotEmpty({ message: '站点编码不能为空' })
  @MaxLength(64)
  siteCode?: string

  @ApiPropertyOptional({ description: '修正后的站点名称' })
  @IsOptional()
  @IsString({ message: '站点名称必须为字符串' })
  @IsNotEmpty({ message: '站点名称不能为空' })
  @MaxLength(120)
  siteName?: string

  @ApiPropertyOptional({ description: '修正后的主域 Host' })
  @IsOptional()
  @IsString({ message: '主域 Host 必须为字符串' })
  @IsNotEmpty({ message: '主域 Host 不能为空' })
  @MaxLength(255)
  primaryHost?: string
}

export class RetryProvisionFailedDto {
  @ApiPropertyOptional({ description: '失败子项参数修正列表', type: [ProvisionRetryItemOverrideDto] })
  @IsOptional()
  @IsArray({ message: '修正列表必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => ProvisionRetryItemOverrideDto)
  overrides?: ProvisionRetryItemOverrideDto[]
}
