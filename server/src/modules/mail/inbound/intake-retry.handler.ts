/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 邮件转 CRM 受理重试 Outbox 处理器（mail.inbound.intake_retry）：自动/人工受理失败后按退避重试，防重不重复建询盘
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { CRM_INQUIRY_SOURCE } from '../../crm/crm.constants'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmIntakeService } from '../../crm/intake/intake.service'
import type { UnifiedIntakeInput } from '../../crm/intake/intake.service'
import { MailMessageEntity } from '../entities/mail-message.entity'
import { normalizeEmailAddress } from '../mail.utils'

export interface IntakeRetryPayload {
  mailMessageId: string
  siteId: string
  actorId?: string | null
  preferredOwnerId?: string | null
}

@Injectable()
export class MailIntakeRetryHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(MailIntakeRetryHandler.name)
  readonly taskType = 'mail.inbound.intake_retry'

  constructor(
    @InjectRepository(MailMessageEntity)
    private readonly messageRepo: Repository<MailMessageEntity>,
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo: Repository<CrmInquiryEntity>,
    private readonly crmIntakeService: CrmIntakeService,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const payload = task.payload as Partial<IntakeRetryPayload>
    const mailMessageId = typeof payload?.mailMessageId === 'string' ? payload.mailMessageId : ''
    const siteId = typeof payload?.siteId === 'string' ? payload.siteId : ''
    if (!mailMessageId || !siteId)
      throw new Error('受理重试任务缺少 mailMessageId 或 siteId')

    // 前序重试已成功建询盘时直接跳过（受理失败重试可能并发于人工补建）
    const existing = await this.inquiryRepo.findOne({ where: { sourceMailMessageId: mailMessageId } })
    if (existing) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: '该邮件已产生询盘', inquiryId: existing.id },
      }
    }

    const message = await this.messageRepo.findOne({ where: { id: mailMessageId } })
    if (!message) {
      return { outcome: 'succeeded', result: { skipped: true, reason: '邮件记录不存在' } }
    }

    const email = normalizeEmailAddress(message.fromAddress)
    const intakeInput: UnifiedIntakeInput = {
      siteId,
      fullName: email.split('@')[0] || '邮件买家',
      email,
      messageBody: message.bodyText ?? message.subject,
      sourceType: CRM_INQUIRY_SOURCE.MAIL,
      sourceMailMessageId: message.id,
      actorId: payload.actorId ?? null,
      preferredOwnerId: payload.preferredOwnerId ?? null,
      receivedAt: message.sentOrReceivedAt,
    }
    const inquiry = await this.crmIntakeService.intake(intakeInput)
    this.logger.log(`邮件受理重试成功 [messageId=${mailMessageId}, inquiryId=${inquiry?.inquiryId ?? 'n/a'}]`)
    return {
      outcome: 'succeeded',
      result: { inquiryId: inquiry?.inquiryId ?? null, retried: true },
    }
  }
}
