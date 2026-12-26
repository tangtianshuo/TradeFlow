/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: CRM 可插拔跨模块端口注册表：保持无环依赖，由 MailModule / OrderModule 在启动期反向注册能力
 */
import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'

import type { AfterSalesSkuSummaryItem } from './crm.constants'

// ===== 1. 离职交接扩展钩子（MailModule 接管邮箱路由与线程访问权） =====

export interface CrmHandoverHookContext {
  batchId: string
  fromUserId: string
  toUserId: string
  operatorId: string
  siteIds?: string[]
  accountIds?: string[]
  reason?: string | null
}

export interface CrmHandoverHookItemResult {
  objectType: string
  objectId: string
  status: number
  detail?: string
}

export type CrmHandoverHook = (
  ctx: CrmHandoverHookContext,
  manager: EntityManager,
) => Promise<CrmHandoverHookItemResult[]>

@Injectable()
export class CrmHandoverHookRegistry {
  private readonly hooks = new Map<string, CrmHandoverHook>()

  /** 注册离职交接扩展钩子（重复注册相同名称立即抛错 fail-fast） */
  register(name: string, hook: CrmHandoverHook): void {
    const normalized = name.trim()
    if (!normalized)
      throw new Error('离职交接钩子名称不能为空')
    if (this.hooks.has(normalized))
      throw new Error(`重复注册离职交接钩子：${normalized}`)
    this.hooks.set(normalized, hook)
  }

  has(name: string): boolean {
    return this.hooks.has(name.trim())
  }

  listNames(): string[] {
    return [...this.hooks.keys()]
  }

  /** 在交接数据库事务内依次执行全部已注册钩子，聚合返回交接明细项 */
  async executeAll(
    ctx: CrmHandoverHookContext,
    manager: EntityManager,
  ): Promise<CrmHandoverHookItemResult[]> {
    const results: CrmHandoverHookItemResult[] = []
    for (const hook of this.hooks.values()) {
      const items = await hook(ctx, manager)
      results.push(...items)
    }
    return results
  }
}

// ===== 2. 邮件端口注册表（MailModule 注册全局抑制检查与一对一品牌发信/撤销能力） =====

export interface CrmMailSuppressionResult {
  suppressed: boolean
  /** 1=退订，2=硬退信，3=垃圾投诉 */
  reasonType?: number
  reason?: string
}

export interface CrmBrandMailSendInput {
  quoteReply?: { threadId: string, opportunityId: string, letterId: string, replyId: string, rfc: string | null, mailboxId: string, from: string }
  recommendationTaskId: string
  siteId: string
  accountId: string
  /** 联系人 ID（报价等场景可能缺省，仅作路由留痕） */
  contactId?: string | null
  /** 关联商机 ID（可选，用于归并或回写邮件会话商机关联） */
  opportunityId?: string | null
  /** 显式指定目标会话 ID（可选） */
  threadId?: string | null
  toEmail: string
  senderIdentityId?: string | null
  subject: string
  bodyHtml: string
  ownerId: string
  /** 已批准的 AI 审批单 ID（仅 AI 员工服务账号获真人显式授权发信时传入） */
  approvedAiApprovalId?: string | null
  /** 出站附件的私有存储键（如报价 PDF），由 Mail 模块登记到消息附件并随 SMTP 发送 */
  attachmentStorageKey?: string | null
  attachmentSha256?: string | null
  /** 附件展示文件名 */
  attachmentFileName?: string | null
}

export interface CrmBrandMailSendResult {
  mailMessageId: string
  outboxTaskId?: string | null
}

export interface CrmAutoReceiptMailInput {
  siteId: string
  toEmail: string
  senderIdentityId?: string | null
  subject: string
  bodyHtml: string
  inquiryId: string
  ownerId?: string | null
}

export interface CrmOpportunityMailMessageItem {
  id: string
  direction: number
  messageKind: number
  fromAddress: string
  toAddresses: string[]
  subject: string
  bodyText: string | null
  bodyHtmlSanitized: string | null
  deliveryStatus: number
  sentOrReceivedAt: Date
}

export interface CrmOpportunityMailThreadItem {
  id: string
  siteId: string | null
  accountId: string | null
  contactId: string | null
  opportunityId: string | null
  ownerId: string | null
  subject: string
  lastMessageAt: Date
  messageCount: number
  messages: CrmOpportunityMailMessageItem[]
}

