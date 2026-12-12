/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户档案、时间线与合并 DTO 与 VO 定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

export class AccountPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '来源站点 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '负责人 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'ownerId 必须为合法 UUID' })
  ownerId?: string

  @ApiPropertyOptional({ description: '状态过滤：0停用 1正常 2已合并归档' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2], { message: 'status 仅支持 0/1/2' })
  status?: number

  @ApiPropertyOptional({ description: '关键词（客户号/公司名/域名）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string
}

export class AccountUpdateDto {
  @ApiPropertyOptional({ description: '公司名称' })
  @IsOptional()
  @IsString({ message: '公司名称必须为字符串' })
  @MaxLength(180, { message: '公司名称长度不能超过 180' })
  companyName?: string

  @ApiPropertyOptional({ description: '国家 ISO 码' })
  @IsOptional()
  @IsString({ message: 'countryCode 必须为字符串' })
  @MaxLength(8, { message: 'countryCode 长度不能超过 8' })
  countryCode?: string | null

  @ApiPropertyOptional({ description: '企业邮箱域名' })
  @IsOptional()
  @IsString({ message: 'emailDomain 必须为字符串' })
  @MaxLength(120, { message: 'emailDomain 长度不能超过 120' })
  emailDomain?: string | null

  @ApiPropertyOptional({ description: '官网地址' })
  @IsOptional()
  @IsString({ message: 'website 必须为字符串' })
  @MaxLength(255, { message: 'website 长度不能超过 255' })
  website?: string | null

  @ApiPropertyOptional({ description: '状态：0停用 1正常' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1], { message: 'status 仅支持 0 或 1' })
  status?: number
}

export class AccountMergeDto {
  @ApiProperty({ description: '被合并的源客户 ID（合并后归档）' })
  @IsUUID('4', { message: 'sourceAccountId 必须为合法 UUID' })
  sourceAccountId: string

  @ApiProperty({ description: '合并保留的目标客户 ID' })
  @IsUUID('4', { message: 'targetAccountId 必须为合法 UUID' })
  targetAccountId: string

  @ApiProperty({ description: '合并审计原因' })
  @IsString({ message: '合并原因不能为空' })
  @MinLength(2, { message: '合并原因至少 2 个字符' })
  @MaxLength(500, { message: '合并原因长度不能超过 500' })
  reason: string
}

export interface ContactVo {
  id: string
  accountId: string | null
  fullName: string
  jobTitle: string | null
  primaryEmail: string | null
  phone: string | null
  locale: string | null
  ownerId: string | null
  isPrimary: boolean
}

export interface ActivityLogVo {
  id: string
  accountId: string | null
  opportunityId: string | null
  inquiryId: string | null
  actorId: string | null
  activityType: string
  summary: string
  metadata: Record<string, unknown>
  occurredAt: Date
}

export interface AccountVo {
  id: string
  accountNo: string
  companyName: string
  countryCode: string | null
  emailDomain: string | null
  website: string | null
  ownerId: string | null
  primarySiteId: string | null
  status: number
  mergedIntoId: string | null
  createTime: Date
  updateTime: Date
}

export interface AccountDetailVo extends AccountVo {
  contacts: ContactVo[]
  timeline: ActivityLogVo[]
}
