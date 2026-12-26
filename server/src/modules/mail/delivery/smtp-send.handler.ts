/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 品牌发信 Outbox 处理器（mail.smtp.send）：发送前复核撤销与抑制、明确拒绝进退避、结果未知冻结 UNKNOWN
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import type { Repository } from 'typeorm'

import { isLetter, canDeliverLetter } from './letter-delivery'
import { canDeliverPricing } from './pricing-delivery'
import { isQuoteMail, saveDelivery } from './quote-delivery'
import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { CrmFirstResponseService } from '../../crm/intake/first-response.service'
import { LetterPolicy } from '../../growth/prospect/letter-policy'
import { MailAttachmentEntity } from '../entities/mail-attachment.entity'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailMessageEntity } from '../entities/mail-message.entity'
import { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MailThreadEntity } from '../entities/mail-thread.entity'
import { MAIL_DELIVERY_STATUS, MAIL_MESSAGE_KIND } from '../mail.constants'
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
    @InjectRepository(MailThreadEntity)
    private readonly threadRepo: Repository<MailThreadEntity>,
    @InjectRepository(MailMailboxEntity)
    private readonly mailboxRepo: Repository<MailMailboxEntity>,
    @InjectRepository(MailSenderIdentityEntity)
    private readonly senderIdentityRepo: Repository<MailSenderIdentityEntity>,
    @InjectRepository(MailAttachmentEntity)
    private readonly attachmentRepo: Repository<MailAttachmentEntity>,
    private readonly mailboxService: MailMailboxService,
    private readonly messageService: MailMessageService,
    @Inject(MAIL_SMTP_CLIENT)
    private readonly smtpClient: MailSmtpClient,
    private readonly firstResponseService: CrmFirstResponseService,
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
    private readonly letterPolicy?: LetterPolicy,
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

    // 发送前复核 1：QUEUED 正常发送；FAILED 允许按退避重试（临时性失败）；
    // 其余状态（已接受 / 已取消 / 结果未知冻结）不再发信，防止重复投递
    if (typeof task.payload.replayNo === 'number' && typeof message.routingEvidence?.replayNo === 'number'
      && task.payload.replayNo !== message.routingEvidence.replayNo)
      return { outcome: 'succeeded', result: { skipped: true, reason: '已被新投递任务替代' } }
    const previous = message.deliveryStatus
    const retryable = message.deliveryStatus === MAIL_DELIVERY_STATUS.QUEUED
      || message.deliveryStatus === MAIL_DELIVERY_STATUS.FAILED
    if (!retryable) {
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
      await saveDelivery(this.messageRepo, message, previous)
      return {
        outcome: 'succeeded',
        result: { suppressed: true, emails: suppression.suppressedEmails },
      }
    }

    const identity = await this.senderIdentityRepo.findOne({
      where: { fromEmail: message.fromAddress, mailboxId: message.mailboxId, ...(isLetter(message) || message.routingEvidence?.pricingLetterId ? { id: String(message.routingEvidence.senderIdentityId) } : {}) },
    })
    const mailbox = await this.mailboxRepo.findOne({ where: { id: message.mailboxId } })
    if (message.routingEvidence?.pricingLetterId && (!mailbox?.isEnabled || !this.letterPolicy || !await canDeliverPricing(this.messageRepo.manager, message, identity, this.letterPolicy))) {
      message.deliveryStatus = MAIL_DELIVERY_STATUS.CANCELLED
      message.routingEvidence = { ...message.routingEvidence, failureReason: '报价或询价已变化，请重新核对' }
      await saveDelivery(this.messageRepo, message, previous)
      return { outcome: 'succeeded', result: { skipped: true } }
    }
    if (isLetter(message) && (!mailbox?.isEnabled || !this.letterPolicy || !await canDeliverLetter(this.messageRepo.manager, message, identity, this.letterPolicy))) {
      message.deliveryStatus = MAIL_DELIVERY_STATUS.CANCELLED
      message.routingEvidence = { ...message.routingEvidence, failureReason: '开发信投递前复核未通过' }
      await saveDelivery(this.messageRepo, message, previous)
      return { outcome: 'succeeded', result: { skipped: true } }
    }
    if (!mailbox?.isEnabled) {
      message.deliveryStatus = MAIL_DELIVERY_STATUS.FAILED
      message.routingEvidence = { ...message.routingEvidence, failureReason: '物理邮箱不存在或已停用' }
      await this.messageRepo.save(message)
      throw new Error('物理邮箱不存在或已停用，无法发信')
    }

    const smtpConfig = this.mailboxService.buildSmtpConfig(mailbox)
    try {
      const attachments = await this.loadOutboundAttachments(message.id)
      // 报价和开发信在网络调用前先认领，进程中断时等待人工核查，避免重发。
      if (isQuoteMail(message) || isLetter(message)) {
        if (isQuoteMail(message) && !attachments?.length)
          throw new Error('报价邮件缺少附件，已停止投递')
        if (message.routingEvidence.pdfSha256 && (attachments?.length !== 1 || createHash('sha256').update(attachments[0].content).digest('hex') !== message.routingEvidence.pdfSha256))
          throw new Error('报价邮件附件校验失败，已停止投递')
        const claimed = await this.messageRepo.update({ id: message.id, deliveryStatus: previous }, { deliveryStatus: MAIL_DELIVERY_STATUS.UNKNOWN })
        if (!claimed.affected)
          return { outcome: 'succeeded', result: { skipped: true } }
      }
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
        attachments,
      })

      message.rfcMessageId = result.messageId?.trim() || null
      message.deliveryStatus = MAIL_DELIVERY_STATUS.SMTP_ACCEPTED
      const acceptedAt = new Date()
      message.routingEvidence = {
        ...message.routingEvidence,
        acceptedAt: acceptedAt.toISOString(),
        smtpMessageId: result.messageId || null,
      }
      await saveDelivery(this.messageRepo, message, MAIL_DELIVERY_STATUS.UNKNOWN, acceptedAt)

      // 回调 CRM 首复：出站成功即视为负责人已完成一次触达；自动回执跳过首复统计避免注水，失败只留证据不阻断发信主流程
      if (!isLetter(message) && message.messageKind !== MAIL_MESSAGE_KIND.AUTO_REPLY) {
        await this.notifyCrmFirstReply(message, acceptedAt)
      }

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
      if (message.deliveryStatus === MAIL_DELIVERY_STATUS.SMTP_ACCEPTED || err instanceof SmtpUnknownDeliveryError || classifySmtpFailure(err) === 'unknown') {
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

  /** 读取登记的出站附件（如报价 PDF）：单附件读取失败即中断发送（宁可重试不可缺件发出） */
  private async loadOutboundAttachments(messageId: string) {
    const rows = await this.attachmentRepo.find({ where: { messageId } })
    if (rows.length === 0)
      return undefined
    const attachments = []
    for (const row of rows) {
      const content = await this.storageService.getObject(row.storageKey)
      attachments.push({
        fileName: row.fileName,
        content,
        contentType: row.mimeType,
      })
    }
    return attachments
  }

  /** SMTP_ACCEPTED 即可核实发送证据：回调 CRM 记录首复（取最早一次真实对外发信），关闭对应超时待办 */
  private async notifyCrmFirstReply(message: MailMessageEntity, acceptedAt: Date): Promise<void> {
    this.logger.log(
      `品牌发信已被 SMTP 服务端接受 [messageId=${message.id}, threadId=${message.threadId}]`,
    )
    try {
      const thread = await this.threadRepo.findOne({ where: { id: message.threadId } })
      if (!thread?.opportunityId) {
        this.logger.debug(`邮件线程未关联商机，跳过首复回写 [messageId=${message.id}]`)
        return
      }
      const result = await this.firstResponseService.recordVerifiedFirstResponse({
        opportunityId: thread.opportunityId,
        respondedAt: acceptedAt,
        evidenceType: 'SMTP_ACCEPTED',
        mailMessageId: message.id,
      })
      this.logger.log(
        `CRM 首复回写${result.updated ? '成功' : '跳过（已有更早记录）'} [opportunityId=${thread.opportunityId}, messageId=${message.id}]`,
      )
    }
    catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.warn(`CRM 首复回写失败（不阻断发信）[messageId=${message.id}]：${msg}`)
    }
  }
}
