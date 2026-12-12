/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 交易履约（order）模块权限点登记：报价、订单、履约单证与资金成本四域共 18 项
 */
import type { PermissionPoint } from '../system/permissions'

export const ORDER_MODULE_NAME = 'order'

export const ORDER_PERMISSION_CODES = {
  // ===== 报价（5） =====
  QUOTE_QUERY: 'order:quote:query',
  QUOTE_CREATE: 'order:quote:create',
  QUOTE_UPDATE: 'order:quote:update',
  QUOTE_SEND: 'order:quote:send',
  QUOTE_APPROVE: 'order:quote:approve',

  // ===== 订单（5） =====
  ORDER_QUERY: 'order:order:query',
  ORDER_CREATE: 'order:order:create',
  ORDER_UPDATE: 'order:order:update',
  ORDER_APPROVE: 'order:order:approve',
  ORDER_CLOSE: 'order:order:close',

  // ===== 履约单证（4） =====
  FULFILLMENT_MANAGE: 'order:fulfillment:manage',
  DOCUMENT_QUERY: 'order:document:query',
  DOCUMENT_MANAGE: 'order:document:manage',
  DOCUMENT_RELEASE: 'order:document:release',

  // ===== 资金成本（4） =====
  PAYMENT_QUERY: 'order:payment:query',
  PAYMENT_MANAGE: 'order:payment:manage',
  COST_QUERY: 'order:cost:query',
  COST_MANAGE: 'order:cost:manage',
} as const

export const ORDER_PERMISSIONS: readonly PermissionPoint[] = [
  { code: ORDER_PERMISSION_CODES.QUOTE_QUERY, label: '报价查询' },
  { code: ORDER_PERMISSION_CODES.QUOTE_CREATE, label: '报价新增' },
  { code: ORDER_PERMISSION_CODES.QUOTE_UPDATE, label: '报价编辑与确认登记' },
  { code: ORDER_PERMISSION_CODES.QUOTE_SEND, label: '报价正式发送' },
  { code: ORDER_PERMISSION_CODES.QUOTE_APPROVE, label: '异常报价与旧版确认审批' },

  { code: ORDER_PERMISSION_CODES.ORDER_QUERY, label: '订单查询' },
  { code: ORDER_PERMISSION_CODES.ORDER_CREATE, label: '确认报价转单' },
  { code: ORDER_PERMISSION_CODES.ORDER_UPDATE, label: '订单分配与改单发起' },
  { code: ORDER_PERMISSION_CODES.ORDER_APPROVE, label: '订单变更审批' },
  { code: ORDER_PERMISSION_CODES.ORDER_CLOSE, label: '订单结案关单' },

  { code: ORDER_PERMISSION_CODES.FULFILLMENT_MANAGE, label: '分批履约与交付管理' },
  { code: ORDER_PERMISSION_CODES.DOCUMENT_QUERY, label: '单证查询与下载' },
  { code: ORDER_PERMISSION_CODES.DOCUMENT_MANAGE, label: '单证上传归档' },
  { code: ORDER_PERMISSION_CODES.DOCUMENT_RELEASE, label: '校验并执行放单' },

  { code: ORDER_PERMISSION_CODES.PAYMENT_QUERY, label: '回款与应收查询' },
  { code: ORDER_PERMISSION_CODES.PAYMENT_MANAGE, label: '应收、实收核销与退款确认' },
  { code: ORDER_PERMISSION_CODES.COST_QUERY, label: '成本与毛利查看' },
  { code: ORDER_PERMISSION_CODES.COST_MANAGE, label: '预估与确认成本录入' },
]
