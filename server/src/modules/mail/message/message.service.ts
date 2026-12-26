/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 业务邮件服务：线程分页与详情（数据范围过滤）、CRM 品牌发信入队、撤销、UNKNOWN 核查与待归站队列裁决
 */
import { Injectable, Logger, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, In } from 'typeorm'
import type { EntityManager, Repository } from 'typeorm'

import { OutboxTaskEntity, OutboxTaskStatus } from '../../../worker/entities/outbox-task.entity'
import { saveDelivery } from '../delivery/quote-delivery'
import type {
  MailAttachmentVo,
  MailMessageVo,
  MailResolveUnknownDto,
  MailSendMessageDto,
  MailThreadDetailVo,
  MailThreadPageDto,
  MailThreadVo,
  MailUnassignedPageDto,
  MailUnassignedResolveDto,
  MailUnassignedVo,
} from './dto/message.dto'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { AI_APPROVAL_STATUS } from '../../ai/ai.constants'
import { AiApprovalEntity } from '../../ai/entities/ai-approval.entity'
import { AiWorkerEntity } from '../../ai/entities/ai-worker.entity'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CRM_INQUIRY_SOURCE } from '../../crm/crm.constants'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { CrmIntakeService } from '../../crm/intake/intake.service'
import type { UnifiedIntakeInput } from '../../crm/intake/intake.service'
import { UserEntity } from '../../system/entities/user.entity'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_TEAM } from '../../system/system.constants'
import { isLetter } from '../delivery/letter-delivery'
import { MailAttachmentEntity } from '../entities/mail-attachment.entity'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailMessageEntity } from '../entities/mail-message.entity'
import { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MailSuppressionListEntity } from '../entities/mail-suppression-list.entity'
import { MailThreadEntity } from '../entities/mail-thread.entity'
import { MailUnassignedQueueEntity } from '../entities/mail-unassigned-queue.entity'
import { MailErrorCode } from '../error-codes'
import type { IntakeRetryPayload } from '../inbound/intake-retry.handler'
import {
  MAIL_DELIVERY_STATUS,
  MAIL_DIRECTION,
  MAIL_MESSAGE_KIND,
  MAIL_OUTBOX_TASKS,
  MAIL_UNASSIGNED_QUEUE_TYPE,
  MAIL_UNASSIGNED_STATUS,
} from '../mail.constants'
import {
  normalizeEmailAddress,
  sanitizeMailHtml,
} from '../mail.utils'

@Injectable()
export class MailMessageService {
  private readonly logger = new Logger(MailMessageService.name)

  constructor(
    @InjectRepository(MailThreadEntity)
    private readonly threadRepo: Repository<MailThreadEntity>,
    @InjectRepository(MailMessageEntity)
    private readonly messageRepo: Repository<MailMessageEntity>,
    @InjectRepository(MailAttachmentEntity)
    private readonly attachmentRepo: Repository<MailAttachmentEntity>,
    @InjectRepository(MailSenderIdentityEntity)
    private readonly senderIdentityRepo: Repository<MailSenderIdentityEntity>,
    @InjectRepository(MailSuppressionListEntity)
    private readonly suppressionRepo: Repository<MailSuppressionListEntity>,
    @InjectRepository(MailUnassignedQueueEntity)
    private readonly unassignedRepo: Repository<MailUnassignedQueueEntity>,
    @InjectRepository(MailMailboxEntity)
    private readonly mailboxRepo: Repository<MailMailboxEntity>,
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepo: Repository<CmsSiteEntity>,
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo: Repository<CrmAccountEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepo: Repository<CrmContactEntity>,
    @InjectRepository(CrmOpportunityEntity)
    private readonly opportunityRepo: Repository<CrmOpportunityEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly outboxService: OutboxService,
    private readonly siteScopeService: SiteScopeService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    // 收信归站后调用 CRM 统一受理引擎；独立装配（如仅 Worker）时降级为仅归档
    @Optional()
    private readonly crmIntakeService?: CrmIntakeService,
    @Optional()
    @InjectRepository(AiApprovalEntity)
    private readonly aiApprovalRepo?: Repository<AiApprovalEntity>,
    @Optional()
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo?: Repository<CrmInquiryEntity>,
    @Optional()
    @InjectRepository(AiWorkerEntity)
    private readonly aiWorkerRepo?: Repository<AiWorkerEntity>,
  ) {}

