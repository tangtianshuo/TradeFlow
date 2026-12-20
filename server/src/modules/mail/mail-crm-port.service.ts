/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: CRM 邮件端口适配器：实现 CrmMailPort（全局抑制检查、一对一品牌发信入队与撤销）并启动期反向注册
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import type { Repository } from 'typeorm'

import { MailAttachmentEntity } from './entities/mail-attachment.entity'
import { MailMessageEntity } from './entities/mail-message.entity'
import { MailSenderIdentityEntity } from './entities/mail-sender-identity.entity'
import { MailThreadEntity } from './entities/mail-thread.entity'
import { MailErrorCode } from './error-codes'
import {
  MAIL_ATTACHMENT_SCAN_STATUS,
  MAIL_DELIVERY_STATUS,
  MAIL_DIRECTION,
  MAIL_MESSAGE_KIND,
} from './mail.constants'
import { normalizeEmailAddress, sanitizeMailHtml } from './mail.utils'
import { MailMessageService } from './message/message.service'
import { businessError } from '../../common/exceptions/business-error'
import { STORAGE_SERVICE, type StorageService } from '../../common/storage/storage.interface'
import type {
  CrmBrandMailSendInput,
  CrmBrandMailSendResult,
  CrmMailPort,
  CrmMailSuppressionResult,
} from '../crm/crm-ports.registry'

@Injectable()
export class MailCrmPortService implements CrmMailPort {
  private readonly logger = new Logger(MailCrmPortService.name)

