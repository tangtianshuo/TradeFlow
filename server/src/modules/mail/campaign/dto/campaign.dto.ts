/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 授权群发域 DTO 与 VO：ESP 通道、群发批次创建与分页、抑制名单维护与 Webhook 回调载荷
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

export interface MailEspChannelVo {
  id: string
  name: string
  providerCode: string
  sendingDomain: string
  fromEmail: string
  replyToEmail: string
  dailyLimit: number
  isEnabled: boolean
  hasApiKey: boolean
  createTime?: number
}

export class MailCampaignPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '站点 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '批次状态：0排队 1投递中 2已完成 3已取消' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 2, 3], { message: 'status 仅支持 0/1/2/3' })
  status?: number

  @ApiPropertyOptional({ description: '关键词（主题）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string
}

export interface MailCampaignSendVo {
  id: string
  espChannelId: string
  espChannelName?: string
  sendingDomain?: string
  siteId: string
  siteName?: string
  subject: string
  templateHtml?: string
  filterCriteria: Record<string, unknown>
  status: number
  totalCount: number
  sentCount: number
  suppressedCount: number
  bouncedCount: number
  createTime: number
}

export class MailCampaignCreateDto {
  @ApiProperty({ description: 'ESP 通道 ID（仅独立子域名通道）' })
  @IsUUID('4', { message: 'espChannelId 必须为合法 UUID' })
  espChannelId: string

  @ApiProperty({ description: '归属站点 ID' })
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId: string

  @ApiProperty({ description: '群发主题' })
  @IsString({ message: 'subject 必须为字符串' })
  @MinLength(1, { message: '群发主题不能为空' })
  @MaxLength(500, { message: '群发主题长度不能超过 500' })
  subject: string

  @ApiProperty({ description: '群发 HTML 模板正文' })
  @IsString({ message: 'templateHtml 必须为字符串' })
  @MinLength(1, { message: '群发正文不能为空' })
  templateHtml: string

  @ApiPropertyOptional({ description: '显式收件人清单（去抑制名单后生成收件明细）', type: [String] })
  @IsOptional()
  @IsArray({ message: 'recipientEmails 必须为数组' })
  @ArrayMaxSize(5000, { message: '单批收件人不能超过 5000' })
  @IsEmail({}, { message: '收件人地址格式不正确', each: true })
  recipientEmails?: string[]

  @ApiPropertyOptional({ description: '收件人筛选条件快照（授权范围依据）' })
  @IsOptional()
  @IsObject({ message: 'filterCriteria 必须为对象' })
  filterCriteria?: Record<string, unknown>
}

export class MailSuppressionPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（邮箱地址）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string

  @ApiPropertyOptional({ description: '原因类型：1退订 2硬退信 3垃圾投诉 4明确拒绝' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 2, 3, 4], { message: 'reasonType 仅支持 1/2/3/4' })
  reasonType?: number
}

export interface MailSuppressionVo {
  id: string
  email: string
  reasonType: number
  sourceDetail: string | null
  suppressedAt: number
  createTime: number
}

export class MailSuppressionCreateDto {
  @ApiProperty({ description: '抑制邮箱地址' })
  @IsEmail({}, { message: 'email 邮箱格式不正确' })
  @MaxLength(180, { message: '邮箱地址长度不能超过 180' })
  email: string

  @ApiProperty({ description: '原因类型：1退订 2硬退信 3垃圾投诉 4明确拒绝' })
  @Type(() => Number)
  @IsIn([1, 2, 3, 4], { message: 'reasonType 仅支持 1/2/3/4' })
  reasonType: number

  @ApiPropertyOptional({ description: '来源明细' })
  @IsOptional()
  @IsString({ message: 'sourceDetail 必须为字符串' })
  @MaxLength(255, { message: '来源明细长度不能超过 255' })
  sourceDetail?: string
}

export interface MailEspWebhookResultVo {
  received: boolean
  duplicate?: boolean
}
