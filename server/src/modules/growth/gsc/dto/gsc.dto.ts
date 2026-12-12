/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: GSC 站点授权连接、页面聚合指标查询与 SEO 优化待办 DTO 契约定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import {
  GROWTH_GSC_AUTH_TYPE,
  GROWTH_SEO_ISSUE_TYPE,
  GROWTH_SEO_SEVERITY,
  GROWTH_SEO_TODO_STATUS,
} from '../../growth.constants'

const GSC_AUTH_TYPE_VALUES = Object.values(GROWTH_GSC_AUTH_TYPE)
const SEO_ISSUE_TYPE_VALUES = Object.values(GROWTH_SEO_ISSUE_TYPE)
const SEO_SEVERITY_VALUES = Object.values(GROWTH_SEO_SEVERITY)
const SEO_TODO_STATUS_VALUES = Object.values(GROWTH_SEO_TODO_STATUS)

export interface GscConnectionVo {
  id: string
  siteId: string
  propertyUri: string
  authType: number
  hasCredentials: boolean
  syncStatus: number
  lastSyncedAt: Date | null
  lastSyncDate: string | null
  lastError: string | null
  isEnabled: boolean
  createTime: Date
  updateTime: Date
}

export interface GscSyncEnqueueVo {
  taskId: string
  siteId: string
  connectionId: string
  idempotencyKey: string
  deduplicated: boolean
}

export interface GscPageMetricVo {
  id: string
  siteId: string
  connectionId: string
  metricDate: string
  pageUrl: string
  impressions: number
  clicks: number
  ctr: number
  avgPosition: number
  indexStatus: string | null
  createTime: Date
  updateTime: Date
}

export interface SeoTodoVo {
  id: string
  siteId: string
  connectionId: string
  pageUrl: string
  issueType: number
  severity: number
  summary: string
  metricsSnapshot: Record<string, unknown>
  assigneeId: string | null
  status: number
  resolvedAt: Date | null
  createTime: Date
  updateTime: Date
}

export class GscConnectionListQueryDto {
  @ApiPropertyOptional({ description: '站点 ID' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string
}

export class GscConnectionUpsertDto {
  @ApiProperty({ description: 'GSC Property URI（如 sc-domain:brand.com）' })
  @IsString({ message: 'Property URI 不能为空' })
  @MaxLength(255, { message: 'Property URI 长度不能超过 255' })
  propertyUri: string

  @ApiPropertyOptional({ description: '授权类型：1=OAuth Refresh Token，2=Service Account JSON', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '授权类型必须为整数' })
  @IsIn(GSC_AUTH_TYPE_VALUES, { message: '授权类型取值不合法' })
  authType?: number

  @ApiPropertyOptional({ description: '明文 OAuth Refresh Token 或 Service Account JSON（首次创建必填，只写不回显）' })
  @IsOptional()
  @IsString({ message: '凭据内容必须为字符串' })
  @MaxLength(20000, { message: '凭据内容长度不能超过 20000' })
  credentials?: string

  @ApiPropertyOptional({ description: '是否启用定期同步', default: true })
  @IsOptional()
  @IsBoolean({ message: 'isEnabled 必须为布尔值' })
  isEnabled?: boolean
}

export class GscSyncTriggerDto {
  @ApiPropertyOptional({ description: '同步开始日期（YYYY-MM-DD）' })
  @IsOptional()
  @IsISO8601({}, { message: '开始日期格式不正确' })
  startDate?: string

  @ApiPropertyOptional({ description: '同步结束日期（YYYY-MM-DD）' })
  @IsOptional()
  @IsISO8601({}, { message: '结束日期格式不正确' })
  endDate?: string
}

export class GscMetricsPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '站点 ID' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string

  @ApiPropertyOptional({ description: '开始日期（YYYY-MM-DD）' })
  @IsOptional()
  @IsISO8601({}, { message: '开始日期格式不正确' })
  startDate?: string

  @ApiPropertyOptional({ description: '结束日期（YYYY-MM-DD）' })
  @IsOptional()
  @IsISO8601({}, { message: '结束日期格式不正确' })
  endDate?: string

  @ApiPropertyOptional({ description: '页面 URL 关键字' })
  @IsOptional()
  @IsString({ message: '页面 URL 关键字必须为字符串' })
  @MaxLength(255, { message: '页面 URL 关键字长度不能超过 255' })
  pageUrl?: string
}

export class SeoTodoPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '站点 ID' })
  @IsOptional()
  @IsUUID('all', { message: '站点 ID 格式不正确' })
  siteId?: string

  @ApiPropertyOptional({ description: '状态：0待处理 1处理中 2已完成 3已忽略' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '待办状态必须为整数' })
  @IsIn(SEO_TODO_STATUS_VALUES, { message: '待办状态取值不合法' })
  status?: number

  @ApiPropertyOptional({ description: '问题类型：1高展现低CTR 2排名下滑 3索引异常' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '问题类型必须为整数' })
  @IsIn(SEO_ISSUE_TYPE_VALUES, { message: '问题类型取值不合法' })
  issueType?: number

  @ApiPropertyOptional({ description: '严重程度：1高 2中 3低' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '严重程度必须为整数' })
  @IsIn(SEO_SEVERITY_VALUES, { message: '严重程度取值不合法' })
  severity?: number

  @ApiPropertyOptional({ description: '责任人 ID' })
  @IsOptional()
  @IsUUID('all', { message: '责任人 ID 格式不正确' })
  assigneeId?: string

  @ApiPropertyOptional({ description: '关键字（匹配页面 URL 或摘要）' })
  @IsOptional()
  @IsString({ message: '关键字必须为字符串' })
  @MaxLength(120, { message: '关键字长度不能超过 120' })
  keyword?: string
}

export class SeoTodoUpdateDto {
  @ApiPropertyOptional({ description: '责任人 ID（传 null 清除分派）' })
  @IsOptional()
  @IsUUID('all', { message: '责任人 ID 格式不正确' })
  assigneeId?: string | null

  @ApiPropertyOptional({ description: '状态：0待处理 1处理中 2已完成 3已忽略' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '待办状态必须为整数' })
  @IsIn(SEO_TODO_STATUS_VALUES, { message: '待办状态取值不合法' })
  status?: number

  @ApiPropertyOptional({ description: '问题描述补充说明' })
  @IsOptional()
  @IsString({ message: '问题描述必须为字符串' })
  @MaxLength(500, { message: '问题描述长度不能超过 500' })
  summary?: string
}
