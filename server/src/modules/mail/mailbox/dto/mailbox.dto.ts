/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 物理邮箱域 DTO 与 VO：列表入参、创建/更新入参、连通性测试结果与出参白名单映射
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsEmail,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator'

export class MailboxListDto {
  @ApiPropertyOptional({ description: '关键词（名称或邮箱地址）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string

  @ApiPropertyOptional({ description: '健康状态：0待检 1正常 2凭据错 3限额或超时' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'healthStatus 必须为整数' })
  healthStatus?: number
}

export class MailboxSaveDto {
  @ApiProperty({ description: '邮箱展示名称' })
  @IsString({ message: 'name 必须为字符串' })
  @MinLength(1, { message: '邮箱名称不能为空' })
  @MaxLength(100, { message: '邮箱名称长度不能超过 100' })
  name: string

  @ApiProperty({ description: '邮箱地址' })
  @IsEmail({}, { message: 'emailAddress 邮箱格式不正确' })
  @MaxLength(160, { message: '邮箱地址长度不能超过 160' })
  emailAddress: string

  @ApiProperty({ description: 'IMAP 服务器地址' })
  @IsString({ message: 'imapHost 必须为字符串' })
  @MinLength(1, { message: 'IMAP 服务器地址不能为空' })
  @MaxLength(160, { message: 'IMAP 服务器地址长度不能超过 160' })
  imapHost: string

  @ApiProperty({ description: 'IMAP 端口', default: 993 })
  @Type(() => Number)
  @IsInt({ message: 'imapPort 必须为整数' })
  @Min(1, { message: 'imapPort 不能小于 1' })
  @Max(65535, { message: 'imapPort 不能超过 65535' })
  imapPort: number

  @ApiProperty({ description: 'IMAP 是否启用 TLS', default: true })
  @IsBoolean({ message: 'imapTls 必须为布尔值' })
  imapTls: boolean

  @ApiProperty({ description: 'SMTP 服务器地址' })
  @IsString({ message: 'smtpHost 必须为字符串' })
  @MinLength(1, { message: 'SMTP 服务器地址不能为空' })
  @MaxLength(160, { message: 'SMTP 服务器地址长度不能超过 160' })
  smtpHost: string

  @ApiProperty({ description: 'SMTP 端口', default: 465 })
  @Type(() => Number)
  @IsInt({ message: 'smtpPort 必须为整数' })
  @Min(1, { message: 'smtpPort 不能小于 1' })
  @Max(65535, { message: 'smtpPort 不能超过 65535' })
  smtpPort: number

  @ApiProperty({ description: 'SMTP 是否启用 TLS', default: true })
  @IsBoolean({ message: 'smtpTls 必须为布尔值' })
  smtpTls: boolean

  @ApiProperty({ description: '登录账号' })
  @IsString({ message: 'username 必须为字符串' })
  @MinLength(1, { message: '登录账号不能为空' })
  @MaxLength(160, { message: '登录账号长度不能超过 160' })
  username: string

  @ApiPropertyOptional({ description: '登录密码或 OAuth Token（仅写入/修改时传递，接口永不回显）' })
  @IsOptional()
  @IsString({ message: 'passwordOrToken 必须为字符串' })
  @MinLength(1, { message: '登录密码或令牌不能为空' })
  @MaxLength(500, { message: '登录密码或令牌长度不能超过 500' })
  passwordOrToken?: string

  @ApiProperty({ description: '是否同步外部客户端 Sent 文件夹', default: true })
  @IsBoolean({ message: 'syncSentEnabled 必须为布尔值' })
  syncSentEnabled: boolean

  @ApiProperty({ description: '首接回溯窗口天数', default: 7 })
  @Type(() => Number)
  @IsInt({ message: 'initialLookbackDays 必须为整数' })
  @Min(1, { message: 'initialLookbackDays 不能小于 1' })
  @Max(90, { message: 'initialLookbackDays 不能超过 90' })
  initialLookbackDays: number

  @ApiProperty({ description: '启用开关', default: true })
  @IsBoolean({ message: 'isEnabled 必须为布尔值' })
  isEnabled: boolean
}

/** 更新入参：全部字段可选，未提供的字段保持不变 */
export class MailboxUpdateDto {
  @ApiPropertyOptional({ description: '邮箱展示名称' })
  @IsOptional()
  @IsString({ message: 'name 必须为字符串' })
  @MinLength(1, { message: '邮箱名称不能为空' })
  @MaxLength(100, { message: '邮箱名称长度不能超过 100' })
  name?: string

  @ApiPropertyOptional({ description: '邮箱地址' })
  @IsOptional()
  @IsEmail({}, { message: 'emailAddress 邮箱格式不正确' })
  @MaxLength(160, { message: '邮箱地址长度不能超过 160' })
  emailAddress?: string

  @ApiPropertyOptional({ description: 'IMAP 服务器地址' })
  @IsOptional()
  @IsString({ message: 'imapHost 必须为字符串' })
  @MinLength(1, { message: 'IMAP 服务器地址不能为空' })
  @MaxLength(160, { message: 'IMAP 服务器地址长度不能超过 160' })
  imapHost?: string

  @ApiPropertyOptional({ description: 'IMAP 端口' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'imapPort 必须为整数' })
  @Min(1, { message: 'imapPort 不能小于 1' })
  @Max(65535, { message: 'imapPort 不能超过 65535' })
  imapPort?: number

  @ApiPropertyOptional({ description: 'IMAP 是否启用 TLS' })
  @IsOptional()
  @IsBoolean({ message: 'imapTls 必须为布尔值' })
  imapTls?: boolean

  @ApiPropertyOptional({ description: 'SMTP 服务器地址' })
  @IsOptional()
  @IsString({ message: 'smtpHost 必须为字符串' })
  @MinLength(1, { message: 'SMTP 服务器地址不能为空' })
  @MaxLength(160, { message: 'SMTP 服务器地址长度不能超过 160' })
  smtpHost?: string

  @ApiPropertyOptional({ description: 'SMTP 端口' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'smtpPort 必须为整数' })
  @Min(1, { message: 'smtpPort 不能小于 1' })
  @Max(65535, { message: 'smtpPort 不能超过 65535' })
  smtpPort?: number

  @ApiPropertyOptional({ description: 'SMTP 是否启用 TLS' })
  @IsOptional()
  @IsBoolean({ message: 'smtpTls 必须为布尔值' })
  smtpTls?: boolean

  @ApiPropertyOptional({ description: '登录账号' })
  @IsOptional()
  @IsString({ message: 'username 必须为字符串' })
  @MinLength(1, { message: '登录账号不能为空' })
  @MaxLength(160, { message: '登录账号长度不能超过 160' })
  username?: string

  @ApiPropertyOptional({ description: '登录密码或 OAuth Token（仅写入/修改时传递）' })
  @IsOptional()
  @IsString({ message: 'passwordOrToken 必须为字符串' })
  @MinLength(1, { message: '登录密码或令牌不能为空' })
  @MaxLength(500, { message: '登录密码或令牌长度不能超过 500' })
  passwordOrToken?: string

  @ApiPropertyOptional({ description: '是否同步外部客户端 Sent 文件夹' })
  @IsOptional()
  @IsBoolean({ message: 'syncSentEnabled 必须为布尔值' })
  syncSentEnabled?: boolean

  @ApiPropertyOptional({ description: '首接回溯窗口天数' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'initialLookbackDays 必须为整数' })
  @Min(1, { message: 'initialLookbackDays 不能小于 1' })
  @Max(90, { message: 'initialLookbackDays 不能超过 90' })
  initialLookbackDays?: number

  @ApiPropertyOptional({ description: '启用开关' })
  @IsOptional()
  @IsBoolean({ message: 'isEnabled 必须为布尔值' })
  isEnabled?: boolean
}

export interface MailMailboxVo {
  id: string
  name: string
  emailAddress: string
  imapHost: string
  imapPort: number
  imapTls: boolean
  smtpHost: string
  smtpPort: number
  smtpTls: boolean
  username: string
  /** 是否已配置加密凭据（接口永不回显明文） */
  hasCredentials: boolean
  syncSentEnabled: boolean
  initialLookbackDays: number
  healthStatus: number
  consecutiveErrors: number
  lastSyncedAt: number | null
  lastError: string | null
  isEnabled: boolean
  createTime: number
}

export interface MailMailboxTestResultVo {
  imapOk: boolean
  smtpOk: boolean
  imapMessage: string
  smtpMessage: string
}
