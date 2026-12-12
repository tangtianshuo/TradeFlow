/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件中心（mail）错误码常量表（模块段 007，700100000 ~ 700300000，覆盖子域 001~003）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * mail 模块（模块段 007）分域错误码。
 *
 * 子域划分：
 * - 001 邮箱路由
 * - 002 收发归档
 * - 003 群发抑制
 */
export const MailErrorCode = {
  // ===== 子域 001：邮箱路由 =====
  /** 物理邮箱配置不存在 */
  MAILBOX_NOT_EXISTS: new ErrorCode(700100000, '物理邮箱配置不存在'),
  /** 该邮箱账号已接入 */
  MAILBOX_EMAIL_DUPLICATE: new ErrorCode(700100001, '该邮箱账号已接入'),
  /** 收件地址或别名已被其他站点绑定 */
  MAIL_ROUTE_ADDRESS_CONFLICT: new ErrorCode(700100002, '收件地址或别名已被其他站点绑定'),
  /** 站点未配置可用的品牌发信身份 */
  SENDER_IDENTITY_NOT_EXISTS: new ErrorCode(700100003, '站点未配置可用的品牌发信身份'),

  // ===== 子域 002：收发归档 =====
  /** 邮件记录不存在 */
  MESSAGE_NOT_EXISTS: new ErrorCode(700200000, '邮件记录不存在'),
  /** 待归站记录不存在或已处理 */
  UNASSIGNED_MAIL_NOT_EXISTS: new ErrorCode(700200001, '待归站记录不存在或已处理'),
  /** 邮件已开始投递，无法取消 */
  MESSAGE_CANCEL_FORBIDDEN: new ErrorCode(700200002, '邮件已开始投递，无法取消'),
  /** 仅结果未知状态的邮件允许核查确认 */
  MESSAGE_UNKNOWN_STATUS_INVALID: new ErrorCode(700200003, '仅结果未知状态的邮件允许核查确认'),

  // ===== 子域 003：群发抑制 =====
  /** 独立群发通道不存在 */
  ESP_CHANNEL_NOT_EXISTS: new ErrorCode(700300000, '独立群发通道不存在'),
  /** 收件人位于退订或硬退信抑制名单 */
  RECIPIENT_SUPPRESSED: new ErrorCode(700300001, '收件人位于退订或硬退信抑制名单'),
  /** 群发回调签名验证失败 */
  ESP_WEBHOOK_SIGNATURE_INVALID: new ErrorCode(700300002, '群发回调签名验证失败'),
  /** 群发批次不存在 */
  CAMPAIGN_NOT_EXISTS: new ErrorCode(700300003, '群发批次不存在'),
  /** 群发批次已开始投递，无法取消 */
  CAMPAIGN_CANCEL_FORBIDDEN: new ErrorCode(700300004, '群发批次已开始投递，无法取消'),
  /** 抑制名单记录不存在 */
  SUPPRESSION_NOT_EXISTS: new ErrorCode(700300005, '抑制名单记录不存在'),
} as const
