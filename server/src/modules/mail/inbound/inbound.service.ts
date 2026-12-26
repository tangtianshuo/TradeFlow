/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 收信归档管线服务：指纹去重、防环路分类、Sent 有限归档（ADR-06）、线程归并、路由裁决与退信抑制联动
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, In } from 'typeorm'
import type { EntityManager, Repository } from 'typeorm'

import type { IntakeRetryPayload } from './intake-retry.handler'
import type { StorageService } from '../../../common/storage/storage.interface'
import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import { normalizeStorageKey } from '../../../common/storage/storage.interface'
import { OutboxService } from '../../../worker/outbox.service'
import {
  CRM_INQUIRY_SOURCE,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
} from '../../crm/crm.constants'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../../crm/entities/crm-todo.entity'
import type { UnifiedIntakeInput } from '../../crm/intake/intake.service'
import { CrmIntakeService } from '../../crm/intake/intake.service'
import { CrmRoutingService } from '../../crm/routing/routing.service'
import { calcSlaDeadline } from '../../crm/routing/sla.utils'
import { registerReply } from '../../growth/prospect/reply-record'
import { NOTIFICATION_BIZ_TYPES } from '../../notification/notification.constants'
import { NotificationService } from '../../notification/notification.service'
import { MailAttachmentEntity } from '../entities/mail-attachment.entity'
import { MailInboundRecordEntity } from '../entities/mail-inbound-record.entity'
import type { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailMessageEntity } from '../entities/mail-message.entity'
import { MailRouteRuleEntity } from '../entities/mail-route-rule.entity'
import { MailSuppressionListEntity } from '../entities/mail-suppression-list.entity'
import { MailThreadEntity } from '../entities/mail-thread.entity'
import { MailUnassignedQueueEntity } from '../entities/mail-unassigned-queue.entity'
import { MAIL_OUTBOX_TASKS } from '../mail.constants'
import {
  MAIL_ATTACHMENTS_PREFIX,
  MAIL_DELIVERY_STATUS,
  MAIL_DIRECTION,
  MAIL_IMAP_INBOX_FOLDER,
  MAIL_MESSAGE_KIND,
  MAIL_SUPPRESSION_REASON,
  MAIL_UNASSIGNED_QUEUE_TYPE,
  MAIL_UNASSIGNED_STATUS,
} from '../mail.constants'
import {
  classifyInboundMail,
  computeDedupFingerprint,
  digestBodyText,
  normalizeEmailAddress,
  resolveRouteDecision,
  sanitizeMailHtml,
} from '../mail.utils'
import type { ParsedImapMessage } from '../transport/mail-clients'

export interface FolderSyncStats {
  folder: string
  fetched: number
  /** 命中已有消息的跨箱副本数 */
  duplicates: number
  /** 新落库消息数 */
  archived: number
  /** Sent 未满足归档条件进入待确认清单数 */
  pendingConfirm: number
}

@Injectable()
export class MailInboundService {
  private readonly logger = new Logger(MailInboundService.name)

  constructor(
    @InjectRepository(MailMessageEntity)
    private readonly messageRepo: Repository<MailMessageEntity>,
    @InjectRepository(MailThreadEntity)
    private readonly threadRepo: Repository<MailThreadEntity>,
    @InjectRepository(MailRouteRuleEntity)
    private readonly routeRuleRepo: Repository<MailRouteRuleEntity>,
    @InjectRepository(MailUnassignedQueueEntity)
    private readonly unassignedRepo: Repository<MailUnassignedQueueEntity>,
    @InjectRepository(MailAttachmentEntity)
    private readonly attachmentRepo: Repository<MailAttachmentEntity>,
    @InjectRepository(MailSuppressionListEntity)
    private readonly suppressionRepo: Repository<MailSuppressionListEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepo: Repository<CrmContactEntity>,
    private readonly dataSource: DataSource,
    private readonly outboxService: OutboxService,
    @Inject(STORAGE_SERVICE)
    @Optional()
    private readonly storageService?: StorageService,
    @Optional()
    private readonly crmIntakeService?: CrmIntakeService,
    @Optional()
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo?: Repository<CrmInquiryEntity>,
    @Optional()
    @InjectRepository(CrmActivityLogEntity)
    private readonly activityLogRepo?: Repository<CrmActivityLogEntity>,
    @Optional()
    @InjectRepository(CrmTodoEntity)
    private readonly todoRepo?: Repository<CrmTodoEntity>,
    @Optional()
    private readonly notificationService?: NotificationService,
    @Optional()
    private readonly crmRoutingService?: CrmRoutingService,
    @Optional()
    @InjectRepository(CrmOpportunityEntity)
    private readonly opportunityRepo?: Repository<CrmOpportunityEntity>,
  ) {}