export interface CrmListThreadsByOpportunityInput {
  siteId: string
  opportunityId?: string | null
  sourceMailMessageId?: string | null
  userId: string
}

export interface CrmBackfillThreadContextInput {
  mailMessageId: string
  accountId: string | null
  contactId: string | null
  opportunityId: string | null
  ownerId: string | null
}

export interface CrmSiteMailReadinessResult {
  ready: boolean
  routeBound: boolean
  mailboxHealthy: boolean
  defaultSenderReady: boolean
  senderEmail?: string | null
  reason?: string | null
}

export interface CrmMailPort {
  /** 确认邮件必须属于当前站点、商机，且当前操作人可访问。 */
  verifyBuyerReply?(messageId: string, siteId: string, opportunityId: string, userId: string): Promise<boolean>
  /** 检查邮箱是否命中全局抑制名单（退订/硬退信/投诉） */
  checkSuppression(email: string): Promise<CrmMailSuppressionResult>
  /** 一对一品牌邮箱入队发送 */
  enqueueOneToOneMail(
    input: CrmBrandMailSendInput,
    manager?: EntityManager,
  ): Promise<CrmBrandMailSendResult>
  /** 独立站表单买家固定模板收件确认回执入队（标记 AUTO_REPLY，不计入人工首复时长） */
  enqueueAutoReceiptMail?(
    input: CrmAutoReceiptMailInput,
    manager?: EntityManager,
  ): Promise<CrmBrandMailSendResult>
  /** 按商机或来源邮件读取往来邮件会话与消息时间线（强制校验 SiteScopeService） */
  listThreadsByOpportunity?(
    input: CrmListThreadsByOpportunityInput,
  ): Promise<CrmOpportunityMailThreadItem[]>
  /** 将入站邮件受理生成的客户/联系人/商机/负责人回填至原邮件线程（仅填充空字段） */
  backfillThreadCrmContext?(
    input: CrmBackfillThreadContextInput,
    manager?: EntityManager,
  ): Promise<void>
  /** 检查站点品牌邮箱收发链路投产就绪状态（路由规则 + 物理邮箱健康度 + 默认已验证发信身份） */
  inspectSiteMailReadiness?(siteId: string): Promise<CrmSiteMailReadinessResult>
  /** 撤销尚未投递的邮件 */
  cancelQueuedMail?(mailMessageId: string, manager?: EntityManager): Promise<boolean>
}

@Injectable()
export class CrmMailPortRegistry {
  private port: CrmMailPort | null = null

  /** 注册邮件能力端口（由 MailModule 在 onModuleInit 注入，重复注册抛错） */
  register(port: CrmMailPort): void {
    if (this.port)
      throw new Error('重复注册 CrmMailPort')
    this.port = port
  }

  hasPort(): boolean {
    return this.port !== null
  }

  getPort(): CrmMailPort | null {
    return this.port
  }

  async checkEmailSuppression(email: string): Promise<CrmMailSuppressionResult> {
    if (!this.port)
      return { suppressed: false }
    return this.port.checkSuppression(email)
  }

  async enqueueOneToOneMail(
    input: CrmBrandMailSendInput,
    manager?: EntityManager,
  ): Promise<CrmBrandMailSendResult> {
    if (!this.port)
      throw new Error('邮件发送端口（CrmMailPort）尚未注册，无法执行推荐发信')
    return this.port.enqueueOneToOneMail(input, manager)
  }

  async enqueueAutoReceiptMail(
    input: CrmAutoReceiptMailInput,
    manager?: EntityManager,
  ): Promise<CrmBrandMailSendResult> {
    if (!this.port?.enqueueAutoReceiptMail)
      throw new Error('邮件自动回执端口（CrmMailPort.enqueueAutoReceiptMail）尚未注册')
    return this.port.enqueueAutoReceiptMail(input, manager)
  }

  async listThreadsByOpportunity(
    input: CrmListThreadsByOpportunityInput,
  ): Promise<CrmOpportunityMailThreadItem[]> {
    if (!this.port?.listThreadsByOpportunity)
      return []
    return this.port.listThreadsByOpportunity(input)
  }

