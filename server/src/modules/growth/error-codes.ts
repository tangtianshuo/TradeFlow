/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（growth）错误码常量表（模块段 005，500100000 ~ 500400003）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * growth 模块（模块段 005）分域错误码。
 *
 * 子域划分：001 活动与链接 / 002 AI 草稿 / 003 GSC 与待办 / 004 获客看板。
 */
export const GrowthErrorCode = {
  // ===== 子域 001：活动与链接 =====
  /** 推广活动不存在 */
  CAMPAIGN_NOT_EXISTS: new ErrorCode(500100000, '推广活动不存在'),
  /** 推广活动编码已存在 */
  CAMPAIGN_CODE_DUPLICATE: new ErrorCode(500100001, '推广活动编码已存在'),
  /** 落地页路径不合法 */
  TRACKING_LINK_LANDING_INVALID: new ErrorCode(500100002, '落地页路径不合法'),

  // ===== 子域 002：AI 草稿 =====
  /** AI 模型配置不存在 */
  AI_PROVIDER_NOT_EXISTS: new ErrorCode(500200000, 'AI 模型配置不存在'),
  /** AI 文案草稿不存在 */
  AI_DRAFT_NOT_EXISTS: new ErrorCode(500200001, 'AI 文案草稿不存在'),
  /** 草稿正文为空，无法采纳应用 */
  AI_DRAFT_APPLY_EMPTY: new ErrorCode(500200002, '草稿正文为空，无法采纳应用'),
  /** 当前草稿状态不允许此操作 */
  AI_DRAFT_STATUS_INVALID: new ErrorCode(500200003, '当前草稿状态不允许此操作'),

  // ===== 子域 003：GSC 与待办 =====
  /** 站点未配置 GSC 连接 */
  GSC_CONNECTION_NOT_EXISTS: new ErrorCode(500300000, '站点未配置 GSC 连接'),
  /** GSC 数据拉取失败 */
  GSC_SYNC_FAILED: new ErrorCode(500300001, 'GSC 数据拉取失败'),
  /** SEO 优化待办不存在 */
  SEO_TODO_NOT_EXISTS: new ErrorCode(500300002, 'SEO 优化待办不存在'),

  // ===== 子域 004：获客看板 =====
  /** 数据开放平台凭据未配置，获客看板不可用 */
  BOARD_DATAHUB_NOT_CONFIGURED: new ErrorCode(500400000, '数据开放平台凭据未配置，获客看板不可用'),
  /** 看板数据来源不在准入清单或已停用 */
  BOARD_SOURCE_UNKNOWN: new ErrorCode(500400001, '看板数据来源不在准入清单或已停用'),
  /** 看板同步窗口参数非法（开始日期晚于结束日期） */
  BOARD_WINDOW_INVALID: new ErrorCode(500400002, '看板同步窗口参数非法（开始日期晚于结束日期）'),
  /** 明细实时检索暂不可用（平台限流或故障） */
  BOARD_DRILL_UNAVAILABLE: new ErrorCode(500400003, '明细实时检索暂不可用（平台限流或故障），请稍后重试'),
} as const
