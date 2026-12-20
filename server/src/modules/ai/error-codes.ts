/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工（ai）模块错误码常量表（模块段 011，110010000 ~ 110050000）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * ai 模块（模块段 011）分域错误码。
 *
 * 子域划分：001 员工卡 / 002 任务 / 003 审批 / 004 凭据 / 005 执行器。
 */
export const AiErrorCode = {
  // ===== 子域 001：员工卡 =====
  /** AI 员工不存在 */
  WORKER_NOT_EXISTS: new ErrorCode(110010000, 'AI 员工不存在'),
  /** 主人用户不存在或已停用 */
  WORKER_OWNER_INVALID: new ErrorCode(110010001, '主人用户不存在或已停用'),
  /** 服务账号创建失败（账号名冲突） */
  WORKER_USERNAME_DUPLICATE: new ErrorCode(110010002, '服务账号名已存在，请调整员工名称'),
  /** 授权越出主人权限范围 */
  WORKER_GRANT_EXCEED_OWNER: new ErrorCode(110010003, '授权超出主人权限范围，不允许授予'),
  /** 员工已停用，不允许派单 */
  WORKER_DISABLED: new ErrorCode(110010004, 'AI 员工已停用，不允许派单'),
  /** 员工卡下存在未完成任务，不允许删除 */
  WORKER_TASK_IN_PROGRESS: new ErrorCode(110010005, '员工存在进行中任务，不允许删除'),

  // ===== 子域 002：任务 =====
  /** AI 任务不存在 */
  TASK_NOT_EXISTS: new ErrorCode(110020000, 'AI 任务不存在'),
  /** 当前任务状态不允许该操作 */
  TASK_STATUS_INVALID: new ErrorCode(110020001, '当前任务状态不允许该操作'),
  /** 派单归属员工与当前员工不一致 */
  TASK_WORKER_MISMATCH: new ErrorCode(110020002, '任务与 AI 员工不匹配'),

  // ===== 子域 003：审批 =====
  /** 审批单不存在 */
  APPROVAL_NOT_EXISTS: new ErrorCode(110030000, '审批单不存在'),
  /** 当前审批单不在待审状态 */
  APPROVAL_STATUS_INVALID: new ErrorCode(110030001, '审批单不在待审状态'),

  // ===== 子域 004：凭据 =====
  /** AI 凭据不存在 */
  CREDENTIAL_NOT_EXISTS: new ErrorCode(110040000, 'AI 凭据不存在'),
  /** 该平台凭据已存在 */
  CREDENTIAL_PLATFORM_DUPLICATE: new ErrorCode(110040001, '该平台凭据已存在'),
  /** 凭据解密失败 */
  CREDENTIAL_DECRYPT_FAILED: new ErrorCode(110040002, '凭据解密失败'),

  // ===== 子域 005：执行器 =====
  /** 模型配置不可用（未配置或已停用） */
  EXECUTOR_PROVIDER_INVALID: new ErrorCode(110050000, '模型配置不可用，请先在增长运营中配置 AI 模型'),
  /** 模型调用失败 */
  EXECUTOR_MODEL_FAILED: new ErrorCode(110050001, '模型调用失败'),
  /** 任务步数超出上限，已熔断 */
  EXECUTOR_STEP_EXCEEDED: new ErrorCode(110050002, '任务步数超出上限，已熔断'),
  /** 任务预算超出上限，已熔断 */
  EXECUTOR_BUDGET_EXCEEDED: new ErrorCode(110050003, '任务预算超出上限，已熔断'),
  /** 代码沙箱不可用（sidecar 未部署或不可达） */
  EXECUTOR_SANDBOX_UNAVAILABLE: new ErrorCode(110050004, '代码沙箱暂不可用'),
  /** 脚本内容超出长度上限 */
  EXECUTOR_SCRIPT_TOO_LARGE: new ErrorCode(110050005, '脚本内容超出长度上限'),

  // ===== 子域 006：会话 =====
  /** AI 会话不存在 */
  CONVERSATION_NOT_EXISTS: new ErrorCode(110060000, 'AI 会话不存在'),
  /** 单聊对象员工不可用（不存在或已停用） */
  CONVERSATION_WORKER_INVALID: new ErrorCode(110060001, '单聊对象员工不可用'),
  /** 仅会话所有者可在会话中发言 */
  CONVERSATION_NOT_OWNER: new ErrorCode(110060002, '仅会话所有者可在此会话发言'),
  /** 群聊至少需要两名 AI 员工成员 */
  CONVERSATION_GROUP_MIN_MEMBERS: new ErrorCode(110060003, '群聊至少需要两名 AI 员工成员'),
  /** 群聊成员中含不可用员工 */
  CONVERSATION_GROUP_MEMBER_INVALID: new ErrorCode(110060004, '群聊成员中含不可用员工'),

  // ===== 子域 007：消息 =====
  /** 消息内容不能为空 */
  MESSAGE_EMPTY: new ErrorCode(110070000, '消息内容不能为空'),
  /** 消息长度超出上限 */
  MESSAGE_TOO_LONG: new ErrorCode(110070001, '消息长度超出上限'),
  /** 员工月度用量已达预算上限 */
  CHAT_BUDGET_EXCEEDED: new ErrorCode(110070002, '员工月度用量已达预算上限'),

  // ===== 子域 008：路由 =====
  /** 路由决策失败且无可降级方案 */
  ROUTE_DECISION_FAILED: new ErrorCode(110080000, '路由决策失败，请重试或使用 @员工名 直接指定'),
  /** @ 提及的员工不在当前群聊中 */
  ROUTE_MENTION_NOT_MEMBER: new ErrorCode(110080001, '@ 提及的员工不在当前群聊中'),

  // ===== 子域 009：流通道 =====
  /** 流通道票据无效或已过期 */
  STREAM_TICKET_INVALID: new ErrorCode(110090000, '流通道票据无效或已过期'),
} as const
