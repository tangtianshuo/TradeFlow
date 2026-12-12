/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 售后回访、问题工单、一对一定向推荐、五重抑制检查与复购归因 DTO 与 VO 定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import type { AfterSalesSkuSummaryItem, RecommendedSkuSnapshot } from '../../crm.constants'

export class AfterSalesTaskPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '站点 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '客户 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'accountId 必须为合法 UUID' })
  accountId?: string

  @ApiPropertyOptional({ description: '负责人 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'ownerId 必须为合法 UUID' })
  ownerId?: string

  @ApiPropertyOptional({ description: '状态：0待回访 1处理中 2已关闭 3暂搁' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3], { message: 'status 仅支持 0/1/2/3' })
  status?: number
}

export class AfterSalesTaskUpdateDto {
  @ApiPropertyOptional({ description: '买家收货与使用反馈' })
  @IsOptional()
  @IsString({ message: 'feedbackSummary 必须为字符串' })
  feedbackSummary?: string

  @ApiPropertyOptional({ description: '下次跟进/推荐建议时间' })
  @IsOptional()
  @IsDateString({}, { message: 'nextContactAt 必须为合法 ISO 时间' })
  nextContactAt?: string | null

  @ApiPropertyOptional({ description: '状态：0待回访 1处理中 3暂搁' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 3], { message: '更新状态仅支持 0/1/3（关闭请调 close 接口）' })
  status?: number
}

export class AfterSalesTaskCloseDto {
  @ApiPropertyOptional({ description: '最终回访总结' })
  @IsOptional()
  @IsString({ message: 'feedbackSummary 必须为字符串' })
  feedbackSummary?: string

  @ApiPropertyOptional({ description: '建议下次推荐联系日期' })
  @IsOptional()
  @IsDateString({}, { message: 'nextContactAt 必须为合法 ISO 时间' })
  nextContactAt?: string | null
}

export class AfterSalesIssueCreateDto {
  @ApiProperty({ description: '所属售后任务 ID' })
  @IsUUID('4', { message: 'taskId 必须为合法 UUID' })
  taskId: string

  @ApiProperty({ description: '问题类型：1质量 2短少 3物流 4单证/操作' })
  @Type(() => Number)
  @IsIn([1, 2, 3, 4], { message: 'issueType 仅支持 1/2/3/4' })
  issueType: number

  @ApiPropertyOptional({ description: '严重程度：1低 2中 3高 4严重', default: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 2, 3, 4], { message: 'severity 仅支持 1/2/3/4' })
  severity?: number

  @ApiPropertyOptional({ description: '指派处理人 ID（默认当前负责人）' })
  @IsOptional()
  @IsUUID('4', { message: 'assigneeId 必须为合法 UUID' })
  assigneeId?: string

  @ApiProperty({ description: '问题描述' })
  @IsString({ message: '问题描述不能为空' })
  @MinLength(2, { message: '问题描述至少 2 个字符' })
  description: string
}

export class AfterSalesIssueResolveDto {
  @ApiProperty({ description: '处理方案与结果说明' })
  @IsString({ message: '处理说明不能为空' })
  @MinLength(2, { message: '处理说明至少 2 个字符' })
  resolutionNote: string

  @ApiPropertyOptional({ description: '解决凭证私有存储键（private/crm/after-sales/...）' })
  @IsOptional()
  @IsString({ message: 'evidenceStorageKey 必须为字符串' })
  @MaxLength(300, { message: 'evidenceStorageKey 长度不能超过 300' })
  evidenceStorageKey?: string
}

export class RecommendationRuleItemDto {
  @ApiPropertyOptional({ description: '规则 ID' })
  @IsOptional()
  @IsUUID('4', { message: '规则 ID 必须为合法 UUID' })
  id?: string

  @ApiProperty({ description: '规则名称' })
  @IsString({ message: '规则名称不能为空' })
  @MaxLength(100, { message: '规则名称长度不能超过 100' })
  name: string

  @ApiProperty({ description: '触发类型：1配套配件 2耗材补货周期 3关联新品' })
  @Type(() => Number)
  @IsIn([1, 2, 3], { message: 'triggerType 仅支持 1/2/3' })
  triggerType: number

  @ApiProperty({ description: '源已购 SKU ID 列表' })
  @IsArray({ message: 'sourceSkuIds 必须为数组' })
  @IsUUID('4', { each: true, message: 'sourceSkuIds 必须为合法 UUID' })
  sourceSkuIds: string[]

  @ApiProperty({ description: '目标推荐 SKU ID 列表' })
  @IsArray({ message: 'targetSkuIds 必须为数组' })
  @ArrayMinSize(1, { message: '至少配置 1 个推荐目标 SKU' })
  @IsUUID('4', { each: true, message: 'targetSkuIds 必须为合法 UUID' })
  targetSkuIds: string[]

  @ApiPropertyOptional({ description: '补货周期天数' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'cycleDays 必须为整数' })
  @Min(1, { message: 'cycleDays 至少 1 天' })
  cycleDays?: number | null

  @ApiProperty({ description: '推荐理由模板' })
  @IsString({ message: '推荐理由模板不能为空' })
  @MaxLength(500, { message: '推荐理由模板长度不能超过 500' })
  reasonTemplate: string

  @ApiPropertyOptional({ description: '是否启用', default: true })
  @IsOptional()
  @IsBoolean({ message: 'isEnabled 必须为布尔值' })
  isEnabled?: boolean
}

export class RecommendationRuleBatchUpsertDto {
  @ApiProperty({ description: '推荐规则列表', type: [RecommendationRuleItemDto] })
  @IsArray({ message: 'rules 必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => RecommendationRuleItemDto)
  rules: RecommendationRuleItemDto[]
}

export class RecommendationSendSkuDto {
  @ApiProperty({ description: '推荐 SKU ID' })
  @IsUUID('4', { message: 'skuId 必须为合法 UUID' })
  skuId: string

  @ApiPropertyOptional({ description: '推荐备注' })
  @IsOptional()
  @IsString({ message: 'note 必须为字符串' })
  note?: string
}

export class RecommendationSendDto {
  @ApiProperty({ description: '客户公司 ID' })
  @IsUUID('4', { message: 'accountId 必须为合法 UUID' })
  accountId: string

  @ApiProperty({ description: '收件联系人 ID' })
  @IsUUID('4', { message: 'contactId 必须为合法 UUID' })
  contactId: string

  @ApiProperty({ description: '品牌站点 ID' })
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId: string

  @ApiPropertyOptional({ description: '依据的历史订单 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'originOrderId 必须为合法 UUID' })
  originOrderId?: string

  @ApiPropertyOptional({ description: '命中的推荐规则 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'ruleId 必须为合法 UUID' })
  ruleId?: string

  @ApiProperty({ description: '人工确认的推荐 SKU 列表', type: [RecommendationSendSkuDto] })
  @IsArray({ message: 'recommendedSkus 必须为数组' })
  @ArrayMinSize(1, { message: '至少选择 1 个在售推荐 SKU' })
  @ValidateNested({ each: true })
  @Type(() => RecommendationSendSkuDto)
  recommendedSkus: RecommendationSendSkuDto[]

  @ApiProperty({ description: '推荐理由' })
  @IsString({ message: '推荐理由不能为空' })
  @MaxLength(500, { message: '推荐理由长度不能超过 500' })
  reasonText: string

  @ApiPropertyOptional({ description: '品牌发信身份 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'senderIdentityId 必须为合法 UUID' })
  senderIdentityId?: string

  @ApiProperty({ description: '人工审校确认的邮件主题' })
  @IsString({ message: '邮件主题不能为空' })
  @MaxLength(300, { message: '邮件主题长度不能超过 300' })
  emailSubject: string

  @ApiProperty({ description: '人工审校确认的邮件 HTML 正文' })
  @IsString({ message: '邮件正文不能为空' })
  emailBodyHtml: string

  @ApiPropertyOptional({ description: '计划发送时刻 ISO8601（默认立即入队）' })
  @IsOptional()
  @IsDateString({}, { message: 'scheduledAt 必须为合法 ISO 时间' })
  scheduledAt?: string

  @ApiPropertyOptional({ description: '营销抑制维度作用域（默认 ALL）' })
  @IsOptional()
  @IsString({ message: 'scope 必须为字符串' })
  @MaxLength(64, { message: 'scope 长度不能超过 64' })
  scope?: string
}

export class RecommendationOutcomeDto {
  @ApiProperty({ description: '回复意向：DEFERRED 暂缓 / REJECTED 拒绝退订 / CONVERTED 转复购商机' })
  @IsIn(['DEFERRED', 'REJECTED', 'CONVERTED'], {
    message: 'outcome 仅支持 DEFERRED / REJECTED / CONVERTED',
  })
  outcome: 'DEFERRED' | 'REJECTED' | 'CONVERTED'

  @ApiPropertyOptional({ description: '暂缓后下次联系时刻' })
  @IsOptional()
  @IsDateString({}, { message: 'nextContactAt 必须为合法 ISO 时间' })
  nextContactAt?: string

  @ApiPropertyOptional({ description: '拒绝原因或结果备注' })
  @IsOptional()
  @IsString({ message: 'reason 必须为字符串' })
  @MaxLength(255, { message: 'reason 长度不能超过 255' })
  reason?: string

  @ApiPropertyOptional({ description: '拒绝范围（ALL 或品类编码）' })
  @IsOptional()
  @IsString({ message: 'scope 必须为字符串' })
  @MaxLength(64, { message: 'scope 长度不能超过 64' })
  scope?: string

  @ApiPropertyOptional({ description: '转复购商机标题' })
  @IsOptional()
  @IsString({ message: 'opportunityTitle 必须为字符串' })
  @MaxLength(180, { message: 'opportunityTitle 长度不能超过 180' })
  opportunityTitle?: string
}

export class RepurchaseOpportunityCreateDto {
  @ApiProperty({ description: '原已交付订单 ID（只读溯源）' })
  @IsUUID('4', { message: 'originOrderId 必须为合法 UUID' })
  originOrderId: string

  @ApiProperty({ description: '本次承接复购的独立站 ID' })
  @IsUUID('4', { message: 'activeSiteId 必须为合法 UUID' })
  activeSiteId: string

  @ApiProperty({ description: '复购商机项目标题' })
  @IsString({ message: '商机标题不能为空' })
  @MaxLength(180, { message: '商机标题长度不能超过 180' })
  title: string

  @ApiPropertyOptional({ description: '若由定向推荐直接促成，传入推荐任务 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'originRecommendationId 必须为合法 UUID' })
  originRecommendationId?: string

  @ApiPropertyOptional({ description: '预估复购金额' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: '预估金额必须为数字' })
  @Min(0, { message: '预估金额不能为负' })
  estimatedAmount?: number

  @ApiPropertyOptional({ description: '币种', default: 'USD' })
  @IsOptional()
  @IsString({ message: 'currency 必须为字符串' })
  @MaxLength(8, { message: 'currency 长度不能超过 8' })
  currency?: string
}

export interface AfterSalesIssueVo {
  id: string
  taskId: string
  accountId: string
  orderId: string
  issueType: number
  severity: number
  assigneeId: string
  description: string
  resolutionNote: string | null
  evidenceStorageKey: string | null
  status: number
  resolvedAt: Date | null
  createTime: Date
}

export interface AfterSalesTaskVo {
  id: string
  accountId: string
  contactId: string | null
  siteId: string
  sourceOrderId: string
  fulfillmentBatchId: string
  taskType: number
  ownerId: string
  skuSummary: AfterSalesSkuSummaryItem[]
  status: number
  feedbackSummary: string | null
  nextContactAt: Date | null
  closedAt: Date | null
  createTime: Date
  issues?: AfterSalesIssueVo[]
}

export interface RecommendationRuleVo {
  id: string
  name: string
  triggerType: number
  sourceSkuIds: string[]
  targetSkuIds: string[]
  cycleDays: number | null
  reasonTemplate: string
  isEnabled: boolean
}

export interface SuppressionCheckResult {
  suppressed: boolean
  /** 拦截层级 1~5，未拦截为 null */
  layer: number | null
  code: string | null
  reason: string | null
}

export interface RecommendationCandidateVo {
  ruleId: string
  ruleName: string
  triggerType: number
  originOrderId: string
  siteId: string
  recommendedSkus: RecommendedSkuSnapshot[]
  reasonText: string
  suppression: SuppressionCheckResult
}

export interface RecommendationTaskVo {
  id: string
  accountId: string
  contactId: string
  siteId: string
  originOrderId: string | null
  ruleId: string | null
  recommendedSkus: RecommendedSkuSnapshot[]
  reasonText: string
  senderIdentityId: string | null
  emailSubject: string | null
  ownerId: string
  scheduledAt: Date | null
  mailMessageId: string | null
  status: number
  suppressionReason: string | null
  sentAt: Date | null
  repliedAt: Date | null
  createTime: Date
}

export interface RepurchaseAttributionVo {
  id: string
  repurchaseOpportunityId: string
  accountId: string
  originOrderId: string
  originRecommendationId: string | null
  activeSiteId: string
  attributionKind: number
  attributedAt: Date
}
