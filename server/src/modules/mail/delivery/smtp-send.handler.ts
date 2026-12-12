/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 品牌发信 Outbox 处理器（mail.smtp.send）：发送前复核撤销与抑制、明确拒绝进退避、结果未知冻结 UNKNOWN
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailMessageEntity } from '../entities/mail-message.entity'
import { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MAIL_DELIVERY_STATUS } from '../mail.constants'
import { MailMailboxService } from '../mailbox/mailbox.service'
import { MailMessageService } from '../message/message.service'
import {
  classifySmtpFailure,
  MAIL_SMTP_CLIENT,
  SmtpUnknownDeliveryError,
} from '../transport/mail-clients'
import type { MailSmtpClient } from '../transport/mail-clients'

@Injectable()
export class MailSmtpSendHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(MailSmtpSendHandler.name)
  readonly taskType = 'mail.smtp.send'

  constructor(
    @InjectRepository(MailMessageEntity)
    private readonly messageRepo: Repository<MailMessageEntity>,
    @InjectRepository(MailMailboxEntity)
    private readonly mailboxRepo: Repository<MailMailboxEntity>,
    @InjectRepository(MailSenderIdentityEntity)
    private readonly senderIdentityRepo: Repository<MailSenderIdentityEntity>,
    private readonly mailboxService: MailMailboxService,
    private readonly messageService: MailMessageService,
    @Inject(MAIL_SMTP_CLIENT)
    private readonly smtpClient: MailSmtpClient,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const mailMessageId = typeof task.payload?.mailMessageId === 'string'
      ? task.payload.mailMessageId
      : ''
    if (!mailMessageId)
      throw new Error('SMTP 发信任务缺少 mailMessageId')

    const message = await this.messageRepo.findOne({ where: { id: mailMessageId } })
    if (!message) {
      return { outcome: 'succeeded', result: { skipped: true, reason: '邮件记录不存在' } }
    }

    // 发送前复核 1：排队窗口期间已撤销或状态漂移的任务不再发信
    if (message.deliveryStatus !== MAIL_DELIVERY_STATUS.QUEUED) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: `投递前状态复核拦截（当前状态 ${message.deliveryStatus}）` },
      }
    }

    // 发送前复核 2：收件人是否在排队期间新进入抑制名单（退订/投诉即时生效）
    const recipients = [...message.toAddresses, ...message.ccAddresses]
    const suppression = await this.messageService.checkSuppressionBatch(recipients)
    if (suppression.suppressedEmails.length > 0) {
      message.deliveryStatus = MAIL_DELIVERY_STATUS.CANCELLED
      message.routingEvidence = {
        ...message.routingEvidence,
        suppressedAtSend: { emails: suppression.suppressedEmails },
      }
      await this.messageRepo.save(message)
      return {
        outcome: 'succeeded',
        result: { suppressed: true, emails: suppression.suppressedEmails },
      }
    }

    const identity = await this.senderIdentityRepo.findOne({
      where: { fromEmail: message.fromAddress, mailboxId: message.mailboxId },
    })
    const mailbox = await this.mailboxRepo.findOne({ where: { id: message.mailboxId } })
    if (!mailbox?.isEnabled) {
      message.deliveryStatus = MAIL_DELIVERY_STATUS.FAILED
      message.routingEvidence = { ...message.routingEvidence, failureReason: '物理邮箱不存在或已停用' }
      await this.messageRepo.save(message)
      throw new Error('物理邮箱不存在或已停用，无法发信')
    }

    const smtpConfig = this.mailboxService.buildSmtpConfig(mailbox)
    try {
      const result = await this.smtpClient.send({
        ...smtpConfig,
        fromEmail: message.fromAddress,
        fromName: identity?.displayName ?? mailbox.name,
        toAddresses: message.toAddresses,
        ccAddresses: message.ccAddresses,
        replyToEmail: identity?.replyToEmail ?? mailbox.emailAddress,
        inReplyTo: message.inReplyTo,
        referencesIds: message.referencesIds,
        subject: message.subject,
        bodyHtml: message.bodyHtmlSanitized ?? '',
        bodyText: message.bodyText,
      })

      message.deliveryStatus = MAIL_DELIVERY_STATUS.SMTP_ACCEPTED
      message.routingEvidence = {
        ...message.routingEvidence,
        acceptedAt: new Date().toISOString(),
        smtpMessageId: result.messageId || null,
      }
      await this.messageRepo.save(message)

      // 回调 CRM 首复：出站成功即视为负责人已完成一次触达（由 CRM 侧消费该事件标记）
      this.notifyCrmFirstReply(message)

      return {
        outcome: 'succeeded',
        result: {
          status: 'SMTP_ACCEPTED',
          mailMessageId: message.id,
          smtpMessageId: result.messageId || null,
        },
      }
    }
    catch (err: unknown) {
      if (err instanceof SmtpUnknownDeliveryError || classifySmtpFailure(err) === 'unknown') {
        // UNKNOWN 冻结：外部投递结果未知，禁止自动重发，等待人工核查
        const reason = err instanceof Error ? err.message : String(err)
        message.deliveryStatus = MAIL_DELIVERY_STATUS.UNKNOWN
        message.routingEvidence = {
          ...message.routingEvidence,
          unknownAt: new Date().toISOString(),
          unknownReason: reason,
        }
        await this.messageRepo.save(message)
        this.logger.warn(
          `SMTP 发送结果未知已冻结 [taskId=${task.id}, messageId=${message.id}]：${reason}`,
        )
        return { outcome: 'unknown', reason }
      }

      // 明确拒绝（认证失败 / 5xx 拒收）：记录失败原因，交由 Outbox 退避直至 DEAD
      const reason = err instanceof Error ? err.message : String(err)
      message.deliveryStatus = MAIL_DELIVERY_STATUS.FAILED
      message.routingEvidence = { ...message.routingEvidence, failureReason: reason.slice(0, 500) }
      await this.messageRepo.save(message)

      if (/auth|login|credential|535|530/i.test(reason)) {
        await this.mailboxService.recordSyncFailure(message.mailboxId, reason, true)
        await this.mailboxService.markSenderIdentitiesUnverified(message.mailboxId)
      }
      throw err
    }
  }

  /** SMTP_ACCEPTED 即可核实发送证据；CRM 首复标记由推荐/售后任务自行消费 mailMessageId */
  private notifyCrmFirstReply(message: MailMessageEntity): void {
    this.logger.log(
      `品牌发信已被 SMTP 服务端接受 [messageId=${message.id}, threadId=${message.threadId}]`,
    )
  }
}
