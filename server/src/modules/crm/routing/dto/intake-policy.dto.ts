/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 站点单人直通受理、AI 跟单专员协同策略与四维投产就绪度联检 DTO 与 VO 定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator'

import type { CrmAutoReceiptTemplateI18n } from '../../crm.constants'

export class AutoReceiptLocaleTemplateDto {
  @ApiProperty({ description: '买家自动收件确认回执邮件主题' })
  @IsString({ message: '回执邮件主题必须为字符串' })
  @MaxLength(200, { message: '回执邮件主题长度不能超过 200' })
  subject: string

  @ApiProperty({ description: '买家自动收件确认回执 HTML 正文' })
  @IsString({ message: '回执邮件正文必须为字符串' })
  @MaxLength(10000, { message: '回执邮件正文长度不能超过 10000' })
  bodyHtml: string
}

export class AutoReceiptTemplateI18nDto {
  @ApiPropertyOptional({ description: '英文回执模板', type: AutoReceiptLocaleTemplateDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AutoReceiptLocaleTemplateDto)
  en?: AutoReceiptLocaleTemplateDto

  @ApiPropertyOptional({ description: '简体中文回执模板', type: AutoReceiptLocaleTemplateDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AutoReceiptLocaleTemplateDto)
  'zh-CN'?: AutoReceiptLocaleTemplateDto
}

export class SiteIntakePolicyUpsertDto {
  @ApiProperty({ description: '是否启用单人直通免认领' })
  @IsBoolean({ message: 'directAssignEnabled 必须为布尔值' })
  directAssignEnabled: boolean

  @ApiPropertyOptional({ description: '直通默认负责人用户 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'directOwnerId 必须为合法 UUID' })
  directOwnerId?: string | null

  @ApiProperty({ description: '是否启用新询盘 AI 自动预审草拟' })
  @IsBoolean({ message: 'aiTriageEnabled 必须为布尔值' })
  aiTriageEnabled: boolean

  @ApiPropertyOptional({ description: '绑定的 AI 外贸跟单专员员工卡 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'aiWorkerId 必须为合法 UUID' })
  aiWorkerId?: string | null

  @ApiPropertyOptional({ description: '含明确 SKU/数量询盘是否允许 AI 自动创建草稿报价单', default: true })
  @IsOptional()
  @IsBoolean({ message: 'autoQuoteDraftEnabled 必须为布尔值' })
  autoQuoteDraftEnabled?: boolean

  @ApiPropertyOptional({ description: '独立站表单提交是否发送固定模板买家确认回执', default: false })
  @IsOptional()
  @IsBoolean({ message: 'autoReceiptEnabled 必须为布尔值' })
  autoReceiptEnabled?: boolean

  @ApiPropertyOptional({ description: '指定回执发信身份 ID（缺省取该站默认品牌发信身份）' })
  @IsOptional()
  @IsUUID('4', { message: 'autoReceiptSenderIdentityId 必须为合法 UUID' })
  autoReceiptSenderIdentityId?: string | null

  @ApiPropertyOptional({ description: '双语固定回执主题与正文模板配置' })
  @IsOptional()
  @IsObject({ message: 'autoReceiptTemplateI18n 必须为对象' })
  autoReceiptTemplateI18n?: CrmAutoReceiptTemplateI18n
}

export class BootstrapAiWorkerDto {
  @ApiPropertyOptional({ description: '是否一键绑定至当前可访问的全部独立站策略', default: false })
  @IsOptional()
  @IsBoolean({ message: 'bindAllSites 必须为布尔值' })
  bindAllSites?: boolean

  @ApiPropertyOptional({ description: '指定需要绑定的独立站 ID 数组', type: [String] })
  @IsOptional()
  @IsArray({ message: 'siteIds 必须为数组' })
  @IsUUID('4', { each: true, message: 'siteIds 元素必须为合法 UUID' })
  siteIds?: string[]

  @ApiPropertyOptional({ description: '绑定站点时是否同步开启单人直通归属当前主理人', default: false })
  @IsOptional()
  @IsBoolean({ message: 'enableDirectAssign 必须为布尔值' })
  enableDirectAssign?: boolean

  @ApiPropertyOptional({ description: '绑定站点时是否同步开启新询盘 AI 自动预审', default: true })
  @IsOptional()
  @IsBoolean({ message: 'enableAiTriage 必须为布尔值' })
  enableAiTriage?: boolean
}

export interface SiteIntakeReadinessDetailVo {
  ready: boolean
  status: 'ready' | 'optional_off' | 'blocked'
  message: string
}

export interface SiteIntakeReadinessVo {
  siteReady: boolean
  directOwnerReady: boolean
  brandMailReady: boolean
  aiWorkerReady: boolean
  allReady: boolean
  pillars: {
    site: SiteIntakeReadinessDetailVo
    directOwner: SiteIntakeReadinessDetailVo
    brandMail: SiteIntakeReadinessDetailVo & {
      routeBound: boolean
      mailboxHealthy: boolean
      defaultSenderReady: boolean
      senderEmail: string | null
    }
    aiWorker: SiteIntakeReadinessDetailVo & {
      providerReady: boolean
      workerName: string | null
      missingPermissions: string[]
    }
  }
}

export interface SiteIntakePolicyVo {
  siteId: string
  siteCode: string
  siteName: string
  siteStatus: number
  publishedReleaseId: string | null
  directAssignEnabled: boolean
  directOwnerId: string | null
  directOwnerName: string | null
  aiTriageEnabled: boolean
  aiWorkerId: string | null
  aiWorkerName: string | null
  autoQuoteDraftEnabled: boolean
  autoReceiptEnabled: boolean
  autoReceiptSenderIdentityId: string | null
  autoReceiptTemplateI18n: CrmAutoReceiptTemplateI18n
  readiness: SiteIntakeReadinessVo
}

export interface BootstrapAiWorkerResultVo {
  workerId: string
  workerName: string
  skillId: string
  grantedPermissions: string[]
  boundSiteIds: string[]
}