  async backfillThreadCrmContext(
    input: CrmBackfillThreadContextInput,
    manager?: EntityManager,
  ): Promise<void> {
    if (!this.port?.backfillThreadCrmContext)
      return
    await this.port.backfillThreadCrmContext(input, manager)
  }

  async inspectSiteMailReadiness(siteId: string): Promise<CrmSiteMailReadinessResult> {
    if (!this.port?.inspectSiteMailReadiness) {
      return {
        ready: false,
        routeBound: false,
        mailboxHealthy: false,
        defaultSenderReady: false,
        senderEmail: null,
        reason: '邮件中心端口尚未注册或未提供站点就绪度检查',
      }
    }
    return this.port.inspectSiteMailReadiness(siteId)
  }

  async cancelQueuedMail(mailMessageId: string, manager?: EntityManager): Promise<boolean> {
    if (!this.port?.cancelQueuedMail)
      return false
    return this.port.cancelQueuedMail(mailMessageId, manager)
  }
}

// ===== 3. 订单只读查询端口注册表（OrderModule 注册历史已交付订单与已购 SKU 查询） =====

export interface CrmDeliveredOrderInfo {
  orderId: string
  siteId: string
  accountId: string
  contactId?: string | null
  ownerId?: string | null
  isDelivered: boolean
  deliveredAt?: Date | null
  purchasedSkuIds: string[]
  purchasedSkuSummary?: AfterSalesSkuSummaryItem[]
}

export interface CrmOrderLookupPort {
  /** 按订单 ID 查询订单详情（只读，用于校验原订单已交付且归属一致） */
  findDeliveredOrder(orderId: string): Promise<CrmDeliveredOrderInfo | null>
  /** 查询客户历史已交付订单列表（用于推荐候选生成与补货扫描） */
  listDeliveredOrdersByAccount(accountId: string): Promise<CrmDeliveredOrderInfo[]>
}

@Injectable()
export class CrmOrderLookupRegistry {
  private port: CrmOrderLookupPort | null = null

  /** 注册订单只读查询端口（由 OrderModule 在 onModuleInit 注入，重复注册抛错） */
  register(port: CrmOrderLookupPort): void {
    if (this.port)
      throw new Error('重复注册 CrmOrderLookupPort')
    this.port = port
  }

  hasPort(): boolean {
    return this.port !== null
  }

  getPort(): CrmOrderLookupPort | null {
    return this.port
  }

  async findDeliveredOrder(orderId: string): Promise<CrmDeliveredOrderInfo | null> {
    if (!this.port)
      return null
    return this.port.findDeliveredOrder(orderId)
  }

  async listDeliveredOrdersByAccount(accountId: string): Promise<CrmDeliveredOrderInfo[]> {
    if (!this.port)
      return []
    return this.port.listDeliveredOrdersByAccount(accountId)
  }
}

// ===== 4. AI 询盘分诊派单端口注册表（AiModule 注册事件驱动预审派单能力，保持无环依赖） =====

export interface CrmDispatchInquiryTriageInput {
  inquiryId: string
  siteId: string
  workerId: string
  ownerUserId: string
}

export interface CrmBootstrapSalesCopilotResult {
  workerId: string
  workerName: string
  skillId: string
  grantedPermissions: string[]
}

export interface CrmInspectAiReadinessInput {
  ownerUserId?: string | null
  workerId?: string | null
}

export interface CrmAiReadinessResult {
  providerReady: boolean
  workerValid?: boolean
  workerReady: boolean
  workerName?: string | null
  missingPermissions: string[]
  reason?: string | null
}

export interface CrmAiTriagePort {
  /** 在业务同事务或降级容错边界内创建 AI 分诊任务并入队 ai.task.dispatch */
  dispatchInquiryTriage(
    input: CrmDispatchInquiryTriageInput,
    manager?: EntityManager,
  ): Promise<{ taskId: string } | null>
  /** 为指定主理人幂等创建/补齐「AI 外贸跟单专员」员工卡与内置技能（严格只读+草稿权限子集） */
  bootstrapSalesCopilotWorker?(ownerUserId: string): Promise<CrmBootstrapSalesCopilotResult>
  /** 检查 AI 模型提供方与绑定跟单专员投产就绪度 */
  inspectAiReadiness?(input: CrmInspectAiReadinessInput): Promise<CrmAiReadinessResult>
}

