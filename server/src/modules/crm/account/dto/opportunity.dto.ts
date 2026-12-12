/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多项目商机管理 DTO 与 VO 定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

export class OpportunityPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '来源站点 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'originSiteId 必须为合法 UUID' })
  originSiteId?: string

  @ApiPropertyOptional({ description: '客户 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'accountId 必须为合法 UUID' })
  accountId?: string

  @ApiPropertyOptional({ description: '负责人 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'ownerId 必须为合法 UUID' })
  ownerId?: string

  @ApiPropertyOptional({ description: '阶段过滤：0待确认 1需求确认 2已报价 3谈判 4成交 5丢单' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3, 4, 5], { message: 'stage 仅支持 0~5' })
  stage?: number

  @ApiPropertyOptional({ description: '关键词（商机号/项目标题）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string
}

export class OpportunityCreateDto {
  @ApiProperty({ description: '采购项目名称' })
  @IsString({ message: '项目名称不能为空' })
  @MaxLength(180, { message: '项目名称长度不能超过 180' })
  title: string

  @ApiProperty({ description: '来源站点 ID' })
  @IsUUID('4', { message: 'originSiteId 必须为合法 UUID' })
  originSiteId: string

  @ApiPropertyOptional({ description: '客户公司 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'accountId 必须为合法 UUID' })
  accountId?: string

  @ApiPropertyOptional({ description: '主联系人 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'primaryContactId 必须为合法 UUID' })
  primaryContactId?: string

  @ApiPropertyOptional({ description: '预估金额' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: '预估金额必须为数字' })
  @Min(0, { message: '预估金额不能为负' })
  estimatedAmount?: number

  @ApiPropertyOptional({ description: '币种', default: 'USD' })
  @IsOptional()
  @IsString({ message: '币种必须为字符串' })
  @MaxLength(8, { message: '币种长度不能超过 8' })
  currency?: string

  @ApiPropertyOptional({ description: '下一步跟进计划' })
  @IsOptional()
  @IsString({ message: 'nextStep 必须为字符串' })
  @MaxLength(255, { message: 'nextStep 长度不能超过 255' })
  nextStep?: string

  @ApiPropertyOptional({ description: '下一步截止时间 ISO8601' })
  @IsOptional()
  @IsDateString({}, { message: 'nextFollowAt 必须为合法 ISO 时间' })
  nextFollowAt?: string
}

export class OpportunityUpdateDto {
  @ApiPropertyOptional({ description: '项目名称' })
  @IsOptional()
  @IsString({ message: 'title 必须为字符串' })
  @MaxLength(180, { message: 'title 长度不能超过 180' })
  title?: string

  @ApiPropertyOptional({ description: '推进目标阶段：0~5' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3, 4, 5], { message: 'stage 仅支持 0~5' })
  stage?: number

  @ApiPropertyOptional({ description: '预估金额' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'estimatedAmount 必须为数字' })
  @Min(0, { message: '预估金额不能为负' })
  estimatedAmount?: number

  @ApiPropertyOptional({ description: '币种' })
  @IsOptional()
  @IsString({ message: 'currency 必须为字符串' })
  @MaxLength(8, { message: 'currency 长度不能超过 8' })
  currency?: string

  @ApiPropertyOptional({ description: '下一步跟进计划' })
  @IsOptional()
  @IsString({ message: 'nextStep 必须为字符串' })
  @MaxLength(255, { message: 'nextStep 长度不能超过 255' })
  nextStep?: string | null

  @ApiPropertyOptional({ description: '下一步截止时间' })
  @IsOptional()
  @IsDateString({}, { message: 'nextFollowAt 必须为合法 ISO 时间' })
  nextFollowAt?: string | null

  @ApiPropertyOptional({ description: '丢单原因（stage=5 时必填）' })
  @IsOptional()
  @IsString({ message: 'lostReason 必须为字符串' })
  @MaxLength(255, { message: 'lostReason 长度不能超过 255' })
  lostReason?: string | null
}

export class OpportunityReopenDto {
  @ApiPropertyOptional({ description: '重开说明与下一步计划' })
  @IsOptional()
  @IsString({ message: 'nextStep 必须为字符串' })
  @MaxLength(255, { message: 'nextStep 长度不能超过 255' })
  nextStep?: string

  @ApiPropertyOptional({ description: '重开原因备注' })
  @IsOptional()
  @IsString({ message: 'reason 必须为字符串' })
  @MaxLength(300, { message: 'reason 长度不能超过 300' })
  reason?: string
}

export interface OpportunityVo {
  id: string
  oppNo: string
  title: string
  accountId: string | null
  primaryContactId: string | null
  originSiteId: string
  ownerId: string | null
  stage: number
  estimatedAmount: number | null
  currency: string
  nextStep: string | null
  nextFollowAt: Date | null
  firstResponseAt: Date | null
  firstResponseDurationSec: number | null
  lostReason: string | null
  originOrderId: string | null
  originRecommendationId: string | null
  createTime: Date
  updateTime: Date
}
