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
  toEmail: string
  senderIdentityId?: string | null
  subject: string
  bodyHtml: string
  ownerId: string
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
