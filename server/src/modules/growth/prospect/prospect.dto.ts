/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 获客任务、企业池查询与人工复核参数
 */
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  IsDateString,
} from 'class-validator'

import { PageParamDto } from '../../../common/dto/page.dto'

export const SOURCES = ['ted', 'tavily', 'importyeti'] as const
export type Source = (typeof SOURCES)[number]
export const REVIEWS = ['pending', 'kept', 'ignored'] as const
export type Review = (typeof REVIEWS)[number]

export class RunDto {
  @IsUUID() siteId: string
  @IsUUID() requestId: string
  @IsOptional() @IsUUID() productId?: string
  @IsIn(SOURCES) source: Source
  @Matches(/^[A-Z]{3}$/) market: string
  @IsString() @Matches(/\S/) @MaxLength(150) term: string
  @IsInt() @Min(1) @Max(100) limit: number
  @IsInt() @Min(1) @Max(100) page: number
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) start?: string
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) end?: string
  @IsOptional() @IsBoolean() mainOnly?: boolean
  @IsOptional() @IsBoolean() confirmSpend?: boolean
}

export class SitePageDto extends PageParamDto {
  @IsUUID() siteId: string
}

export class PoolDto extends SitePageDto {
  @IsOptional() @IsUUID() runId?: string
  @IsOptional() @IsString() @MaxLength(100) keyword?: string
  @IsOptional() @IsIn(SOURCES) source?: Source
  @IsOptional() @IsIn(['buyer', 'winner', 'importer', 'website']) role?: string
  @IsOptional() @IsIn(REVIEWS) status?: Review
}

export class ReviewDto {
  @IsIn(REVIEWS) status: Review
  @IsString() @MaxLength(500) note: string
}

export class HunterDto {
  @IsUUID() requestId: string
  @IsString() @MaxLength(140) domain: string
  @IsOptional() @IsUUID() candidateId?: string
  @IsBoolean() confirmSpend: boolean
}

export class AcceptDto {
  @IsOptional() @IsString() @MaxLength(140) domain?: string
  @IsOptional() @IsUUID() candidateId?: string
}
