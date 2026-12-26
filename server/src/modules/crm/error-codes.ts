/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（crm）错误码常量表（模块段 006，600100000 ~ 600900000，覆盖子域 001~009）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * crm 模块（模块段 006）分域错误码。
 *
 * 子域划分：
 * - 001 客户联系人
 * - 002 询盘受理
 * - 003 商机
 * - 004 匹配裁决
 * - 005 分单与 SLA 规则
 * - 006 离职交接
 * - 007 售后任务与问题
 * - 008 定向推荐与抑制
 * - 009 复购归因
 */
export const CrmErrorCode = {
  // ===== 子域 001：客户联系人 =====
  /** 客户档案不存在 */
  ACCOUNT_NOT_EXISTS: new ErrorCode(600100000, '客户档案不存在'),
  /** 联系人不存在 */
  CONTACT_NOT_EXISTS: new ErrorCode(600100001, '联系人不存在'),
  /** 不能将客户合并到自身 */
  ACCOUNT_MERGE_SELF_FORBIDDEN: new ErrorCode(600100002, '不能将客户合并到自身'),
  /** 该联系方式已绑定至其他联系人，请核对或合并客户 */
  CONTACT_IDENTITY_CONFLICT: new ErrorCode(600100004, '该联系方式已绑定至其他联系人，请核对或合并客户'),
  /** 请先指定其他主联系人后再删除当前主联系人 */
  CONTACT_PRIMARY_DELETE_FORBIDDEN: new ErrorCode(600100005, '请先指定其他主联系人后再删除当前主联系人'),

  // ===== 子域 002：询盘受理 =====
  /** 询盘不存在 */
  INQUIRY_NOT_EXISTS: new ErrorCode(600200000, '询盘不存在'),
  /** 相同提交键的询盘内容冲突 */
  INQUIRY_SUBMISSION_CONFLICT: new ErrorCode(600200001, '相同提交键的询盘内容冲突'),
  /** 该询盘已被其他成员认领 */
  INQUIRY_ALREADY_CLAIMED: new ErrorCode(600200002, '该询盘已被其他成员认领'),
  /** 附件安全扫描未通过，已隔离 */
  INQUIRY_ATTACHMENT_QUARANTINED: new ErrorCode(600200003, '附件安全扫描未通过，已隔离'),
  /** 目标独立站不存在或未启用 */
  INQUIRY_SITE_INVALID: new ErrorCode(600200004, '目标独立站不存在或未启用'),
  /** 所选商品或 SKU 已停用或在该站点不可用 */
  INQUIRY_PRODUCT_INVALID: new ErrorCode(600200005, '所选商品或 SKU 已停用或在该站点不可用'),
  /** 询盘附件不合法或超出大小限制 */
  INQUIRY_ATTACHMENT_INVALID: new ErrorCode(600200006, '询盘附件不合法或超出大小限制'),
  /** 站点品牌邮箱尚未配置就绪，请先在投产设置中完成邮箱绑定 */
  INQUIRY_MAIL_PORT_UNAVAILABLE: new ErrorCode(
    600200007,
    '站点品牌邮箱尚未配置就绪，请先在投产设置中完成邮箱绑定',
  ),
  /** 当前询盘联系人未填写邮箱，无法通过邮件通道回复 */
  INQUIRY_RECIPIENT_EMAIL_MISSING: new ErrorCode(600200008, '当前询盘联系人未填写邮箱，无法通过邮件通道回复'),

  // ===== 子域 003：商机 =====
  /** 商机不存在 */
  OPPORTUNITY_NOT_EXISTS: new ErrorCode(600300000, '商机不存在'),
  /** 当前商机阶段不允许此操作 */
  OPPORTUNITY_STAGE_INVALID: new ErrorCode(600300001, '当前商机阶段不允许此操作'),

  // ===== 子域 004：裁决 =====
  /** 待审核匹配记录不存在 */
  MATCH_REVIEW_NOT_EXISTS: new ErrorCode(600400000, '待审核匹配记录不存在'),
  /** 该审核记录已被处理 */
  MATCH_REVIEW_ALREADY_RESOLVED: new ErrorCode(600400001, '该审核记录已被处理'),

  // ===== 子域 005：规则与 SLA =====
  /** 分单规则不存在 */
  ROUTING_RULE_NOT_EXISTS: new ErrorCode(600500000, '分单规则不存在'),
  /** 工作日历或 SLA 策略配置不合法 */
  SLA_POLICY_INVALID: new ErrorCode(600500001, '工作日历或 SLA 策略配置不合法'),
  /** 直通默认负责人不存在、已停用或无该站点访问权限 */
  INTAKE_POLICY_OWNER_INVALID: new ErrorCode(600500002, '直通默认负责人不存在、已停用或无该站点访问权限'),
  /** 绑定的 AI 员工不存在、已停用或不属于当前直通负责人 */
  INTAKE_POLICY_AI_WORKER_INVALID: new ErrorCode(600500003, '绑定的 AI 员工不存在、已停用或不属于当前直通负责人'),

  // ===== 子域 006：离职交接 =====
  /** 移交人与接手人不能为同一人 */
  HANDOVER_SAME_USER_FORBIDDEN: new ErrorCode(600600000, '移交人与接手人不能为同一人'),
  /** 离职交接批次不存在 */
  HANDOVER_NOT_EXISTS: new ErrorCode(600600001, '离职交接批次不存在'),
  /** 移交人或接手人账号不存在或不可用 */
  HANDOVER_USER_INVALID: new ErrorCode(600600002, '移交人或接手人账号不存在或不可用'),

  // ===== 子域 007：售后 =====
  /** 售后任务不存在 */
  AFTER_SALES_TASK_NOT_EXISTS: new ErrorCode(600700000, '售后任务不存在'),
  /** 尚有未解决的售后问题，禁止关闭任务 */
  AFTER_SALES_OPEN_ISSUES_BLOCK: new ErrorCode(600700001, '尚有未解决的售后问题，禁止关闭任务'),
  /** 售后问题工单不存在 */
  AFTER_SALES_ISSUE_NOT_EXISTS: new ErrorCode(600700002, '售后问题工单不存在'),

  // ===== 子域 008：定向推荐与抑制 =====
  /** 推荐记录不存在 */
  RECOMMENDATION_TASK_NOT_EXISTS: new ErrorCode(600800000, '推荐记录不存在'),
  /** 客户处于售后未结、退订、拒绝或频次抑制状态，禁止发送 */
  RECOMMENDATION_SUPPRESSED: new ErrorCode(
    600800001,
    '客户处于售后未结、退订、拒绝或频次抑制状态，禁止发送',
  ),
  /** 推荐邮件已发送，无法撤销 */
  RECOMMENDATION_CANCEL_FORBIDDEN: new ErrorCode(600800002, '推荐邮件已发送，无法撤销'),
  /** 推荐规则不存在 */
  RECOMMENDATION_RULE_NOT_EXISTS: new ErrorCode(600800003, '推荐规则不存在'),
  /** 推荐商品未在售或未在该站点上架 */
  RECOMMENDATION_PRODUCT_INVALID: new ErrorCode(600800004, '推荐商品未在售或未在该站点上架'),

  // ===== 子域 009：复购归因 =====
  /** 复购关联的原订单不存在或尚未交付 */
  REPURCHASE_ORIGIN_ORDER_INVALID: new ErrorCode(600900000, '复购关联的原订单不存在或尚未交付'),
} as const
