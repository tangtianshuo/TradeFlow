/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户档案、联系人 CRUD、跟进小记、时间线与合并 DTO 与 VO 定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import { CRM_FOLLOW_UP_CHANNEL } from '../../crm.constants'
import type { CrmFollowUpChannel } from '../../crm.constants'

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

  @ApiPropertyOptional({ description: '客户分层过滤：0未分级 1=A 2=B 3=C 4=D' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3, 4], { message: 'customerTier 仅支持 0~4' })
  customerTier?: number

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

  @ApiPropertyOptional({ description: '客户分层等级：0未分级 1=A 2=B 3=C 4=D' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3, 4], { message: 'customerTier 仅支持 0~4' })
  customerTier?: number

  @ApiPropertyOptional({ description: '客户标签数组', type: [String] })
  @IsOptional()
  @IsArray({ message: 'tags 必须为字符串数组' })
  @ArrayMaxSize(30, { message: 'tags 最多支持 30 个标签' })
  @IsString({ each: true, message: '标签必须为字符串' })
  @MaxLength(40, { each: true, message: '单个标签长度不能超过 40' })
  tags?: string[]

  @ApiPropertyOptional({ description: '客户所属行业或业务类型' })
  @IsOptional()
  @IsString({ message: 'industry 必须为字符串' })
  @MaxLength(120, { message: 'industry 长度不能超过 120' })
  industry?: string | null

  @ApiPropertyOptional({ description: 'AI 背调沉淀的买家企业画像摘要' })
  @IsOptional()
  @IsString({ message: 'aiProfileSummary 必须为字符串' })
  @MaxLength(5000, { message: 'aiProfileSummary 长度不能超过 5000' })
  aiProfileSummary?: string | null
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

export class ContactIdentityItemDto {
  @ApiProperty({ description: '渠道类型：1=EMAIL，2=WHATSAPP，3=PHONE，4=SOCIAL' })
  @Type(() => Number)
  @IsIn([1, 2, 3, 4], { message: 'identityType 仅支持 1~4' })
  identityType: number

  @ApiProperty({ description: '渠道标识值' })
  @IsString({ message: 'identityValue 必须为字符串' })
  @MaxLength(180, { message: 'identityValue 长度不能超过 180' })
  identityValue: string

  @ApiPropertyOptional({ description: '是否企业公共共享邮箱' })
  @IsOptional()
  @IsBoolean({ message: 'isSharedMailbox 必须为布尔值' })
  isSharedMailbox?: boolean
}

export class ContactCreateDto {
  @ApiProperty({ description: '联系人全名' })
  @IsString({ message: '联系人姓名不能为空' })
  @IsNotEmpty({ message: '联系人姓名不能为空' })
  @MaxLength(120, { message: '联系人姓名长度不能超过 120' })
  fullName: string

  @ApiPropertyOptional({ description: '职位' })
  @IsOptional()
  @IsString({ message: 'jobTitle 必须为字符串' })
  @MaxLength(80, { message: 'jobTitle 长度不能超过 80' })
  jobTitle?: string | null

  @ApiPropertyOptional({ description: '主邮箱' })
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsEmail({}, { message: '邮箱格式不正确' })
  @MaxLength(160, { message: '邮箱长度不能超过 160' })
  primaryEmail?: string | null

  @ApiPropertyOptional({ description: '主邮箱（兼容 email 字段）' })
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsEmail({}, { message: '邮箱格式不正确' })
  @MaxLength(160, { message: '邮箱长度不能超过 160' })
  email?: string | null

  @ApiPropertyOptional({ description: '联系电话' })
  @IsOptional()
  @IsString({ message: 'phone 必须为字符串' })
  @MaxLength(40, { message: 'phone 长度不能超过 40' })
  phone?: string | null

  @ApiPropertyOptional({ description: 'WhatsApp 号码' })
  @IsOptional()
  @IsString({ message: 'whatsapp 必须为字符串' })
  @MaxLength(80, { message: 'whatsapp 长度不能超过 80' })
  whatsapp?: string | null

  @ApiPropertyOptional({ description: '偏好语种' })
  @IsOptional()
  @IsString({ message: 'locale 必须为字符串' })
  @MaxLength(16, { message: 'locale 长度不能超过 16' })
  locale?: string | null

  @ApiPropertyOptional({ description: '是否设为主联系人' })
  @IsOptional()
  @IsBoolean({ message: 'isPrimary 必须为布尔值' })
  isPrimary?: boolean

  @ApiPropertyOptional({ description: '多渠道身份列表', type: [ContactIdentityItemDto] })
  @IsOptional()
  @IsArray({ message: 'identities 必须为数组' })
  @ArrayMaxSize(20, { message: 'identities 不能超过 20 条' })
  @ValidateNested({ each: true })
  @Type(() => ContactIdentityItemDto)
  identities?: ContactIdentityItemDto[]
}

export class ContactUpdateDto {
  @ApiPropertyOptional({ description: '联系人全名' })
  @IsOptional()
  @IsString({ message: '联系人姓名必须为字符串' })
  @IsNotEmpty({ message: '联系人姓名不能为空' })
  @MaxLength(120, { message: '联系人姓名长度不能超过 120' })
  fullName?: string

