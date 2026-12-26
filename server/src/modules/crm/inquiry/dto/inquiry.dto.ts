/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 询盘管理、工作台、团队队列、原子认领、改派、有效性判定与匹配裁决 DTO 与 VO 定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import type { CrmOpportunityMailThreadItem } from '../../crm-ports.registry'
import type { CrmAiTriageSnapshot, CrmInquiryCustomizationMeta } from '../../crm.constants'
import { PublicInquiryItemDto } from '../../intake/dto/intake.dto'

export class InquiryPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '站点 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '分配状态：0待分配 1待接单 2已接单 3待裁决' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3], { message: 'assignmentStatus 仅支持 0/1/2/3' })
  assignmentStatus?: number

  @ApiPropertyOptional({ description: '有效性状态：0待判定 1有效 2无效 3重复' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3], { message: 'validityStatus 仅支持 0/1/2/3' })
  validityStatus?: number

  @ApiPropertyOptional({ description: '来源类型：1表单 2邮件 3手工' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 2, 3], { message: 'sourceType 仅支持 1/2/3' })
  sourceType?: number

  @ApiPropertyOptional({ description: '负责人 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'ownerId 必须为合法 UUID' })
  ownerId?: string

  @ApiPropertyOptional({ description: '关键词（询盘号/正文）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string
}

export class ManualInquiryCreateDto {
  @ApiProperty({ description: '来源站点 ID' })
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId: string

  @ApiProperty({ description: '买家联系人姓名' })
  @IsString({ message: '联系人姓名不能为空' })
  @MaxLength(120, { message: '联系人姓名长度不能超过 120' })
  fullName: string

  @ApiPropertyOptional({ description: '买家邮箱' })
  @IsOptional()
  @IsString({ message: '邮箱必须为字符串' })
  @MaxLength(160, { message: '邮箱长度不能超过 160' })
  email?: string

  @ApiPropertyOptional({ description: '买家电话' })
  @IsOptional()
  @IsString({ message: '电话必须为字符串' })
  @MaxLength(40, { message: '电话长度不能超过 40' })
  phone?: string

  @ApiPropertyOptional({ description: '买家 WhatsApp' })
  @IsOptional()
  @IsString({ message: 'WhatsApp 必须为字符串' })
  @MaxLength(80, { message: 'WhatsApp 长度不能超过 80' })
  whatsapp?: string

  @ApiPropertyOptional({ description: '买家公司名称' })
  @IsOptional()
  @IsString({ message: '公司名称必须为字符串' })
  @MaxLength(180, { message: '公司名称长度不能超过 180' })
  companyName?: string

  @ApiPropertyOptional({ description: '国家 ISO 码' })
  @IsOptional()
  @IsString({ message: 'countryCode 必须为字符串' })
  @MaxLength(8, { message: 'countryCode 长度不能超过 8' })
  countryCode?: string

  @ApiPropertyOptional({ description: '语种', default: 'en' })
  @IsOptional()
  @IsString({ message: 'locale 必须为字符串' })
  locale?: string

  @ApiPropertyOptional({ description: '项目名称' })
  @IsOptional()
  @IsString({ message: 'projectTitle 必须为字符串' })
  @MaxLength(180, { message: 'projectTitle 长度不能超过 180' })
  projectTitle?: string

  @ApiPropertyOptional({ description: '询盘正文备注' })
  @IsOptional()
  @IsString({ message: 'messageBody 必须为字符串' })
  messageBody?: string

  @ApiPropertyOptional({ description: '是否立即由当前登记销售本人认领', default: true })
  @IsOptional()
  @IsBoolean({ message: 'autoClaim 必须为布尔值' })
  autoClaim?: boolean

  @ApiPropertyOptional({ description: '询价商品明细行', type: [PublicInquiryItemDto] })
  @IsOptional()
  @IsArray({ message: 'items 必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => PublicInquiryItemDto)
  items?: PublicInquiryItemDto[]
}

export class InquiryReassignDto {
  @ApiProperty({ description: '新负责人用户 ID' })
  @IsUUID('4', { message: 'newOwnerId 必须为合法 UUID' })
  newOwnerId: string

  @ApiPropertyOptional({ description: '改派说明' })
  @IsOptional()
  @IsString({ message: '改派说明必须为字符串' })
  @MaxLength(300, { message: '改派说明长度不能超过 300' })
  reason?: string
}

export class InquiryValidityDto {
  @ApiProperty({ description: '有效性状态：1=有效，2=无效，3=重复' })
  @Type(() => Number)
  @IsIn([1, 2, 3], { message: '有效性状态仅支持 1(有效)、2(无效)、3(重复)' })
  validityStatus: number

  @ApiPropertyOptional({ description: '无效或重复原因' })
  @IsOptional()
  @IsString({ message: 'invalidReason 必须为字符串' })
  @MaxLength(200, { message: '原因长度不能超过 200' })
  invalidReason?: string
}

export class MatchReviewPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '状态过滤：0待裁决 1已归并 2已建新' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2], { message: 'status 仅支持 0/1/2' })
  status?: number
}

export class ResolveMatchReviewDto {
  @ApiProperty({ description: '裁决结果：1=归并既有档案，2=新建档案' })
  @Type(() => Number)
  @IsIn([1, 2], { message: 'decision 仅支持 1(归并) 或 2(建新)' })
  decision: number

  @ApiProperty({ description: '裁决理由（必填，写入时间线审计）' })
  @IsString({ message: '裁决理由不能为空' })
  @MinLength(2, { message: '裁决理由至少 2 个字符' })
  @MaxLength(500, { message: '裁决理由长度不能超过 500' })
  decisionNote: string

  @ApiPropertyOptional({ description: '归并目标客户公司 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'targetAccountId 必须为合法 UUID' })
  targetAccountId?: string

  @ApiPropertyOptional({ description: '归并目标联系人 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'targetContactId 必须为合法 UUID' })
  targetContactId?: string

  @ApiPropertyOptional({ description: '指定分配负责人 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'assignOwnerId 必须为合法 UUID' })
  assignOwnerId?: string
}

export class InquiryReplyMailDto {
  @ApiProperty({ description: '回复邮件主题' })
  @IsString({ message: '邮件主题不能为空' })
  @MinLength(1, { message: '邮件主题不能为空' })
  @MaxLength(200, { message: '邮件主题长度不能超过 200' })
  subject: string

  @ApiProperty({ description: '回复邮件正文 HTML' })
  @IsString({ message: '邮件正文不能为空' })
  @MinLength(1, { message: '邮件正文不能为空' })
  bodyHtml: string

  @ApiPropertyOptional({ description: '指定品牌发信身份 ID（缺省取该站默认发信身份）' })
  @IsOptional()
  @IsUUID('4', { message: 'senderIdentityId 必须为合法 UUID' })
  senderIdentityId?: string

  @ApiPropertyOptional({ description: '附带的当前商机报价单版本 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'attachQuoteId 必须为合法 UUID' })
  attachQuoteId?: string
}

export class InquiryEnsureAccountDto {
  @ApiPropertyOptional({ description: '指定客户公司名称（缺省自动取提交公司名或个人占位名）' })
  @IsOptional()
  @IsString({ message: 'preferredCompanyName 必须为字符串' })
  @MaxLength(180, { message: '公司名称长度不能超过 180' })
  preferredCompanyName?: string
}

export class InquiryTriggerAiTriageDto {
  @ApiPropertyOptional({ description: '可选：指定执行的 AI 员工 ID（缺省取站点策略绑定的 aiWorkerId）' })
  @IsOptional()
  @IsUUID('4', { message: 'workerId 必须为合法 UUID' })
  workerId?: string
}

export class InquiryAdoptAiTriageDto {
  @ApiPropertyOptional({ description: '可选：指定或修正客户公司名称' })
  @IsOptional()
  @IsString({ message: 'companyName 必须为字符串' })
  @MaxLength(180, { message: '公司名称长度不能超过 180' })
  companyName?: string

  @ApiPropertyOptional({ description: '是否采纳客户画像、等级、标签与行业（默认 true）', default: true })
  @IsOptional()
  @IsBoolean({ message: 'adoptProfile 必须为布尔值' })
  adoptProfile?: boolean

  @ApiPropertyOptional({ description: '可选：覆盖客户分层等级（0~4，缺省取 AI 建议等级）' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3, 4], { message: 'customerTier 仅支持 0~4' })
  customerTier?: number

  @ApiPropertyOptional({ description: '可选：指定要合并的客户标签（缺省取 AI 建议标签并与既有标签去重合并）', type: [String] })
  @IsOptional()
  @IsArray({ message: 'tags 必须为数组' })
  @IsString({ each: true, message: '标签必须为字符串' })
  tags?: string[]

  @ApiPropertyOptional({ description: '可选：覆盖客户所属行业（缺省取 AI 建议行业）' })
  @IsOptional()
  @IsString({ message: 'industry 必须为字符串' })
  @MaxLength(120, { message: '行业长度不能超过 120' })
  industry?: string

  @ApiPropertyOptional({ description: '可选：覆盖客户背调画像摘要（缺省取 AI 背调摘要）' })
  @IsOptional()
  @IsString({ message: 'aiProfileSummary 必须为字符串' })
  aiProfileSummary?: string

  @ApiPropertyOptional({ description: '是否同步采纳 AI 建议的询盘有效性判定（默认 false）', default: false })
  @IsOptional()
  @IsBoolean({ message: 'adoptValidity 必须为布尔值' })
  adoptValidity?: boolean

  @ApiPropertyOptional({ description: '可选：显式指定询盘有效性（1=有效，2=无效，3=重复；缺省取 AI suggestedValidity）' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 2, 3], { message: 'validityStatus 仅支持 1/2/3' })
  validityStatus?: number

  @ApiPropertyOptional({ description: '可选：无效或重复原因（缺省取 AI validityReason）' })
  @IsOptional()
  @IsString({ message: 'invalidReason 必须为字符串' })
  @MaxLength(200, { message: '原因长度不能超过 200' })
  invalidReason?: string
}

export interface InquiryTriggerAiTriageResultVo {
  inquiryId: string
  aiTriageStatus: number
  aiTriageTaskId: string
}

export interface InquiryReplyMailResultVo {
  mailMessageId?: string
  quoteSent?: boolean
  opportunityStage: number
}

export interface InquiryEnsureAccountResultVo {
  accountId: string
  contactId: string
  opportunityId: string
}

export interface InquiryAccountSummaryVo {
  id: string
  accountNo: string
  companyName: string
  customerTier: number
  tags: string[]
  industry: string | null
  aiProfileSummary: string | null
}

export interface InquiryItemVo {
  id: string
  productId: string | null
  skuId: string | null
  skuVersionId: string | null
  skuCodeSnapshot: string | null
  productNameSnapshot: string | null
  specSnapshot: Record<string, unknown>
  quantity: number | null
  unit: string | null
  customRequirement: string | null
}

export interface InquiryAttachmentVo {
  id: string
  fileName: string
  storageKey: string
  mimeType: string
  fileSize: number
  scanStatus: number
  scanDetail: string | null
}

export interface InquiryVo {
  id: string
  inquiryNo: string
  siteId: string
  sourceType: number
  accountId: string | null
  contactId: string | null
  opportunityId: string | null
  ownerId: string | null
  assignmentStatus: number
  validityStatus: number
  invalidReason: string | null
  locale: string
  countryCode: string | null
  messageBody: string | null
  sourceSnapshot: Record<string, unknown>
  acceptDeadlineAt: Date | null
  firstReplyDeadlineAt: Date | null
  acceptedAt: Date | null
  receivedAt: Date
  customizationMeta?: CrmInquiryCustomizationMeta | null
  aiTriageStatus?: number
  aiTriageTaskId?: string | null
  aiTriageSnapshot?: CrmAiTriageSnapshot | null
  accountSummary?: InquiryAccountSummaryVo | null
  mailThreads?: CrmOpportunityMailThreadItem[]
  quotes?: unknown[]
  crossSiteNotice?: string | null
  items?: InquiryItemVo[]
  attachments?: InquiryAttachmentVo[]
}

export class WorkbenchQuery extends PageParamDto {
  @IsOptional() @IsUUID('4') siteId?: string
  @IsOptional() @Type(() => Number) @IsIn([1, 2, 3, 4, 5]) todoType?: number
  @IsOptional() @Type(() => Number) @IsIn([0, 1, 2]) status?: number
  @IsOptional() @IsIn(['true', 'false']) overdueOnly?: string
}
export interface WorkbenchTodoVo {
  id: string
  siteId: string
  opportunityId: string | null
  inquiryId: string | null
  todoType: number
  title: string
  dueAt: Date | null
  status: number
}

export interface WorkbenchVo {
  summary: {
    pendingAcceptCount: number
    pendingFirstReplyCount: number
    overdueFollowCount: number
    openTodoCount: number
    afterSalesRepurchaseCount: number
  }
  pendingAcceptInquiries: InquiryVo[]
  pendingFirstReplyOpportunities: {
    id: string
    oppNo: string
    title: string
    originSiteId: string
    stage: number
    nextFollowAt: Date | null
  }[]
  todos: WorkbenchTodoVo[]
  todoPage: { list: (WorkbenchTodoVo & { mailThreadId: string | null, createTime: Date, completedAt: Date | null, assigneeId: string, isOverdue: boolean })[], total: number }
}

export interface MatchReviewVo {
  id: string
  inquiryId: string
  reviewType: number
  candidateAccountIds: string[]
  candidateContactIds: string[]
  status: number
  resolvedBy: string | null
  resolvedAt: Date | null
  decisionNote: string | null
  createTime: Date
}

export interface TeamQueueVo {
  summary: {
    publicPoolCount: number
    disputedCount: number
    pendingReviewCount: number
    slaOverdueCount: number
  }
  publicPoolInquiries: InquiryVo[]
  disputedInquiries: InquiryVo[]
  pendingReviews: MatchReviewVo[]
}
