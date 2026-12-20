/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工模块常量：任务状态机、触发源、事件类型、审批状态、Outbox 任务类型与服务账号约定
 */

/** 任务状态码（遵循数据库建表规约：状态存码不存串 smallint） */
export const AI_TASK_STATUS = {
  /** 草稿（已派单待领取） */
  DRAFT: 0,
  /** 规划中（worker 已领取，生成执行计划） */
  PLANNING: 1,
  /** 执行中（agent loop 步进） */
  RUNNING: 2,
  /** 待审批（触达不可逆动作或产出待采纳，冻结等待主人） */
  AWAITING_APPROVAL: 3,
  /** 已完成 */
  COMPLETED: 4,
  /** 已失败（超限熔断或异常） */
  FAILED: 5,
  /** 已取消（撤单 / 审批拒绝 / 审批超时） */
  CANCELLED: 6,
} as const

/** 任务状态机合法迁移表（非法迁移在 service 层拒绝） */
export const AI_TASK_TRANSITIONS: Record<number, readonly number[]> = {
  [AI_TASK_STATUS.DRAFT]: [AI_TASK_STATUS.PLANNING, AI_TASK_STATUS.CANCELLED],
  [AI_TASK_STATUS.PLANNING]: [AI_TASK_STATUS.RUNNING, AI_TASK_STATUS.FAILED],
  [AI_TASK_STATUS.RUNNING]: [
    AI_TASK_STATUS.AWAITING_APPROVAL,
    AI_TASK_STATUS.COMPLETED,
    AI_TASK_STATUS.FAILED,
  ],
  [AI_TASK_STATUS.AWAITING_APPROVAL]: [
    AI_TASK_STATUS.RUNNING,
    AI_TASK_STATUS.COMPLETED,
    AI_TASK_STATUS.CANCELLED,
  ],
}

/** 任务触发源 */
export const AI_TASK_TRIGGER = {
  /** 手动派单 */
  MANUAL: 0,
  /** 定时调度 */
  CRON: 1,
  /** 业务事件驱动（Outbox） */
  EVENT: 2,
} as const

/** 任务会话事件类型（append-only 事件流，回放数据源） */
export const AI_TASK_EVENT_TYPE = {
  /** 模型文本输出 */
  TEXT: 0,
  /** 工具调用（含调用名与入参） */
  TOOL_CALL: 1,
  /** 工具返回结果 */
  TOOL_RESULT: 2,
  /** 审批记录（冻结 / 决议） */
  APPROVAL: 3,
  /** 错误 */
  ERROR: 4,
  /** 系统事件（领取 / 熔断 / 归档等） */
  SYSTEM: 5,
} as const

/** 审批单状态 */
export const AI_APPROVAL_STATUS = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
  CANCELLED: 3,
  EXPIRED: 4,
} as const

/** AI 模块 Outbox 任务类型 */
export const AI_OUTBOX_TASKS = {
  /** 任务执行派发（payload.action = run | resume） */
  TASK_DISPATCH: 'ai.task.dispatch',
} as const

/** AI 服务账号用户名前缀（system_users.username，如 ai_inquiry_triage） */
export const AI_SERVICE_USERNAME_PREFIX = 'ai_'

/** AI 专属角色 code 前缀（system_roles.code，如 ai_worker:<workerId>） */
export const AI_SERVICE_ROLE_CODE_PREFIX = 'ai_worker:'

/** 单任务步数上限（agent loop 熔断） */
export const AI_TASK_STEP_LIMIT = 50

/** 审批等待超时（小时），超时自动取消并通知主人 */
export const AI_APPROVAL_TIMEOUT_HOURS = 24

/** 任务派单 Outbox 幂等键前缀 */
export const AI_TASK_RUN_KEY_PREFIX = 'ai-task:'

/** 会话类型（M1 仅单聊；群聊 M2 启用） */
export const AI_CONVERSATION_TYPE = {
  /** 单聊（user ↔ 1 worker） */
  SINGLE: 1,
  /** 群聊（user + N workers） */
  GROUP: 2,
} as const

/** 会话成员类型 */
export const AI_MEMBER_TYPE = {
  USER: 0,
  WORKER: 1,
} as const

/** 消息发送者类型 */
export const AI_MESSAGE_SENDER = {
  USER: 0,
  WORKER: 1,
  ROUTER: 2,
  SYSTEM: 3,
} as const

/** 消息内容类型 */
export const AI_MESSAGE_CONTENT_TYPE = {
  TEXT: 0,
  TASK_CARD: 1,
  APPROVAL: 2,
  NOTICE: 3,
} as const

/** 单聊轻对话步数上限（小型工具循环，非任务型多步） */
export const AI_CHAT_LIGHT_STEP_LIMIT = 6

/** 流通道 ticket 有效期（毫秒），一次性消费 */
export const AI_STREAM_TICKET_TTL_MS = 60_000

/** 审批动作快照 kind：任务产出收尾审批（阶段一） */
export const AI_APPROVAL_KIND_TASK_REPORT = 'task_report'
/** 审批动作快照 kind：代码脚本执行审批（阶段二·子阶段 A，执行前人审脚本全文） */
export const AI_APPROVAL_KIND_CODE_EXEC = 'code_execution'

/** 脚本内容长度上限（字符），超出即拒绝送审 */
export const AI_SCRIPT_MAX_CHARS = 64_000

/** 脚本语言白名单（沙箱侧同步钳制） */
export const AI_SCRIPT_LANGUAGES = ['bash', 'node'] as const
export type AiScriptLanguage = (typeof AI_SCRIPT_LANGUAGES)[number]

/** run_script 工具名（阶段二·子阶段 A 代码执行） */
export const AI_SCRIPT_TOOL_NAME = 'run_script'

/** 单技能随挂工具上限（防工具面膨胀，阶段二·子阶段 B） */
export const AI_SKILL_TOOLS_MAX = 8

/** 单父任务子任务数上限（长程编排，阶段二·子阶段 C） */
export const AI_ORCHESTRATION_MAX_CHILDREN = 8

/** MCP 协议版本支持列表（2025-06-18 为现行稳定版；协商失败以服务器最新版响应） */
export const AI_MCP_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26'] as const

/** MCP server 标识（initialize 握手 serverInfo 回执） */
export const AI_MCP_SERVER_INFO = { name: 'tradeflow-ai-mcp', version: '0.2.0' } as const
