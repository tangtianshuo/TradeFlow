/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 推广活动、追踪链接、归因汇总与公开引导点击采集 DTO 契约定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import {
  GROWTH_CAMPAIGN_CHANNELS,
  GROWTH_CAMPAIGN_STATUS,
  GROWTH_LEAD_CHANNEL_TYPES,
} from '../../growth.constants'

const CAMPAIGN_STATUS_VALUES = Object.values(GROWTH_CAMPAIGN_STATUS)

export interface CampaignVo {
  id: string
  siteId: string | null
  code: string
  name: string
  channel: string
  budgetAmount: number | null
  budgetCurrency: string
  startAt: Date | null
  endAt: Date | null
  status: number
  remark: string | null
  createTime: Date
  updateTime: Date
}

export interface TrackingLinkVo {
  id: string
  campaignId: string
  siteId: string
  linkCode: string
  label: string
  landingPath: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
  utmContent: string | null
  fullUrl: string
  createTime: Date
  updateTime: Date
}

export interface AttributionSummaryVo {
  totalLeadClicks: number
  uniqueVisitors: number
  verifiableLeadClicks: number
  unknownSourceClicks: number
  bySite: {
    siteId: string
    totalClicks: number
    verifiableClicks: number
    unknownSourceClicks: number
  }[]
  byCampaign: {
    campaignId: string | null
    campaignCode: string | null
    campaignName: string
    channel: string
    totalClicks: number
  }[]
  bySource: {
    source: string
    medium: string
    totalClicks: number
  }[]
  byChannelType: {
    channelType: string
    totalClicks: number
  }[]
}

export interface PublicLeadClickResultVo {
  recorded: true
  id: string
}

export class CampaignPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '所属站点 ID' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string

  @ApiPropertyOptional({ description: '状态：0草稿 1进行中 2已暂停 3已结束' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '活动状态必须为整数' })
  @IsIn(CAMPAIGN_STATUS_VALUES, { message: '活动状态取值不合法' })
  status?: number

  @ApiPropertyOptional({ description: '渠道类型' })
  @IsOptional()
  @IsString({ message: '渠道类型必须为字符串' })
  @IsIn(GROWTH_CAMPAIGN_CHANNELS, { message: '渠道类型取值不合法' })
  channel?: string

  @ApiPropertyOptional({ description: '关键字（匹配编码/名称）' })
  @IsOptional()
  @IsString({ message: '关键字必须为字符串' })
  @MaxLength(64, { message: '关键字长度不能超过 64' })
  keyword?: string
}

