/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 收件路由与品牌发信身份域 DTO 与 VO：清单批量绑定、冲突明细、发信身份创建与出参映射
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator'

export class MailRouteListDto {
  @ApiPropertyOptional({ description: '物理邮箱 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'mailboxId 必须为合法 UUID' })
  mailboxId?: string

  @ApiPropertyOptional({ description: '站点 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string
}

export class MailRouteBindItemDto {
  @ApiProperty({ description: '物理邮箱 ID' })
  @IsUUID('4', { message: 'mailboxId 必须为合法 UUID' })
  mailboxId: string

  @ApiProperty({ description: '归属站点 ID' })
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId: string

  @ApiProperty({ description: '可信收件地址或别名' })
  @IsEmail({}, { message: 'recipientAddress 邮箱格式不正确' })
  @MaxLength(160, { message: '收件地址长度不能超过 160' })
  recipientAddress: string

  @ApiProperty({ description: '路由类型：1=独立主箱，2=共箱别名' })
  @Type(() => Number)
  @IsIn([1, 2], { message: 'routeType 仅支持 1（独立主箱）或 2（共箱别名）' })
  routeType: number

  @ApiPropertyOptional({ description: '归站默认负责人用户 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'defaultOwnerId 必须为合法 UUID' })
  defaultOwnerId?: string

  @ApiPropertyOptional({ description: '启用开关', default: true })
  @IsOptional()
  @IsBoolean({ message: 'isEnabled 必须为布尔值' })
  isEnabled?: boolean
}

export class MailRouteBatchBindDto {
  @ApiProperty({ description: '批量绑定清单', type: [MailRouteBindItemDto] })
  @IsArray({ message: 'items 必须为数组' })
  @ArrayMaxSize(200, { message: '单次批量绑定不能超过 200 条' })
  @ValidateNested({ each: true })
  @Type(() => MailRouteBindItemDto)
  items: MailRouteBindItemDto[]
}

export interface MailRouteConflictVo {
  recipientAddress: string
  conflictSiteName: string
  reason: string
}

export interface MailRouteBatchBindResultVo {
  boundCount: number
  conflicts: MailRouteConflictVo[]
}

export interface MailRouteRuleVo {
  id: string
  mailboxId: string
  mailboxEmail?: string
  siteId: string
  siteName?: string
  recipientAddress: string
  routeType: number
  defaultOwnerId: string | null
  defaultOwnerName?: string | null
  isEnabled: boolean
  createTime: number
}

export class MailSenderIdentityListDto {
  @ApiPropertyOptional({ description: '站点 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '物理邮箱 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'mailboxId 必须为合法 UUID' })
  mailboxId?: string
}

export class MailSenderIdentityCreateDto {
  @ApiProperty({ description: '归属站点 ID' })
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId: string

  @ApiProperty({ description: '经手物理邮箱 ID' })
  @IsUUID('4', { message: 'mailboxId 必须为合法 UUID' })
  mailboxId: string

  @ApiProperty({ description: '对外展示名称' })
  @IsString({ message: 'displayName 必须为字符串' })
  @MinLength(1, { message: '展示名称不能为空' })
  @MaxLength(100, { message: '展示名称长度不能超过 100' })
  displayName: string

  @ApiProperty({ description: 'From 地址' })
  @IsEmail({}, { message: 'fromEmail 邮箱格式不正确' })
  @MaxLength(160, { message: 'From 地址长度不能超过 160' })
  fromEmail: string

  @ApiProperty({ description: 'Reply-To 地址' })
  @IsEmail({}, { message: 'replyToEmail 邮箱格式不正确' })
  @MaxLength(160, { message: 'Reply-To 地址长度不能超过 160' })
  replyToEmail: string

  @ApiPropertyOptional({ description: '是否站点默认发信身份', default: false })
  @IsOptional()
  @IsBoolean({ message: 'isDefault 必须为布尔值' })
  isDefault?: boolean
}

export interface MailSenderIdentityVo {
  id: string
  siteId: string
  siteName?: string
  mailboxId: string
  mailboxEmail?: string
  displayName: string
  fromEmail: string
  replyToEmail: string
  isDefault: boolean
  isVerified: boolean
  createTime: number
}
