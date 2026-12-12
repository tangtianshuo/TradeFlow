/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点预览与发布域 DTO 集：预览令牌、发布联检、发布快照与回滚契约
 */
import { ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'

import type { PublishSnapshotPayload } from '../../cms.constants'
import type { SitePublishCheckItem } from '../site-publish-checker.registry'

export interface PreviewTokenVo {
  id: string
  siteId: string
  token: string
  expiresAt: Date
  revokedAt: Date | null
  createTime: Date
}

export interface PublishPrecheckResultVo {
  siteId: string
  passed: boolean
  blockingFailures: SitePublishCheckItem[]
  warnings: SitePublishCheckItem[]
  items: SitePublishCheckItem[]
}

export interface PublishReleaseVo {
  id: string
  siteId: string
  versionNo: number
  snapshotPayload: PublishSnapshotPayload
  releaseNote: string | null
  rollbackFromReleaseId: string | null
  status: number
  errorMessage: string | null
  publishedAt: Date | null
  createTime: Date
  updateTime: Date
}

export interface PublishTriggerResultVo {
  release: PublishReleaseVo
  outboxTaskId: string
  idempotencyKey: string
}

export class CreatePreviewTokenDto {
  @ApiPropertyOptional({ description: '有效分钟数（默认 30，最大 120）', default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '有效分钟数必须为整数' })
  @Min(1, { message: '有效分钟数不能小于 1' })
  @Max(120, { message: '有效分钟数不能超过 120' })
  ttlMinutes?: number
}

export class PublishPrecheckDto {
  @ApiPropertyOptional({ description: '是否跳过 Stage 1 邮箱路由联检（显式开关）', default: false })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: '跳过邮箱联检标识必须为布尔值' })
  skipMailRouteCheck?: boolean
}

export class PublishSiteDto extends PublishPrecheckDto {
  @ApiPropertyOptional({ description: '发布说明' })
  @IsOptional()
  @IsString({ message: '发布说明必须为字符串' })
  @MaxLength(255, { message: '发布说明不能超过 255 个字符' })
  releaseNote?: string
}

export class RollbackSiteDto {
  @ApiPropertyOptional({ description: '回滚说明' })
  @IsOptional()
  @IsString({ message: '回滚说明必须为字符串' })
  @MaxLength(255, { message: '回滚说明不能超过 255 个字符' })
  releaseNote?: string
}