export class CampaignCreateDto {
  @ApiPropertyOptional({ description: '所属站点 ID（不传表示跨站全局活动，需 ALL 权限）' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string | null

  @ApiProperty({ description: '活动唯一编码' })
  @IsString({ message: '活动编码不能为空' })
  @MaxLength(64, { message: '活动编码长度不能超过 64' })
  code: string

  @ApiProperty({ description: '活动名称' })
  @IsString({ message: '活动名称不能为空' })
  @MaxLength(120, { message: '活动名称长度不能超过 120' })
  name: string

  @ApiProperty({ description: '渠道类型' })
  @IsString({ message: '渠道类型不能为空' })
  @IsIn(GROWTH_CAMPAIGN_CHANNELS, { message: '渠道类型取值不合法' })
  channel: string

  @ApiPropertyOptional({ description: '预算金额' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '预算金额最多保留两位小数' })
  @Min(0, { message: '预算金额不能为负数' })
  budgetAmount?: number | null

  @ApiPropertyOptional({ description: '预算币种', default: 'USD' })
  @IsOptional()
  @IsString({ message: '预算币种必须为字符串' })
  @MaxLength(8, { message: '预算币种长度不能超过 8' })
  budgetCurrency?: string

  @ApiPropertyOptional({ description: '活动开始时间（ISO8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '开始时间格式不正确' })
  startAt?: string | null

  @ApiPropertyOptional({ description: '活动结束时间（ISO8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '结束时间格式不正确' })
  endAt?: string | null

  @ApiPropertyOptional({ description: '状态：0草稿 1进行中 2已暂停 3已结束', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '活动状态必须为整数' })
  @IsIn(CAMPAIGN_STATUS_VALUES, { message: '活动状态取值不合法' })
  status?: number

  @ApiPropertyOptional({ description: '活动说明' })
  @IsOptional()
  @IsString({ message: '活动说明必须为字符串' })
  @MaxLength(500, { message: '活动说明长度不能超过 500' })
  remark?: string | null
}

export class CampaignUpdateDto {
  @ApiPropertyOptional({ description: '所属站点 ID' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string | null

  @ApiPropertyOptional({ description: '活动唯一编码' })
  @IsOptional()
  @IsString({ message: '活动编码必须为字符串' })
  @MaxLength(64, { message: '活动编码长度不能超过 64' })
  code?: string

  @ApiPropertyOptional({ description: '活动名称' })
  @IsOptional()
  @IsString({ message: '活动名称必须为字符串' })
  @MaxLength(120, { message: '活动名称长度不能超过 120' })
  name?: string

  @ApiPropertyOptional({ description: '渠道类型' })
  @IsOptional()
  @IsString({ message: '渠道类型必须为字符串' })
  @IsIn(GROWTH_CAMPAIGN_CHANNELS, { message: '渠道类型取值不合法' })
  channel?: string

  @ApiPropertyOptional({ description: '预算金额' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '预算金额最多保留两位小数' })
  @Min(0, { message: '预算金额不能为负数' })
  budgetAmount?: number | null

  @ApiPropertyOptional({ description: '预算币种' })
  @IsOptional()
  @IsString({ message: '预算币种必须为字符串' })
  @MaxLength(8, { message: '预算币种长度不能超过 8' })
  budgetCurrency?: string

  @ApiPropertyOptional({ description: '活动开始时间（ISO8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '开始时间格式不正确' })
  startAt?: string | null

  @ApiPropertyOptional({ description: '活动结束时间（ISO8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '结束时间格式不正确' })
  endAt?: string | null

  @ApiPropertyOptional({ description: '状态：0草稿 1进行中 2已暂停 3已结束' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '活动状态必须为整数' })
  @IsIn(CAMPAIGN_STATUS_VALUES, { message: '活动状态取值不合法' })
  status?: number

  @ApiPropertyOptional({ description: '活动说明' })
  @IsOptional()
  @IsString({ message: '活动说明必须为字符串' })
  @MaxLength(500, { message: '活动说明长度不能超过 500' })
  remark?: string | null
}

export class TrackingLinkPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '所属活动 ID' })
  @IsOptional()
  @IsUUID('all', { message: '活动 ID 格式不正确' })
  campaignId?: string

  @ApiPropertyOptional({ description: '目标站点 ID' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string

  @ApiPropertyOptional({ description: '关键字（匹配链接码/用途备注/UTM）' })
  @IsOptional()
  @IsString({ message: '关键字必须为字符串' })
  @MaxLength(64, { message: '关键字长度不能超过 64' })
  keyword?: string
}

export class TrackingLinkCreateDto {
  @ApiProperty({ description: '所属活动 ID' })
  @IsUUID('all', { message: '活动 ID 格式不正确' })
  campaignId: string

  @ApiProperty({ description: '目标站点 ID' })
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId: string

  @ApiProperty({ description: '链接用途备注' })
  @IsString({ message: '链接用途备注不能为空' })
  @MaxLength(120, { message: '链接用途备注长度不能超过 120' })
  label: string

  @ApiPropertyOptional({ description: '站内相对落地路径', default: '/' })
  @IsOptional()
  @IsString({ message: '落地页路径必须为字符串' })
  @MaxLength(255, { message: '落地页路径长度不能超过 255' })
  landingPath?: string

  @ApiProperty({ description: 'UTM 来源（utm_source）' })
  @IsString({ message: 'utm_source 不能为空' })
  @MaxLength(80, { message: 'utm_source 长度不能超过 80' })
  utmSource: string

  @ApiProperty({ description: 'UTM 媒介（utm_medium）' })
  @IsString({ message: 'utm_medium 不能为空' })
  @MaxLength(80, { message: 'utm_medium 长度不能超过 80' })
  utmMedium: string

  @ApiProperty({ description: 'UTM 活动名（utm_campaign）' })
  @IsString({ message: 'utm_campaign 不能为空' })
  @MaxLength(120, { message: 'utm_campaign 长度不能超过 120' })
  utmCampaign: string

  @ApiPropertyOptional({ description: 'UTM 内容标识（utm_content）' })
  @IsOptional()
  @IsString({ message: 'utm_content 必须为字符串' })
  @MaxLength(120, { message: 'utm_content 长度不能超过 120' })
  utmContent?: string | null

  @ApiPropertyOptional({ description: '可选自定义追踪编码 tf_cid（默认自动生成）' })
  @IsOptional()
  @IsString({ message: '追踪编码必须为字符串' })
  @MaxLength(32, { message: '追踪编码长度不能超过 32' })
  linkCode?: string
}

export class AttributionSummaryQueryDto {
  @ApiPropertyOptional({ description: '站点 ID' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string

  @ApiPropertyOptional({ description: '活动 ID' })
  @IsOptional()
  @IsUUID('all', { message: '活动 ID 格式不正确' })
  campaignId?: string

  @ApiPropertyOptional({ description: '统计开始时间（ISO8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '开始时间格式不正确' })
  startAt?: string

  @ApiPropertyOptional({ description: '统计结束时间（ISO8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '结束时间格式不正确' })
  endAt?: string
}

export class PublicLeadClickDto {
  @ApiProperty({ description: '所在独立站 ID' })
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId: string

  @ApiProperty({ description: '引导类型：whatsapp / mailto / wechat_qr' })
  @IsString({ message: '引导类型不能为空' })
  @IsIn(GROWTH_LEAD_CHANNEL_TYPES, { message: '不支持的引导入口类型' })
  channelType: string

  @ApiProperty({ description: '点击发生页面 URL' })
  @IsString({ message: '页面 URL 不能为空' })
  @MaxLength(500, { message: '页面 URL 长度不能超过 500' })
  pageUrl: string

  @ApiPropertyOptional({ description: '命中的追踪链接编码 tf_cid' })
  @IsOptional()
  @IsString({ message: 'tf_cid 必须为字符串' })
  @MaxLength(32, { message: 'tf_cid 长度不能超过 32' })
  tfCid?: string

  @ApiPropertyOptional({ description: 'UTM 与点击 ID 快照（白名单过滤）' })
  @IsOptional()
  @IsObject({ message: 'utmSnapshot 必须为对象' })
  utmSnapshot?: Record<string, unknown>

  @ApiPropertyOptional({ description: '匿名访客指纹哈希' })
  @IsOptional()
  @IsString({ message: '访客指纹必须为字符串' })
  @MaxLength(64, { message: '访客指纹长度不能超过 64' })
  visitorHash?: string

  @ApiPropertyOptional({ description: '事件发生时刻（ISO8601，默认服务端当前时间）' })
  @IsOptional()
  @IsISO8601({}, { message: '事件发生时刻格式不正确' })
  occurredAt?: string
}
