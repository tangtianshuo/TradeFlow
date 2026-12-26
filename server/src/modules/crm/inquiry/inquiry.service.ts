/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 询盘工作台、团队队列、原子认领、主管改派、有效性判定与匹配争议裁决服务
 */
import { Injectable, Logger, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, LessThan } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { GlobalErrorCode } from '../../../common/errors/error-code'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { MailThreadEntity } from '../../mail/entities/mail-thread.entity'
import {
  NOTIFICATION_BIZ_TYPES,
  NOTIFICATION_EVENT_TYPES,
} from '../../notification/notification.constants'
import { NotificationService } from '../../notification/notification.service'
import { UserEntity } from '../../system/entities/user.entity'
import { SystemErrorCode } from '../../system/error-codes'
import { PermissionService } from '../../system/permission.service'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_SITE, DATA_SCOPE_TEAM } from '../../system/system.constants'
import { CrmContextEnsureService } from '../account/crm-context-ensure.service'
import type { EnsuredInquiryCrmContext } from '../account/crm-context-ensure.service'
import {
  CrmAiTriagePortRegistry,
  CrmMailPortRegistry,
  CrmQuotePortRegistry,
} from '../crm-ports.registry'
import {
  CRM_ACCOUNT_STATUS,
  CRM_AI_TRIAGE_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_IDENTITY_TYPE,
  CRM_INQUIRY_SOURCE,
  CRM_MATCH_REVIEW_STATUS,
  CRM_MATCH_REVIEW_TYPE,
  CRM_OPPORTUNITY_STAGE,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
  CRM_VALIDITY_STATUS,
} from '../crm.constants'
import { generateBizNo, normalizePhoneValue, parseEmailIdentity } from '../crm.utils'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactIdentityEntity } from '../entities/crm-contact-identity.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmInquiryAttachmentEntity } from '../entities/crm-inquiry-attachment.entity'
import { CrmInquiryItemEntity } from '../entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmMatchReviewEntity } from '../entities/crm-match-review.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmSiteIntakePolicyEntity } from '../entities/crm-site-intake-policy.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import { CrmIntakeService } from '../intake/intake.service'
import { CRM_PERMISSION_CODES } from '../permissions'
import { CrmRoutingService } from '../routing/routing.service'
import type {
  InquiryAccountSummaryVo,
  InquiryAdoptAiTriageDto,
  InquiryEnsureAccountDto,
  InquiryEnsureAccountResultVo,
  InquiryPageDto,
  InquiryReassignDto,
  InquiryReplyMailDto,
  InquiryReplyMailResultVo,
  InquiryTriggerAiTriageDto,
  InquiryTriggerAiTriageResultVo,
  InquiryValidityDto,
  InquiryVo,
  ManualInquiryCreateDto,
  MatchReviewPageDto,
  MatchReviewVo,
  ResolveMatchReviewDto,
  TeamQueueVo,
  WorkbenchQuery,
  WorkbenchVo,
} from './dto/inquiry.dto'

interface CrmOpportunityQuoteSummary {
  id: string
  quoteGroupNo?: string
  versionNo?: number
  opportunityId: string
  siteId: string
  status: number
  pdfStorageKey?: string | null
  pdfSha256?: string | null
}

const QUOTE_STATUS_DRAFT = 0
const QUOTE_STATUS_READY_TO_SEND = 2
const QUOTE_STATUS_SENT = 3

@Injectable()
export class CrmInquiryService {
  private readonly logger = new Logger(CrmInquiryService.name)

  constructor(
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo: Repository<CrmInquiryEntity>,
    @InjectRepository(CrmInquiryItemEntity)
    private readonly itemRepo: Repository<CrmInquiryItemEntity>,
    @InjectRepository(CrmInquiryAttachmentEntity)
    private readonly attachmentRepo: Repository<CrmInquiryAttachmentEntity>,
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo: Repository<CrmOpportunityEntity>,
    @InjectRepository(CrmTodoEntity)
    private readonly todoRepo: Repository<CrmTodoEntity>,
    @InjectRepository(CrmMatchReviewEntity)
    private readonly reviewRepo: Repository<CrmMatchReviewEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly permissionService: PermissionService,
    private readonly intakeService: CrmIntakeService,
    private readonly routingService: CrmRoutingService,
    private readonly notificationService: NotificationService,
    @Optional()
    private readonly contextEnsureService?: CrmContextEnsureService,
    @Optional()
    private readonly mailPortRegistry?: CrmMailPortRegistry,
    @Optional()
    private readonly quotePortRegistry?: CrmQuotePortRegistry,
    @Optional()
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo?: Repository<CrmAccountEntity>,
    @Optional()
    private readonly aiTriagePortRegistry?: CrmAiTriagePortRegistry,
    @Optional()
    @InjectRepository(CrmSiteIntakePolicyEntity)
    private readonly intakePolicyRepo?: Repository<CrmSiteIntakePolicyEntity>,
  ) {}