  @ApiPropertyOptional({ description: '职位' })
  @IsOptional()
  @IsString({ message: 'jobTitle 必须为字符串' })
  @MaxLength(80, { message: 'jobTitle 长度不能超过 80' })
  jobTitle?: string | null

  @ApiPropertyOptional({ description: '主邮箱' })
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsEmail({}, { message: '邮箱格式不正确' })
  @MaxLength(160, { message: '邮箱长度不能超过 160' })
  primaryEmail?: string | null

  @ApiPropertyOptional({ description: '主邮箱（兼容 email 字段）' })
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsEmail({}, { message: '邮箱格式不正确' })
  @MaxLength(160, { message: '邮箱长度不能超过 160' })
  email?: string | null

  @ApiPropertyOptional({ description: '联系电话' })
  @IsOptional()
  @IsString({ message: 'phone 必须为字符串' })
  @MaxLength(40, { message: 'phone 长度不能超过 40' })
  phone?: string | null

  @ApiPropertyOptional({ description: 'WhatsApp 号码' })
  @IsOptional()
  @IsString({ message: 'whatsapp 必须为字符串' })
  @MaxLength(80, { message: 'whatsapp 长度不能超过 80' })
  whatsapp?: string | null

  @ApiPropertyOptional({ description: '偏好语种' })
  @IsOptional()
  @IsString({ message: 'locale 必须为字符串' })
  @MaxLength(16, { message: 'locale 长度不能超过 16' })
  locale?: string | null

  @ApiPropertyOptional({ description: '是否设为主联系人' })
  @IsOptional()
  @IsBoolean({ message: 'isPrimary 必须为布尔值' })
  isPrimary?: boolean

  @ApiPropertyOptional({ description: '多渠道身份列表', type: [ContactIdentityItemDto] })
  @IsOptional()
  @IsArray({ message: 'identities 必须为数组' })
  @ArrayMaxSize(20, { message: 'identities 不能超过 20 条' })
  @ValidateNested({ each: true })
  @Type(() => ContactIdentityItemDto)
  identities?: ContactIdentityItemDto[]
}

export class FollowUpCreateDto {
  @ApiPropertyOptional({ description: '关联询盘 ID（传入时自动懒补建客户/联系人/商机上下文）' })
  @IsOptional()
  @IsUUID('4', { message: 'inquiryId 必须为合法 UUID' })
  inquiryId?: string

  @ApiPropertyOptional({ description: '关联商机 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'opportunityId 必须为合法 UUID' })
  opportunityId?: string

  @ApiPropertyOptional({ description: '关联客户 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'accountId 必须为合法 UUID' })
  accountId?: string

  @ApiProperty({ description: '跟进渠道', enum: Object.values(CRM_FOLLOW_UP_CHANNEL) })
  @IsIn(Object.values(CRM_FOLLOW_UP_CHANNEL), { message: 'channel 渠道类型不合法' })
  channel: CrmFollowUpChannel

  @ApiProperty({ description: '跟进记录正文' })
  @IsString({ message: '跟进内容不能为空' })
  @IsNotEmpty({ message: '跟进内容不能为空' })
  @MaxLength(5000, { message: '跟进内容长度不能超过 5000' })
  content: string

  @ApiPropertyOptional({ description: '下一步跟进计划摘要' })
  @IsOptional()
  @IsString({ message: 'nextStep 必须为字符串' })
  @MaxLength(255, { message: 'nextStep 长度不能超过 255' })
  nextStep?: string | null

  @ApiPropertyOptional({ description: '下次跟进截止时间（设置后自动生成或更新跟进待办）' })
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsDateString({}, { message: 'nextFollowAt 必须为合法 ISO 时间' })
  nextFollowAt?: string | null

  @ApiPropertyOptional({ description: '同步推进商机目标阶段：0~5' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3, 4, 5], { message: 'advanceStage 仅支持 0~5' })
  advanceStage?: number

  @ApiPropertyOptional({ description: '丢单原因（advanceStage=5 时可选）' })
  @IsOptional()
  @IsString({ message: 'lostReason 必须为字符串' })
  @MaxLength(255, { message: 'lostReason 长度不能超过 255' })
  lostReason?: string | null
}

export interface ContactIdentityVo {
  id: string
  identityType: number
  identityValue: string
  isSharedMailbox: boolean
  verified: boolean
}

export interface ContactVo {
  id: string
  accountId: string | null
  fullName: string
  jobTitle: string | null
  primaryEmail: string | null
  phone: string | null
  whatsapp?: string | null
  locale: string | null
  ownerId: string | null
  isPrimary: boolean
  identities?: ContactIdentityVo[]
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
  customerTier: number
  tags: string[]
  industry: string | null
  aiProfileSummary: string | null
  createTime: Date
  updateTime: Date
}

export interface AccountDetailVo extends AccountVo {
  contacts: ContactVo[]
  timeline: ActivityLogVo[]
}

export interface FollowUpVo {
  activityLogId: string
  accountId: string | null
  opportunityId: string | null
  inquiryId: string | null
  stage: number | null
  nextStep: string | null
  nextFollowAt: Date | null
  todoId: string | null
  occurredAt: Date
}
