/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工（ai）模块权限点代码注册表（共 10 项，接入方式见 docs/指南/新模块接入指南.md）
 */
import type { PermissionPoint } from '../system/permissions'

/**
 * ai 模块权限点常量：Controller 与业务校验统一引用常量而非裸字符串。
 */
export const AI_PERMISSION_CODES = {
  WORKER_QUERY: 'ai:worker:query',
  WORKER_SAVE: 'ai:worker:save',
  WORKER_DELETE: 'ai:worker:delete',
  WORKER_GRANT: 'ai:worker:grant',
  TASK_QUERY: 'ai:task:query',
  TASK_CREATE: 'ai:task:create',
  TASK_CANCEL: 'ai:task:cancel',
  APPROVAL_QUERY: 'ai:approval:query',
  APPROVAL_HANDLE: 'ai:approval:handle',
  CREDENTIAL_MANAGE: 'ai:credential:manage',
  CHAT_QUERY: 'ai:chat:query',
  CHAT_SEND: 'ai:chat:send',
  SKILL_MANAGE: 'ai:skill:manage',
} as const

/** ai 模块注册名（权限串首段须与之相等，注册表启动期校验） */
export const AI_MODULE_NAME = 'ai'

/** ai 模块全量权限点清单（13 项） */
export const AI_PERMISSIONS: readonly PermissionPoint[] = [
  { code: AI_PERMISSION_CODES.WORKER_QUERY, label: 'AI 员工查询' },
  { code: AI_PERMISSION_CODES.WORKER_SAVE, label: 'AI 员工新增编辑' },
  { code: AI_PERMISSION_CODES.WORKER_DELETE, label: 'AI 员工删除' },
  { code: AI_PERMISSION_CODES.WORKER_GRANT, label: 'AI 员工授权' },
  { code: AI_PERMISSION_CODES.TASK_QUERY, label: 'AI 任务查询' },
  { code: AI_PERMISSION_CODES.TASK_CREATE, label: 'AI 任务派单' },
  { code: AI_PERMISSION_CODES.TASK_CANCEL, label: 'AI 任务撤单' },
  { code: AI_PERMISSION_CODES.APPROVAL_QUERY, label: 'AI 审批查询' },
  { code: AI_PERMISSION_CODES.APPROVAL_HANDLE, label: 'AI 审批处理' },
  { code: AI_PERMISSION_CODES.CREDENTIAL_MANAGE, label: 'AI 凭据管理' },
  { code: AI_PERMISSION_CODES.CHAT_QUERY, label: 'AI 会话查询' },
  { code: AI_PERMISSION_CODES.CHAT_SEND, label: 'AI 会话发送' },
  { code: AI_PERMISSION_CODES.SKILL_MANAGE, label: 'AI 技能管理' },
]