  /**
   * 单文件夹增量落库（设计文档 §3.2）：
   * 逐封「先持久化再推进游标」，单封失败即中止本轮（游标不推进，下轮重拉靠指纹幂等跳过）。
   */
  async syncFolder(input: {
    mailbox: MailMailboxEntity
    folder: string
    /** 该邮箱自身的全部可信地址（自发回流识别） */
    selfAddresses: string[]
    /** 拉取并解析好的新邮件（由 handler 经 IMAP 客户端取得） */
    messages: ParsedImapMessage[]
  }): Promise<FolderSyncStats> {
    const stats: FolderSyncStats = {
      folder: input.folder,
      fetched: input.messages.length,
      duplicates: 0,
      archived: 0,
      pendingConfirm: 0,
    }

    const enabledRules = await this.routeRuleRepo.find({ where: { isEnabled: true } })

    for (const parsed of input.messages) {
      try {
        const outcome = await this.processOne({
          mailbox: input.mailbox,
          folder: input.folder,
          selfAddresses: input.selfAddresses,
          parsed,
          enabledRules,
        })
        if (outcome === 'DUPLICATE')
          stats.duplicates += 1
        else if (outcome === 'PENDING_CONFIRM')
          stats.pendingConfirm += 1
        else if (outcome === 'ARCHIVED')
          stats.archived += 1
      }
      catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        this.logger.warn(
          `收信落库失败中止本轮同步 [mailbox=${input.mailbox.emailAddress}, folder=${input.folder}, uid=${parsed.uid}]：${message}`,
        )
        throw err
      }
    }

