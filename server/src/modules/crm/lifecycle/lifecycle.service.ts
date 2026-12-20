/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 售后回访、问题闭环门禁、五重抑制检查、人工推荐发信/撤销与复购双口径归因服务
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In, MoreThan, QueryFailedError } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import {
  NOTIFICATION_BIZ_TYPES,
  NOTIFICATION_EVENT_TYPES,
} from '../../notification/notification.constants'
import { NotificationService } from '../../notification/notification.service'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_TEAM } from '../../system/system.constants'
import { CrmMailPortRegistry, CrmOrderLookupRegistry } from '../crm-ports.registry'
import {
  type AfterSalesSkuSummaryItem,
  CRM_AFTER_SALES_ISSUE_STATUS,
  CRM_AFTER_SALES_TASK_STATUS,
  CRM_AFTER_SALES_TASK_TYPE,
  CRM_OPPORTUNITY_STAGE,
  CRM_OUTBOX_TASKS,
  CRM_REC_ATTRIBUTION_WINDOW_DAYS,
  CRM_REC_FREQUENCY_MAX_COUNT,
  CRM_REC_FREQUENCY_WINDOW_DAYS,
  CRM_RECOMMENDATION_STATUS,
  CRM_REPURCHASE_ATTRIBUTION_KIND,
  CRM_CONTACT_SUPPRESSION_TYPE,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
  CRM_WHOLE_ORDER_BATCH_ID,
  type RecommendedSkuSnapshot,
} from '../crm.constants'
import { generateBizNo } from '../crm.utils'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmAfterSalesIssueEntity } from '../entities/crm-after-sales-issue.entity'
import { CrmAfterSalesTaskEntity } from '../entities/crm-after-sales-task.entity'
import { CrmContactSuppressionEntity } from '../entities/crm-contact-suppression.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmRecommendationRuleEntity } from '../entities/crm-recommendation-rule.entity'
import { CrmRecommendationTaskEntity } from '../entities/crm-recommendation-task.entity'
import { CrmRepurchaseAttributionEntity } from '../entities/crm-repurchase-attribution.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import type {
  AfterSalesIssueCreateDto,
  AfterSalesIssueResolveDto,
  AfterSalesIssueVo,
  AfterSalesTaskCloseDto,
  AfterSalesTaskPageDto,
  AfterSalesTaskUpdateDto,
  AfterSalesTaskVo,
  RecommendationCandidateVo,
  RecommendationOutcomeDto,
  RecommendationRuleBatchUpsertDto,
  RecommendationRuleVo,
  RecommendationSendDto,
  RecommendationTaskVo,
  RepurchaseAttributionVo,
  RepurchaseOpportunityCreateDto,
  SuppressionCheckResult,
} from './dto/lifecycle.dto'

export interface DeliveryAfterSalesInput {
  sourceOrderId: string
  fulfillmentBatchId?: string | null
  taskType?: number
  accountId: string
  contactId?: string | null
  siteId: string
  ownerId: string
  skuSummary: AfterSalesSkuSummaryItem[]
}

@Injectable()
export class CrmLifecycleService {
  private readonly logger = new Logger(CrmLifecycleService.name)

  constructor(
    @InjectRepository(CrmAfterSalesTaskEntity)
    private readonly afterSalesTaskRepo: Repository<CrmAfterSalesTaskEntity>,
    @InjectRepository(CrmAfterSalesIssueEntity)
    private readonly afterSalesIssueRepo: Repository<CrmAfterSalesIssueEntity>,
    @InjectRepository(CrmRecommendationRuleEntity)
    private readonly recRuleRepo: Repository<CrmRecommendationRuleEntity>,
    @InjectRepository(CrmRecommendationTaskEntity)
    private readonly recTaskRepo: Repository<CrmRecommendationTaskEntity>,
    @InjectRepository(CrmContactSuppressionEntity)
    private readonly suppressionRepo: Repository<CrmContactSuppressionEntity>,
    @InjectRepository(CrmRepurchaseAttributionEntity)
    private readonly repurchaseRepo: Repository<CrmRepurchaseAttributionEntity>,
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo: Repository<CrmAccountEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepo: Repository<CrmContactEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepo: Repository<PimSkuEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepo: Repository<PimProductEntity>,
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepo: Repository<PimSiteProductEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly notificationService: NotificationService,
    private readonly outboxService: OutboxService,
    private readonly mailPortRegistry: CrmMailPortRegistry,
    private readonly orderLookupRegistry: CrmOrderLookupRegistry,
  ) {}

