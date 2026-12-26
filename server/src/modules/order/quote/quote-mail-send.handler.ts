/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 报价邮件发送 Outbox 处理器（order.quote.mail_send）：经品牌邮箱投递报价 PDF，SMTP 接受后冻结版本并回写发送证据
 */
import { Injectable, Logger, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { CrmMailPortRegistry } from '../../crm/crm-ports.registry'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { sanitizeMailHtml } from '../../mail/mail.utils'
import { OrderQuoteEntity } from '../entities/order-quote.entity'
import { ORDER_QUOTE_STATUS } from '../order.constants'
import { requiresQuoteApproval } from '../order.utils'

export interface QuoteMailSendPayload {
  quoteId: string
  pdfStorageKey: string
  recipientEmail: string
  senderIdentityId?: string | null
  subject?: string | null
  bodyHtml?: string | null
  actorId?: string | null
}

@Injectable()
export class OrderQuoteMailSendHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(OrderQuoteMailSendHandler.name)
  readonly taskType = 'order.quote.mail_send'

  constructor(
    @InjectRepository(OrderQuoteEntity)
    private readonly quoteRepo: Repository<OrderQuoteEntity>,
    private readonly mailPortRegistry: CrmMailPortRegistry,
    @Optional()
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo?: Repository<CrmOpportunityEntity>,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const payload = task.payload as Partial<QuoteMailSendPayload>
    const quoteId = typeof payload?.quoteId === 'string' ? payload.quoteId : ''
    const recipientEmail = typeof payload?.recipientEmail === 'string' ? payload.recipientEmail.trim() : ''
    if (!quoteId || !recipientEmail)
      throw new Error('报价邮件任务缺少 quoteId 或 recipientEmail')

    const port = this.mailPortRegistry.getPort()
    if (!port)
      throw new Error('Mail 模块端口未注册，无法投递报价邮件')

    return this.quoteRepo.manager.transaction<OutboxTaskOutcome>(async (manager) => {
      const repo = manager.getRepository(OrderQuoteEntity)
      const quote = await repo.findOne({ where: { id: quoteId }, lock: { mode: 'pessimistic_write' } })
      if (!quote) {
        return { outcome: 'succeeded', result: { skipped: true, reason: '报价版本不存在' } }
      }
      // 版本冻结（已发出/已替代/过期/撤回）后不再重复投递；并发重复任务在此收口
      if (quote.mailMessageId || quote.status === ORDER_QUOTE_STATUS.SENT) {
        return {
          outcome: 'succeeded',
          result: { skipped: true, reason: '报价已存在发送证据', mailMessageId: quote.mailMessageId },
        }
      }
      if (!quote.pdfStorageKey && payload.pdfStorageKey) {
        return { outcome: 'succeeded', result: { skipped: true, reason: '报价已修改，附件已失效' } }
      }
      if (!quote.pdfStorageKey || payload.pdfStorageKey !== quote.pdfStorageKey || !(quote.status === ORDER_QUOTE_STATUS.READY_TO_SEND
        || (quote.status === ORDER_QUOTE_STATUS.DRAFT && !requiresQuoteApproval(quote.estimatedMarginRate == null ? null : Number(quote.estimatedMarginRate))))) {
        return { outcome: 'succeeded', result: { skipped: true, reason: '附件或审批状态已变化，请重新提交' } }
      }

      const opp = this.oppRepo && quote.opportunityId
        ? await this.oppRepo.findOne({ where: { id: quote.opportunityId } })
        : null
      const customBodyHtml = sanitizeMailHtml(payload.bodyHtml)
      const trimmedSubject = payload.subject?.trim()

      const result = await port.enqueueOneToOneMail({
        // 关联标识：报价域借用该字段留痕来源（origin: CRM）
        recommendationTaskId: `quote:${quote.id}:v${quote.versionNo}`,
        siteId: quote.siteId,
        accountId: quote.accountId ?? opp?.accountId ?? quote.id,
        contactId: opp?.primaryContactId ?? null,
        ...(quote.opportunityId ? { opportunityId: quote.opportunityId } : {}),
        toEmail: recipientEmail,
        senderIdentityId: payload.senderIdentityId ?? null,
        subject: trimmedSubject && trimmedSubject.length > 0 ? trimmedSubject : this.buildSubject(quote),
        bodyHtml: customBodyHtml && customBodyHtml.length > 0
          ? customBodyHtml
          : this.buildBodyHtml(quote, recipientEmail),
        ownerId: quote.ownerId ?? quote.creator ?? payload.actorId ?? quote.accountId ?? quote.id,
        attachmentStorageKey: quote.pdfStorageKey,
        ...(quote.pdfSha256 ? { attachmentSha256: quote.pdfSha256 } : {}),
        attachmentFileName: `Quotation-${quote.quoteGroupNo}-v${quote.versionNo}.pdf`,
      }, manager)

      // 同一事务绑定排队记录，等待 SMTP 回执
      quote.mailMessageId = result.mailMessageId
      await repo.save(quote)

      this.logger.log(
        `报价 ${quote.quoteGroupNo} v${quote.versionNo} 邮件已排队 [mailMessageId=${result.mailMessageId}, to=${recipientEmail}]`,
      )
      return {
        outcome: 'succeeded',
        result: { mailMessageId: result.mailMessageId, quoteId, frozen: false },
      }
    })
  }

  /** 报价不可投递的结构性失败（缺收件配置等）应抛错退避；结果未知由 Mail 域 UNKNOWN 语义兜底 */
  private buildSubject(quote: OrderQuoteEntity): string {
    return `Quotation ${quote.quoteGroupNo} v${quote.versionNo}`
  }

  private buildBodyHtml(quote: OrderQuoteEntity, recipientEmail: string): string {
    const amount = Number(quote.totalAmount ?? 0).toFixed(2)
    return [
      `<p>Dear Sir/Madam,</p>`,
      `<p>Please find attached the quotation <strong>${quote.quoteGroupNo}</strong> (version ${quote.versionNo}) for your review.</p>`,
      `<p>Total amount: <strong>${quote.currency} ${amount}</strong></p>`,
      `<p>Should you have any questions, please feel free to reply to this email.</p>`,
      `<p>Best regards,</p>`,
      `<p style="color:#999;font-size:12px;">Sent via TradeFlow · ${recipientEmail}</p>`,
    ].join('\n')
  }
}