    return stats
  }

  private async processOne(input: {
    mailbox: MailMailboxEntity
    folder: string
    selfAddresses: string[]
    parsed: ParsedImapMessage
    enabledRules: MailRouteRuleEntity[]
  }): Promise<'DUPLICATE' | 'ARCHIVED' | 'PENDING_CONFIRM'> {
    const { mailbox, folder, parsed } = input
    const isSentFolder = folder.toUpperCase() !== MAIL_IMAP_INBOX_FOLDER.toUpperCase()

    // 1. 去重指纹：Message-ID 或信封+内容哈希（跨箱副本共享同一指纹）
    const fingerprint = computeDedupFingerprint({
      rfcMessageId: parsed.rfcMessageId,
      fallback: {
        fromAddress: parsed.fromAddress,
        toAddresses: parsed.toAddresses,
        subject: parsed.subject,
        sentOrReceivedAt: parsed.sentOrReceivedAt.toISOString(),
        bodyDigest: digestBodyText(parsed.bodyText),
      },
    })

    const existing = await this.messageRepo.findOne({
      where: { dedupFingerprint: fingerprint },
    })
    if (existing) {
      // 跨箱副本：仅登记收件记录，不重复触发 CRM
      await this.dataSource.transaction(async (manager) => {
        await manager.getRepository(MailInboundRecordEntity).save(
          manager.getRepository(MailInboundRecordEntity).create({
            messageId: existing.id,
            mailboxId: mailbox.id,
            folderName: folder.slice(0, 80),
            uid: String(parsed.uid),
            envelopeTo: [...parsed.toAddresses, ...parsed.ccAddresses],
            receivedAt: parsed.sentOrReceivedAt,
          }),
        )
      })
      return 'DUPLICATE'
    }

    // 2. 防环路分类：自发回流 / 自动回复 / NDR 退信
    const envelopeRecipients = [
      parsed.headers['delivered-to'] ?? '',
      ...parsed.toAddresses,
      ...parsed.ccAddresses,
    ].map(addr => normalizeEmailAddress(addr)).filter(Boolean)

    const classification = classifyInboundMail({
      fromAddress: parsed.fromAddress,
      selfAddresses: input.selfAddresses,
      headers: parsed.headers,
      subject: parsed.subject,
    })

    // 3. Sent 文件夹有限归档（ADR-06）：命中既有业务线程或 CRM 已知联系人才归档正文
    const replyChainThreadId = await this.findThreadIdByReplyChain(mailbox.id, parsed.inReplyTo, parsed.referencesIds)
    if (isSentFolder) {
      const knownContact = await this.findKnownContact([...parsed.toAddresses, ...parsed.ccAddresses])
      if (!replyChainThreadId && !knownContact) {
        // 未命中 (a)(b)：落元数据（无正文无附件）进入待确认清单，人工确认后方为业务归档
        await this.archiveSentPendingConfirm({ mailbox, folder, parsed, fingerprint, classification })
        return 'PENDING_CONFIRM'
      }
    }

    // 4. 路由裁决（仅入站方向）：唯一可信路由归站；歧义/未命中进待归站队列
    const routeDecision = isSentFolder
      ? ({ kind: 'NONE' } as const)
      : resolveRouteDecision(
          input.enabledRules.map(rule => ({
            routeType: rule.routeType,
            siteId: rule.siteId,
            recipientAddress: rule.recipientAddress,
            isEnabled: rule.isEnabled,
          })),
          envelopeRecipients,
        )

    const siteId = routeDecision.kind === 'UNIQUE' ? routeDecision.siteId : null

    // 5. 事务落库：消息 + 线程归并 + 待归站队列 + 退信抑制联动
    const { messageId, thread: archivedThread } = await this.dataSource.transaction(async (manager) => {
      const txMessageRepo = manager.getRepository(MailMessageEntity)
      const txThreadRepo = manager.getRepository(MailThreadEntity)

      const thread = replyChainThreadId
        ? await txThreadRepo.findOne({ where: { id: replyChainThreadId } })
        : await txThreadRepo.save(
            txThreadRepo.create({
              siteId,
              accountId: null,
              contactId: null,
              opportunityId: null,
              ownerId: null,
              subject: parsed.subject || '（无主题）',
              lastMessageAt: parsed.sentOrReceivedAt,
              messageCount: 0,
            }),
          )

      if (!thread) {
        throw new Error('线程落库失败')
      }

      const message = await txMessageRepo.save(
        txMessageRepo.create({
          threadId: thread.id,
          mailboxId: mailbox.id,
          siteId: thread.siteId ?? siteId,
          rfcMessageId: parsed.rfcMessageId,
          inReplyTo: parsed.inReplyTo,
          referencesIds: parsed.referencesIds,
          dedupFingerprint: fingerprint,
          direction: isSentFolder ? MAIL_DIRECTION.CLIENT_SENT_ARCHIVE : MAIL_DIRECTION.INBOUND,
          messageKind: classification.messageKind,
          fromAddress: normalizeEmailAddress(parsed.fromAddress),
          toAddresses: parsed.toAddresses,
          ccAddresses: parsed.ccAddresses,
          subject: parsed.subject,
          bodyText: parsed.bodyText,
          bodyHtmlSanitized: sanitizeMailHtml(parsed.bodyHtml),
          routingEvidence: {
            folder,
            uid: parsed.uid,
            deliveredTo: parsed.headers['delivered-to'] ?? null,
            routeDecision: routeDecision.kind,
            routeSiteId: siteId,
          },
          deliveryStatus: MAIL_DELIVERY_STATUS.RECEIVED_OR_DRAFT,
          sentOrReceivedAt: parsed.sentOrReceivedAt,
        }),
      )

      thread.lastMessageAt = parsed.sentOrReceivedAt
      thread.messageCount += 1
      await txThreadRepo.save(thread)

      if (replyChainThreadId && siteId && thread.siteId === siteId && !isSentFolder && classification.messageKind === MAIL_MESSAGE_KIND.BUSINESS)
        await registerReply(manager, this.outboxService, thread, message)

      // 入站歧义/未命中路由：进入待归站人工队列（不漏单也不误路由）
      if (
        !isSentFolder
        && classification.messageKind === MAIL_MESSAGE_KIND.BUSINESS
        && routeDecision.kind !== 'UNIQUE'
      ) {
        await manager.getRepository(MailUnassignedQueueEntity).save(
          manager.getRepository(MailUnassignedQueueEntity).create({
            messageId: message.id,
            mailboxId: mailbox.id,
            queueType: MAIL_UNASSIGNED_QUEUE_TYPE.UNASSIGNED_INBOUND,
            fromAddress: normalizeEmailAddress(parsed.fromAddress),
            toAddresses: parsed.toAddresses,
            subject: parsed.subject,
            reason: routeDecision.kind === 'AMBIGUOUS'
              ? '抄送或转发命中多个站点别名，需人工归站'
              : '未命中任何可信收件路由',
            candidateSiteIds: routeDecision.kind === 'AMBIGUOUS' ? routeDecision.candidateSiteIds : [],
            status: MAIL_UNASSIGNED_STATUS.PENDING,
            receivedAt: parsed.sentOrReceivedAt,
          }),
        )
      }

      // NDR 退信联动：定位被退的出站消息置 BOUNCED，并将失败地址写入抑制名单
      if (classification.messageKind === MAIL_MESSAGE_KIND.NDR_BOUNCE) {
        await this.linkBounceToOutbound(manager, mailbox.id, parsed)
      }

      return { messageId: message.id, thread }
    })

    // 6. 附件私有落盘（事务外：存储失败仅记录，不影响正文归档）
    await this.storeAttachments({ mailbox, messageId, siteId, parsed })

    // 7. 唯一可信路由的真实业务入站：转交 CRM 统一受理引擎并回填线程上下文（降级容忍）
    if (
      !isSentFolder
      && classification.messageKind === MAIL_MESSAGE_KIND.BUSINESS
      && routeDecision.kind === 'UNIQUE'
      && !replyChainThreadId
      && this.crmIntakeService
    ) {
      const intakeInput: UnifiedIntakeInput = {
        siteId: siteId!,
        fullName: normalizeEmailAddress(parsed.fromAddress).split('@')[0] || '邮件买家',
        email: normalizeEmailAddress(parsed.fromAddress),
        messageBody: parsed.bodyText ?? parsed.subject,
        sourceType: CRM_INQUIRY_SOURCE.MAIL,
        sourceMailMessageId: messageId,
        receivedAt: parsed.sentOrReceivedAt,
      }
      await this.crmIntakeService.intake(intakeInput)
        .then(async (intakeResult) => {
          await this.backfillInboundThreadFromIntake(archivedThread, intakeResult)
        })
        .catch(async (err: unknown) => {
          const message = err instanceof Error ? err.message : String(err)
          this.logger.warn(`邮箱入站转交 CRM 受理失败，已入队异步重试 [messageId=${messageId}]：${message}`)
          // 受理失败不能只留归档：入队重试任务按退避重试，避免后续同步因指纹去重跳过而永久漏单
          await this.outboxService.enqueue({
            taskType: MAIL_OUTBOX_TASKS.INTAKE_RETRY,
            idempotencyKey: `mail:intake:${messageId}`,
            payload: { mailMessageId: messageId, siteId: siteId! } satisfies IntakeRetryPayload,
            isOutbound: false,
          }).catch((enqueueErr: unknown) => {
            const enqueueMsg = enqueueErr instanceof Error ? enqueueErr.message : String(enqueueErr)
            this.logger.error(`受理重试任务入队失败，需人工核查 [messageId=${messageId}]：${enqueueMsg}`)
          })
        })
    }

    // 8. 已有业务线程收到买家新回信：联动 CRM 客户时间线、去重创建跟进待办并推送深链通知
    if (
      !isSentFolder
      && classification.messageKind === MAIL_MESSAGE_KIND.BUSINESS
      && Boolean(replyChainThreadId)
      && Boolean(archivedThread.opportunityId)
    ) {
      await this.handleBuyerReplyToOpportunityThread({
        thread: archivedThread,
        messageId,
        effectiveSiteId: archivedThread.siteId ?? siteId,
        parsed,
      })
    }

    return 'ARCHIVED'
  }

  /** 新外部业务邮件经 CRM 受理后，将客户/联系人/商机/负责人回填至原 mail_thread（仅覆盖空字段） */
  private async backfillInboundThreadFromIntake(
    fallbackThread: MailThreadEntity,
    intakeResult: unknown,
  ): Promise<void> {
    if (!intakeResult || typeof intakeResult !== 'object')
      return

    const extra = intakeResult as {
      inquiryId?: string
      accountId?: string | null
      contactId?: string | null
      opportunityId?: string | null
      ownerId?: string | null
    }

    const needLookupInquiry = (
      extra.accountId === undefined
      && extra.contactId === undefined
      && extra.opportunityId === undefined
      && extra.ownerId === undefined
      && Boolean(extra.inquiryId)
      && Boolean(this.inquiryRepo)
    )
    const inquiry = needLookupInquiry
      ? await this.inquiryRepo!.findOne({ where: { id: extra.inquiryId! } })
      : null

    const resolvedAccountId = extra.accountId !== undefined ? extra.accountId : (inquiry?.accountId ?? null)
    const resolvedContactId = extra.contactId !== undefined ? extra.contactId : (inquiry?.contactId ?? null)
    const resolvedOpportunityId = extra.opportunityId !== undefined ? extra.opportunityId : (inquiry?.opportunityId ?? null)
    const resolvedOwnerId = extra.ownerId !== undefined ? extra.ownerId : (inquiry?.ownerId ?? null)

    const targetThread = (fallbackThread.id
      ? await this.threadRepo.findOne({ where: { id: fallbackThread.id } })
      : null) ?? fallbackThread

    let changed = false
    if (targetThread.accountId == null && resolvedAccountId != null) {
      targetThread.accountId = resolvedAccountId
      changed = true
    }
    if (targetThread.contactId == null && resolvedContactId != null) {
      targetThread.contactId = resolvedContactId
      changed = true
    }
    if (targetThread.opportunityId == null && resolvedOpportunityId != null) {
      targetThread.opportunityId = resolvedOpportunityId
      changed = true
    }
    if (targetThread.ownerId == null && resolvedOwnerId != null) {
      targetThread.ownerId = resolvedOwnerId
      changed = true
    }

    if (changed)
      await this.threadRepo.save(targetThread)
  }

  /** 买家对既有商机邮件线程回信：写活动时间线、去重创建 4h 工时跟进待办并推送实时提醒 */
  private async handleBuyerReplyToOpportunityThread(input: {
    thread: MailThreadEntity
    messageId: string
    effectiveSiteId: string | null
    parsed: ParsedImapMessage
  }): Promise<void> {
    const { thread, messageId, effectiveSiteId, parsed } = input
    const opportunityId = thread.opportunityId
    if (!opportunityId)
      return

    try {
      const normalizedFrom = normalizeEmailAddress(parsed.fromAddress)
      const subjectText = parsed.subject?.trim() || thread.subject || '（无主题）'
      const occurredAt = parsed.sentOrReceivedAt ?? new Date()

      const opportunity = this.opportunityRepo
        ? await this.opportunityRepo.findOne({ where: { id: opportunityId } })
        : null
      const effectiveOwnerId = opportunity?.ownerId ?? thread.ownerId ?? null
      const effectiveAccountId = opportunity?.accountId ?? thread.accountId ?? null

      if (opportunity?.ownerId && opportunity.ownerId !== thread.ownerId) {
        thread.ownerId = opportunity.ownerId
        thread.accountId ??= opportunity.accountId
        await this.threadRepo.save(thread)
      }

      const latestInquiry = this.inquiryRepo
        ? await this.inquiryRepo.findOne({
            where: { opportunityId },
            order: { receivedAt: 'DESC' },
          })
        : null

      if (this.activityLogRepo) {
        await this.activityLogRepo.save(
          this.activityLogRepo.create({
            accountId: effectiveAccountId,
            opportunityId,
            inquiryId: latestInquiry?.id ?? null,
            actorId: null,
            activityType: 'BUYER_MAIL_REPLIED',
            summary: `收到买家邮件回复（${normalizedFrom}）：${subjectText}`,
            metadata: {
              mailThreadId: thread.id,
              mailMessageId: messageId,
              fromAddress: normalizedFrom,
              subject: subjectText,
            },
            occurredAt,
          }),
        )
      }

      let dueAt: Date | null = null
      if (effectiveSiteId) {
        const deadlines = this.crmRoutingService
          ? await this.crmRoutingService.computeDeadlines(effectiveSiteId, occurredAt)
          : null
        dueAt = calcSlaDeadline(occurredAt, 240, deadlines?.calendar)
      }
      else {
        dueAt = calcSlaDeadline(occurredAt, 240)
      }

      if (this.todoRepo && effectiveOwnerId && effectiveSiteId) {
        const existingTodo = await this.todoRepo.findOne({
          where: {
            opportunityId,
            todoType: CRM_TODO_TYPE.FOLLOW_UP,
            status: CRM_TODO_STATUS.PENDING,
          },
        })
        if (!existingTodo) {
          await this.todoRepo.save(
            this.todoRepo.create({
              mailThreadId: thread.id,
              siteId: effectiveSiteId,
              opportunityId,
              inquiryId: latestInquiry?.id ?? null,
              assigneeId: effectiveOwnerId,
              todoType: CRM_TODO_TYPE.FOLLOW_UP,
              title: `买家新邮件回复待跟进：${subjectText}`.slice(0, 200),
              dueAt,
              status: CRM_TODO_STATUS.PENDING,
              completedAt: null,
            }),
          )
        }
      }

      if (this.notificationService && effectiveOwnerId) {
        await this.notificationService.dispatchNotification({
          recipientUserId: effectiveOwnerId,
          siteId: effectiveSiteId ?? null,
          eventType: 'BUYER_MAIL_REPLIED',
          bizType: NOTIFICATION_BIZ_TYPES.CRM_OPPORTUNITY,
          bizId: opportunityId,
          title: `买家新邮件回复：${subjectText}`.slice(0, 200),
          summary: `来自 ${normalizedFrom} 的新回复，请及时在跟单抽屉查看并跟进。`,
          deepLinkPath: `/crm/inquiry?opportunityId=${opportunityId}`,
          dueAt,
          bucket: messageId,
        })
      }
    }
    catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err)
      this.logger.warn(
        `买家邮件回信联动 CRM 时间线/待办/通知异常（不影响邮件归档）[messageId=${messageId}, opportunityId=${opportunityId}]：${reason}`,
      )
    }
  }

  /** Sent 待确认归档：仅元数据入队（正文与附件不落），人工确认后保留、忽略则软删 */
  private async archiveSentPendingConfirm(input: {
    mailbox: MailMailboxEntity
    folder: string
    parsed: ParsedImapMessage
    fingerprint: string
    classification: { messageKind: number }
  }): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const txThreadRepo = manager.getRepository(MailThreadEntity)
      const txMessageRepo = manager.getRepository(MailMessageEntity)

      const thread = await txThreadRepo.save(
        txThreadRepo.create({
          siteId: null,
          accountId: null,
          contactId: null,
          opportunityId: null,
          ownerId: null,
          subject: input.parsed.subject || '（无主题）',
          lastMessageAt: input.parsed.sentOrReceivedAt,
          messageCount: 0,
        }),
      )

      const message = await txMessageRepo.save(
        txMessageRepo.create({
          threadId: thread.id,
          mailboxId: input.mailbox.id,
          siteId: null,
          rfcMessageId: input.parsed.rfcMessageId,
          inReplyTo: input.parsed.inReplyTo,
          referencesIds: input.parsed.referencesIds,
          dedupFingerprint: input.fingerprint,
          direction: MAIL_DIRECTION.CLIENT_SENT_ARCHIVE,
          messageKind: input.classification.messageKind,
          fromAddress: normalizeEmailAddress(input.parsed.fromAddress),
          toAddresses: input.parsed.toAddresses,
          ccAddresses: input.parsed.ccAddresses,
          subject: input.parsed.subject,
          // ADR-06：人工确认前不保留正文与附件
          bodyText: null,
          bodyHtmlSanitized: null,
          routingEvidence: {
            folder: input.folder,
            uid: input.parsed.uid,
            pendingSentConfirm: true,
          },
          deliveryStatus: MAIL_DELIVERY_STATUS.RECEIVED_OR_DRAFT,
          sentOrReceivedAt: input.parsed.sentOrReceivedAt,
        }),
      )

      await manager.getRepository(MailUnassignedQueueEntity).save(
        manager.getRepository(MailUnassignedQueueEntity).create({
          messageId: message.id,
          mailboxId: input.mailbox.id,
          queueType: MAIL_UNASSIGNED_QUEUE_TYPE.CLIENT_SENT_CONFIRM,
          fromAddress: normalizeEmailAddress(input.parsed.fromAddress),
          toAddresses: input.parsed.toAddresses,
          subject: input.parsed.subject,
          reason: '外部客户端 Sent 邮件未命中业务线程或已知联系人，待人工确认为业务邮件',
          candidateSiteIds: [],
          status: MAIL_UNASSIGNED_STATUS.PENDING,
          receivedAt: input.parsed.sentOrReceivedAt,
        }),
      )
    })
  }

  /** NDR 退信联动：按 In-Reply-To/References 定位出站消息置 BOUNCED，并抑制其收件地址 */
  private async linkBounceToOutbound(manager: EntityManager, mailboxId: string, parsed: ParsedImapMessage): Promise<void> {
    const txMessageRepo = manager.getRepository(MailMessageEntity)

    const candidates = [parsed.inReplyTo, ...parsed.referencesIds]
      .filter((item): item is string => Boolean(item))
    let outbound: MailMessageEntity | null = null
    for (const candidate of candidates) {
      outbound = await txMessageRepo.findOne({
        where: {
          mailboxId,
          rfcMessageId: candidate,
          direction: MAIL_DIRECTION.CRM_OUTBOUND,
        },
      })
      if (outbound)
        break
    }
    if (!outbound || outbound.deliveryStatus === MAIL_DELIVERY_STATUS.BOUNCED)
      return

    outbound.deliveryStatus = MAIL_DELIVERY_STATUS.BOUNCED
    outbound.routingEvidence = {
      ...outbound.routingEvidence,
      bounce: {
        ndrMessageId: parsed.rfcMessageId,
        bouncedAt: parsed.sentOrReceivedAt.toISOString(),
      },
    }
    await txMessageRepo.save(outbound)

    const bouncedAddress = normalizeEmailAddress(outbound.toAddresses[0] ?? '')
    if (bouncedAddress) {
      const existing = await this.suppressionRepo.findOne({ where: { email: bouncedAddress } })
      if (!existing) {
        await this.suppressionRepo.save(
          this.suppressionRepo.create({
            email: bouncedAddress,
            reasonType: MAIL_SUPPRESSION_REASON.HARD_BOUNCE,
            sourceDetail: `imap-ndr:${parsed.rfcMessageId ?? parsed.uid}`,
            suppressedAt: new Date(),
          }),
        )
      }
    }
  }

  /** 附件写入私有存储并登记（异步扫描通过后方可受控下载） */
  private async storeAttachments(input: {
    mailbox: MailMailboxEntity
    messageId: string
    siteId: string | null
    parsed: ParsedImapMessage
  }): Promise<void> {
    if (input.parsed.attachments.length === 0)
      return

    if (!this.storageService) {
      this.logger.warn(`存储服务未装配，邮件附件未落盘 [messageId=${input.messageId}]`)
      return
    }

    const siteSegment = input.siteId ?? 'unknown'
    for (const attachment of input.parsed.attachments) {
      try {
        const key = normalizeStorageKey(
          `${MAIL_ATTACHMENTS_PREFIX}/${siteSegment}/${input.messageId}/${attachment.fileName}`,
        )
        await this.storageService.putObject(key, attachment.content, {
          contentType: attachment.mimeType ?? 'application/octet-stream',
        })
        await this.attachmentRepo.save(
          this.attachmentRepo.create({
            messageId: input.messageId,
            siteId: input.siteId,
            fileName: attachment.fileName,
            storageKey: key,
            mimeType: attachment.mimeType,
            fileSize: String(attachment.size),
          }),
        )
      }
      catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        this.logger.warn(`邮件附件落盘失败（正文归档不受影响）[messageId=${input.messageId}]：${message}`)
      }
    }
  }

  private async findThreadIdByReplyChain(
    mailboxId: string,
    inReplyTo: string | null,
    referencesIds: string[],
  ): Promise<string | null> {
    const candidates = [inReplyTo, ...referencesIds].filter((item): item is string => Boolean(item))
    for (const candidate of candidates) {
      const hit = await this.messageRepo.findOne({
        where: { mailboxId, rfcMessageId: candidate },
        select: { id: true, threadId: true },
      })
      if (hit)
        return hit.threadId
    }
    return null
  }

  /** 收件地址命中 CRM 已知联系人（ADR-06 归档条件 b） */
  private async findKnownContact(addresses: string[]): Promise<CrmContactEntity | null> {
    const normalized = addresses.map(addr => normalizeEmailAddress(addr)).filter(Boolean)
    if (normalized.length === 0)
      return null
    return this.contactRepo.findOne({ where: { primaryEmail: In(normalized) } })
  }
}