  constructor(
    @InjectRepository(MailMessageEntity)
    private readonly messageRepo: Repository<MailMessageEntity>,
    @InjectRepository(MailThreadEntity)
    private readonly threadRepo: Repository<MailThreadEntity>,
    @InjectRepository(MailSenderIdentityEntity)
    private readonly senderIdentityRepo: Repository<MailSenderIdentityEntity>,
    private readonly messageService: MailMessageService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {}

  async verifyBuyerReply(messageId: string, siteId: string, opportunityId: string, userId: string): Promise<boolean> {
    const message = await this.messageRepo.findOne({
      where: { id: messageId, siteId, direction: MAIL_DIRECTION.INBOUND, messageKind: MAIL_MESSAGE_KIND.BUSINESS },
    })
    if (!message)
      return false
    const thread = await this.threadRepo.findOne({ where: { id: message.threadId, siteId, opportunityId } })
    if (!thread)
      return false
    await this.messageService.assertThreadAccess(thread, userId)
    return true
  }

  /** 检查邮箱是否命中全局抑制名单（退订 / 硬退信 / 投诉 / 明确拒绝） */
  async checkSuppression(email: string): Promise<CrmMailSuppressionResult> {
    return this.messageService.checkSuppression(email)
  }

  /** CRM 一对一品牌发信入队（与业务写同事务；身份缺省取站点默认发信身份） */
  async enqueueOneToOneMail(
    input: CrmBrandMailSendInput,
    manager?: EntityManager,
  ): Promise<CrmBrandMailSendResult> {
    const identity = await this.resolveSenderIdentity(input.siteId, input.senderIdentityId, manager)
    const reply = input.quoteReply
    if (reply && (identity.mailboxId !== reply.mailboxId || identity.fromEmail !== reply.from)) throw businessError('原发信身份已变更')
    const toEmail = normalizeEmailAddress(input.toEmail)
    await this.messageService.assertRecipientsNotSuppressed([toEmail])

    const now = new Date()
    const thread = await this.resolveThread(input, manager, now)
    const sanitizedHtml = sanitizeMailHtml(input.bodyHtml) ?? ''

    const saveMessage = async (em: EntityManager): Promise<CrmBrandMailSendResult> => {
      const message = await em.getRepository(MailMessageEntity).save(
        em.getRepository(MailMessageEntity).create({
          threadId: thread.id,
          mailboxId: identity.mailboxId,
          siteId: input.siteId,
          rfcMessageId: null,
          inReplyTo: reply?.rfc ?? null,
          referencesIds: reply?.rfc ? [reply.rfc] : [],
          dedupFingerprint: `crm:${now.getTime()}:${toEmail}`,
          direction: MAIL_DIRECTION.CRM_OUTBOUND,
          messageKind: MAIL_MESSAGE_KIND.BUSINESS,
          fromAddress: identity.fromEmail,
          toAddresses: [toEmail],
          ccAddresses: [],
          subject: input.subject,
          bodyText: null,
          bodyHtmlSanitized: sanitizedHtml,
          routingEvidence: {
            senderIdentityId: identity.id,
            replyToEmail: identity.replyToEmail,
            origin: 'CRM',
            ...(reply ? { pricingLetterId: reply.letterId, pricingReplyId: reply.replyId, pricingOpportunityId: reply.opportunityId } : {}),
            recommendationTaskId: input.recommendationTaskId,
            ...(input.attachmentSha256 ? { pdfSha256: input.attachmentSha256 } : {}),
            contactId: input.contactId,
            accountId: input.accountId,
          },
          deliveryStatus: MAIL_DELIVERY_STATUS.QUEUED,
          sentOrReceivedAt: now,
          creator: input.ownerId,
          updater: input.ownerId,
        }),
      )

      thread.lastMessageAt = now
      thread.messageCount += 1
      await em.getRepository(MailThreadEntity).save(thread)

      // 出站附件（如报价 PDF）：登记到消息附件表并引用原存储键，SMTP 发送时由处理器读取
      if (input.attachmentStorageKey?.trim()) {
        const pdf = await this.storage.getObject(input.attachmentStorageKey.trim())
        if (!pdf.length || (input.attachmentSha256 && createHash('sha256').update(pdf).digest('hex') !== input.attachmentSha256)) throw businessError('报价附件已变化，请重新生成')
        await em.getRepository(MailAttachmentEntity).save(
          em.getRepository(MailAttachmentEntity).create({
            messageId: message.id,
            siteId: input.siteId,
            fileName: (input.attachmentFileName?.trim() ?? 'attachment').slice(0, 200),
            storageKey: input.attachmentStorageKey.trim(),
            mimeType: 'application/pdf',
            fileSize: String(pdf.length),
            scanStatus: MAIL_ATTACHMENT_SCAN_STATUS.SAFE,
          }),
        )
      }

      const { task } = await this.messageService.enqueueBrandSendTask({
        manager: em,
        mailMessageId: message.id,
        mailboxId: identity.mailboxId,
        ownerId: input.ownerId,
      })

      message.routingEvidence = { ...message.routingEvidence, outboxTaskId: task.id, replayNo: 1 }
      await em.getRepository(MailMessageEntity).save(message)

      return { mailMessageId: message.id, outboxTaskId: task.id }
    }

    if (manager)
      return saveMessage(manager)

    // 未传事务管理器时以独立事务执行
    return this.messageRepo.manager.connection.transaction(async em => saveMessage(em))
  }

  /** 撤销尚未投递的一对一邮件（排队窗口内有效） */
  async cancelQueuedMail(mailMessageId: string, manager?: EntityManager): Promise<boolean> {
    const repo = manager ? manager.getRepository(MailMessageEntity) : this.messageRepo
    const message = await repo.findOne({ where: { id: mailMessageId } })
    if (message?.deliveryStatus !== MAIL_DELIVERY_STATUS.QUEUED)
      return false

    message.deliveryStatus = MAIL_DELIVERY_STATUS.CANCELLED
    await repo.save(message)

    const outboxTaskId = typeof message.routingEvidence?.outboxTaskId === 'string'
      ? message.routingEvidence.outboxTaskId
      : null
    if (outboxTaskId)
      await this.messageService.cancelOutboxTask(outboxTaskId, 'CRM 发起撤销')

    this.logger.log(`CRM 端口撤销排队邮件 [messageId=${mailMessageId}]`)
    return true
  }

  private async resolveSenderIdentity(
    siteId: string,
    senderIdentityId: string | null | undefined,
    manager?: EntityManager,
  ): Promise<MailSenderIdentityEntity> {
    const repo = manager ? manager.getRepository(MailSenderIdentityEntity) : this.senderIdentityRepo

    if (senderIdentityId) {
      const identity = await repo.findOne({ where: { id: senderIdentityId, siteId } })
      if (!identity?.isVerified) {
        throw businessError(MailErrorCode.SENDER_IDENTITY_NOT_EXISTS.message, {
          code: MailErrorCode.SENDER_IDENTITY_NOT_EXISTS,
        })
      }
      return identity
    }

    const defaultIdentity = await repo.findOne({
      where: { siteId, isDefault: true, isVerified: true },
    })
    if (!defaultIdentity) {
      throw businessError(MailErrorCode.SENDER_IDENTITY_NOT_EXISTS.message, {
        code: MailErrorCode.SENDER_IDENTITY_NOT_EXISTS,
      })
    }
    return defaultIdentity
  }

  /** CRM 一对一发信线程归并：同站同联系人既有线程优先，否则新建 */
  private async resolveThread(
    input: CrmBrandMailSendInput,
    manager: EntityManager | undefined,
    now: Date,
  ): Promise<MailThreadEntity> {
    const repo = manager ? manager.getRepository(MailThreadEntity) : this.threadRepo

    if (input.quoteReply) {
      const target = await repo.findOneBy({ id: input.quoteReply.threadId, siteId: input.siteId, ownerId: input.ownerId, accountId: input.accountId, contactId: input.contactId!, opportunityId: input.quoteReply.opportunityId })
      if (!target) throw businessError('报价会话或商机已变化')
      return target
    }
    if (input.contactId) {
      const existing = await repo.findOne({
        where: { siteId: input.siteId, contactId: input.contactId },
        order: { lastMessageAt: 'DESC' },
      })
      if (existing)
        return existing
    }

    return repo.save(
      repo.create({
        siteId: input.siteId,
        accountId: input.accountId,
        contactId: input.contactId,
        opportunityId: null,
        ownerId: input.ownerId,
        subject: input.subject,
        lastMessageAt: now,
        messageCount: 0,
        creator: input.ownerId,
        updater: input.ownerId,
      }),
    )
  }
}