  /**
   * AI 服务账号外发硬门禁（设计文档 §8.1 单一真相源）：
   * 凡调用主体为 system_users.is_ai === true，必须持有状态为 APPROVED 的 ai_approvals 授权单，
   * 审批单 workerId 须归属当前调用 AI 服务账号，且审批人 approverId 必须非空、对应启用态真人账号（approver.isAi === false && approver.status === true）。
   *
   * 安全纵深警示：当前版本 AI 外发邮件能力在工具权限与业务入口均全链路禁用；
   * 未来若需正式开放「经审批的 AI 自动外发邮件」，上线前必须在本门禁补充强校验：
   * 1) `approval.actionSnapshot.kind` 必须为明确的外发邮件动作类型；
   * 2) 收件人、主题与正文摘要（recipient/body hash）必须与 `approval.actionSnapshot` 严格绑定；
   * 3) 审批单必须具备单次原子消费机制（single-use atomic consumption），防止同一审批单被重放复用。
   */
  async assertHumanOrApprovedAiSender(
    actorUserId: string | null | undefined,
    approvedAiApprovalId?: string | null,
    manager?: EntityManager,
  ): Promise<void> {
    const normalizedUserId = actorUserId?.trim()
    if (!normalizedUserId)
      return

    const uRepo = manager ? manager.getRepository(UserEntity) : this.userRepo
    const user = uRepo ? await uRepo.findOne({ where: { id: normalizedUserId } }) : null
    if (!user?.isAi)
      return

    const approvalId = approvedAiApprovalId?.trim()
    if (!approvalId)
      throw businessError('未经真人显式授权，AI 员工账号禁止对外发送邮件')

    const aRepo = manager ? manager.getRepository(AiApprovalEntity) : this.aiApprovalRepo
    const approval = aRepo ? await aRepo.findOne({ where: { id: approvalId } }) : null
    const approverId = approval?.approverId?.trim()
    if (
      approval?.status !== AI_APPROVAL_STATUS.APPROVED
      || !approval.taskId?.trim()
      || !approverId
      || approverId === normalizedUserId
    ) {
      throw businessError('未经真人显式授权，AI 员工账号禁止对外发送邮件')
    }

    const wRepo = manager ? manager.getRepository(AiWorkerEntity) : this.aiWorkerRepo
    const approvalWorkerId = approval.workerId?.trim()
    if (wRepo && (approvalWorkerId || this.aiWorkerRepo)) {
      if (!approvalWorkerId)
        throw businessError('未经真人显式授权，AI 员工账号禁止对外发送邮件')
      const callerWorker = await wRepo.findOne({ where: { userId: normalizedUserId } })
      if (callerWorker?.id !== approvalWorkerId) {
        throw businessError('未经真人显式授权，AI 员工账号禁止对外发送邮件')
      }
    }

    const approver = uRepo ? await uRepo.findOne({ where: { id: approverId } }) : null
    if (!approver?.status || approver.isAi) {
      throw businessError('未经真人显式授权，AI 员工账号禁止对外发送邮件')
    }
  }