  async requestDeliveryAccount(sourceOrderId: string, batchId: string | null, siteId: string, ownerId: string) {
    const title = `补录企业并跟进交付回访：订单 ${sourceOrderId}，批次 ${batchId ?? '整单'}`
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [title])
      const todos = manager.getRepository(CrmTodoEntity)
      const existing = await todos.findOne({ where: { siteId, title, todoType: CRM_TODO_TYPE.AFTER_SALES } })
      if (existing)
        return existing.id
      const todo = await todos.save(todos.create({
        siteId, assigneeId: ownerId, title, todoType: CRM_TODO_TYPE.AFTER_SALES,
        dueAt: new Date(Date.now() + 48 * 3600000), status: CRM_TODO_STATUS.PENDING,
      }))
      return todo.id
    })
  }

  /**
   * 交付触发幂等创建售后回访任务：
   * 按 (sourceOrderId, fulfillmentBatchId, taskType) 唯一去重，重复投递直接返回既有任务。
   */
  async createAfterSalesFromDelivery(
    input: DeliveryAfterSalesInput,
    manager?: EntityManager,
  ): Promise<{ task: AfterSalesTaskVo, deduplicated: boolean }> {
    const batchId = (input.fulfillmentBatchId ?? '').trim() || CRM_WHOLE_ORDER_BATCH_ID
    const taskType = input.taskType ?? CRM_AFTER_SALES_TASK_TYPE.DELIVERY_CONFIRM

    const run = async (txManager: EntityManager) => {
      const txTaskRepo = txManager.getRepository(CrmAfterSalesTaskEntity)
      const txTodoRepo = txManager.getRepository(CrmTodoEntity)
      const txLogRepo = txManager.getRepository(CrmActivityLogEntity)

      const existing = await txTaskRepo.findOne({
        where: {
          sourceOrderId: input.sourceOrderId,
          fulfillmentBatchId: batchId,
          taskType,
        },
      })
      if (existing) {
        return {
          task: this.toAfterSalesTaskVo(existing),
          deduplicated: true,
        }
      }

      const now = new Date()
      let saved: CrmAfterSalesTaskEntity
      try {
        saved = await txTaskRepo.save(
          txTaskRepo.create({
            accountId: input.accountId,
            contactId: input.contactId ?? null,
            siteId: input.siteId,
            sourceOrderId: input.sourceOrderId,
            fulfillmentBatchId: batchId,
            taskType,
            ownerId: input.ownerId,
            skuSummary: input.skuSummary ?? [],
            status: CRM_AFTER_SALES_TASK_STATUS.PENDING,
          }),
        )
      }
      catch (err: unknown) {
        if (err instanceof QueryFailedError && (err as { driverError?: { code?: string } }).driverError?.code === '23505') {
          const raced = await txTaskRepo.findOneByOrFail({
            sourceOrderId: input.sourceOrderId,
            fulfillmentBatchId: batchId,
            taskType,
          })
          return {
            task: this.toAfterSalesTaskVo(raced),
            deduplicated: true,
          }
        }
        throw err
      }

      await txTodoRepo.save(
        txTodoRepo.create({
          siteId: input.siteId,
          opportunityId: null,
          inquiryId: null,
          assigneeId: input.ownerId,
          todoType: CRM_TODO_TYPE.AFTER_SALES,
          title: `订单交付售后回访确认 (${input.sourceOrderId.slice(0, 8)})`,
          dueAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
          status: CRM_TODO_STATUS.PENDING,
        }),
      )

      await txLogRepo.save(
        txLogRepo.create({
          accountId: input.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: null,
          activityType: 'AFTER_SALES_TASK_CREATED',
          summary: `订单交付确认，自动生成售后回访任务（订单 ${input.sourceOrderId}）`,
          metadata: {
            afterSalesTaskId: saved.id,
            sourceOrderId: input.sourceOrderId,
            fulfillmentBatchId: batchId,
            skuCount: input.skuSummary?.length ?? 0,
          },
          occurredAt: now,
        }),
      )

      try {
        await this.notificationService.dispatchNotification(
          {
            recipientUserId: input.ownerId,
            siteId: input.siteId,
            eventType: NOTIFICATION_EVENT_TYPES.ORDER_EVENT,
            bizType: NOTIFICATION_BIZ_TYPES.ORDER,
            bizId: saved.id,
            title: '【售后回访待办】订单已确认交付',
            summary: '您负责的客户订单已确认交付，请按时联系买家核实收货与使用体验。',
            deepLinkPath: `/crm/after-sales/tasks/${saved.id}`,
          },
          txManager,
        )
      }
      catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        this.logger.warn(`售后任务通知派发失败（不影响任务创建）[taskId=${saved.id}]：${msg}`)
      }

      return {
        task: this.toAfterSalesTaskVo(saved),
        deduplicated: false,
      }
    }

    if (manager)
      return run(manager)
    return this.dataSource.transaction(run)
  }

  /** 分页查询售后回访任务（受 SiteScopeService 范围保护） */
  async getAfterSalesTaskPage(
    dto: AfterSalesTaskPageDto,
    userId: string,
  ): Promise<PageResult<AfterSalesTaskVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
      })
    }

    if (dto.siteId)
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const qb = this.afterSalesTaskRepo
      .createQueryBuilder('task')
      .orderBy('task.createTime', 'DESC')

    if (!scope.isAllScope) {
      if (scope.allowedSiteIds !== 'ALL') {
        if (scope.allowedSiteIds.length === 0)
          return { list: [], total: 0 }
        qb.andWhere('task.siteId IN (:...allowedSites)', { allowedSites: scope.allowedSiteIds })
      }
      if (scope.effectiveScope === DATA_SCOPE_TEAM) {
        const teamIds = scope.teamUserIds === 'ALL' ? [userId] : scope.teamUserIds
        qb.andWhere('task.ownerId IN (:...teamIds)', { teamIds })
      }
      else if (scope.effectiveScope === DATA_SCOPE_SELF) {
        qb.andWhere('task.ownerId = :userId', { userId })
      }
    }

    if (dto.siteId)
      qb.andWhere('task.siteId = :siteId', { siteId: dto.siteId })
    if (dto.accountId)
      qb.andWhere('task.accountId = :accountId', { accountId: dto.accountId })
    if (dto.ownerId)
      qb.andWhere('task.ownerId = :ownerId', { ownerId: dto.ownerId })
    if (dto.status !== undefined)
      qb.andWhere('task.status = :status', { status: dto.status })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(r => this.toAfterSalesTaskVo(r)),
      total,
    }
  }

  /** 查看售后回访任务详情（含关联问题工单） */
  async getAfterSalesTaskDetail(id: string, userId: string): Promise<AfterSalesTaskVo> {
    const task = await this.getExistsAfterSalesTask(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: task.siteId,
      ownerId: task.ownerId,
      creatorId: task.creator,
    })

    const issues = await this.afterSalesIssueRepo.find({
      where: { taskId: task.id },
      order: { createTime: 'DESC' },
    })

    return {
      ...this.toAfterSalesTaskVo(task),
      issues: issues.map(i => this.toAfterSalesIssueVo(i)),
    }
  }

  /** 登记买家收货与使用反馈 */
  async updateAfterSalesTask(
    id: string,
    dto: AfterSalesTaskUpdateDto,
    userId: string,
  ): Promise<AfterSalesTaskVo> {
    const task = await this.getExistsAfterSalesTask(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: task.siteId,
      ownerId: task.ownerId,
      creatorId: task.creator,
    })

    if (dto.feedbackSummary !== undefined)
      task.feedbackSummary = dto.feedbackSummary.trim()
    if (dto.nextContactAt !== undefined)
      task.nextContactAt = dto.nextContactAt ? new Date(dto.nextContactAt) : null
    if (dto.status !== undefined)
      task.status = dto.status
    else if (task.status === CRM_AFTER_SALES_TASK_STATUS.PENDING)
      task.status = CRM_AFTER_SALES_TASK_STATUS.IN_PROGRESS

    const saved = await this.afterSalesTaskRepo.save(task)
    return this.toAfterSalesTaskVo(saved)
  }

  /** 关闭售后任务（强制执行未解决售后问题门禁） */
  async closeAfterSalesTask(
    id: string,
    dto: AfterSalesTaskCloseDto,
    userId: string,
  ): Promise<AfterSalesTaskVo> {
    const task = await this.getExistsAfterSalesTask(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: task.siteId,
      ownerId: task.ownerId,
      creatorId: task.creator,
    })

    const openIssuesCount = await this.afterSalesIssueRepo.count({
      where: {
        taskId: task.id,
        status: In([CRM_AFTER_SALES_ISSUE_STATUS.OPEN, CRM_AFTER_SALES_ISSUE_STATUS.IN_PROGRESS]),
      },
    })

    if (openIssuesCount > 0) {
      throw businessError(CrmErrorCode.AFTER_SALES_OPEN_ISSUES_BLOCK.message, {
        code: CrmErrorCode.AFTER_SALES_OPEN_ISSUES_BLOCK,
      })
    }

    const now = new Date()
    if (dto.feedbackSummary !== undefined)
      task.feedbackSummary = dto.feedbackSummary.trim()
    if (dto.nextContactAt !== undefined)
      task.nextContactAt = dto.nextContactAt ? new Date(dto.nextContactAt) : null
    task.status = CRM_AFTER_SALES_TASK_STATUS.CLOSED
    task.closedAt = now

    const saved = await this.dataSource.transaction(async (manager) => {
      const txTaskRepo = manager.getRepository(CrmAfterSalesTaskEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const closed = await txTaskRepo.save(task)
      await txLogRepo.save(
        txLogRepo.create({
          accountId: closed.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'AFTER_SALES_TASK_CLOSED',
          summary: `关闭售后回访任务 ${closed.id}`,
          metadata: { sourceOrderId: closed.sourceOrderId },
          occurredAt: now,
        }),
      )
      return closed
    })

    return this.toAfterSalesTaskVo(saved)
  }

  /** 创建售后问题工单（自动锁定该客户定向推荐第 1 重抑制） */
  async createAfterSalesIssue(
    dto: AfterSalesIssueCreateDto,
    userId: string,
  ): Promise<AfterSalesIssueVo> {
    const task = await this.getExistsAfterSalesTask(dto.taskId)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: task.siteId,
      ownerId: task.ownerId,
      creatorId: task.creator,
    })

    const now = new Date()

    const saved = await this.dataSource.transaction(async (manager) => {
      const txTaskRepo = manager.getRepository(CrmAfterSalesTaskEntity)
      const txIssueRepo = manager.getRepository(CrmAfterSalesIssueEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      if (task.status === CRM_AFTER_SALES_TASK_STATUS.PENDING) {
        task.status = CRM_AFTER_SALES_TASK_STATUS.IN_PROGRESS
        await txTaskRepo.save(task)
      }

      const issue = await txIssueRepo.save(
        txIssueRepo.create({
          taskId: task.id,
          accountId: task.accountId,
          orderId: task.sourceOrderId,
          issueType: dto.issueType,
          severity: dto.severity ?? 2,
          assigneeId: dto.assigneeId ?? task.ownerId,
          description: dto.description.trim(),
          status: CRM_AFTER_SALES_ISSUE_STATUS.OPEN,
        }),
      )

      await txLogRepo.save(
        txLogRepo.create({
          accountId: task.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'AFTER_SALES_ISSUE_CREATED',
          summary: `登记售后问题工单（类型=${dto.issueType}）：${issue.description.slice(0, 80)}`,
          metadata: { issueId: issue.id, taskId: task.id, orderId: task.sourceOrderId },
          occurredAt: now,
        }),
      )

      return issue
    })

    return this.toAfterSalesIssueVo(saved)
  }

  /** 提交解决凭证并关闭售后问题工单 */
  async resolveAfterSalesIssue(
    issueId: string,
    dto: AfterSalesIssueResolveDto,
    userId: string,
  ): Promise<AfterSalesIssueVo> {
    const issue = await this.afterSalesIssueRepo.findOne({ where: { id: issueId } })
    if (!issue) {
      throw businessError(CrmErrorCode.AFTER_SALES_ISSUE_NOT_EXISTS.message, {
        code: CrmErrorCode.AFTER_SALES_ISSUE_NOT_EXISTS,
      })
    }

    const task = await this.getExistsAfterSalesTask(issue.taskId)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: task.siteId,
      ownerId: task.ownerId,
      creatorId: task.creator,
    })

    const now = new Date()
    issue.resolutionNote = dto.resolutionNote.trim()
    issue.evidenceStorageKey = dto.evidenceStorageKey?.trim() ?? null
    issue.status = CRM_AFTER_SALES_ISSUE_STATUS.RESOLVED
    issue.resolvedAt = now

    const saved = await this.dataSource.transaction(async (manager) => {
      const txIssueRepo = manager.getRepository(CrmAfterSalesIssueEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const updated = await txIssueRepo.save(issue)
      await txLogRepo.save(
        txLogRepo.create({
          accountId: issue.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'AFTER_SALES_ISSUE_RESOLVED',
          summary: `已解决售后问题工单 ${issue.id}`,
          metadata: {
            issueId: issue.id,
            taskId: issue.taskId,
            evidenceStorageKey: issue.evidenceStorageKey,
          },
          occurredAt: now,
        }),
      )
      return updated
    })

    return this.toAfterSalesIssueVo(saved)
  }

  /** 获取推荐规则列表 */
  async listRecommendationRules(): Promise<RecommendationRuleVo[]> {
    const rules = await this.recRuleRepo.find({ order: { createTime: 'ASC' } })
    return rules.map(r => ({
      id: r.id,
      name: r.name,
      triggerType: r.triggerType,
      sourceSkuIds: r.sourceSkuIds ?? [],
      targetSkuIds: r.targetSkuIds ?? [],
      cycleDays: r.cycleDays,
      reasonTemplate: r.reasonTemplate,
      isEnabled: r.isEnabled,
    }))
  }

  /** 批量维护推荐规则 */
  async upsertRecommendationRules(
    dto: RecommendationRuleBatchUpsertDto,
  ): Promise<RecommendationRuleVo[]> {
    return this.dataSource.transaction(async (manager) => {
      const txRuleRepo = manager.getRepository(CrmRecommendationRuleEntity)
      const existing = await txRuleRepo.find()
      const existingById = new Map(existing.map(r => [r.id, r]))
      const keptIds = new Set<string>()
      const saved: CrmRecommendationRuleEntity[] = []

      for (const item of dto.rules) {
        const matched = item.id ? existingById.get(item.id) : undefined
        if (item.id && !matched) {
          throw businessError(CrmErrorCode.RECOMMENDATION_RULE_NOT_EXISTS.message, {
            code: CrmErrorCode.RECOMMENDATION_RULE_NOT_EXISTS,
          })
        }

        const entity = matched ?? txRuleRepo.create()
        entity.name = item.name.trim()
        entity.triggerType = item.triggerType
        entity.sourceSkuIds = item.sourceSkuIds
        entity.targetSkuIds = item.targetSkuIds
        entity.cycleDays = item.cycleDays ?? null
        entity.reasonTemplate = item.reasonTemplate.trim()
        entity.isEnabled = item.isEnabled ?? true

        const row = await txRuleRepo.save(entity)
        keptIds.add(row.id)
        saved.push(row)
      }

      const toDeleteIds = existing.filter(r => !keptIds.has(r.id)).map(r => r.id)
      if (toDeleteIds.length > 0)
        await txRuleRepo.softDelete(toDeleteIds)

      return saved.map(r => ({
        id: r.id,
        name: r.name,
        triggerType: r.triggerType,
        sourceSkuIds: r.sourceSkuIds ?? [],
        targetSkuIds: r.targetSkuIds ?? [],
        cycleDays: r.cycleDays,
        reasonTemplate: r.reasonTemplate,
        isEnabled: r.isEnabled,
      }))
    })
  }

  /** 查看客户基于已购 SKU 的推荐候选及五重抑制预检状态 */
  async getRecommendationCandidates(
    accountId: string,
    userId: string,
  ): Promise<RecommendationCandidateVo[]> {
    const account = await this.accountRepo.findOne({ where: { id: accountId } })
    if (!account) {
      throw businessError(CrmErrorCode.ACCOUNT_NOT_EXISTS.message, {
        code: CrmErrorCode.ACCOUNT_NOT_EXISTS,
      })
    }

    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: account.primarySiteId,
      ownerId: account.ownerId,
      creatorId: account.creator,
    })

    const deliveredOrders = await this.orderLookupRegistry.listDeliveredOrdersByAccount(accountId)
    if (deliveredOrders.length === 0)
      return []

    const [rules, primaryContact] = await Promise.all([
      this.recRuleRepo.find({ where: { isEnabled: true } }),
      this.contactRepo.findOne({
        where: { accountId },
        order: { isPrimary: 'DESC', createTime: 'ASC' },
      }),
    ])
    if (rules.length === 0)
      return []

    const suppression = primaryContact
      ? await this.checkRecommendationSuppression({
          accountId,
          contactId: primaryContact.id,
          email: primaryContact.primaryEmail,
        })
      : { suppressed: false, layer: null, code: null, reason: null }

    const candidates: RecommendationCandidateVo[] = []

    for (const order of deliveredOrders) {
      const purchasedSet = new Set(order.purchasedSkuIds)
      for (const rule of rules) {
        const hitSource = rule.sourceSkuIds.some(skuId => purchasedSet.has(skuId))
        if (!hitSource)
          continue

        const validSkus = await this.filterPublishableTargetSkus(order.siteId, rule.targetSkuIds)
        if (validSkus.length === 0)
          continue

        candidates.push({
          ruleId: rule.id,
          ruleName: rule.name,
          triggerType: rule.triggerType,
          originOrderId: order.orderId,
          siteId: order.siteId,
          recommendedSkus: validSkus,
          reasonText: rule.reasonTemplate,
          suppression,
        })
      }
    }

    return candidates
  }

  /**
   * 五重抑制检查（排期前与 Worker 实际发送前双重强制执行）：
   * 1. 存在未解决售后问题 (crm_after_sales_issue status IN (0, 1))
   * 2. 全局退订抑制 (mail_suppression_list reason_type = 1)
   * 3. 明确拒绝同类推荐 / 冷静期 (crm_contact_suppression)
   * 4. 硬退信 / 垃圾投诉 (mail_suppression_list reason_type IN (2, 3))
   * 5. 营销触达频次上限 (近 N 天成功发出数 >= 阈值)
   */
  async checkRecommendationSuppression(params: {
    accountId: string
    contactId: string
    email?: string | null
    scope?: string
    now?: Date
  }): Promise<SuppressionCheckResult> {
    const now = params.now ?? new Date()
    const requestedScope = (params.scope ?? '').trim() || 'ALL'

    // 第 1 重：存在未解决售后问题
    const openIssueCount = await this.afterSalesIssueRepo.count({
      where: {
        accountId: params.accountId,
        status: In([CRM_AFTER_SALES_ISSUE_STATUS.OPEN, CRM_AFTER_SALES_ISSUE_STATUS.IN_PROGRESS]),
      },
    })
    if (openIssueCount > 0) {
      return {
        suppressed: true,
        layer: 1,
        code: 'OPEN_AFTER_SALES_ISSUE',
        reason: '客户尚有未解决的售后问题工单，禁止发送推荐邮件',
      }
    }

    const contactEmail = params.email?.trim().toLowerCase() ?? null
    const mailSuppression = contactEmail
      ? await this.mailPortRegistry.checkEmailSuppression(contactEmail)
      : { suppressed: false }

    // 第 2 重：全局退订抑制 (reasonType = 1)
    if (mailSuppression.suppressed && mailSuppression.reasonType === 1) {
      return {
        suppressed: true,
        layer: 2,
        code: 'GLOBAL_UNSUBSCRIBE',
        reason: mailSuppression.reason ?? '联系人已全局退订营销邮件',
      }
    }

    // 第 3 重：明确拒绝同类推荐或冷静期 (crm_contact_suppression)
    const contactSuppressions = await this.suppressionRepo.find({
      where: contactEmail
        ? [{ contactId: params.contactId }, { email: contactEmail }]
        : { contactId: params.contactId },
    })
    const activeSuppression = contactSuppressions.find((item) => {
      const notExpired = item.expiresAt === null || item.expiresAt.getTime() > now.getTime()
      const scopeMatch = item.scope === 'ALL' || item.scope === requestedScope
      return notExpired && scopeMatch
    })
    if (activeSuppression) {
      return {
        suppressed: true,
        layer: 3,
        code: activeSuppression.suppressionType === CRM_CONTACT_SUPPRESSION_TYPE.REJECTED
          ? 'CONTACT_REJECTED'
          : 'CONTACT_COOLDOWN',
        reason: activeSuppression.reason ?? '联系人已明确拒绝同类产品推荐或处于冷静期',
      }
    }

    // 第 4 重：硬退信 / 垃圾投诉 (reasonType IN (2, 3))
    if (
      mailSuppression.suppressed
      && (mailSuppression.reasonType === 2 || mailSuppression.reasonType === 3)
    ) {
      return {
        suppressed: true,
        layer: 4,
        code: 'HARD_BOUNCE_OR_COMPLAINT',
        reason: mailSuppression.reason ?? '收件邮箱命中硬退信或垃圾投诉抑制名单',
      }
    }

    // 第 5 重：营销触达频次上限
    const windowStart = new Date(now.getTime() - CRM_REC_FREQUENCY_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    const recentSentCount = await this.recTaskRepo.count({
      where: {
        contactId: params.contactId,
        status: In([
          CRM_RECOMMENDATION_STATUS.SENT,
          CRM_RECOMMENDATION_STATUS.REPLIED,
          CRM_RECOMMENDATION_STATUS.CONVERTED,
        ]),
        sentAt: MoreThan(windowStart),
      },
    })
    if (recentSentCount >= CRM_REC_FREQUENCY_MAX_COUNT) {
      return {
        suppressed: true,
        layer: 5,
        code: 'FREQUENCY_CAP',
        reason: `近 ${CRM_REC_FREQUENCY_WINDOW_DAYS} 天对该联系人的推荐触达已达上限（${CRM_REC_FREQUENCY_MAX_COUNT} 次）`,
      }
    }

    return {
      suppressed: false,
      layer: null,
      code: null,
      reason: null,
    }
  }

  /** 人工审校选品与正文后排期发送一对一推荐 */
  async sendRecommendation(
    dto: RecommendationSendDto,
    userId: string,
  ): Promise<RecommendationTaskVo> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const [account, contact] = await Promise.all([
      this.accountRepo.findOne({ where: { id: dto.accountId } }),
      this.contactRepo.findOne({ where: { id: dto.contactId } }),
    ])

    if (!account) {
      throw businessError(CrmErrorCode.ACCOUNT_NOT_EXISTS.message, {
        code: CrmErrorCode.ACCOUNT_NOT_EXISTS,
      })
    }
    if (!contact) {
      throw businessError(CrmErrorCode.CONTACT_NOT_EXISTS.message, {
        code: CrmErrorCode.CONTACT_NOT_EXISTS,
      })
    }

    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: account.primarySiteId ?? dto.siteId,
      ownerId: account.ownerId,
      creatorId: account.creator,
    })

    // 校验推荐 SKU 必须在 PIM 在售且在该站点已上架
    const skuIds = dto.recommendedSkus.map(s => s.skuId)
    const validSnapshots = await this.filterPublishableTargetSkus(dto.siteId, skuIds)
    if (validSnapshots.length !== new Set(skuIds).size) {
      throw businessError(CrmErrorCode.RECOMMENDATION_PRODUCT_INVALID.message, {
        code: CrmErrorCode.RECOMMENDATION_PRODUCT_INVALID,
      })
    }

    const noteBySku = new Map(dto.recommendedSkus.map(s => [s.skuId, s.note]))
    const enrichedSnapshots: RecommendedSkuSnapshot[] = validSnapshots.map(snap => ({
      ...snap,
      note: noteBySku.get(snap.skuId),
    }))

    // 排期前五重抑制强制检查
    const suppression = await this.checkRecommendationSuppression({
      accountId: account.id,
      contactId: contact.id,
      email: contact.primaryEmail,
      scope: dto.scope,
    })
    if (suppression.suppressed) {
      throw businessError(suppression.reason ?? CrmErrorCode.RECOMMENDATION_SUPPRESSED.message, {
        code: CrmErrorCode.RECOMMENDATION_SUPPRESSED,
        data: suppression,
      })
    }

    const scheduledAt = dto.scheduledAt ? new Date(dto.scheduledAt) : new Date()

    const saved = await this.dataSource.transaction(async (manager) => {
      const txRecRepo = manager.getRepository(CrmRecommendationTaskEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const task = await txRecRepo.save(
        txRecRepo.create({
          accountId: account.id,
          contactId: contact.id,
          siteId: dto.siteId,
          originOrderId: dto.originOrderId ?? null,
          ruleId: dto.ruleId ?? null,
          recommendedSkus: enrichedSnapshots,
          reasonText: dto.reasonText.trim(),
          senderIdentityId: dto.senderIdentityId ?? null,
          emailSubject: dto.emailSubject.trim(),
          emailBodyHtml: dto.emailBodyHtml,
          ownerId: userId,
          scheduledAt,
          status: CRM_RECOMMENDATION_STATUS.QUEUED,
        }),
      )

      await this.outboxService.enqueue(
        {
          taskType: CRM_OUTBOX_TASKS.RECOMMENDATION_DISPATCH,
          idempotencyKey: `crm:rec:dispatch:${task.id}`,
          connectionKey: `mailbox:${dto.senderIdentityId ?? 'default'}`,
          isOutbound: true,
          nextRunAt: scheduledAt,
          payload: {
            recommendationTaskId: task.id,
            scope: dto.scope ?? 'ALL',
          },
        },
        manager,
      )

      await txLogRepo.save(
        txLogRepo.create({
          accountId: account.id,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'RECOMMENDATION_QUEUED',
          summary: `人工审核确认并排期发送一对一推荐邮件：${task.emailSubject}`,
          metadata: {
            recommendationTaskId: task.id,
            contactId: contact.id,
            skuIds,
          },
          occurredAt: new Date(),
        }),
      )

      return task
    })

    return this.toRecTaskVo(saved)
  }

  /** 在实际发送前撤销排队中的推荐 */
  async cancelRecommendation(id: string, userId: string): Promise<RecommendationTaskVo> {
    const task = await this.getExistsRecTask(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: task.siteId,
      ownerId: task.ownerId,
      creatorId: task.creator,
    })

    if (
      task.status !== CRM_RECOMMENDATION_STATUS.QUEUED
      && task.status !== CRM_RECOMMENDATION_STATUS.CANDIDATE
    ) {
      throw businessError(CrmErrorCode.RECOMMENDATION_CANCEL_FORBIDDEN.message, {
        code: CrmErrorCode.RECOMMENDATION_CANCEL_FORBIDDEN,
      })
    }

    task.status = CRM_RECOMMENDATION_STATUS.CANCELLED
    const saved = await this.dataSource.transaction(async (manager) => {
      const txRecRepo = manager.getRepository(CrmRecommendationTaskEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      if (task.mailMessageId)
        await this.mailPortRegistry.cancelQueuedMail(task.mailMessageId, manager)

      const updated = await txRecRepo.save(task)
      await txLogRepo.save(
        txLogRepo.create({
          accountId: task.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'RECOMMENDATION_CANCELLED',
          summary: `撤销待发送定向推荐任务 ${task.id}`,
          metadata: { recommendationTaskId: task.id },
          occurredAt: new Date(),
        }),
      )
      return updated
    })

    return this.toRecTaskVo(saved)
  }

  /** 供 Mail 模块在买家回复原推荐线程时自动回流推进至 REPLIED */
  async handleRecommendationReply(input: {
    recommendationTaskId?: string
    mailMessageId?: string
    repliedAt?: Date
  }): Promise<RecommendationTaskVo | null> {
    const task = input.recommendationTaskId
      ? await this.recTaskRepo.findOne({ where: { id: input.recommendationTaskId } })
      : input.mailMessageId
        ? await this.recTaskRepo.findOne({ where: { mailMessageId: input.mailMessageId } })
        : null

    if (!task)
      return null

    const now = input.repliedAt ?? new Date()
    if (task.status === CRM_RECOMMENDATION_STATUS.SENT) {
      task.status = CRM_RECOMMENDATION_STATUS.REPLIED
      task.repliedAt = now
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      const txRecRepo = manager.getRepository(CrmRecommendationTaskEntity)
      const txTodoRepo = manager.getRepository(CrmTodoEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const updated = await txRecRepo.save(task)
      await txTodoRepo.save(
        txTodoRepo.create({
          siteId: task.siteId,
          opportunityId: null,
          inquiryId: null,
          assigneeId: task.ownerId,
          todoType: CRM_TODO_TYPE.REPURCHASE,
          title: `买家已回复推荐邮件：${task.emailSubject ?? task.id}`,
          dueAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          status: CRM_TODO_STATUS.PENDING,
        }),
      )

      await txLogRepo.save(
        txLogRepo.create({
          accountId: task.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: null,
          activityType: 'RECOMMENDATION_REPLIED',
          summary: `买家回复定向推荐邮件（${task.emailSubject ?? task.id}）`,
          metadata: { recommendationTaskId: task.id, mailMessageId: task.mailMessageId },
          occurredAt: now,
        }),
      )

      return updated
    })

    return this.toRecTaskVo(saved)
  }

  /** 标注推荐回复处理意向（暂缓 / 拒绝抑制 / 转复购商机） */
  async recordRecommendationOutcome(
    id: string,
    dto: RecommendationOutcomeDto,
    userId: string,
  ): Promise<{ task: RecommendationTaskVo, repurchaseAttribution?: RepurchaseAttributionVo }> {
    const task = await this.getExistsRecTask(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: task.siteId,
      ownerId: task.ownerId,
      creatorId: task.creator,
    })

    const contact = await this.contactRepo.findOne({ where: { id: task.contactId } })
    const now = new Date()

    if (dto.outcome === 'DEFERRED') {
      task.status = CRM_RECOMMENDATION_STATUS.DEFERRED
      const saved = await this.dataSource.transaction(async (manager) => {
        const txRecRepo = manager.getRepository(CrmRecommendationTaskEntity)
        const txTodoRepo = manager.getRepository(CrmTodoEntity)
        const txLogRepo = manager.getRepository(CrmActivityLogEntity)

        const updated = await txRecRepo.save(task)
        if (dto.nextContactAt) {
          await txTodoRepo.save(
            txTodoRepo.create({
              siteId: task.siteId,
              opportunityId: null,
              inquiryId: null,
              assigneeId: task.ownerId,
              todoType: CRM_TODO_TYPE.REPURCHASE,
              title: `推荐暂缓到期跟进：${task.emailSubject ?? task.id}`,
              dueAt: new Date(dto.nextContactAt),
              status: CRM_TODO_STATUS.PENDING,
            }),
          )
        }
        await txLogRepo.save(
          txLogRepo.create({
            accountId: task.accountId,
            opportunityId: null,
            inquiryId: null,
            actorId: userId,
            activityType: 'RECOMMENDATION_DEFERRED',
            summary: `推荐标注暂缓${dto.reason ? `：${dto.reason}` : ''}`,
            metadata: { recommendationTaskId: task.id, nextContactAt: dto.nextContactAt ?? null },
            occurredAt: now,
          }),
        )
        return updated
      })

      return { task: this.toRecTaskVo(saved) }
    }

    if (dto.outcome === 'REJECTED') {
      task.status = CRM_RECOMMENDATION_STATUS.REJECTED
      const saved = await this.dataSource.transaction(async (manager) => {
        const txRecRepo = manager.getRepository(CrmRecommendationTaskEntity)
        const txSuppRepo = manager.getRepository(CrmContactSuppressionEntity)
        const txLogRepo = manager.getRepository(CrmActivityLogEntity)

        const updated = await txRecRepo.save(task)
        await txSuppRepo.save(
          txSuppRepo.create({
            contactId: task.contactId,
            email: contact?.primaryEmail?.toLowerCase() ?? '',
            suppressionType: CRM_CONTACT_SUPPRESSION_TYPE.REJECTED,
            scope: (dto.scope ?? '').trim() || 'ALL',
            expiresAt: null,
            reason: (dto.reason ?? '').trim() || '买家明确拒绝同类产品推荐',
          }),
        )

        await txLogRepo.save(
          txLogRepo.create({
            accountId: task.accountId,
            opportunityId: null,
            inquiryId: null,
            actorId: userId,
            activityType: 'RECOMMENDATION_REJECTED',
            summary: `买家明确拒绝推荐，已写入永久抑制规则（范围：${(dto.scope ?? '').trim() || 'ALL'}）`,
            metadata: { recommendationTaskId: task.id, reason: dto.reason ?? null },
            occurredAt: now,
          }),
        )
        return updated
      })

      return { task: this.toRecTaskVo(saved) }
    }

    // CONVERTED：创建关联复购商机并记录直接推荐归因
    if (!task.originOrderId) {
      throw businessError(CrmErrorCode.REPURCHASE_ORIGIN_ORDER_INVALID.message, {
        code: CrmErrorCode.REPURCHASE_ORIGIN_ORDER_INVALID,
      })
    }

    const repurchaseResult = await this.createRepurchaseOpportunity(
      {
        originOrderId: task.originOrderId,
        activeSiteId: task.siteId,
        title: (dto.opportunityTitle ?? '').trim() || `推荐复购商机：${task.emailSubject ?? task.id}`,
        originRecommendationId: task.id,
      },
      userId,
    )

    task.status = CRM_RECOMMENDATION_STATUS.CONVERTED
    const savedTask = await this.recTaskRepo.save(task)

    return {
      task: this.toRecTaskVo(savedTask),
      repurchaseAttribution: repurchaseResult.attribution,
    }
  }

  /**
   * 发起复购商机并固化双口径归因（严格保护原订单原始来源只读不变）
   */
  async createRepurchaseOpportunity(
    dto: RepurchaseOpportunityCreateDto,
    userId: string,
  ): Promise<{ opportunityId: string, oppNo: string, attribution: RepurchaseAttributionVo }> {
    await this.siteScopeService.assertSiteAccess(userId, dto.activeSiteId)

    const deliveredOrder = await this.orderLookupRegistry.findDeliveredOrder(dto.originOrderId)
    if (!deliveredOrder?.isDelivered) {
      throw businessError(CrmErrorCode.REPURCHASE_ORIGIN_ORDER_INVALID.message, {
        code: CrmErrorCode.REPURCHASE_ORIGIN_ORDER_INVALID,
      })
    }

    const account = await this.accountRepo.findOne({ where: { id: deliveredOrder.accountId } })
    if (!account) {
      throw businessError(CrmErrorCode.ACCOUNT_NOT_EXISTS.message, {
        code: CrmErrorCode.ACCOUNT_NOT_EXISTS,
      })
    }

    let attributionKind: number = CRM_REPURCHASE_ATTRIBUTION_KIND.PURE_ORGANIC
    if (dto.originRecommendationId) {
      const recTask = await this.recTaskRepo.findOne({ where: { id: dto.originRecommendationId } })
      if (recTask?.accountId !== account.id) {
        throw businessError(CrmErrorCode.RECOMMENDATION_TASK_NOT_EXISTS.message, {
          code: CrmErrorCode.RECOMMENDATION_TASK_NOT_EXISTS,
        })
      }
      attributionKind = CRM_REPURCHASE_ATTRIBUTION_KIND.DIRECT_RECOMMENDATION
    }
    else {
      const windowStart = new Date(
        Date.now() - CRM_REC_ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000,
      )
      const recentSentCount = await this.recTaskRepo.count({
        where: {
          accountId: account.id,
          status: In([
            CRM_RECOMMENDATION_STATUS.SENT,
            CRM_RECOMMENDATION_STATUS.REPLIED,
            CRM_RECOMMENDATION_STATUS.DEFERRED,
            CRM_RECOMMENDATION_STATUS.CONVERTED,
          ]),
          sentAt: MoreThan(windowStart),
        },
      })
      if (recentSentCount > 0)
        attributionKind = CRM_REPURCHASE_ATTRIBUTION_KIND.ORGANIC_WITH_REC_HISTORY
    }

    const now = new Date()

    return this.dataSource.transaction(async (manager) => {
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txAttrRepo = manager.getRepository(CrmRepurchaseAttributionEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const opp = await txOppRepo.save(
        txOppRepo.create({
          oppNo: generateBizNo('OPP', now),
          title: dto.title.trim(),
          accountId: account.id,
          primaryContactId: deliveredOrder.contactId ?? null,
          originSiteId: dto.activeSiteId,
          ownerId: deliveredOrder.ownerId ?? account.ownerId ?? userId,
          stage: CRM_OPPORTUNITY_STAGE.QUALIFYING,
          estimatedAmount: dto.estimatedAmount !== undefined ? dto.estimatedAmount.toFixed(2) : null,
          currency: (dto.currency ?? 'USD').trim().toUpperCase(),
          originOrderId: deliveredOrder.orderId,
          originRecommendationId: dto.originRecommendationId ?? null,
        }),
      )

      const attr = await txAttrRepo.save(
        txAttrRepo.create({
          repurchaseOpportunityId: opp.id,
          accountId: account.id,
          originOrderId: deliveredOrder.orderId,
          originRecommendationId: dto.originRecommendationId ?? null,
          activeSiteId: dto.activeSiteId,
          attributionKind,
          attributedAt: now,
        }),
      )

      await txLogRepo.save(
        txLogRepo.create({
          accountId: account.id,
          opportunityId: opp.id,
          inquiryId: null,
          actorId: userId,
          activityType: 'REPURCHASE_OPPORTUNITY_CREATED',
          summary: `发起复购商机 ${opp.oppNo}（原订单 ${deliveredOrder.orderId}，归因口径=${attributionKind}）`,
          metadata: {
            originOrderId: deliveredOrder.orderId,
            originRecommendationId: dto.originRecommendationId ?? null,
            activeSiteId: dto.activeSiteId,
            attributionKind,
          },
          occurredAt: now,
        }),
      )

      return {
        opportunityId: opp.id,
        oppNo: opp.oppNo,
        attribution: {
          id: attr.id,
          repurchaseOpportunityId: attr.repurchaseOpportunityId,
          accountId: attr.accountId,
          originOrderId: attr.originOrderId,
          originRecommendationId: attr.originRecommendationId,
          activeSiteId: attr.activeSiteId,
          attributionKind: attr.attributionKind,
          attributedAt: attr.attributedAt,
        },
      }
    })
  }

  private async filterPublishableTargetSkus(
    siteId: string,
    skuIds: string[],
  ): Promise<RecommendedSkuSnapshot[]> {
    const uniqueSkuIds = [...new Set(skuIds)]
    if (uniqueSkuIds.length === 0)
      return []

    const skus = await this.skuRepo.find({
      where: { id: In(uniqueSkuIds), status: PIM_SKU_STATUS.ACTIVE },
    })
    if (skus.length === 0)
      return []

    const productIds = [...new Set(skus.map(s => s.productId))]
    const [products, siteProducts] = await Promise.all([
      this.productRepo.find({
        where: { id: In(productIds), status: PIM_PRODUCT_STATUS.ACTIVE },
      }),
      this.siteProductRepo.find({
        where: { siteId, productId: In(productIds), isPublished: true },
      }),
    ])

    const activeProductById = new Map(products.map(p => [p.id, p]))
    const publishedProductSet = new Set(siteProducts.map(sp => sp.productId))
    const skuById = new Map(skus.map(s => [s.id, s]))

    const snapshots: RecommendedSkuSnapshot[] = []
    for (const skuId of uniqueSkuIds) {
      const sku = skuById.get(skuId)
      if (!sku)
        continue
      const product = activeProductById.get(sku.productId)
      if (!product || !publishedProductSet.has(product.id))
        continue

      snapshots.push({
        skuId: sku.id,
        skuCode: sku.skuCode,
        productId: product.id,
        productName: sku.nameI18n?.en ?? sku.nameI18n?.['zh-CN'] ?? product.nameI18n?.en ?? sku.skuCode,
        unit: sku.unit,
      })
    }

    return snapshots
  }

  private async getExistsAfterSalesTask(id: string): Promise<CrmAfterSalesTaskEntity> {
    const task = await this.afterSalesTaskRepo.findOne({ where: { id } })
    if (!task) {
      throw businessError(CrmErrorCode.AFTER_SALES_TASK_NOT_EXISTS.message, {
        code: CrmErrorCode.AFTER_SALES_TASK_NOT_EXISTS,
      })
    }
    return task
  }

  private async getExistsRecTask(id: string): Promise<CrmRecommendationTaskEntity> {
    const task = await this.recTaskRepo.findOne({ where: { id } })
    if (!task) {
      throw businessError(CrmErrorCode.RECOMMENDATION_TASK_NOT_EXISTS.message, {
        code: CrmErrorCode.RECOMMENDATION_TASK_NOT_EXISTS,
      })
    }
    return task
  }

  private toAfterSalesTaskVo(entity: CrmAfterSalesTaskEntity): AfterSalesTaskVo {
    return {
      id: entity.id,
      accountId: entity.accountId,
      contactId: entity.contactId,
      siteId: entity.siteId,
      sourceOrderId: entity.sourceOrderId,
      fulfillmentBatchId: entity.fulfillmentBatchId,
      taskType: entity.taskType,
      ownerId: entity.ownerId,
      skuSummary: entity.skuSummary ?? [],
      status: entity.status,
      feedbackSummary: entity.feedbackSummary,
      nextContactAt: entity.nextContactAt,
      closedAt: entity.closedAt,
      createTime: entity.createTime,
    }
  }

  private toAfterSalesIssueVo(entity: CrmAfterSalesIssueEntity): AfterSalesIssueVo {
    return {
      id: entity.id,
      taskId: entity.taskId,
      accountId: entity.accountId,
      orderId: entity.orderId,
      issueType: entity.issueType,
      severity: entity.severity,
      assigneeId: entity.assigneeId,
      description: entity.description,
      resolutionNote: entity.resolutionNote,
      evidenceStorageKey: entity.evidenceStorageKey,
      status: entity.status,
      resolvedAt: entity.resolvedAt,
      createTime: entity.createTime,
    }
  }

  toRecTaskVo(entity: CrmRecommendationTaskEntity): RecommendationTaskVo {
    return {
      id: entity.id,
      accountId: entity.accountId,
      contactId: entity.contactId,
      siteId: entity.siteId,
      originOrderId: entity.originOrderId,
      ruleId: entity.ruleId,
      recommendedSkus: entity.recommendedSkus ?? [],
      reasonText: entity.reasonText,
      senderIdentityId: entity.senderIdentityId,
      emailSubject: entity.emailSubject,
      ownerId: entity.ownerId,
      scheduledAt: entity.scheduledAt,
      mailMessageId: entity.mailMessageId,
      status: entity.status,
      suppressionReason: entity.suppressionReason,
      sentAt: entity.sentAt,
      repliedAt: entity.repliedAt,
      createTime: entity.createTime,
    }
  }
}