@Injectable()
export class CrmAiTriagePortRegistry {
  private port: CrmAiTriagePort | null = null

  /** 注册 AI 询盘分诊端口（由 AiModule 在 onModuleInit 注入，重复注册抛错） */
  register(port: CrmAiTriagePort): void {
    if (this.port)
      throw new Error('重复注册 CrmAiTriagePort')
    this.port = port
  }

  hasPort(): boolean {
    return this.port !== null
  }

  getPort(): CrmAiTriagePort | null {
    return this.port
  }

  async dispatchInquiryTriage(
    input: CrmDispatchInquiryTriageInput,
    manager?: EntityManager,
  ): Promise<{ taskId: string } | null> {
    if (!this.port)
      return null
    return this.port.dispatchInquiryTriage(input, manager)
  }

  async bootstrapSalesCopilotWorker(
    ownerUserId: string,
  ): Promise<CrmBootstrapSalesCopilotResult> {
    if (!this.port?.bootstrapSalesCopilotWorker)
      throw new Error('AI 询盘分诊端口（CrmAiTriagePort.bootstrapSalesCopilotWorker）尚未注册')
    return this.port.bootstrapSalesCopilotWorker(ownerUserId)
  }

  async inspectAiReadiness(
    input: CrmInspectAiReadinessInput,
  ): Promise<CrmAiReadinessResult> {
    if (!this.port?.inspectAiReadiness) {
      return {
        providerReady: false,
        workerValid: false,
        workerReady: false,
        workerName: null,
        missingPermissions: [],
        reason: 'AI 员工模块端口尚未注册就绪',
      }
    }
    return this.port.inspectAiReadiness(input)
  }
}

// ===== 5. 快速报价协同端口注册表（OrderModule 注册商机报价列表、草稿生成与快捷自审发信能力） =====

export interface CrmCreateQuoteDraftFromInquiryInput {
  inquiryId: string
  siteId: string
  accountId: string
  opportunityId: string
  userId: string
}

export interface CrmSendQuoteFromInquiryInput {
  quoteId: string
  recipientEmail: string
  senderIdentityId?: string | null
  subject?: string | null
  bodyHtml?: string | null
  autoApproveIfPermitted?: boolean
  userId: string
}

export interface CrmQuotePort {
  /** 按商机查询关联报价版本列表（校验当前操作人数据范围） */
  listQuotesByOpportunity(opportunityId: string, userId: string): Promise<unknown[]>
  /** 基于询盘商品明细与定制参数幂等创建或复用商机草稿报价单 */
  createDraftFromInquiry(input: CrmCreateQuoteDraftFromInquiryInput): Promise<unknown>
  /** 从询盘跟单抽屉快捷核准并经品牌邮箱发送报价单 PDF */
  sendQuoteFromInquiry(input: CrmSendQuoteFromInquiryInput): Promise<void>
}

@Injectable()
export class CrmQuotePortRegistry {
  private port: CrmQuotePort | null = null

  /** 注册快速报价端口（由 OrderModule 在 onModuleInit 注入，重复注册抛错） */
  register(port: CrmQuotePort): void {
    if (this.port)
      throw new Error('重复注册 CrmQuotePort')
    this.port = port
  }

  hasPort(): boolean {
    return this.port !== null
  }

  getPort(): CrmQuotePort | null {
    return this.port
  }

  async listQuotesByOpportunity(opportunityId: string, userId: string): Promise<unknown[]> {
    if (!this.port)
      return []
    return this.port.listQuotesByOpportunity(opportunityId, userId)
  }

  async createDraftFromInquiry(input: CrmCreateQuoteDraftFromInquiryInput): Promise<unknown> {
    if (!this.port)
      throw new Error('快速报价端口（CrmQuotePort）尚未注册，无法生成报价草稿')
    return this.port.createDraftFromInquiry(input)
  }

  async sendQuoteFromInquiry(input: CrmSendQuoteFromInquiryInput): Promise<void> {
    if (!this.port)
      throw new Error('快速报价端口（CrmQuotePort）尚未注册，无法发送报价单')
    return this.port.sendQuoteFromInquiry(input)
  }
}
