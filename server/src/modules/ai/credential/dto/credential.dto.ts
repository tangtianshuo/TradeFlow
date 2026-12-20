/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 凭据域 DTO 集：凭据录入（明文只进不回）、分页出参契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  IsInt,
  Min,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

/** AI 凭据出参（不含任何密文与明文） */
export interface CredentialVo {
  id: string
  workerId: string
  platform: string
  keyVersion: number
  createTime: Date
  updateTime: Date
}

export class CredentialPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '归属员工 ID' })
  @IsOptional()
  @IsUUID('all', { message: '员工 ID 格式不正确' })
  workerId?: string
}

export class CredentialCreateDto {
  @ApiProperty({ description: '归属员工 ID' })
  @IsUUID('all', { message: '员工 ID 格式不正确' })
  workerId: string

  @ApiProperty({ description: '平台标识（小写下划线，如 alibaba_intl）' })
  @IsString({ message: '平台标识必须为字符串' })
  @Matches(/^[a-z][a-z0-9_]{1,39}$/, { message: '平台标识必须为小写字母开头的下划线组合（2-40 位）' })
  platform: string

  @ApiProperty({ description: '凭据明文载荷（仅入库加密，响应与日志永不回显）' })
  @IsObject({ message: '凭据载荷必须为对象' })
  payload: Record<string, unknown>

  @ApiPropertyOptional({ description: '密钥版本（默认 1）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '密钥版本必须为整数' })
  @Min(1, { message: '密钥版本最小为 1' })
  keyVersion?: number
}

export class CredentialUpdateDto {
  @ApiProperty({ description: '凭据明文载荷（全量覆盖）' })
  @IsObject({ message: '凭据载荷必须为对象' })
  payload: Record<string, unknown>
}

/** 平台标识白名单占位：阶段三 computer use 启用后在此登记受支持平台 */
export const AI_CREDENTIAL_PLATFORMS = ['alibaba_intl', 'amazon_seller', 'whatsapp', 'made_in_china'] as const
