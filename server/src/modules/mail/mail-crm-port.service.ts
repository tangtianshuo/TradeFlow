/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: CRM 邮件端口适配器：实现 CrmMailPort（全局抑制检查、一对一品牌发信入队与撤销）并启动期反向注册
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import { In } from 'typeorm'
import type { EntityManager, Repository } from 'typeorm'

import { MailAttachmentEntity } from './entities/mail-attachment.entity'
import { MailMailboxEntity } from './entities/mail-mailbox.entity'
import { MailMessageEntity } from './entities/mail-message.entity'
import { MailRouteRuleEntity } from './entities/mail-route-rule.entity'
import { MailSenderIdentityEntity } from './entities/mail-sender-identity.entity'
import { MailThreadEntity } from './entities/mail-thread.entity'
import { MailErrorCode } from './error-codes'
import {
  MAIL_ATTACHMENT_SCAN_STATUS,
  MAIL_DELIVERY_STATUS,
  MAIL_DIRECTION,
  MAIL_HEALTH_STATUS,
  MAIL_MESSAGE_KIND,
} from './mail.constants'
import { normalizeEmailAddress, sanitizeMailHtml } from './mail.utils'
import { MailMessageService } from './message/message.service'
import { businessError } from '../../common/exceptions/business-error'
import { STORAGE_SERVICE, type StorageService } from '../../common/storage/storage.interface'
import type {
  CrmAutoReceiptMailInput,
  CrmBackfillThreadContextInput,
  CrmBrandMailSendInput,
  CrmBrandMailSendResult,
  CrmListThreadsByOpportunityInput,
  CrmMailPort,
  CrmMailSuppressionResult,
  CrmOpportunityMailMessageItem,
  CrmOpportunityMailThreadItem,
  CrmSiteMailReadinessResult,
} from '../crm/crm-ports.registry'
import { CrmInquiryEntity } from '../crm/entities/crm-inquiry.entity'
import { SiteScopeService } from '../system/scope/site-scope.service'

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
    @Optional()
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo?: Repository<CrmInquiryEntity>,
    @Optional()
    private readonly siteScopeService?: SiteScopeService,
    @Optional()
    @InjectRepository(MailRouteRuleEntity)
    private readonly routeRuleRepo?: Repository<MailRouteRuleEntity>,
    @Optional()
    @InjectRepository(MailMailboxEntity)
    private readonly mailboxRepo?: Repository<MailMailboxEntity>,
  ) {}

  /**
   * AI 服务账号外发硬门禁：统一委托 MailMessageService 单一真相源校验真人或真人显式批准的 AI 审批单。
   */
  async assertHumanOrApprovedAiSender(
    actorUserId: string | null | undefined,
    approvedAiApprovalId?: string | null,
    manager?: EntityManager,
  ): Promise<void> {
    await this.messageService.assertHumanOrApprovedAiSender(
      actorUserId,
      approvedAiApprovalId,
      manager,
    )
  }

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
    await this.assertHumanOrApprovedAiSender(input.ownerId, input.approvedAiApprovalId, manager)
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
            ...(input.opportunityId ? { opportunityId: input.opportunityId } : {}),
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

  /**
   * 独立站表单买家固定模板收件确认回执入队（设计文档 §5.2.3）：
   * 显式标记 messageKind = AUTO_REPLY (1)，在 SMTP 250 OK 时不写入人工首复时长。
   */
  async enqueueAutoReceiptMail(
    input: CrmAutoReceiptMailInput,
    manager?: EntityManager,
  ): Promise<CrmBrandMailSendResult> {
    const identity = await this.resolveSenderIdentity(input.siteId, input.senderIdentityId, manager)
    const toEmail = normalizeEmailAddress(input.toEmail)
    await this.messageService.assertRecipientsNotSuppressed([toEmail])

    const now = new Date()
    const sanitizedHtml = sanitizeMailHtml(input.bodyHtml) ?? ''
    const emailDigest = createHash('sha256').update(toEmail).digest('hex').slice(0, 16)
    const dedupFingerprint = `crm:auto-receipt:${input.inquiryId}:${emailDigest}`

    const saveReceipt = async (em: EntityManager): Promise<CrmBrandMailSendResult> => {
      const txMessageRepo = em.getRepository(MailMessageEntity)
      const existingMessage = await txMessageRepo.findOne({
        where: { dedupFingerprint },
      })
      if (existingMessage) {
        const existingOutboxTaskId = typeof existingMessage.routingEvidence?.outboxTaskId === 'string'
          ? existingMessage.routingEvidence.outboxTaskId
          : null
        return {
          mailMessageId: existingMessage.id,
          outboxTaskId: existingOutboxTaskId,
        }
      }

      const inqRepo = this.inquiryRepo ? em.getRepository(CrmInquiryEntity) : null
      const inquiry = inqRepo
        ? await inqRepo.findOne({ where: { id: input.inquiryId } })
        : null
      const effectiveOwnerId = input.ownerId ?? inquiry?.ownerId ?? null

      const txThreadRepo = em.getRepository(MailThreadEntity)
      let thread: MailThreadEntity | null = null
      if (inquiry?.opportunityId) {
        thread = await txThreadRepo.findOne({
          where: { siteId: input.siteId, opportunityId: inquiry.opportunityId },
          order: { lastMessageAt: 'DESC' },
        })
      }
      thread ??= await txThreadRepo.save(
        txThreadRepo.create({
          siteId: input.siteId,
          accountId: inquiry?.accountId ?? null,
          contactId: inquiry?.contactId ?? null,
          opportunityId: inquiry?.opportunityId ?? null,
          ownerId: effectiveOwnerId,
          subject: input.subject,
          lastMessageAt: now,
          messageCount: 0,
          ...(effectiveOwnerId ? { creator: effectiveOwnerId, updater: effectiveOwnerId } : {}),
        }),
      )

      const message = await txMessageRepo.save(
        txMessageRepo.create({
          threadId: thread.id,
          mailboxId: identity.mailboxId,
          siteId: input.siteId,
          rfcMessageId: null,
          inReplyTo: null,
          referencesIds: [],
          dedupFingerprint,
          direction: MAIL_DIRECTION.CRM_OUTBOUND,
          messageKind: MAIL_MESSAGE_KIND.AUTO_REPLY,
          fromAddress: identity.fromEmail,
          toAddresses: [toEmail],
          ccAddresses: [],
          subject: input.subject,
          bodyText: null,
          bodyHtmlSanitized: sanitizedHtml,
          routingEvidence: {
            senderIdentityId: identity.id,
            replyToEmail: identity.replyToEmail,
            origin: 'CRM_AUTO_RECEIPT',
            inquiryId: input.inquiryId,
          },
          deliveryStatus: MAIL_DELIVERY_STATUS.QUEUED,
          sentOrReceivedAt: now,
          ...(effectiveOwnerId ? { creator: effectiveOwnerId, updater: effectiveOwnerId } : {}),
        }),
      )

      thread.lastMessageAt = now
      thread.messageCount += 1
      await txThreadRepo.save(thread)

      const { task } = await this.messageService.enqueueBrandSendTask({
        manager: em,
        mailMessageId: message.id,
        mailboxId: identity.mailboxId,
        ownerId: effectiveOwnerId ?? '',
      })

      message.routingEvidence = { ...message.routingEvidence, outboxTaskId: task.id, replayNo: 1 }
      await txMessageRepo.save(message)

      return { mailMessageId: message.id, outboxTaskId: task.id }
    }

    if (manager)
      return saveReceipt(manager)
    return this.messageRepo.manager.connection.transaction(async em => saveReceipt(em))
  }

  /**
   * 按商机或来源邮件读取往来邮件会话与消息时间线（强制校验 SiteScopeService 跨站与记录范围隔离）。
   */
  async listThreadsByOpportunity(
    input: CrmListThreadsByOpportunityInput,
  ): Promise<CrmOpportunityMailThreadItem[]> {
    if (this.siteScopeService)
      await this.siteScopeService.assertSiteAccess(input.userId, input.siteId)

    if (!input.opportunityId && !input.sourceMailMessageId)
      return []

    const candidateMap = new Map<string, MailThreadEntity>()
    const fallbackOwnerByThreadId = new Map<string, string | null>()

    if (input.opportunityId) {
      const oppThreads = await this.threadRepo.find({
        where: { siteId: input.siteId, opportunityId: input.opportunityId },
        order: { lastMessageAt: 'DESC' },
      })
      for (const item of oppThreads)
        candidateMap.set(item.id, item)
    }

    if (input.sourceMailMessageId) {
      const sourceInquiry = this.inquiryRepo
        ? await this.inquiryRepo.findOne({
            where: {
              sourceMailMessageId: input.sourceMailMessageId,
              siteId: input.siteId,
              ...(input.opportunityId ? { opportunityId: input.opportunityId } : {}),
            },
          })
        : null

      const sourceMsg = await this.messageRepo.findOne({ where: { id: input.sourceMailMessageId } })
      const sourceMsgSiteAllowed = sourceMsg
        ? (sourceMsg.siteId === input.siteId || (sourceMsg.siteId === null && Boolean(sourceInquiry)))
        : false

      if (sourceMsg && sourceMsgSiteAllowed && !candidateMap.has(sourceMsg.threadId)) {
        const sourceThread = await this.threadRepo.findOne({ where: { id: sourceMsg.threadId } })
        if (sourceThread) {
          const threadSiteAllowed = sourceThread.siteId === input.siteId
            || (sourceThread.siteId === null && Boolean(sourceInquiry))
          const threadOppAllowed = !input.opportunityId
            || sourceThread.opportunityId === input.opportunityId
            || (sourceThread.opportunityId === null && Boolean(sourceInquiry))

          if (threadSiteAllowed && threadOppAllowed) {
            candidateMap.set(sourceThread.id, sourceThread)
            fallbackOwnerByThreadId.set(sourceThread.id, sourceInquiry?.ownerId ?? null)
          }
        }
      }
    }

    const accessibleThreads: MailThreadEntity[] = []
    for (const thread of candidateMap.values()) {
      if (thread.siteId && thread.siteId !== input.siteId)
        continue

      const fallbackInquiryOwnerId = fallbackOwnerByThreadId.get(thread.id) ?? null
      const effectiveOwnerId = thread.ownerId ?? fallbackInquiryOwnerId ?? thread.creator ?? null
      const scopedThread = {
        ...thread,
        siteId: input.siteId,
        ownerId: effectiveOwnerId,
      } as MailThreadEntity

      try {
        await this.messageService.assertThreadAccess(scopedThread, input.userId)
        accessibleThreads.push(thread)
      }
      catch {
        continue
      }
    }

    if (accessibleThreads.length === 0)
      return []

    accessibleThreads.sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime())

    const allMessages = await this.messageRepo.find({
      where: { threadId: In(accessibleThreads.map(t => t.id)) },
      order: { sentOrReceivedAt: 'ASC' },
    })

    const messagesByThread = new Map<string, CrmOpportunityMailMessageItem[]>()
    for (const msg of allMessages) {
      const bucket = messagesByThread.get(msg.threadId) ?? []
      bucket.push({
        id: msg.id,
        direction: msg.direction,
        messageKind: msg.messageKind,
        fromAddress: msg.fromAddress,
        toAddresses: msg.toAddresses,
        subject: msg.subject,
        bodyText: msg.bodyText,
        bodyHtmlSanitized: msg.bodyHtmlSanitized,
        deliveryStatus: msg.deliveryStatus,
        sentOrReceivedAt: msg.sentOrReceivedAt,
      })
      messagesByThread.set(msg.threadId, bucket)
    }

    return accessibleThreads.map(thread => ({
      id: thread.id,
      siteId: thread.siteId,
      accountId: thread.accountId,
      contactId: thread.contactId,
      opportunityId: thread.opportunityId,
      ownerId: thread.ownerId,
      subject: thread.subject,
      lastMessageAt: thread.lastMessageAt,
      messageCount: thread.messageCount,
      messages: messagesByThread.get(thread.id) ?? [],
    }))
  }

  /** 将入站邮件转 CRM 受理产生的客户/联系人/商机/负责人回填至原邮件线程（仅填充当前为空的字段） */
  async backfillThreadCrmContext(
    input: CrmBackfillThreadContextInput,
    manager?: EntityManager,
  ): Promise<void> {
    const msgRepo = manager ? manager.getRepository(MailMessageEntity) : this.messageRepo
    const thRepo = manager ? manager.getRepository(MailThreadEntity) : this.threadRepo

    const message = await msgRepo.findOne({ where: { id: input.mailMessageId } })
    if (!message)
      return

    const thread = await thRepo.findOne({ where: { id: message.threadId } })
    if (!thread)
      return

    let changed = false
    if (thread.accountId == null && input.accountId != null) {
      thread.accountId = input.accountId
      changed = true
    }
    if (thread.contactId == null && input.contactId != null) {
      thread.contactId = input.contactId
      changed = true
    }
    if (thread.opportunityId == null && input.opportunityId != null) {
      thread.opportunityId = input.opportunityId
      changed = true
    }
    if (thread.ownerId == null && input.ownerId != null) {
      thread.ownerId = input.ownerId
      changed = true
    }

    if (changed)
      await thRepo.save(thread)
  }

  /** 检查站点品牌邮箱收发链路投产就绪状态（路由规则 + 物理邮箱健康度 + 默认已验证发信身份） */
  async inspectSiteMailReadiness(siteId: string): Promise<CrmSiteMailReadinessResult> {
    const resolvedRouteRepo = this.routeRuleRepo ?? this.tryGetRepo(MailRouteRuleEntity)
    const resolvedMailboxRepo = this.mailboxRepo ?? this.tryGetRepo(MailMailboxEntity)

    const enabledRoutes = resolvedRouteRepo
      ? await resolvedRouteRepo.find({ where: { siteId, isEnabled: true } })
      : []
    const routeBound = enabledRoutes.length > 0

    const defaultSender = await this.senderIdentityRepo.findOne({
      where: { siteId, isDefault: true, isVerified: true },
    })
    const defaultSenderReady = Boolean(defaultSender)

    const mailboxIds = [
      ...new Set([
        ...enabledRoutes.map(r => r.mailboxId),
        ...(defaultSender ? [defaultSender.mailboxId] : []),
      ]),
    ]
    const mailboxes = resolvedMailboxRepo && mailboxIds.length > 0
      ? await resolvedMailboxRepo.find({ where: { id: In(mailboxIds) } })
      : []
    const mailboxById = new Map(mailboxes.map(mb => [mb.id, mb]))

    const routeMailboxHealthy = routeBound && enabledRoutes.some((r) => {
      const mb = mailboxById.get(r.mailboxId)
      return Boolean(mb?.isEnabled && mb.healthStatus === MAIL_HEALTH_STATUS.HEALTHY)
    })
    const senderMailboxHealthy = !defaultSender || (() => {
      const mb = mailboxById.get(defaultSender.mailboxId)
      return Boolean(mb?.isEnabled && mb.healthStatus === MAIL_HEALTH_STATUS.HEALTHY)
    })()
    const mailboxHealthy = routeMailboxHealthy && senderMailboxHealthy
    const ready = routeBound && mailboxHealthy && defaultSenderReady

    const reasons: string[] = []
    if (!routeBound)
      reasons.push('尚未绑定启用中的站点收件路由规则')
    else if (!mailboxHealthy)
      reasons.push('关联物理邮箱未启用或连通性健康检查未通过')
    if (!defaultSenderReady)
      reasons.push('尚未配置已验证的站点默认品牌发信身份')

    return {
      ready,
      routeBound,
      mailboxHealthy,
      defaultSenderReady,
      senderEmail: defaultSender?.fromEmail ?? null,
      reason: ready ? null : reasons.join('；'),
    }
  }

  private tryGetRepo<T extends object>(entity: new () => T): Repository<T> | null {
    const em = this.messageRepo?.manager
    if (!em || typeof em.getRepository !== 'function')
      return null
    try {
      return em.getRepository(entity)
    }
    catch {
      return null
    }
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
    if (input.threadId) {
      const byId = await repo.findOne({ where: { id: input.threadId, siteId: input.siteId } })
      if (byId) {
        if (!byId.opportunityId && input.opportunityId)
          byId.opportunityId = input.opportunityId
        if (!byId.ownerId && input.ownerId)
          byId.ownerId = input.ownerId
        return byId
      }
    }
    if (input.opportunityId) {
      const byOpp = await repo.findOne({
        where: { siteId: input.siteId, opportunityId: input.opportunityId },
        order: { lastMessageAt: 'DESC' },
      })
      if (byOpp) {
        if (!byOpp.ownerId && input.ownerId)
          byOpp.ownerId = input.ownerId
        return byOpp
      }
    }
    if (input.contactId) {
      const existing = await repo.findOne({
        where: { siteId: input.siteId, contactId: input.contactId },
        order: { lastMessageAt: 'DESC' },
      })
      if (existing) {
        if (!existing.opportunityId && input.opportunityId)
          existing.opportunityId = input.opportunityId
        if (!existing.ownerId && input.ownerId)
          existing.ownerId = input.ownerId
        return existing
      }
    }

    return repo.save(
      repo.create({
        siteId: input.siteId,
        accountId: input.accountId,
        contactId: input.contactId,
        opportunityId: input.opportunityId ?? null,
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