  /** 我的工作台：待接单、待首复、逾期跟进与个人待办统计 */
  async getWorkbench(userId: string, q: WorkbenchQuery): Promise<WorkbenchVo> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }

    const now = new Date()
    const inqQb = this.inquiryRepo
      .createQueryBuilder('inq')
      .where('inq.ownerId = :userId', { userId })
      .andWhere('inq.assignmentStatus = :status', { status: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT })
      .orderBy('inq.acceptDeadlineAt', 'ASC')
    if (scope.allowedSiteIds !== 'ALL') {
      if (scope.allowedSiteIds.length === 0)
        inqQb.andWhere('1 = 0')
      else
        inqQb.andWhere('inq.siteId IN (:...siteIds)', { siteIds: scope.allowedSiteIds })
    }
    const pendingAcceptInquiries = await inqQb.take(20).getMany()

    const pendingFirstReplyOpportunities = await this.oppRepo.find({
      where: {
        ownerId: userId,
        firstResponseAt: IsNull(),
        stage: In([
          CRM_OPPORTUNITY_STAGE.NEW,
          CRM_OPPORTUNITY_STAGE.QUALIFYING,
          CRM_OPPORTUNITY_STAGE.QUOTED,
          CRM_OPPORTUNITY_STAGE.NEGOTIATING,
        ]),
      },
      order: { createTime: 'ASC' },
      take: 20,
    })

    const overdueFollowCount = await this.oppRepo.count({
      where: {
        ownerId: userId,
        nextFollowAt: LessThan(now),
        stage: In([
          CRM_OPPORTUNITY_STAGE.NEW,
          CRM_OPPORTUNITY_STAGE.QUALIFYING,
          CRM_OPPORTUNITY_STAGE.QUOTED,
          CRM_OPPORTUNITY_STAGE.NEGOTIATING,
        ]),
      },
    })

    const mine = this.todoRepo.createQueryBuilder('t').where('t.assigneeId=:userId', { userId })
    if (scope.allowedSiteIds !== 'ALL') {
      if (scope.allowedSiteIds.length) mine.andWhere('t.siteId IN (:...sites)', { sites: scope.allowedSiteIds })
      else mine.andWhere('1=0')
    }
    const pending = mine.clone().andWhere('t.status=0')
    const todos = await pending.clone().orderBy('t.dueAt', 'ASC').addOrderBy('t.createTime', 'DESC').take(50).getMany()
    const filtered = mine.clone()
    if (q.siteId) filtered.andWhere('t.siteId=:siteId', { siteId: q.siteId })
    if (q.status != null) filtered.andWhere('t.status=:status', { status: q.status })
    if (q.todoType) filtered.andWhere('t.todoType=:kind', { kind: q.todoType })
    if (q.overdueOnly === 'true') filtered.andWhere('t.dueAt < :now AND t.status=0', { now })
    const [rows, total] = await filtered.orderBy('t.dueAt', 'ASC').addOrderBy('t.createTime', 'DESC').addOrderBy('t.id', 'ASC').skip((q.pageNo - 1) * q.pageSize).take(q.pageSize).getManyAndCount()
    const overdueLetters = await pending.clone().andWhere('t.mailThreadId IS NOT NULL AND t.dueAt < :now', { now }).getCount()

    return {
      summary: {
        pendingAcceptCount: pendingAcceptInquiries.length,
        pendingFirstReplyCount: pendingFirstReplyOpportunities.length,
        overdueFollowCount: overdueFollowCount + overdueLetters,
        openTodoCount: await pending.getCount(),
        afterSalesRepurchaseCount: await pending.clone().andWhere('t.todoType IN (:...kinds)', { kinds: [CRM_TODO_TYPE.AFTER_SALES, CRM_TODO_TYPE.REPURCHASE] }).getCount(),
      },
      todoPage: { total, list: rows.map(t => ({ ...t, isOverdue: t.status === 0 && !!t.dueAt && t.dueAt < now })) },
      pendingAcceptInquiries: pendingAcceptInquiries.map(item => this.toInquiryVo(item)),
      pendingFirstReplyOpportunities: pendingFirstReplyOpportunities.map(opp => ({
        id: opp.id,
        oppNo: opp.oppNo,
        title: opp.title,
        originSiteId: opp.originSiteId,
        stage: opp.stage,
        nextFollowAt: opp.nextFollowAt,
      })),
      todos: todos.map(t => ({
        id: t.id,
        siteId: t.siteId,
        opportunityId: t.opportunityId,
        inquiryId: t.inquiryId,
        todoType: t.todoType,
        title: t.title,
        dueAt: t.dueAt,
        status: t.status,
      })),
    }
  }

  async completeLetter(userId: string, id: string) {
    await this.dataSource.transaction(async (m) => {
      const todo = await m.findOne(CrmTodoEntity, { where: { id, assigneeId: userId, todoType: CRM_TODO_TYPE.FOLLOW_UP }, lock: { mode: 'pessimistic_write' } })
      if (!todo?.mailThreadId || todo.status !== CRM_TODO_STATUS.PENDING) throw businessError('待办已处理或无权操作')
      await this.siteScopeService.assertSiteAccess(userId, todo.siteId)
      const thread = await m.findOneBy(MailThreadEntity, { id: todo.mailThreadId, siteId: todo.siteId })
      if (!thread?.accountId) throw businessError('客户会话已变更，请核对')
      await this.siteScopeService.assertRecordAccess(userId, { siteId: todo.siteId, ownerId: thread.ownerId, creatorId: thread.creator }, m)
      const now = new Date()
      await m.update(CrmTodoEntity, id, { status: CRM_TODO_STATUS.COMPLETED, completedAt: now })
      await m.save(CrmActivityLogEntity, { accountId: thread.accountId, actorId: userId, occurredAt: now, activityType: 'prospect.followed', summary: '销售已完成开发信跟进', metadata: { threadId: thread.id, todoId: id } })
    })
  }

  /** 主管团队队列：待分配公海、争议裁决、待审核匹配与 SLA 超时概览 */
  async getTeamQueue(userId: string): Promise<TeamQueueVo> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }

    const applySiteFilter = <T extends object>(
      qb: ReturnType<Repository<T>['createQueryBuilder']>,
      col: string,
    ) => {
      if (!scope.isAllScope && scope.allowedSiteIds !== 'ALL') {
        if (scope.allowedSiteIds.length === 0)
          qb.andWhere('1 = 0')
        else
          qb.andWhere(`${col} IN (:...siteIds)`, { siteIds: scope.allowedSiteIds })
      }
    }

    const publicQb = this.inquiryRepo
      .createQueryBuilder('inq')
      .where('inq.assignmentStatus = :status', { status: CRM_ASSIGNMENT_STATUS.UNASSIGNED })
      .orderBy('inq.receivedAt', 'ASC')
    applySiteFilter(publicQb, 'inq.siteId')
    const publicPoolInquiries = await publicQb.take(50).getMany()

    const disputedQb = this.inquiryRepo
      .createQueryBuilder('inq')
      .where('inq.assignmentStatus = :status', { status: CRM_ASSIGNMENT_STATUS.DISPUTED })
      .orderBy('inq.receivedAt', 'ASC')
    applySiteFilter(disputedQb, 'inq.siteId')
    const disputedInquiries = await disputedQb.take(50).getMany()

    const now = new Date()
    const overdueQb = this.inquiryRepo
      .createQueryBuilder('inq')
      .where('inq.assignmentStatus = :status', { status: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT })
      .andWhere('inq.acceptDeadlineAt < :now', { now })
    applySiteFilter(overdueQb, 'inq.siteId')
    const slaOverdueCount = await overdueQb.getCount()

    const pendingReviews = await this.listVisibleReviews(scope, CRM_MATCH_REVIEW_STATUS.PENDING)

    return {
      summary: {
        publicPoolCount: publicPoolInquiries.length,
        disputedCount: disputedInquiries.length,
        pendingReviewCount: pendingReviews.length,
        slaOverdueCount,
      },
      publicPoolInquiries: publicPoolInquiries.map(i => this.toInquiryVo(i)),
      disputedInquiries: disputedInquiries.map(i => this.toInquiryVo(i)),
      pendingReviews: pendingReviews.map(r => this.toReviewVo(r)),
    }
  }

  /** 分页检索询盘列表（严格绑定 SiteScopeService） */
  async getPage(dto: InquiryPageDto, userId: string): Promise<PageResult<InquiryVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
      })
    }

    if (dto.siteId)
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const qb = this.inquiryRepo
      .createQueryBuilder('inq')
      .orderBy('inq.receivedAt', 'DESC')

    if (!scope.isAllScope) {
      if (scope.allowedSiteIds !== 'ALL') {
        if (scope.allowedSiteIds.length === 0)
          return { list: [], total: 0 }
        qb.andWhere('inq.siteId IN (:...allowedSites)', { allowedSites: scope.allowedSiteIds })
      }

      if (scope.effectiveScope === DATA_SCOPE_TEAM) {
        const teamIds = scope.teamUserIds === 'ALL' ? [userId] : scope.teamUserIds
        qb.andWhere('(inq.ownerId IN (:...teamIds) OR inq.assignmentStatus = :pool)', {
          teamIds,
          pool: CRM_ASSIGNMENT_STATUS.UNASSIGNED,
        })
      }
      else if (scope.effectiveScope === DATA_SCOPE_SELF) {
        qb.andWhere('(inq.ownerId = :userId OR inq.assignmentStatus = :pool)', {
          userId,
          pool: CRM_ASSIGNMENT_STATUS.UNASSIGNED,
        })
      }
      else if (scope.effectiveScope === DATA_SCOPE_SITE) {
        // 已在上方通过 allowedSiteIds 限制站点
      }
    }

    if (dto.siteId)
      qb.andWhere('inq.siteId = :siteId', { siteId: dto.siteId })
    if (dto.assignmentStatus !== undefined)
      qb.andWhere('inq.assignmentStatus = :assignmentStatus', { assignmentStatus: dto.assignmentStatus })
    if (dto.validityStatus !== undefined)
      qb.andWhere('inq.validityStatus = :validityStatus', { validityStatus: dto.validityStatus })
    if (dto.sourceType !== undefined)
      qb.andWhere('inq.sourceType = :sourceType', { sourceType: dto.sourceType })
    if (dto.ownerId)
      qb.andWhere('inq.ownerId = :ownerId', { ownerId: dto.ownerId })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('(inq.inquiryNo ILIKE :kw OR inq.messageBody ILIKE :kw)', {
        kw: `%${keyword}%`,
      })
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toInquiryVo(item)),
      total,
    }
  }

  /** 查询询盘详情（含跨站撞单信息隔离保护） */
  async getDetail(id: string, userId: string): Promise<InquiryVo> {
    const inquiry = await this.getExistsInquiry(id)

    if (inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.UNASSIGNED) {
      await this.siteScopeService.assertSiteAccess(userId, inquiry.siteId)
    }
    else if (inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED) {
      await this.siteScopeService.assertSiteAccess(userId, inquiry.siteId)
    }
    else {
      await this.siteScopeService.assertRecordAccess(userId, {
        siteId: inquiry.siteId,
        ownerId: inquiry.ownerId,
        creatorId: inquiry.creator,
      })
    }

    const [items, attachments, review] = await Promise.all([
      this.itemRepo.find({ where: { inquiryId: inquiry.id } }),
      this.attachmentRepo.find({ where: { inquiryId: inquiry.id } }),
      this.reviewRepo.findOne({ where: { inquiryId: inquiry.id } }),
    ])

    let crossSiteNotice: string | null = null
    if (
      inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
      && review?.reviewType === CRM_MATCH_REVIEW_TYPE.CROSS_SITE_CONFLICT
    ) {
      const codes = await this.permissionService.getUserPermissionCodes(userId)
      if (!codes.includes(CRM_PERMISSION_CODES.INQUIRY_ASSIGN)) {
        crossSiteNotice = '存在跨站关联待主管裁决'
      }
    }

    const vo = this.toInquiryVo(inquiry)
    vo.crossSiteNotice = crossSiteNotice
    vo.items = items.map(item => ({
      id: item.id,
      productId: item.productId,
      skuId: item.skuId,
      skuVersionId: item.skuVersionId,
      skuCodeSnapshot: item.skuCodeSnapshot,
      productNameSnapshot: item.productNameSnapshot,
      specSnapshot: item.specSnapshot ?? {},
      quantity: item.quantity !== null ? Number(item.quantity) : null,
      unit: item.unit,
      customRequirement: item.customRequirement,
    }))
    vo.attachments = attachments.map(att => ({
      id: att.id,
      fileName: att.fileName,
      storageKey: att.storageKey,
      mimeType: att.mimeType,
      fileSize: Number(att.fileSize),
      scanStatus: att.scanStatus,
      scanDetail: att.scanDetail,
    }))

    if (crossSiteNotice) {
      vo.accountSummary = null
      vo.mailThreads = []
      vo.quotes = []
      return vo
    }

    const resolvedAccountRepo = this.accountRepo ?? this.tryGetRepository(CrmAccountEntity)
    const [account, mailThreads, quotes] = await Promise.all([
      inquiry.accountId && resolvedAccountRepo
        ? resolvedAccountRepo.findOne({ where: { id: inquiry.accountId } })
        : Promise.resolve(null),
      this.mailPortRegistry && (inquiry.opportunityId || inquiry.sourceMailMessageId)
        ? this.mailPortRegistry.listThreadsByOpportunity({
            siteId: inquiry.siteId,
            opportunityId: inquiry.opportunityId,
            sourceMailMessageId: inquiry.sourceMailMessageId,
            userId,
          })
        : Promise.resolve([]),
      this.quotePortRegistry && inquiry.opportunityId
        ? this.quotePortRegistry.listQuotesByOpportunity(inquiry.opportunityId, userId)
        : Promise.resolve([]),
    ])

    vo.accountSummary = account ? this.toAccountSummaryVo(account) : null
    vo.mailThreads = mailThreads
    vo.quotes = quotes
    return vo
  }

  /** 为公共邮箱个人买家或历史迁移询盘显式/幂等补建关联客户、联系人与商机 */
  async ensureAccountForInquiry(
    id: string,
    userId: string,
    dto?: InquiryEnsureAccountDto,
  ): Promise<InquiryEnsureAccountResultVo> {
    const ensured = await this.requireContextEnsureService().ensureInquiryCrmContext(
      id,
      userId,
      { preferredCompanyName: dto?.preferredCompanyName },
    )
    await this.backfillSourceMailThreadIfNeeded(ensured, userId)
    return {
      accountId: ensured.account.id,
      contactId: ensured.contact.id,
      opportunityId: ensured.opportunity.id,
    }
  }

  /** 手动触发或重跑单条询盘的 AI 预审与草稿准备任务 */
  async triggerAiTriage(
    id: string,
    userId: string,
    dto?: InquiryTriggerAiTriageDto,
  ): Promise<InquiryTriggerAiTriageResultVo> {
    const inquiry = await this.getExistsInquiry(id)
    if (
      inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.UNASSIGNED
      || inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
    ) {
      await this.siteScopeService.assertSiteAccess(userId, inquiry.siteId)
    }
    else {
      await this.siteScopeService.assertRecordAccess(userId, {
        siteId: inquiry.siteId,
        ownerId: inquiry.ownerId,
        creatorId: inquiry.creator,
      })
    }

    const resolvedPolicyRepo = this.intakePolicyRepo ?? this.tryGetRepository(CrmSiteIntakePolicyEntity)
    const policy = resolvedPolicyRepo
      ? await resolvedPolicyRepo.findOne({ where: { siteId: inquiry.siteId } })
      : null

    const trimmedWorkerId = dto?.workerId?.trim()
    const explicitWorkerId = trimmedWorkerId && trimmedWorkerId.length > 0 ? trimmedWorkerId : null
    const workerId = explicitWorkerId ?? policy?.aiWorkerId ?? null
    const ownerUserId = explicitWorkerId
      ? userId
      : (policy?.directOwnerId ?? inquiry.ownerId ?? userId)

    if (!workerId || !this.aiTriagePortRegistry?.hasPort()) {
      throw businessError(CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID.message, {
        code: CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID,
      })
    }

    const dispatched = await this.aiTriagePortRegistry.dispatchInquiryTriage({
      inquiryId: inquiry.id,
      siteId: inquiry.siteId,
      workerId,
      ownerUserId,
    })
    if (!dispatched?.taskId) {
      throw businessError(CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID.message, {
        code: CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID,
      })
    }

    inquiry.aiTriageStatus = CRM_AI_TRIAGE_STATUS.RUNNING
    inquiry.aiTriageTaskId = dispatched.taskId
    if (typeof this.inquiryRepo.createQueryBuilder === 'function') {
      const res = await this.inquiryRepo
        .createQueryBuilder()
        .update(CrmInquiryEntity)
        .set({
          aiTriageStatus: CRM_AI_TRIAGE_STATUS.RUNNING,
          aiTriageTaskId: dispatched.taskId,
        })
        .where('id = :id AND deleted_at IS NULL AND ai_triage_status <> :readyStatus', {
          id: inquiry.id,
          readyStatus: CRM_AI_TRIAGE_STATUS.READY,
        })
        .execute()

      if ((res.affected ?? 0) === 0) {
        await this.inquiryRepo
          .createQueryBuilder()
          .update(CrmInquiryEntity)
          .set({ aiTriageTaskId: dispatched.taskId })
          .where('id = :id AND deleted_at IS NULL AND ai_triage_task_id IS NULL', {
            id: inquiry.id,
          })
          .execute()
      }
    }
    else if (typeof this.inquiryRepo.update === 'function') {
      await this.inquiryRepo.update(
        { id: inquiry.id },
        {
          aiTriageStatus: CRM_AI_TRIAGE_STATUS.RUNNING,
          aiTriageTaskId: dispatched.taskId,
        },
      )
    }
    else if (typeof this.inquiryRepo.save === 'function') {
      await this.inquiryRepo.save(inquiry)
    }

    const logRepo = this.tryGetRepository(CrmActivityLogEntity)
    if (logRepo) {
      await logRepo.save(
        logRepo.create({
          accountId: inquiry.accountId,
          opportunityId: inquiry.opportunityId,
          inquiryId: inquiry.id,
          actorId: userId,
          activityType: 'AI_TRIAGE_TRIGGERED',
          summary: `手动触发询盘 ${inquiry.inquiryNo} 的 AI 预审与草稿生成任务`,
          metadata: {
            workerId,
            taskId: dispatched.taskId,
          },
          occurredAt: new Date(),
        }),
      )
    }

    return {
      inquiryId: inquiry.id,
      aiTriageStatus: CRM_AI_TRIAGE_STATUS.RUNNING,
      aiTriageTaskId: dispatched.taskId,
    }
  }

  /**
   * 一键采纳 AI 预审建议的客户分级、标签（去重合并）、行业画像及（可选）询盘有效性判定：
   * - 仅当 adoptProfile === true（且询盘非 DISPUTED 待裁决）时调用 ensureInquiryCrmContext 懒补建并更新客户档案；
   * - 当 adoptProfile === false（如一键采纳标记为无效垃圾询盘）时，仅校验访问范围并更新询盘有效性，绝不为垃圾询盘新建客户/商机主档。
   */
  async adoptAiTriage(
    id: string,
    dto: InquiryAdoptAiTriageDto,
    userId: string,
  ): Promise<InquiryVo> {
    const preCheck = await this.getExistsInquiry(id)
    const snapshot = preCheck.aiTriageSnapshot
    const hasExplicitProfileFields = Boolean(dto.companyName?.trim())
      || dto.customerTier !== undefined
      || dto.tags !== undefined
      || dto.industry !== undefined
      || dto.aiProfileSummary !== undefined
    const hasExplicitOverride = hasExplicitProfileFields || dto.validityStatus !== undefined
    if (!snapshot && !hasExplicitOverride) {
      throw businessError('当前询盘尚无 AI 预审结果可供采纳')
    }

    const willAdoptValidity = dto.adoptValidity === true || dto.validityStatus !== undefined
    const targetValidity = dto.validityStatus ?? snapshot?.suggestedValidity
    const isMarkingInvalidOrDuplicate = willAdoptValidity && (
      targetValidity === CRM_VALIDITY_STATUS.INVALID
      || targetValidity === CRM_VALIDITY_STATUS.DUPLICATE
    )
    const adoptProfile = dto.adoptProfile ?? (!isMarkingInvalidOrDuplicate || hasExplicitProfileFields)

    if (adoptProfile && preCheck.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED) {
      throw businessError('当前询盘处于匹配争议待裁决状态，请先完成裁决后再采纳客户画像')
    }

    const submitted = (preCheck.sourceSnapshot?.submittedContact ?? {}) as Record<string, unknown>
    const submittedCompany = typeof submitted.companyName === 'string' && submitted.companyName.trim()
      ? submitted.companyName.trim()
      : null
    const trimmedDtoCompany = dto.companyName?.trim()
    const explicitDtoCompany = trimmedDtoCompany && trimmedDtoCompany.length > 0 ? trimmedDtoCompany : null
    const preferredCompanyName = explicitDtoCompany ?? submittedCompany ?? null

    await this.dataSource.transaction(async (manager) => {
      const txAccountRepo = manager.getRepository(CrmAccountEntity)
      const txInquiryRepo = manager.getRepository(CrmInquiryEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const adoptedFields: string[] = []
      let targetInquiry: CrmInquiryEntity
      let targetAccount: CrmAccountEntity | null = null
      let targetOpportunityId: string | null = null

      if (adoptProfile) {
        const ensured = await this.requireContextEnsureService().ensureInquiryCrmContext(
          id,
          userId,
          { preferredCompanyName },
          manager,
        )
        await this.backfillSourceMailThreadIfNeeded(ensured, userId, manager)
        targetInquiry = ensured.inquiry
        targetAccount = ensured.account
        targetOpportunityId = ensured.opportunity.id

        if (targetInquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED) {
          throw businessError('当前询盘处于匹配争议待裁决状态，请先完成裁决后再采纳客户画像')
        }

        if (dto.companyName?.trim() && targetAccount.companyName !== dto.companyName.trim()) {
          targetAccount.companyName = dto.companyName.trim().slice(0, 180)
          adoptedFields.push('companyName')
        }

        const nextTier = dto.customerTier ?? snapshot?.suggestedTier
        if (typeof nextTier === 'number' && nextTier >= 0 && nextTier <= 4) {
          targetAccount.customerTier = nextTier
          adoptedFields.push('customerTier')
        }

        const incomingTags = dto.tags ?? snapshot?.suggestedTags ?? []
        if (incomingTags.length > 0) {
          const existingTags = Array.isArray(targetAccount.tags) ? targetAccount.tags : []
          const merged = [
            ...new Set(
              [...existingTags, ...incomingTags]
                .map(tag => tag.trim())
                .filter(Boolean),
            ),
          ]
          targetAccount.tags = merged
          adoptedFields.push('tags')
        }

        const nextIndustry = dto.industry?.trim() ?? snapshot?.suggestedIndustry?.trim()
        if (nextIndustry) {
          targetAccount.industry = nextIndustry.slice(0, 120)
          adoptedFields.push('industry')
        }

        const nextProfile = dto.aiProfileSummary?.trim() ?? snapshot?.buyerProfileSummary?.trim()
        if (nextProfile) {
          targetAccount.aiProfileSummary = nextProfile
          adoptedFields.push('aiProfileSummary')
        }

        if (adoptedFields.length > 0)
          await txAccountRepo.save(targetAccount)
      }
      else {
        const currentInquiry = await txInquiryRepo.findOne({ where: { id } })
        if (!currentInquiry) {
          throw businessError(CrmErrorCode.INQUIRY_NOT_EXISTS.message, {
            code: CrmErrorCode.INQUIRY_NOT_EXISTS,
          })
        }
        if (
          currentInquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.UNASSIGNED
          || currentInquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
        ) {
          await this.siteScopeService.assertSiteAccess(userId, currentInquiry.siteId)
        }
        else {
          await this.siteScopeService.assertRecordAccess(
            userId,
            {
              siteId: currentInquiry.siteId,
              ownerId: currentInquiry.ownerId,
              creatorId: currentInquiry.creator,
            },
            manager,
          )
        }
        targetInquiry = currentInquiry
        targetOpportunityId = currentInquiry.opportunityId
      }

      if (willAdoptValidity) {
        if (
          targetValidity === CRM_VALIDITY_STATUS.VALID
          || targetValidity === CRM_VALIDITY_STATUS.INVALID
          || targetValidity === CRM_VALIDITY_STATUS.DUPLICATE
        ) {
          targetInquiry.validityStatus = targetValidity
          targetInquiry.invalidReason = targetValidity === CRM_VALIDITY_STATUS.VALID
            ? null
            : ((dto.invalidReason?.trim() ?? snapshot?.validityReason?.trim() ?? null)?.slice(0, 200) ?? null)
          await txInquiryRepo.save(targetInquiry)
          adoptedFields.push('validityStatus')
        }
      }

      await txLogRepo.save(
        txLogRepo.create({
          accountId: targetAccount?.id ?? targetInquiry.accountId,
          opportunityId: targetOpportunityId,
          inquiryId: targetInquiry.id,
          actorId: userId,
          activityType: 'AI_TRIAGE_ADOPTED',
          summary: `采纳询盘 ${targetInquiry.inquiryNo} 的 AI 预审建议（${adoptedFields.join('、') || '无变更'}）`,
          metadata: {
            adoptedFields,
            ...(targetAccount ? { customerTier: targetAccount.customerTier, tags: targetAccount.tags } : {}),
            validityStatus: targetInquiry.validityStatus,
          },
          occurredAt: new Date(),
        }),
      )
    })

    return this.getDetail(id, userId)
  }

  /** 从询盘商品明细与定制参数一键创建（或幂等复用）商机报价单草稿 */
  async createQuoteDraftFromInquiry(id: string, userId: string): Promise<unknown> {
    await this.assertDownstreamPermission(userId, 'order:quote:create')

    const ensured = await this.requireContextEnsureService()
      .ensureInquiryCrmContext(id, userId)
    await this.backfillSourceMailThreadIfNeeded(ensured, userId)
    const { inquiry, account, opportunity } = ensured

    if (!this.quotePortRegistry?.hasPort()) {
      throw businessError('快速报价模块端口尚未就绪，无法生成报价草稿')
    }

    const draft = await this.quotePortRegistry.createDraftFromInquiry({
      inquiryId: inquiry.id,
      siteId: inquiry.siteId,
      accountId: account.id,
      opportunityId: opportunity.id,
      userId,
    })

    const draftRecord = (typeof draft === 'object' && draft !== null ? draft : {}) as Record<string, unknown>
    const logRepo = this.tryGetRepository(CrmActivityLogEntity)
    if (logRepo) {
      await logRepo.save(
        logRepo.create({
          accountId: account.id,
          opportunityId: opportunity.id,
          inquiryId: inquiry.id,
          actorId: userId,
          activityType: 'INQUIRY_QUOTE_DRAFT_CREATED',
          summary: `从询盘 ${inquiry.inquiryNo} 生成/打开快速报价草稿`,
          metadata: {
            quoteId: typeof draftRecord.id === 'string' ? draftRecord.id : null,
            quoteGroupNo: typeof draftRecord.quoteGroupNo === 'string' ? draftRecord.quoteGroupNo : null,
          },
          occurredAt: new Date(),
        }),
      )
    }

    return draft
  }

  /**
   * 询盘单屏品牌邮箱回复（合并正式报价状态机）：
   * - 未附带报价单或附带已冻结 SENT 报价：校验 mail:message:send，经 CrmMailPort 直接入队品牌发信并推进 NEW 商机至 QUALIFYING
   * - 附带未发出 DRAFT / READY_TO_SEND 报价：校验 order:quote:send，委托 OrderQuoteService.send（支持单人自审直发与自定义正文）
   */
  async replyInquiryMail(
    id: string,
    dto: InquiryReplyMailDto,
    userId: string,
  ): Promise<InquiryReplyMailResultVo> {
    const ensured = await this.requireContextEnsureService()
      .ensureInquiryCrmContext(id, userId)
    const { inquiry, account, contact, opportunity } = ensured

    const trimmedEmail = contact.primaryEmail?.trim()
    const recipientEmail = trimmedEmail && trimmedEmail.length > 0 ? trimmedEmail : null
    if (!recipientEmail) {
      throw businessError(CrmErrorCode.INQUIRY_RECIPIENT_EMAIL_MISSING.message, {
        code: CrmErrorCode.INQUIRY_RECIPIENT_EMAIL_MISSING,
      })
    }

    let attachedSentQuote: CrmOpportunityQuoteSummary | null = null

    if (dto.attachQuoteId) {
      if (!this.quotePortRegistry?.hasPort()) {
        throw businessError('快速报价模块端口尚未就绪，无法附带报价单')
      }

      const quotes = (await this.quotePortRegistry.listQuotesByOpportunity(
        opportunity.id,
        userId,
      )) as CrmOpportunityQuoteSummary[]
      const targetQuote = quotes.find(item => item.id === dto.attachQuoteId)
      if (
        targetQuote?.opportunityId !== opportunity.id
        || targetQuote.siteId !== inquiry.siteId
      ) {
        throw businessError('所选报价单不存在或不属于当前询盘关联商机')
      }

      if (
        targetQuote.status === QUOTE_STATUS_DRAFT
        || targetQuote.status === QUOTE_STATUS_READY_TO_SEND
      ) {
        await this.assertDownstreamPermission(userId, 'order:quote:send')
        await this.backfillSourceMailThreadIfNeeded(ensured, userId)
        await this.quotePortRegistry.sendQuoteFromInquiry({
          quoteId: targetQuote.id,
          recipientEmail,
          senderIdentityId: dto.senderIdentityId ?? null,
          subject: dto.subject.trim(),
          bodyHtml: dto.bodyHtml,
          autoApproveIfPermitted: true,
          userId,
        })

        const logRepo = this.tryGetRepository(CrmActivityLogEntity)
        if (logRepo) {
          await logRepo.save(
            logRepo.create({
              accountId: account.id,
              opportunityId: opportunity.id,
              inquiryId: inquiry.id,
              actorId: userId,
              activityType: 'INQUIRY_QUOTE_MAIL_SENT',
              summary: `从询盘 ${inquiry.inquiryNo} 通过品牌邮箱发送正式报价单（${targetQuote.quoteGroupNo ?? targetQuote.id}）`,
              metadata: {
                quoteId: targetQuote.id,
                quoteGroupNo: targetQuote.quoteGroupNo ?? null,
                toEmail: recipientEmail,
                subject: dto.subject.trim(),
              },
              occurredAt: new Date(),
            }),
          )
        }

        const latestOpp = await this.oppRepo.findOne({ where: { id: opportunity.id } })
        return {
          quoteSent: true,
          opportunityStage: latestOpp?.stage ?? opportunity.stage,
        }
      }

      if (targetQuote.status === QUOTE_STATUS_SENT) {
        if (!targetQuote.pdfStorageKey) {
          throw businessError('所选已发出报价单缺少冻结 PDF 附件，无法随邮件重发')
        }
        attachedSentQuote = targetQuote
      }
      else {
        throw businessError('所选报价单状态不可随邮件发送，请选择草稿、待发送或已正式发出的报价版本')
      }
    }

    await this.assertDownstreamPermission(userId, 'mail:message:send')
    if (!this.mailPortRegistry?.hasPort()) {
      throw businessError(CrmErrorCode.INQUIRY_MAIL_PORT_UNAVAILABLE.message, {
        code: CrmErrorCode.INQUIRY_MAIL_PORT_UNAVAILABLE,
      })
    }

    const now = new Date()
    return this.dataSource.transaction(async (manager) => {
      await this.backfillSourceMailThreadIfNeeded(ensured, userId, manager)

      const mailRes = await this.mailPortRegistry!.enqueueOneToOneMail(
        {
          recommendationTaskId: `inquiry-reply:${inquiry.id}:${now.getTime()}`,
          siteId: inquiry.siteId,
          accountId: account.id,
          contactId: contact.id,
          opportunityId: opportunity.id,
          toEmail: recipientEmail,
          senderIdentityId: dto.senderIdentityId ?? null,
          subject: dto.subject.trim(),
          bodyHtml: dto.bodyHtml,
          ownerId: userId,
          ...(attachedSentQuote
            ? {
                attachmentStorageKey: attachedSentQuote.pdfStorageKey ?? null,
                attachmentSha256: attachedSentQuote.pdfSha256 ?? null,
                attachmentFileName: `Quotation-${attachedSentQuote.quoteGroupNo ?? 'Quote'}-v${attachedSentQuote.versionNo ?? 1}.pdf`,
              }
            : {}),
        },
        manager,
      )

      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const currentOpp = (await txOppRepo.findOne({ where: { id: opportunity.id } })) ?? opportunity
      if (currentOpp.stage === CRM_OPPORTUNITY_STAGE.NEW) {
        currentOpp.stage = CRM_OPPORTUNITY_STAGE.QUALIFYING
        await txOppRepo.save(currentOpp)
      }

      const txLogRepo = manager.getRepository(CrmActivityLogEntity)
      await txLogRepo.save(
        txLogRepo.create({
          accountId: account.id,
          opportunityId: opportunity.id,
          inquiryId: inquiry.id,
          actorId: userId,
          activityType: 'INQUIRY_REPLY_MAIL_SENT',
          summary: `通过品牌邮箱回复询盘 ${inquiry.inquiryNo}：${dto.subject.trim()}`,
          metadata: {
            mailMessageId: mailRes.mailMessageId,
            toEmail: recipientEmail,
            subject: dto.subject.trim(),
            attachedQuoteId: attachedSentQuote?.id ?? null,
          },
          occurredAt: now,
        }),
      )

      return {
        mailMessageId: mailRes.mailMessageId,
        quoteSent: false,
        opportunityStage: currentOpp.stage,
      }
    })
  }

  /** 销售手工登记线下/电话等真实询盘 */
  async createManualInquiry(
    dto: ManualInquiryCreateDto,
    userId: string,
  ): Promise<{ inquiryId: string, inquiryNo: string, assignmentStatus: number }> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    const autoClaim = dto.autoClaim !== false
    const result = await this.intakeService.intake({
      siteId: dto.siteId,
      fullName: dto.fullName,
      email: dto.email,
      phone: dto.phone,
      whatsapp: dto.whatsapp,
      companyName: dto.companyName,
      countryCode: dto.countryCode,
      locale: dto.locale,
      projectTitle: dto.projectTitle,
      messageBody: dto.messageBody,
      items: dto.items,
      sourceType: CRM_INQUIRY_SOURCE.MANUAL,
      actorId: userId,
      preferredOwnerId: autoClaim ? userId : null,
      autoClaimByActor: autoClaim,
    })
    return {
      inquiryId: result.inquiryId,
      inquiryNo: result.inquiryNo,
      assignmentStatus: result.assignmentStatus,
    }
  }

  /**
   * 原子条件认领公海或待接单询盘：
   * WHERE id = :id AND deleted_at IS NULL AND assignment_status IN (0, 1) AND (owner_id IS NULL OR owner_id = :userId)
   * affected === 0 立即抛出 CRM_INQUIRY_ALREADY_CLAIMED，绝不双人抢单成功
   */
  async claimInquiry(id: string, userId: string): Promise<InquiryVo> {
    const existing = await this.getExistsInquiry(id)
    await this.siteScopeService.assertSiteAccess(userId, existing.siteId)

    const now = new Date()

    const updated = await this.dataSource.transaction(async (manager) => {
      const txInqRepo = manager.getRepository(CrmInquiryEntity)
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txTodoRepo = manager.getRepository(CrmTodoEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const res = await txInqRepo
        .createQueryBuilder()
        .update(CrmInquiryEntity)
        .set({
          assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
          ownerId: userId,
          acceptedAt: now,
        })
        .where(
          'id = :id AND deleted_at IS NULL AND assignment_status IN (:...statuses) AND (owner_id IS NULL OR owner_id = :userId)',
          {
            id,
            statuses: [CRM_ASSIGNMENT_STATUS.UNASSIGNED, CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT],
            userId,
          },
        )
        .execute()

      if ((res.affected ?? 0) === 0) {
        throw businessError(CrmErrorCode.INQUIRY_ALREADY_CLAIMED.message, {
          status: 409,
          code: CrmErrorCode.INQUIRY_ALREADY_CLAIMED,
        })
      }

      const claimed = await txInqRepo.findOneByOrFail({ id })

      if (claimed.opportunityId) {
        const opp = await txOppRepo.findOne({ where: { id: claimed.opportunityId } })
        if (opp) {
          opp.ownerId ??= userId
          if (opp.stage === CRM_OPPORTUNITY_STAGE.NEW)
            opp.stage = CRM_OPPORTUNITY_STAGE.QUALIFYING
          await txOppRepo.save(opp)
        }
      }

      // 完结待接单待办并生成待首复待办
      await txTodoRepo
        .createQueryBuilder()
        .update(CrmTodoEntity)
        .set({ status: CRM_TODO_STATUS.COMPLETED, completedAt: now })
        .where('inquiry_id = :inquiryId AND todo_type = :todoType AND status = :pending AND deleted_at IS NULL', {
          inquiryId: claimed.id,
          todoType: CRM_TODO_TYPE.ACCEPT,
          pending: CRM_TODO_STATUS.PENDING,
        })
        .execute()

      await txTodoRepo.save(
        txTodoRepo.create({
          siteId: claimed.siteId,
          opportunityId: claimed.opportunityId,
          inquiryId: claimed.id,
          assigneeId: userId,
          todoType: CRM_TODO_TYPE.FIRST_REPLY,
          title: `待首次对客回复：${claimed.inquiryNo}`,
          dueAt: claimed.firstReplyDeadlineAt,
          status: CRM_TODO_STATUS.PENDING,
        }),
      )

      await txLogRepo.save(
        txLogRepo.create({
          accountId: claimed.accountId,
          opportunityId: claimed.opportunityId,
          inquiryId: claimed.id,
          actorId: userId,
          activityType: 'INQUIRY_CLAIMED',
          summary: `销售认领询盘 ${claimed.inquiryNo}`,
          metadata: { claimedBy: userId },
          occurredAt: now,
        }),
      )

      return claimed
    })

    return this.toInquiryVo(updated)
  }

  /** 主管改派询盘：单事务同步更新询盘、关联商机与全部未关闭待办归属 */
  async reassignInquiry(
    id: string,
    dto: InquiryReassignDto,
    operatorId: string,
  ): Promise<InquiryVo> {
    const inquiry = await this.getExistsInquiry(id)
    await this.siteScopeService.assertSiteAccess(operatorId, inquiry.siteId)

    const targetUser = await this.userRepo.findOne({ where: { id: dto.newOwnerId } })
    if (!targetUser?.status) {
      throw businessError(CrmErrorCode.HANDOVER_USER_INVALID.message, {
        code: CrmErrorCode.HANDOVER_USER_INVALID,
      })
    }

    const now = new Date()
    const previousOwnerId = inquiry.ownerId

    const updated = await this.dataSource.transaction(async (manager) => {
      const txInqRepo = manager.getRepository(CrmInquiryEntity)
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txTodoRepo = manager.getRepository(CrmTodoEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const deadlines = await this.routingService.computeDeadlines(inquiry.siteId, now, manager)
      inquiry.ownerId = dto.newOwnerId
      inquiry.assignmentStatus = CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT
      inquiry.acceptDeadlineAt = deadlines.acceptDeadlineAt
      inquiry.acceptedAt = null
      const saved = await txInqRepo.save(inquiry)

      if (inquiry.opportunityId) {
        await txOppRepo.update({ id: inquiry.opportunityId }, { ownerId: dto.newOwnerId })
      }

      // 联动转移全部未关闭待办（PENDING）
      await txTodoRepo
        .createQueryBuilder()
        .update(CrmTodoEntity)
        .set({ assigneeId: dto.newOwnerId })
        .where(
          '(inquiry_id = :inquiryId OR (:oppId IS NOT NULL AND opportunity_id = :oppId)) AND status = :pending AND deleted_at IS NULL',
          {
            inquiryId: inquiry.id,
            oppId: inquiry.opportunityId,
            pending: CRM_TODO_STATUS.PENDING,
          },
        )
        .execute()

      await txLogRepo.save(
        txLogRepo.create({
          accountId: inquiry.accountId,
          opportunityId: inquiry.opportunityId,
          inquiryId: inquiry.id,
          actorId: operatorId,
          activityType: 'INQUIRY_REASSIGNED',
          summary: `主管改派询盘 ${inquiry.inquiryNo}（原负责人 ${previousOwnerId ?? '无'} -> ${targetUser.username}）`,
          metadata: {
            previousOwnerId,
            newOwnerId: dto.newOwnerId,
            reason: dto.reason?.trim() ?? null,
          },
          occurredAt: now,
        }),
      )

      try {
        await this.notificationService.dispatchNotification(
          {
            recipientUserId: dto.newOwnerId,
            siteId: inquiry.siteId,
            eventType: NOTIFICATION_EVENT_TYPES.INQUIRY_REASSIGNED,
            bizType: NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
            bizId: inquiry.id,
            title: `【主管改派询盘】${inquiry.inquiryNo}`,
            summary: '主管已将该询盘改派给您跟进，请及时查看并认领。',
            deepLinkPath: `/crm/inquiry?inquiryId=${inquiry.id}`,
            dueAt: deadlines.acceptDeadlineAt,
          },
          manager,
        )
      }
      catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        this.logger.warn(`改派通知派发失败（不影响改派事务）[inquiryId=${inquiry.id}]：${msg}`)
      }

      return saved
    })

    return this.toInquiryVo(updated)
  }

  /** 标记询盘有效性（有效 / 无效垃圾 / 重复） */
  async updateValidity(
    id: string,
    dto: InquiryValidityDto,
    userId: string,
  ): Promise<InquiryVo> {
    const inquiry = await this.getExistsInquiry(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: inquiry.siteId,
      ownerId: inquiry.ownerId,
      creatorId: inquiry.creator,
    })

    inquiry.validityStatus = dto.validityStatus
    inquiry.invalidReason = dto.validityStatus === CRM_VALIDITY_STATUS.VALID
      ? null
      : (dto.invalidReason?.trim() ?? null)

    const saved = await this.dataSource.transaction(async (manager) => {
      const txInqRepo = manager.getRepository(CrmInquiryEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const res = await txInqRepo.save(inquiry)
      await txLogRepo.save(
        txLogRepo.create({
          accountId: inquiry.accountId,
          opportunityId: inquiry.opportunityId,
          inquiryId: inquiry.id,
          actorId: userId,
          activityType: 'INQUIRY_VALIDITY_UPDATED',
          summary: `判定询盘 ${inquiry.inquiryNo} 有效性状态为 ${dto.validityStatus}`,
          metadata: {
            validityStatus: dto.validityStatus,
            invalidReason: inquiry.invalidReason,
          },
          occurredAt: new Date(),
        }),
      )
      return res
    })

    return this.toInquiryVo(saved)
  }

  /** 分页查看匹配争议裁决队列 */
  async listMatchReviews(
    dto: MatchReviewPageDto,
    userId: string,
  ): Promise<PageResult<MatchReviewVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }

    const visible = await this.listVisibleReviews(scope, dto.status)
    const start = (dto.pageNo - 1) * dto.pageSize
    return {
      list: visible.slice(start, start + dto.pageSize).map(r => this.toReviewVo(r)),
      total: visible.length,
    }
  }

  /** 主管人工裁决身份歧义或跨站撞单争议 */
  async resolveMatchReview(
    reviewId: string,
    dto: ResolveMatchReviewDto,
    operatorId: string,
  ): Promise<MatchReviewVo> {
    const review = await this.reviewRepo.findOne({ where: { id: reviewId } })
    if (!review) {
      throw businessError(CrmErrorCode.MATCH_REVIEW_NOT_EXISTS.message, {
        code: CrmErrorCode.MATCH_REVIEW_NOT_EXISTS,
      })
    }

    if (review.status !== CRM_MATCH_REVIEW_STATUS.PENDING) {
      throw businessError(CrmErrorCode.MATCH_REVIEW_ALREADY_RESOLVED.message, {
        code: CrmErrorCode.MATCH_REVIEW_ALREADY_RESOLVED,
      })
    }

    const inquiry = await this.getExistsInquiry(review.inquiryId)
    await this.siteScopeService.assertSiteAccess(operatorId, inquiry.siteId)

    const now = new Date()

    const resolved = await this.dataSource.transaction(async (manager) => {
      const txAccountRepo = manager.getRepository(CrmAccountEntity)
      const txContactRepo = manager.getRepository(CrmContactEntity)
      const txIdentityRepo = manager.getRepository(CrmContactIdentityEntity)
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txInqRepo = manager.getRepository(CrmInquiryEntity)
      const txReviewRepo = manager.getRepository(CrmMatchReviewEntity)
      const txTodoRepo = manager.getRepository(CrmTodoEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const submitted = (inquiry.sourceSnapshot?.submittedContact ?? {}) as Record<string, unknown>
      const rawEmail = typeof submitted.email === 'string' ? submitted.email : null
      const rawPhone = typeof submitted.phone === 'string' ? submitted.phone : null
      const rawWhatsapp = typeof submitted.whatsapp === 'string' ? submitted.whatsapp : null
      const rawFullName = typeof submitted.fullName === 'string' ? submitted.fullName : '未知联系人'
      const rawCompany = typeof submitted.companyName === 'string' ? submitted.companyName : null

      let targetAccountId: string | null = dto.targetAccountId ?? null
      let targetContactId: string | null = dto.targetContactId ?? null
      let resolvedOwnerId: string | null = dto.assignOwnerId ?? null

      if (dto.decision === CRM_MATCH_REVIEW_STATUS.MERGED) {
        if (!targetAccountId && review.candidateAccountIds.length > 0)
          targetAccountId = review.candidateAccountIds[0]
        if (!targetContactId && review.candidateContactIds.length > 0)
          targetContactId = review.candidateContactIds[0]

        if (targetAccountId) {
          const acc = await txAccountRepo.findOne({ where: { id: targetAccountId } })
          if (!acc) {
            throw businessError(CrmErrorCode.ACCOUNT_NOT_EXISTS.message, {
              code: CrmErrorCode.ACCOUNT_NOT_EXISTS,
            })
          }
          if (!resolvedOwnerId && acc.ownerId)
            resolvedOwnerId = acc.ownerId
        }

        if (!targetContactId) {
          const contact = await txContactRepo.save(
            txContactRepo.create({
              accountId: targetAccountId,
              fullName: rawFullName,
              primaryEmail: rawEmail,
              phone: rawPhone,
              locale: inquiry.locale,
              ownerId: resolvedOwnerId,
              isPrimary: false,
            }),
          )
          targetContactId = contact.id
        }

        const emailInfo = parseEmailIdentity(rawEmail)
        if (emailInfo.email) {
          const exists = await txIdentityRepo.findOne({
            where: { identityType: CRM_IDENTITY_TYPE.EMAIL, identityValue: emailInfo.email },
          })
          if (!exists) {
            await txIdentityRepo.save(
              txIdentityRepo.create({
                contactId: targetContactId,
                identityType: CRM_IDENTITY_TYPE.EMAIL,
                identityValue: emailInfo.email,
                isSharedMailbox: emailInfo.isSharedMailbox,
                verified: true,
              }),
            )
          }
        }
        if (normalizePhoneValue(rawWhatsapp)) {
          const wa = normalizePhoneValue(rawWhatsapp)!
          const exists = await txIdentityRepo.findOne({
            where: { identityType: CRM_IDENTITY_TYPE.WHATSAPP, identityValue: wa },
          })
          if (!exists) {
            await txIdentityRepo.save(
              txIdentityRepo.create({
                contactId: targetContactId,
                identityType: CRM_IDENTITY_TYPE.WHATSAPP,
                identityValue: wa,
                isSharedMailbox: false,
                verified: true,
              }),
            )
          }
        }
      }
      else {
        // 裁决建新客户公司与联系人
        const emailInfo = parseEmailIdentity(rawEmail)
        if (rawCompany || emailInfo.corporateDomain) {
          const newAcc = await txAccountRepo.save(
            txAccountRepo.create({
              accountNo: generateBizNo('ACC', now),
              companyName: rawCompany ?? emailInfo.corporateDomain ?? rawFullName,
              countryCode: inquiry.countryCode,
              emailDomain: emailInfo.corporateDomain,
              ownerId: resolvedOwnerId,
              primarySiteId: inquiry.siteId,
              status: CRM_ACCOUNT_STATUS.ACTIVE,
            }),
          )
          targetAccountId = newAcc.id
        }

        const newContact = await txContactRepo.save(
          txContactRepo.create({
            accountId: targetAccountId,
            fullName: rawFullName,
            primaryEmail: emailInfo.email,
            phone: normalizePhoneValue(rawPhone),
            locale: inquiry.locale,
            ownerId: resolvedOwnerId,
            isPrimary: true,
          }),
        )
        targetContactId = newContact.id
      }

      if (!resolvedOwnerId) {
        const routed = await this.routingService.resolveRouting(
          { siteId: inquiry.siteId, locale: inquiry.locale, countryCode: inquiry.countryCode },
          manager,
        )
        resolvedOwnerId = routed.ownerId
      }

      const opp = await txOppRepo.save(
        txOppRepo.create({
          oppNo: generateBizNo('OPP', now),
          title: `${(rawCompany ?? '') || rawFullName} 采购项目`,
          accountId: targetAccountId,
          primaryContactId: targetContactId,
          originSiteId: inquiry.siteId,
          ownerId: resolvedOwnerId,
          stage: CRM_OPPORTUNITY_STAGE.NEW,
          currency: 'USD',
        }),
      )

      const deadlines = await this.routingService.computeDeadlines(inquiry.siteId, now, manager)
      inquiry.accountId = targetAccountId
      inquiry.contactId = targetContactId
      inquiry.opportunityId = opp.id
      inquiry.ownerId = resolvedOwnerId
      inquiry.assignmentStatus = resolvedOwnerId
        ? CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT
        : CRM_ASSIGNMENT_STATUS.UNASSIGNED
      inquiry.acceptDeadlineAt = resolvedOwnerId ? deadlines.acceptDeadlineAt : null
      await txInqRepo.save(inquiry)

      if (resolvedOwnerId) {
        await txTodoRepo.save(
          txTodoRepo.create({
            siteId: inquiry.siteId,
            opportunityId: opp.id,
            inquiryId: inquiry.id,
            assigneeId: resolvedOwnerId,
            todoType: CRM_TODO_TYPE.ACCEPT,
            title: `争议裁决已分派待接单：${inquiry.inquiryNo}`,
            dueAt: deadlines.acceptDeadlineAt,
            status: CRM_TODO_STATUS.PENDING,
          }),
        )
      }

      review.status = dto.decision
      review.resolvedBy = operatorId
      review.resolvedAt = now
      review.decisionNote = dto.decisionNote.trim()
      const savedReview = await txReviewRepo.save(review)

      await txLogRepo.save(
        txLogRepo.create({
          accountId: targetAccountId,
          opportunityId: opp.id,
          inquiryId: inquiry.id,
          actorId: operatorId,
          activityType: 'MATCH_REVIEW_RESOLVED',
          summary: `裁决询盘 ${inquiry.inquiryNo} 匹配争议（${dto.decision === CRM_MATCH_REVIEW_STATUS.MERGED ? '归并既有档案' : '新建独立档案'}）：${review.decisionNote}`,
          metadata: {
            reviewId: review.id,
            decision: dto.decision,
            targetAccountId,
            targetContactId,
            resolvedOwnerId,
          },
          occurredAt: now,
        }),
      )

      return savedReview
    })

    return this.toReviewVo(resolved)
  }

  private async listVisibleReviews(
    scope: Awaited<ReturnType<SiteScopeService['getScopeContext']>>,
    status?: number,
  ): Promise<CrmMatchReviewEntity[]> {
    const qb = this.reviewRepo
      .createQueryBuilder('rev')
      .innerJoin(CrmInquiryEntity, 'inq', 'inq.id = rev.inquiryId AND inq.deletedAt IS NULL')
      .orderBy('rev.createTime', 'DESC')

    if (status !== undefined)
      qb.andWhere('rev.status = :status', { status })

    if (!scope.isAllScope && scope.allowedSiteIds !== 'ALL') {
      if (scope.allowedSiteIds.length === 0)
        return []
      qb.andWhere('inq.siteId IN (:...siteIds)', { siteIds: scope.allowedSiteIds })
    }

    return qb.getMany()
  }

  private async getExistsInquiry(id: string): Promise<CrmInquiryEntity> {
    const inquiry = await this.inquiryRepo.findOne({ where: { id } })
    if (!inquiry) {
      throw businessError(CrmErrorCode.INQUIRY_NOT_EXISTS.message, {
        code: CrmErrorCode.INQUIRY_NOT_EXISTS,
      })
    }
    return inquiry
  }

  private toInquiryVo(entity: CrmInquiryEntity): InquiryVo {
    return {
      id: entity.id,
      inquiryNo: entity.inquiryNo,
      siteId: entity.siteId,
      sourceType: entity.sourceType,
      accountId: entity.accountId,
      contactId: entity.contactId,
      opportunityId: entity.opportunityId,
      ownerId: entity.ownerId,
      assignmentStatus: entity.assignmentStatus,
      validityStatus: entity.validityStatus,
      invalidReason: entity.invalidReason,
      locale: entity.locale,
      countryCode: entity.countryCode,
      messageBody: entity.messageBody,
      sourceSnapshot: entity.sourceSnapshot ?? {},
      acceptDeadlineAt: entity.acceptDeadlineAt,
      firstReplyDeadlineAt: entity.firstReplyDeadlineAt,
      acceptedAt: entity.acceptedAt,
      receivedAt: entity.receivedAt,
      customizationMeta: entity.customizationMeta ?? null,
      aiTriageStatus: entity.aiTriageStatus ?? CRM_AI_TRIAGE_STATUS.IDLE,
      aiTriageTaskId: entity.aiTriageTaskId ?? null,
      aiTriageSnapshot: entity.aiTriageSnapshot ?? null,
    }
  }

  private toAccountSummaryVo(account: CrmAccountEntity): InquiryAccountSummaryVo {
    return {
      id: account.id,
      accountNo: account.accountNo,
      companyName: account.companyName,
      customerTier: account.customerTier,
      tags: Array.isArray(account.tags) ? account.tags : [],
      industry: account.industry,
      aiProfileSummary: account.aiProfileSummary,
    }
  }

  private requireContextEnsureService(): CrmContextEnsureService {
    if (!this.contextEnsureService) {
      throw businessError('询盘客户上下文补建服务尚未注入')
    }
    return this.contextEnsureService
  }

  /** 当入站邮件询盘经懒补建激活客户/联系人/商机后，幂等回填至原邮件线程，防止发报价分裂线程或阻断买家回信确认 */
  private async backfillSourceMailThreadIfNeeded(
    ensured: EnsuredInquiryCrmContext,
    userId: string,
    manager?: EntityManager,
  ): Promise<void> {
    if (!ensured.inquiry.sourceMailMessageId || !this.mailPortRegistry?.hasPort())
      return

    await this.mailPortRegistry.backfillThreadCrmContext(
      {
        mailMessageId: ensured.inquiry.sourceMailMessageId,
        accountId: ensured.account.id,
        contactId: ensured.contact.id,
        opportunityId: ensured.opportunity.id,
        ownerId: ensured.inquiry.ownerId ?? userId,
      },
      manager,
    )
  }

  private async assertDownstreamPermission(userId: string, code: string): Promise<void> {
    const codes = await this.permissionService.getUserPermissionCodes(userId)
    if (!codes.includes(code)) {
      throw businessError(`缺少操作权限（${code}）`, {
        status: 403,
        code: GlobalErrorCode.FORBIDDEN,
      })
    }
  }

  private tryGetRepository<T extends object>(target: new () => T): Repository<T> | null {
    if (typeof this.dataSource?.getRepository !== 'function')
      return null
    try {
      return this.dataSource.getRepository(target) ?? null
    }
    catch {
      return null
    }
  }

  private toReviewVo(entity: CrmMatchReviewEntity): MatchReviewVo {
    return {
      id: entity.id,
      inquiryId: entity.inquiryId,
      reviewType: entity.reviewType,
      candidateAccountIds: entity.candidateAccountIds ?? [],
      candidateContactIds: entity.candidateContactIds ?? [],
      status: entity.status,
      resolvedBy: entity.resolvedBy,
      resolvedAt: entity.resolvedAt,
      decisionNote: entity.decisionNote,
      createTime: entity.createTime,
    }
  }
}
