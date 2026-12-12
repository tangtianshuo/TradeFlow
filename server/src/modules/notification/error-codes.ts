/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知（notification）错误码常量表（模块段 009，900100000 ~ 900200003）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * notification 模块（模块段 009）分域错误码。
 *
 * 子域划分：001 站内消息 / 002 企微渠道。
 */
export const NotificationErrorCode = {
  // ===== 子域 001：站内消息 =====
  /** 站内通知消息不存在 */
  INAPP_MESSAGE_NOT_EXISTS: new ErrorCode(900100000, '站内通知消息不存在'),

  // ===== 子域 002：企微渠道 =====
  /** 尚未配置企业微信自建应用 */
  WECOM_CONFIG_NOT_EXISTS: new ErrorCode(900200000, '尚未配置企业微信自建应用'),
  /** 目标员工未映射企业微信 UserID */
  WECOM_USER_MAP_NOT_EXISTS: new ErrorCode(900200001, '目标员工未映射企业微信 UserID'),
  /** 该企业微信 UserID 已被其他账号绑定 */
  WECOM_USER_ID_DUPLICATE: new ErrorCode(900200002, '该企业微信 UserID 已被其他账号绑定'),
  /** 企业微信测试消息发送失败 */
  WECOM_TEST_SEND_FAILED: new ErrorCode(900200003, '企业微信测试消息发送失败'),
} as const