  /** 分页检索业务邮件线程（严格绑定 SiteScopeService 的站点/团队/负责人数据范围） */
  async getThreadPage(dto: MailThreadPageDto, userId: string): Promise<PageResult<MailThreadVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
      })
    }

    if (dto.siteId)
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const qb = this.threadRepo.createQueryBuilder('t').orderBy('t.lastMessageAt', 'DESC')

    if (!scope.isAllScope) {
      if (scope.allowedSiteIds !== 'ALL') {
        if (scope.allowedSiteIds.length === 0)
          return { list: [], total: 0 }
        qb.andWhere('t.siteId IN (:...allowedSites)', { allowedSites: scope.allowedSiteIds })
      }
      if (scope.effectiveScope === DATA_SCOPE_TEAM) {
        const teamIds = scope.teamUserIds === 'ALL' ? [userId] : scope.teamUserIds
        qb.andWhere('t.ownerId IN (:...teamIds)', { teamIds })
      }
      else if (scope.effectiveScope === DATA_SCOPE_SELF) {
        qb.andWhere('t.ownerId = :userId', { userId })
      }
    }

    if (dto.siteId)
      qb.andWhere('t.siteId = :siteId', { siteId: dto.siteId })
    if (dto.opportunityId)
      qb.andWhere('t.opportunityId = :opportunityId', { opportunityId: dto.opportunityId })
    if (dto.deliveryStatus !== undefined) {
      // 语义为「包含指定投递状态消息的线程」（如 UNKNOWN 待核查清单）
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM mail_message m
          WHERE m.thread_id = t.id AND m.deleted_at IS NULL AND m.delivery_status = :deliveryStatus
        )`,
        { deliveryStatus: dto.deliveryStatus },
      )
    }

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere(
        `(
          t.subject ILIKE :kw
          OR EXISTS (
            SELECT 1 FROM mail_message m
            WHERE m.thread_id = t.id AND m.deleted_at IS NULL
              AND (m.from_address ILIKE :kw OR m.to_addresses::text ILIKE :kw)
          )
        )`,
        { kw: `%${keyword}%` },
      )
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    const list = await this.decorateThreads(records)
    return { list, total }
  }

  async assertThreadAccess(thread: MailThreadEntity, userId: string): Promise<void> {
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: thread.siteId,
      ownerId: thread.ownerId,
      creatorId: thread.creator,
    })
  }

  /** 线程详情：消息时间线（含附件） */
  async getThreadDetail(id: string, userId: string): Promise<MailThreadDetailVo> {
    const thread = await this.getExistsThread(id)
    await this.assertThreadAccess(thread, userId)

    const messages = await this.messageRepo.find({
      where: { threadId: thread.id },
      order: { sentOrReceivedAt: 'ASC' },
    })
    const attachments = messages.length > 0
      ? await this.attachmentRepo.find({ where: { messageId: In(messages.map(msg => msg.id)) } })
      : []

    const [vo] = await this.decorateThreads([thread])
    const attachmentsByMessage = new Map<string, MailAttachmentVo[]>()
    for (const attachment of attachments) {
      const bucket = attachmentsByMessage.get(attachment.messageId) ?? []
      bucket.push({
        id: attachment.id,
        messageId: attachment.messageId,
        siteId: attachment.siteId,
        fileName: attachment.fileName,
        storageKey: attachment.storageKey,
        mimeType: attachment.mimeType,
        fileSize: attachment.fileSize ? Number(attachment.fileSize) : null,
        scanStatus: attachment.scanStatus,
      })
      attachmentsByMessage.set(attachment.messageId, bucket)
    }

    return {
      ...vo,
      messages: messages.map(msg => this.toMessageVo(msg, attachmentsByMessage.get(msg.id))),
    }
  }

  /**
   * 品牌对客发信受控入口（含 AI 服务账号显式审批硬门禁）：
   * 与 send 共享发信身份核验、抑制名单拦截与同事务 Outbox 入队能力。
   */
  async sendBrandMessage(
    dto: MailSendMessageDto & { approvedAiApprovalId?: string | null },
    operatorId: string,
    options?: { approvedAiApprovalId?: string | null },
  ): Promise<MailMessageVo> {
    return this.send(
      options?.approvedAiApprovalId !== undefined
        ? { ...dto, approvedAiApprovalId: options.approvedAiApprovalId }
        : dto,
      operatorId,
    )
  }

  /**
   * CRM 品牌对客发信（设计文档 §3.3）：校验发信身份与抑制名单 → 归并线程 →
   * 消息 QUEUED 与 Outbox 任务同事务入队（mail.smtp.send，isOutbound=true）。
   */
  async send(
    dto: MailSendMessageDto & { approvedAiApprovalId?: string | null },
    operatorId: string,
    letter?: {
      manager: EntityManager
      letterId: string
      accountId: string
      contactId: string
      bodyText: string
      second?: boolean
      approvedAiApprovalId?: string | null
    },
  ): Promise<MailMessageVo> {
    await this.assertHumanOrApprovedAiSender(
      operatorId,
      dto.approvedAiApprovalId ?? letter?.approvedAiApprovalId,
      letter?.manager,
    )

    const identity = await this.senderIdentityRepo.findOne({
      where: { id: dto.senderIdentityId, siteId: dto.siteId },
    })
    if (!identity?.isVerified) {
      throw businessError(MailErrorCode.SENDER_IDENTITY_NOT_EXISTS.message, {
        code: MailErrorCode.SENDER_IDENTITY_NOT_EXISTS,
      })
    }

    const normalizedTo = dto.toAddresses.map(addr => normalizeEmailAddress(addr))
    const normalizedCc = (dto.ccAddresses ?? []).map(addr => normalizeEmailAddress(addr))
    await this.assertRecipientsNotSuppressed([...normalizedTo, ...normalizedCc])

    await this.siteScopeService.assertSiteAccess(operatorId, dto.siteId)

    const mailboxId = identity.mailboxId
    const now = new Date()
    const sanitizedHtml = sanitizeMailHtml(dto.bodyHtml) ?? ''

    const enqueue = async (manager: EntityManager) => {
      const thread = await this.resolveThreadForSend(manager, dto, operatorId, now, mailboxId)

      if (letter) {
        thread.accountId = letter.accountId
        thread.contactId = letter.contactId
      }
      const message = await manager.getRepository(MailMessageEntity).save(
        manager.getRepository(MailMessageEntity).create({
          threadId: thread.id,
          mailboxId,
          siteId: dto.siteId,
          rfcMessageId: null,
          inReplyTo: dto.inReplyTo?.trim() ?? null,
          referencesIds: [],
          dedupFingerprint: `out:${now.getTime()}:${normalizedTo.join(',')}`,
          direction: MAIL_DIRECTION.CRM_OUTBOUND,
          messageKind: MAIL_MESSAGE_KIND.BUSINESS,
          fromAddress: identity.fromEmail,
          toAddresses: normalizedTo,
          ccAddresses: normalizedCc,
          subject: dto.subject.trim(),
          bodyText: letter?.bodyText ?? null,
          bodyHtmlSanitized: sanitizedHtml,
          routingEvidence: {
            ...(letter ? { prospectLetterId: letter.letterId, secondLetter: !!letter.second } : {}),
            senderIdentityId: identity.id,
            replyToEmail: identity.replyToEmail,
          },
          deliveryStatus: MAIL_DELIVERY_STATUS.QUEUED,
          sentOrReceivedAt: now,
          creator: operatorId,
          updater: operatorId,
        }),
      )

      thread.lastMessageAt = now
      thread.messageCount += 1
      if (!thread.opportunityId && dto.opportunityId)
        thread.opportunityId = dto.opportunityId
      await manager.getRepository(MailThreadEntity).save(thread)

      const { task } = await this.outboxService.enqueue(
        {
          taskType: MAIL_OUTBOX_TASKS.SMTP_SEND,
          idempotencyKey: `mail:smtp:${message.id}:v1`,
          connectionKey: `mailbox:${mailboxId}`,
          isOutbound: true,
          payload: { mailMessageId: message.id, replayNo: 1 },
        },
        manager,
      )

      message.routingEvidence = {
        ...message.routingEvidence,
        outboxTaskId: task.id,
        replayNo: 1,
      }
      await manager.getRepository(MailMessageEntity).save(message)
      return message
    }
    const saved = letter ? await enqueue(letter.manager) : await this.dataSource.transaction(enqueue)
    return this.toMessageVo(saved)
  }

  /** 撤销排队中的邮件（设计文档 §3.3：QUEUED → CANCELLED，同时取消 Outbox 任务） */
  async cancel(id: string, userId: string): Promise<void> {
    const message = await this.getMessageForOperator(id, userId)
    const previous = message.deliveryStatus
    if (previous !== MAIL_DELIVERY_STATUS.QUEUED && previous !== MAIL_DELIVERY_STATUS.FAILED) {
      throw businessError(MailErrorCode.MESSAGE_CANCEL_FORBIDDEN.message, {
        code: MailErrorCode.MESSAGE_CANCEL_FORBIDDEN,
      })
    }

    message.deliveryStatus = MAIL_DELIVERY_STATUS.CANCELLED
    message.updater = userId
    await saveDelivery(this.messageRepo, message, previous)

    const outboxTaskId = typeof message.routingEvidence?.outboxTaskId === 'string'
      ? message.routingEvidence.outboxTaskId
      : null
    if (outboxTaskId)
      await this.outboxService.cancelTask(outboxTaskId, `发信已人工撤销 [${userId}]`)
  }

  /** 人工核查 UNKNOWN 投递结果（确认已发补录 / 核查未发重放，绝不自动重发） */
  async resolveUnknown(id: string, dto: MailResolveUnknownDto, userId: string): Promise<void> {
    await this.assertHumanOrApprovedAiSender(userId)
    const message = await this.getMessageForOperator(id, userId)
    if (message.deliveryStatus !== MAIL_DELIVERY_STATUS.UNKNOWN) {
      throw businessError(MailErrorCode.MESSAGE_UNKNOWN_STATUS_INVALID.message, {
        code: MailErrorCode.MESSAGE_UNKNOWN_STATUS_INVALID,
      })
    }

    // 开发信在 SMTP 调用前已抢占为 UNKNOWN，投递进行中禁止人工重放。
    if (isLetter(message) && await this.dataSource.manager.existsBy(OutboxTaskEntity, {
      id: String(message.routingEvidence.outboxTaskId),
      status: OutboxTaskStatus.PROCESSING,
    })) throw businessError('邮件仍在投递，请稍后核查')
    const now = new Date()
    if (dto.resolution === 'MARK_SENT') {
      message.deliveryStatus = MAIL_DELIVERY_STATUS.SMTP_ACCEPTED
      message.routingEvidence = {
        ...message.routingEvidence,
        unknownResolution: { resolution: dto.resolution, note: dto.note, resolvedBy: userId, resolvedAt: now.toISOString() },
      }
      message.updater = userId
      await saveDelivery(this.messageRepo, message, MAIL_DELIVERY_STATUS.UNKNOWN, now)
      return
    }

    // REPLAY：旧任务冻结作废，以 v{replayNo+1} 新幂等键重新入队
    const previousReplayNo = typeof message.routingEvidence?.replayNo === 'number'
      ? message.routingEvidence.replayNo
      : 1
    const nextReplayNo = previousReplayNo + 1
    const outboxTaskId = typeof message.routingEvidence?.outboxTaskId === 'string'
      ? message.routingEvidence.outboxTaskId
      : null

    await this.dataSource.transaction(async (manager) => {
      const messages = manager.getRepository(MailMessageEntity)
      const locked = await messages.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } })
      if (locked?.deliveryStatus !== MAIL_DELIVERY_STATUS.UNKNOWN || locked.routingEvidence.replayNo !== message.routingEvidence.replayNo)
        throw businessError(MailErrorCode.MESSAGE_UNKNOWN_STATUS_INVALID.message, { code: MailErrorCode.MESSAGE_UNKNOWN_STATUS_INVALID })
      const { task } = await this.outboxService.enqueue({
        taskType: MAIL_OUTBOX_TASKS.SMTP_SEND,
        idempotencyKey: `mail:smtp:${message.id}:v${nextReplayNo}`,
        connectionKey: `mailbox:${message.mailboxId}`,
        isOutbound: true,
        payload: { mailMessageId: message.id, replayNo: nextReplayNo },
      }, manager)
      locked.deliveryStatus = MAIL_DELIVERY_STATUS.QUEUED
      locked.routingEvidence = {
        ...locked.routingEvidence, replayNo: nextReplayNo, outboxTaskId: task.id,
        unknownResolution: { resolution: dto.resolution, note: dto.note, resolvedBy: userId, resolvedAt: now.toISOString() },
      }
      locked.updater = userId
      await messages.save(locked)
    })
    if (outboxTaskId)
      await this.outboxService.cancelTask(outboxTaskId, `UNKNOWN 已人工判定未发出并重放 [${userId}]`)
  }

  /** 待归站与 Sent 待确认队列分页 */
  async getUnassignedPage(dto: MailUnassignedPageDto, userId: string): Promise<PageResult<MailUnassignedVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
      })
    }

    const qb = this.unassignedRepo.createQueryBuilder('q').orderBy('q.createTime', 'DESC')
    if (dto.status !== undefined)
      qb.andWhere('q.status = :status', { status: dto.status })
    if (dto.mailboxId)
      qb.andWhere('q.mailboxId = :mailboxId', { mailboxId: dto.mailboxId })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    const mailboxIds = [...new Set(records.map(record => record.mailboxId))]
    const mailboxes = mailboxIds.length > 0
      ? await this.mailboxRepo.find({ where: { id: In(mailboxIds) } })
      : []
    const mailboxMap = new Map(mailboxes.map(mailbox => [mailbox.id, mailbox]))

    return {
      list: records.map(record => ({
        id: record.id,
        messageId: record.messageId,
        mailboxId: record.mailboxId,
        mailboxEmail: mailboxMap.get(record.mailboxId)?.emailAddress,
        queueType: record.queueType,
        fromAddress: record.fromAddress,
        toAddresses: record.toAddresses,
        subject: record.subject,
        reason: record.reason,
        candidateSiteIds: record.candidateSiteIds,
        status: record.status,
        resolvedSiteId: record.resolvedSiteId,
        resolvedBy: record.resolvedBy,
        resolvedAt: record.resolvedAt ? record.resolvedAt.getTime() : null,
        receivedAt: record.receivedAt ? record.receivedAt.getTime() : null,
        createTime: record.createTime.getTime(),
      })),
      total,
    }
  }

  /** 人工确认归站、归档 Sent 或忽略（主管/运营裁决入口） */
  async resolveUnassigned(id: string, dto: MailUnassignedResolveDto, userId: string): Promise<void> {
    const queue = await this.unassignedRepo.findOne({ where: { id } })
    if (queue?.status !== MAIL_UNASSIGNED_STATUS.PENDING) {
      throw businessError(MailErrorCode.UNASSIGNED_MAIL_NOT_EXISTS.message, {
        code: MailErrorCode.UNASSIGNED_MAIL_NOT_EXISTS,
      })
    }

    const message = await this.messageRepo.findOne({ where: { id: queue.messageId } })

    if (dto.action === 'ASSIGN_SITE') {
      if (!dto.siteId)
        throw businessError('归站处理必须指定目标站点')
      const resolvedSiteId: string = dto.siteId
      if (message) {
        message.siteId = dto.siteId
        message.updater = userId
        message.routingEvidence = {
          ...message.routingEvidence,
          manualAssignment: { siteId: dto.siteId, ownerId: dto.ownerId ?? null, by: userId, note: dto.note ?? null },
        }
        await this.messageRepo.save(message)

        const thread = await this.threadRepo.findOne({ where: { id: message.threadId } })
        if (thread) {
          // 人工归站同步线程站点归属：消息、线程、询盘三者的站点保持一致
          thread.siteId = dto.siteId
          if (dto.ownerId)
            thread.ownerId = dto.ownerId
          await this.threadRepo.save(thread)
        }
      }

      queue.status = MAIL_UNASSIGNED_STATUS.RESOLVED_TO_CRM
      queue.resolvedSiteId = dto.siteId
      queue.resolvedBy = userId
      queue.resolvedAt = new Date()
      await this.unassignedRepo.save(queue)

      // 转交 CRM 统一受理引擎建询盘与分单；失败入队异步重试，不再静默丢弃（避免漏单）
      if (message && this.crmIntakeService && message.messageKind === MAIL_MESSAGE_KIND.BUSINESS) {
        const fromName = normalizeEmailAddress(message.fromAddress).split('@')[0] ?? ''
        const intakeInput: UnifiedIntakeInput = {
          siteId: dto.siteId,
          fullName: fromName || normalizeEmailAddress(message.fromAddress),
          email: normalizeEmailAddress(message.fromAddress),
          messageBody: message.bodyText ?? message.subject,
          sourceType: CRM_INQUIRY_SOURCE.MAIL,
          sourceMailMessageId: message.id,
          actorId: userId,
          preferredOwnerId: dto.ownerId ?? null,
          receivedAt: message.sentOrReceivedAt,
        }
        await this.crmIntakeService.intake(intakeInput).then(async (intakeResult) => {
          if (!intakeResult)
            return
          const thread = await this.threadRepo.findOne({ where: { id: message.threadId } })
          if (!thread)
            return
          const extra = intakeResult as {
            inquiryId?: string
            accountId?: string | null
            contactId?: string | null
            opportunityId?: string | null
            ownerId?: string | null
          }
          const inquiry = (
            extra.accountId === undefined
            && extra.contactId === undefined
            && extra.opportunityId === undefined
            && extra.ownerId === undefined
            && extra.inquiryId
            && this.inquiryRepo
          )
            ? await this.inquiryRepo.findOne({ where: { id: extra.inquiryId } })
            : null
          let changed = false
          const nextAccountId = extra.accountId !== undefined ? extra.accountId : (inquiry?.accountId ?? null)
          const nextContactId = extra.contactId !== undefined ? extra.contactId : (inquiry?.contactId ?? null)
          const nextOpportunityId = extra.opportunityId !== undefined ? extra.opportunityId : (inquiry?.opportunityId ?? null)
          const nextOwnerId = extra.ownerId !== undefined ? extra.ownerId : (inquiry?.ownerId ?? null)
          if (thread.accountId == null && nextAccountId != null) {
            thread.accountId = nextAccountId
            changed = true
          }
          if (thread.contactId == null && nextContactId != null) {
            thread.contactId = nextContactId
            changed = true
          }
          if (thread.opportunityId == null && nextOpportunityId != null) {
            thread.opportunityId = nextOpportunityId
            changed = true
          }
          if (thread.ownerId == null && nextOwnerId != null) {
            thread.ownerId = nextOwnerId
            changed = true
          }
          if (changed)
            await this.threadRepo.save(thread)
        }).catch(async (err: unknown) => {
          const reason = err instanceof Error ? err.message : String(err)
          this.logger.warn(`人工归站转交 CRM 受理失败，已入队异步重试 [messageId=${message.id}]：${reason}`)
          await this.outboxService.enqueue({
            taskType: MAIL_OUTBOX_TASKS.INTAKE_RETRY,
            idempotencyKey: `mail:intake:${message.id}`,
            payload: {
              mailMessageId: message.id,
              siteId: resolvedSiteId,
              actorId: userId,
              preferredOwnerId: dto.ownerId ?? null,
            } satisfies IntakeRetryPayload,
            isOutbound: false,
          }).catch((enqueueErr: unknown) => {
            const enqueueMsg = enqueueErr instanceof Error ? enqueueErr.message : String(enqueueErr)
            this.logger.error(`受理重试任务入队失败，需人工核查 [messageId=${message.id}]：${enqueueMsg}`)
          })
        })
      }
      return
    }

    if (dto.action === 'ARCHIVE_SENT') {
      if (queue.queueType !== MAIL_UNASSIGNED_QUEUE_TYPE.CLIENT_SENT_CONFIRM) {
        throw businessError('仅客户端 Sent 待确认清单允许执行归档动作')
      }
      queue.status = MAIL_UNASSIGNED_STATUS.RESOLVED_TO_CRM
      queue.resolvedSiteId = message?.siteId ?? null
      queue.resolvedBy = userId
      queue.resolvedAt = new Date()
      await this.unassignedRepo.save(queue)
      return
    }

    // IGNORE：队列关闭；Sent 待确认邮件未确认为业务邮件，软删不留存正文与附件（隐私边界）
    queue.status = MAIL_UNASSIGNED_STATUS.IGNORED
    queue.resolvedBy = userId
    queue.resolvedAt = new Date()
    await this.unassignedRepo.save(queue)

    if (message && queue.queueType === MAIL_UNASSIGNED_QUEUE_TYPE.CLIENT_SENT_CONFIRM) {
      message.updater = userId
      await this.messageRepo.save(message)
      await this.messageRepo.softRemove(message)
    }
  }

  /** 发信前的抑制名单核验（任一收件人命中即拒绝） */
  async assertRecipientsNotSuppressed(addresses: string[]): Promise<void> {
    const normalized = [...new Set(addresses.map(addr => normalizeEmailAddress(addr)).filter(Boolean))]
    if (normalized.length === 0)
      return

    const hit = await this.suppressionRepo.findOne({ where: { email: In(normalized) } })
    if (hit) {
      throw businessError(MailErrorCode.RECIPIENT_SUPPRESSED.message, {
        code: MailErrorCode.RECIPIENT_SUPPRESSED,
        data: { email: hit.email },
      })
    }
  }

  /** 全局抑制名单查询（CrmMailPort.checkSuppression 契约） */
  async checkSuppression(email: string): Promise<{
    suppressed: boolean
    reasonType?: number
    reason?: string
  }> {
    const normalized = normalizeEmailAddress(email)
    if (!normalized)
      return { suppressed: false }
    const hit = await this.suppressionRepo.findOne({ where: { email: normalized } })
    if (!hit)
      return { suppressed: false }
    return {
      suppressed: true,
      reasonType: hit.reasonType,
      reason: `邮箱位于全局抑制名单（原因类型 ${hit.reasonType}）`,
    }
  }

  /** 批量抑制查询（Worker 发送前一刻复核），返回命中的地址清单 */
  async checkSuppressionBatch(addresses: string[]): Promise<{ suppressedEmails: string[] }> {
    const normalized = [...new Set(
      addresses.map(addr => normalizeEmailAddress(addr)).filter(Boolean),
    )]
    if (normalized.length === 0)
      return { suppressedEmails: [] }

    const hits = await this.suppressionRepo.find({ where: { email: In(normalized) } })
    return { suppressedEmails: hits.map(hit => hit.email) }
  }

  /** 品牌一对一发信任务入队（CRM 端口与控制器共用），返回入队任务 */
  async enqueueBrandSendTask(input: {
    manager: EntityManager
    mailMessageId: string
    mailboxId: string
    ownerId: string
    replayNo?: number
  }): Promise<{ task: { id: string } }> {
    const replayNo = input.replayNo ?? 1
    const { task } = await this.outboxService.enqueue(
      {
        taskType: MAIL_OUTBOX_TASKS.SMTP_SEND,
        idempotencyKey: `mail:smtp:${input.mailMessageId}:v${replayNo}`,
        connectionKey: `mailbox:${input.mailboxId}`,
        isOutbound: true,
        payload: { mailMessageId: input.mailMessageId, replayNo },
      },
      input.manager,
    )
    return { task }
  }

  /** 撤销 Outbox 任务（端口与撤销入口共用） */
  async cancelOutboxTask(taskId: string, reason: string): Promise<void> {
    await this.outboxService.cancelTask(taskId, reason)
  }

  /** 按回复链路归并线程：严格 In-Reply-To → References 链 → 兜底新建（供收信管线与发信共用） */
  async findThreadIdByReplyChain(
    manager: EntityManager | null,
    mailboxId: string,
    siteId: string,
    inReplyTo: string | null,
    referencesIds: string[],
  ): Promise<string | null> {
    const repo = manager ? manager.getRepository(MailMessageEntity) : this.messageRepo
    const candidates = [
      ...(inReplyTo ? [inReplyTo] : []),
      ...referencesIds,
    ].map(item => item.trim()).filter(Boolean)

    for (const candidate of candidates) {
      const hit = await repo.findOne({
        where: { mailboxId, siteId, rfcMessageId: candidate },
        select: { id: true, threadId: true },
      })
      if (hit)
        return hit.threadId
    }
    return null
  }

  private async getMessageForOperator(id: string, userId: string): Promise<MailMessageEntity> {
    const message = await this.messageRepo.findOne({ where: { id } })
    if (!message) {
      throw businessError(MailErrorCode.MESSAGE_NOT_EXISTS.message, {
        code: MailErrorCode.MESSAGE_NOT_EXISTS,
      })
    }
    if (message.siteId) {
      const thread = await this.threadRepo.findOne({ where: { id: message.threadId } })
      await this.siteScopeService.assertRecordAccess(userId, {
        siteId: message.siteId,
        ownerId: thread?.ownerId ?? null,
        creatorId: message.creator,
      })
    }
    return message
  }

  /** 发信线程归并：显式 threadId → inReplyTo 链路 → 新建线程 */
  private async resolveThreadForSend(
    manager: EntityManager,
    dto: MailSendMessageDto,
    operatorId: string,
    now: Date,
    mailboxId: string,
  ): Promise<MailThreadEntity> {
    const threadRepo = manager.getRepository(MailThreadEntity)

    if (dto.threadId) {
      const thread = await threadRepo.findOne({ where: { id: dto.threadId, siteId: dto.siteId } })
      if (!thread) {
        throw businessError(MailErrorCode.MESSAGE_NOT_EXISTS.message, {
          code: MailErrorCode.MESSAGE_NOT_EXISTS,
        })
      }
      await this.assertThreadAccess(thread, operatorId)
      return thread
    }

    const replyId = await this.findThreadIdByReplyChain(manager, mailboxId, dto.siteId, dto.inReplyTo ?? null, [])
    if (replyId) {
      const thread = await threadRepo.findOne({ where: { id: replyId, siteId: dto.siteId } })
      if (thread) {
        await this.assertThreadAccess(thread, operatorId)
        return thread
      }
    }

    return threadRepo.save(
      threadRepo.create({
        siteId: dto.siteId,
        accountId: null,
        contactId: null,
        opportunityId: dto.opportunityId ?? null,
        ownerId: operatorId,
        subject: dto.subject.trim(),
        lastMessageAt: now,
        messageCount: 0,
        creator: operatorId,
        updater: operatorId,
      }),
    )
  }

  /** 批量补齐线程列表的站点/客户/联系人/商机/负责人名称与投递投影 */
  private async decorateThreads(records: MailThreadEntity[]): Promise<MailThreadVo[]> {
    if (records.length === 0)
      return []

    const [siteMap, accountMap, contactMap, oppMap, ownerMap, latestByThread] = await Promise.all([
      this.loadMap(records.map(r => r.siteId), this.siteRepo),
      this.loadMap(records.map(r => r.accountId), this.accountRepo),
      this.loadMap(records.map(r => r.contactId), this.contactRepo),
      this.loadMap(records.map(r => r.opportunityId), this.opportunityRepo),
      this.loadMap(records.map(r => r.ownerId), this.userRepo),
      this.loadLatestDelivery(records.map(r => r.id)),
    ])

    return records.map((record) => {
      const latest = latestByThread.get(record.id)
      return {
        id: record.id,
        siteId: record.siteId,
        siteName: record.siteId ? (siteMap.get(record.siteId)?.name ?? null) : null,
        accountId: record.accountId,
        companyName: record.accountId
          ? (accountMap.get(record.accountId)?.companyName ?? null)
          : null,
        contactId: record.contactId,
        contactName: record.contactId
          ? (contactMap.get(record.contactId)?.fullName ?? null)
          : null,
        opportunityId: record.opportunityId,
        oppNo: record.opportunityId
          ? (oppMap.get(record.opportunityId)?.oppNo ?? null)
          : null,
        ownerId: record.ownerId,
        ownerName: record.ownerId
          ? (ownerMap.get(record.ownerId)?.nickname ?? null)
          : null,
        subject: record.subject,
        lastMessageAt: record.lastMessageAt.getTime(),
        messageCount: record.messageCount,
        latestDeliveryStatus: latest?.status,
        hasUnknownDelivery: latest?.hasUnknown ?? false,
        createTime: record.createTime.getTime(),
      }
    })
  }

  private async loadLatestDelivery(
    threadIds: string[],
  ): Promise<Map<string, { status: number, hasUnknown: boolean }>> {
    if (threadIds.length === 0)
      return new Map()

    const messages = await this.messageRepo.find({
      where: { threadId: In(threadIds) },
      select: { id: true, threadId: true, deliveryStatus: true, sentOrReceivedAt: true },
      order: { sentOrReceivedAt: 'ASC' },
    })

    const result = new Map<string, { status: number, hasUnknown: boolean }>()
    for (const message of messages) {
      const existing = result.get(message.threadId)
      result.set(message.threadId, {
        status: message.deliveryStatus,
        hasUnknown: (existing?.hasUnknown ?? false)
          || message.deliveryStatus === MAIL_DELIVERY_STATUS.UNKNOWN,
      })
    }
    return result
  }

  private async loadMap<T extends { id: string }>(
    ids: (string | null | undefined)[],
    repo: Repository<T>,
  ): Promise<Map<string, T>> {
    const uniqueIds = [...new Set(ids.filter((id): id is string => Boolean(id)))]
    if (uniqueIds.length === 0)
      return new Map()
    const records = await repo.find({ where: { id: In(uniqueIds) } as never })
    return new Map(records.map(record => [record.id, record]))
  }

  private async getExistsThread(id: string): Promise<MailThreadEntity> {
    const thread = await this.threadRepo.findOne({ where: { id } })
    if (!thread) {
      throw businessError(MailErrorCode.MESSAGE_NOT_EXISTS.message, {
        code: MailErrorCode.MESSAGE_NOT_EXISTS,
      })
    }
    return thread
  }

  private toMessageVo(
    entity: MailMessageEntity,
    attachments?: {
      id: string
      messageId: string
      siteId: string | null
      fileName: string
      storageKey: string
      mimeType: string | null
      fileSize: number | null
      scanStatus: number
    }[],
  ): MailMessageVo {
    return {
      id: entity.id,
      threadId: entity.threadId,
      mailboxId: entity.mailboxId,
      siteId: entity.siteId,
      rfcMessageId: entity.rfcMessageId,
      inReplyTo: entity.inReplyTo,
      direction: entity.direction,
      messageKind: entity.messageKind,
      fromAddress: entity.fromAddress,
      toAddresses: entity.toAddresses,
      ccAddresses: entity.ccAddresses,
      subject: entity.subject,
      bodyText: entity.bodyText,
      bodyHtmlSanitized: entity.bodyHtmlSanitized,
      routingEvidence: entity.routingEvidence,
      deliveryStatus: entity.deliveryStatus,
      sentOrReceivedAt: entity.sentOrReceivedAt.getTime(),
      ...(attachments ? { attachments } : {}),
    }
  }
}
