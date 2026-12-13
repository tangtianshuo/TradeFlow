/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 交易履约（order）错误码常量表（模块段 008，800100000 ~ 800300000，覆盖子域 001~003）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * order 模块（模块段 008）分域错误码。
 *
 * 子域划分：
 * - 001 报价
 * - 002 订单履约
 * - 003 资金成本
 */
export const OrderErrorCode = {
  // ===== 子域 001：报价 =====
  /** 报价单不存在 */
  QUOTE_NOT_EXISTS: new ErrorCode(800100000, '报价单不存在'),
  /** 正式发出的报价版本已冻结，请派生新版本 */
  QUOTE_FROZEN_IMMUTABLE: new ErrorCode(800100001, '正式发出的报价版本已冻结，请派生新版本'),
  /** 当前异常报价尚未完成主管审批 */
  QUOTE_APPROVAL_REQUIRED: new ErrorCode(800100002, '当前异常报价尚未完成主管审批'),
  /** 买家确认的是旧版或过期报价，须主管复核后才可转单 */
  QUOTE_CONFIRM_REVIEW_REQUIRED: new ErrorCode(
    800100003,
    '买家确认的是旧版或过期报价，须主管复核后才可转单',
  ),
  /** 报价明细行不合法（标准行缺少 SKU 版本绑定等） */
  QUOTE_ITEM_INVALID: new ErrorCode(800100004, '报价明细行不合法'),
  /** 买家确认记录不存在或已复核处理 */
  QUOTE_CONFIRMATION_NOT_EXISTS: new ErrorCode(800100005, '买家确认记录不存在或已复核处理'),
  /** 邮件发送能力尚未接入，请使用线下发送并补录凭证 */
  QUOTE_SEND_CHANNEL_UNAVAILABLE: new ErrorCode(
    800100006,
    '邮件发送能力尚未接入，请使用线下发送并补录发送凭证',
  ),
  /** 当前报价版本状态不允许该操作 */
  QUOTE_STATUS_INVALID: new ErrorCode(800100007, '当前报价版本状态不允许该操作'),

  QUOTE_EVIDENCE_REQUIRED: new ErrorCode(800100008, '请先登记当前报价版本的买家确认邮件或私有凭证'),

  // ===== 子域 002：订单履约 =====
  /** 销售订单不存在 */
  ORDER_NOT_EXISTS: new ErrorCode(800200000, '销售订单不存在'),
  /** 分批出货数量合计超出订单数量 */
  FULFILLMENT_QTY_EXCEEDED: new ErrorCode(800200001, '分批出货数量合计超出订单数量'),
  /** 未满足先款后放单前置条件，禁止放单 */
  DOCUMENT_RELEASE_GATE_BLOCKED: new ErrorCode(800200002, '未满足先款后放单前置条件，禁止放单'),
  /** 尚有未满足的关单条件 */
  ORDER_CLOSE_CHECK_FAILED: new ErrorCode(800200003, '尚有未满足的关单条件'),
  /** 履约批次或订单行不存在 / 不属于该订单 */
  FULFILLMENT_ITEM_INVALID: new ErrorCode(800200004, '履约批次或订单行不存在或不属于当前订单'),
  /** 单证不存在或已放单 */
  ORDER_DOCUMENT_NOT_EXISTS: new ErrorCode(800200005, '单证不存在或已放单'),
  /** 仅进行中的订单允许该操作 */
  ORDER_STATUS_INVALID: new ErrorCode(800200006, '当前订单状态不允许该操作'),

  // ===== 子域 003：资金成本 =====
  /** 核销金额超过实收可用余额 */
  RECEIPT_ALLOCATION_EXCEEDED: new ErrorCode(800300000, '核销金额超过实收可用余额'),
  /** 锁定汇率必须大于 0 */
  FX_RATE_INVALID: new ErrorCode(800300001, '锁定汇率必须大于 0'),
  /** 应收节点不存在或不属于当前订单 */
  RECEIPT_PLAN_NOT_EXISTS: new ErrorCode(800300002, '应收节点不存在或不属于当前订单'),
  /** 核销币种与应收节点币种不一致 */
  RECEIPT_CURRENCY_MISMATCH: new ErrorCode(800300003, '核销币种与应收节点币种不一致'),
  /** 改单变更记录不存在或已审批处理 */
  ORDER_CHANGE_NOT_EXISTS: new ErrorCode(800300004, '改单变更记录不存在或已审批处理'),
  REFUND_ALLOCATION_FORBIDDEN: new ErrorCode(800300005, '退款不能用于核销应收计划'),
  REFUND_EXCEEDED: new ErrorCode(800300006, '退款金额超过订单净实收'),
  PLAN_ALLOCATION_INVALID: new ErrorCode(800300007, '核销计划重复或分摊超过该计划剩余应收'),
  FX_RATE_REQUIRED: new ErrorCode(800300008, '报价币种与本位币不同，转单必须锁定下单汇率'),
} as const
