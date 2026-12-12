/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知域 DTO 与出参 VO 契约（站内消息 / 企微配置 / 员工映射 / 测试推送 / 投递日志）
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../common/dto/page.dto'
import type { PageResult } from '../../../common/interfaces/page-result.interface'

/** 将 Query 字符串布尔值（'true'/'false'）规范化为 boolean */
function parseOptionalBoolean(value: unknown): unknown {
  if (value === 'true' || value === true)
    return true
  if (value === 'false' || value === false)
    return false
  return value
}

export interface InappMessageVo {
  id: string
  recipientUserId: string
  siteId: string | null
  eventType: string
  bizType: string
  bizId: string
  title: string
  summary: string
  deepLinkPath: string
  dueAt: Date | null
  isRead: boolean
  readAt: Date | null
  createTime: Date
}

export interface InappMessagePageVo extends PageResult<InappMessageVo> {
  unreadCount: number
}

export interface InappReadAllVo {
  affectedCount: number
}

export interface WecomConfigVo {
  id: string
  name: string
  corpId: string
  agentId: string
  secretMask: string
  hasSecret: boolean
  adminBaseUrl: string
  visibleScopeNote: string | null
  isEnabled: boolean
  healthStatus: number
  lastError: string | null
  createTime: Date
  updateTime: Date
}

export interface WecomUserMapVo {
  id: string
  userId: string
  username: string | null
  nickname: string | null
  userStatus: boolean | null
  wecomUserId: string
  verifyStatus: number
  lastVerifiedAt: Date | null
  createTime: Date
  updateTime: Date
}

export interface WecomTestSendVo {
  success: boolean
  deliveryLogId: string
  wecomUserId: string
  errcode: number
  errmsg: string
  msgid: string | null
}

export interface DeliveryLogVo {
  id: string
  inappMessageId: string | null
  recipientUserId: string
  wecomUserId: string | null
  eventType: string
  bizType: string
  bizId: string
  idempotencyKey: string
  status: number
  errorCode: string | null
  errorMessage: string | null
  sentAt: Date | null
  createTime: Date
}

export class InappMessagePageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '是否已读筛选' })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean({ message: '已读状态必须为布尔值' })
  isRead?: boolean

  @ApiPropertyOptional({ description: '事件类型筛选' })
  @IsOptional()
  @IsString({ message: '事件类型必须为字符串' })
  @MaxLength(48, { message: '事件类型不能超过 48 个字符' })
  eventType?: string

  @ApiPropertyOptional({ description: '业务类型筛选' })
  @IsOptional()
  @IsString({ message: '业务类型必须为字符串' })
  @MaxLength(32, { message: '业务类型不能超过 32 个字符' })
  bizType?: string
}

export class WecomConfigUpsertDto {
  @ApiProperty({ description: '渠道名称', example: 'TradeFlow 企业微信自建应用' })
  @IsString({ message: '渠道名称必须为字符串' })
  @IsNotEmpty({ message: '渠道名称不能为空' })
  @MaxLength(80, { message: '渠道名称不能超过 80 个字符' })
  name: string

  @ApiProperty({ description: '企业微信 CorpID' })
  @IsString({ message: 'CorpID 必须为字符串' })
  @IsNotEmpty({ message: '企业微信 CorpID 不能为空' })
  @MaxLength(80, { message: 'CorpID 不能超过 80 个字符' })
  corpId: string

  @ApiProperty({ description: '自建应用 AgentId' })
  @IsString({ message: 'AgentId 必须为字符串' })
  @IsNotEmpty({ message: '自建应用 AgentId 不能为空' })
  @MaxLength(32, { message: 'AgentId 不能超过 32 个字符' })
  agentId: string

  @ApiPropertyOptional({ description: '自建应用 Secret（首次配置必填，更新留空则保留原密文）' })
  @IsOptional()
  @IsString({ message: '应用 Secret 必须为字符串' })
  @MaxLength(512, { message: '应用 Secret 不能超过 512 个字符' })
  secret?: string

  @ApiProperty({ description: '后台访问域名（用于生成移动端鉴权深链）', example: 'https://admin.tradeflow.example.com' })
  @IsString({ message: '后台访问域名必须为字符串' })
  @IsNotEmpty({ message: '后台访问域名不能为空' })
  @IsUrl(
    { require_protocol: true, require_tld: false },
    { message: '后台访问域名格式不合法（需包含 http:// 或 https://）' },
  )
  @MaxLength(255, { message: '后台访问域名不能超过 255 个字符' })
  adminBaseUrl: string

  @ApiPropertyOptional({ description: '应用可见范围说明' })
  @IsOptional()
  @IsString({ message: '可见范围说明必须为字符串' })
  @MaxLength(255, { message: '可见范围说明不能超过 255 个字符' })
  visibleScopeNote?: string

  @ApiPropertyOptional({ description: '是否启用企业微信通道', default: true })
  @IsOptional()
  @IsBoolean({ message: '启用状态必须为布尔值' })
  isEnabled?: boolean
}

export class WecomUserMapQueryDto extends PageParamDto {
  @ApiPropertyOptional({ description: '按员工账号、昵称或企微 UserID 模糊查询' })
  @IsOptional()
  @IsString({ message: '搜索关键字必须为字符串' })
  @MaxLength(64, { message: '搜索关键字不能超过 64 个字符' })
  keyword?: string

  @ApiPropertyOptional({ description: '验证状态：0未测试 1已验证 2不在可见范围' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '验证状态必须为整数' })
  @IsIn([0, 1, 2], { message: '验证状态不合法' })
  verifyStatus?: number
}

export class WecomUserMapUpsertDto {
  @ApiProperty({ description: '企业微信通讯录成员 UserID', example: 'zhangsan' })
  @IsString({ message: '企业微信 UserID 必须为字符串' })
  @IsNotEmpty({ message: '企业微信 UserID 不能为空' })
  @MaxLength(64, { message: '企业微信 UserID 不能超过 64 个字符' })
  wecomUserId: string
}

export class WecomTestSendDto {
  @ApiProperty({ description: '目标员工系统用户 ID' })
  @IsUUID(undefined, { message: '目标员工用户 ID 格式不合法' })
  userId: string

  @ApiPropertyOptional({ description: '自定义测试说明（不得包含客户敏感信息）' })
  @IsOptional()
  @IsString({ message: '测试说明必须为字符串' })
  @MaxLength(200, { message: '测试说明不能超过 200 个字符' })
  message?: string
}

export class DeliveryLogPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '投递状态：0排队 1成功 2跳过 3未映射/停用 4失败' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '投递状态必须为整数' })
  @IsIn([0, 1, 2, 3, 4], { message: '投递状态不合法' })
  status?: number

  @ApiPropertyOptional({ description: '事件类型筛选' })
  @IsOptional()
  @IsString({ message: '事件类型必须为字符串' })
  @MaxLength(48, { message: '事件类型不能超过 48 个字符' })
  eventType?: string

  @ApiPropertyOptional({ description: '业务类型筛选' })
  @IsOptional()
  @IsString({ message: '业务类型必须为字符串' })
  @MaxLength(32, { message: '业务类型不能超过 32 个字符' })
  bizType?: string

  @ApiPropertyOptional({ description: '业务对象 ID 筛选' })
  @IsOptional()
  @IsUUID(undefined, { message: '业务对象 ID 格式不合法' })
  bizId?: string

  @ApiPropertyOptional({ description: '目标员工 ID 筛选' })
  @IsOptional()
  @IsUUID(undefined, { message: '目标员工 ID 格式不合法' })
  recipientUserId?: string
}
