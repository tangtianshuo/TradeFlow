/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（crm）模块权限点登记：覆盖客户、询盘、商机、分单、SLA、离职交接与售后定向推荐复购
 */
import type { PermissionPoint } from '../system/permissions'

export const CRM_MODULE_NAME = 'crm'

export const CRM_PERMISSION_CODES = {
  // ===== 客户（3） =====
  ACCOUNT_QUERY: 'crm:account:query',
  ACCOUNT_UPDATE: 'crm:account:update',
  ACCOUNT_MERGE: 'crm:account:merge',

  // ===== 询盘（6） =====
  INQUIRY_QUERY: 'crm:inquiry:query',
  INQUIRY_CREATE: 'crm:inquiry:create',
  INQUIRY_UPDATE: 'crm:inquiry:update',
  INQUIRY_CLAIM: 'crm:inquiry:claim',
  INQUIRY_ASSIGN: 'crm:inquiry:assign',
  INQUIRY_IMPORT: 'crm:inquiry:import',

  // ===== 商机（4） =====
  OPPORTUNITY_QUERY: 'crm:opportunity:query',
  OPPORTUNITY_CREATE: 'crm:opportunity:create',
  OPPORTUNITY_UPDATE: 'crm:opportunity:update',
  OPPORTUNITY_REOPEN: 'crm:opportunity:reopen',

  // ===== 分单 / SLA / 离职交接（3） =====
  ROUTING_MANAGE: 'crm:routing:manage',
  SLA_MANAGE: 'crm:sla:manage',
  HANDOVER_EXECUTE: 'crm:handover:execute',

  // ===== 售后回访（2） =====
  AFTER_SALES_QUERY: 'crm:after-sales:query',
  AFTER_SALES_UPDATE: 'crm:after-sales:update',

  // ===== 定向推荐（4） =====
  RECOMMENDATION_QUERY: 'crm:recommendation:query',
  RECOMMENDATION_SEND: 'crm:recommendation:send',
  RECOMMENDATION_UPDATE: 'crm:recommendation:update',
  RECOMMENDATION_RULE_MANAGE: 'crm:recommendation:rule-manage',
} as const

export const CRM_PERMISSIONS: readonly PermissionPoint[] = [
  { code: CRM_PERMISSION_CODES.ACCOUNT_QUERY, label: '客户档案查询' },
  { code: CRM_PERMISSION_CODES.ACCOUNT_UPDATE, label: '客户档案编辑' },
  { code: CRM_PERMISSION_CODES.ACCOUNT_MERGE, label: '客户合并拆分' },

  { code: CRM_PERMISSION_CODES.INQUIRY_QUERY, label: '询盘查询' },
  { code: CRM_PERMISSION_CODES.INQUIRY_CREATE, label: '手工登记询盘' },
  { code: CRM_PERMISSION_CODES.INQUIRY_UPDATE, label: '询盘有效性判定与编辑' },
  { code: CRM_PERMISSION_CODES.INQUIRY_CLAIM, label: '询盘认领' },
  { code: CRM_PERMISSION_CODES.INQUIRY_ASSIGN, label: '分单改派与争议裁决' },
  { code: CRM_PERMISSION_CODES.INQUIRY_IMPORT, label: '历史询盘幂等导入' },

  { code: CRM_PERMISSION_CODES.OPPORTUNITY_QUERY, label: '商机查询' },
  { code: CRM_PERMISSION_CODES.OPPORTUNITY_CREATE, label: '商机新增' },
  { code: CRM_PERMISSION_CODES.OPPORTUNITY_UPDATE, label: '商机推进与跟进' },
  { code: CRM_PERMISSION_CODES.OPPORTUNITY_REOPEN, label: '丢单商机重开' },

  { code: CRM_PERMISSION_CODES.ROUTING_MANAGE, label: '分单规则管理' },
  { code: CRM_PERMISSION_CODES.SLA_MANAGE, label: '工作日历与 SLA 管理' },
  { code: CRM_PERMISSION_CODES.HANDOVER_EXECUTE, label: '离职交接执行' },

  { code: CRM_PERMISSION_CODES.AFTER_SALES_QUERY, label: '售后任务与问题查询' },
  { code: CRM_PERMISSION_CODES.AFTER_SALES_UPDATE, label: '售后反馈、问题处理与关闭' },

  { code: CRM_PERMISSION_CODES.RECOMMENDATION_QUERY, label: '推荐候选与历史查询' },
  { code: CRM_PERMISSION_CODES.RECOMMENDATION_SEND, label: '人工确认推荐发送与撤销' },
  { code: CRM_PERMISSION_CODES.RECOMMENDATION_UPDATE, label: '推荐回复结果标注' },
  { code: CRM_PERMISSION_CODES.RECOMMENDATION_RULE_MANAGE, label: '推荐规则配置' },
]
