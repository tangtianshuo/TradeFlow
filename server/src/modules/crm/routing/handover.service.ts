/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 员工离职交接服务：单事务停用离职账号、迁移客户/商机/询盘/待办/售后归属并触发 MailModule 交接钩子
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { UserEntity } from '../../system/entities/user.entity'
import { CrmHandoverHookRegistry } from '../crm-ports.registry'
import {
  CRM_AFTER_SALES_TASK_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_HANDOVER_ITEM_STATUS,
  CRM_HANDOVER_STATUS,
  CRM_OPPORTUNITY_STAGE,
  CRM_RECOMMENDATION_STATUS,
  CRM_TODO_STATUS,
} from '../crm.constants'
import { generateBizNo } from '../crm.utils'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmAfterSalesTaskEntity } from '../entities/crm-after-sales-task.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmHandoverBatchEntity } from '../entities/crm-handover-batch.entity'
import { CrmHandoverItemEntity } from '../entities/crm-handover-item.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmRecommendationTaskEntity } from '../entities/crm-recommendation-task.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import type {
  ExecuteHandoverDto,
  HandoverBatchVo,
} from './dto/routing.dto'

@Injectable()
export class CrmHandoverService {
  constructor(
    @InjectRepository(CrmHandoverBatchEntity)
    private readonly batchRepo: Repository<CrmHandoverBatchEntity>,
    @InjectRepository(CrmHandoverItemEntity)
    private readonly itemRepo: Repository<CrmHandoverItemEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly handoverHookRegistry: CrmHandoverHookRegistry,
  ) {}

  /** 执行单事务离职交接：停用账号 + 批量转移客户/商机/询盘/待办/售后任务 + 扩展端口钩子 */
  async executeHandover(
    dto: ExecuteHandoverDto,
    operatorId: string,
  ): Promise<HandoverBatchVo> {
    if (dto.fromUserId === dto.toUserId) {
      throw businessError(CrmErrorCode.HANDOVER_SAME_USER_FORBIDDEN.message, {
        code: CrmErrorCode.HANDOVER_SAME_USER_FORBIDDEN,
      })
    }

    const [fromUser, toUser] = await Promise.all([
      this.userRepo.findOne({ where: { id: dto.fromUserId } }),
      this.userRepo.findOne({ where: { id: dto.toUserId } }),
    ])

    if (!fromUser || !toUser?.status) {
      throw businessError(CrmErrorCode.HANDOVER_USER_INVALID.message, {
        code: CrmErrorCode.HANDOVER_USER_INVALID,
      })
    }

    const now = new Date()

    return this.dataSource.transaction(async (manager) => {
      const txUserRepo = manager.getRepository(UserEntity)
      const txAccountRepo = manager.getRepository(CrmAccountEntity)
      const txContactRepo = manager.getRepository(CrmContactEntity)
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txInquiryRepo = manager.getRepository(CrmInquiryEntity)
      const txTodoRepo = manager.getRepository(CrmTodoEntity)
      const txAfterSalesRepo = manager.getRepository(CrmAfterSalesTaskEntity)
      const txRecRepo = manager.getRepository(CrmRecommendationTaskEntity)
      const txBatchRepo = manager.getRepository(CrmHandoverBatchEntity)
      const txItemRepo = manager.getRepository(CrmHandoverItemEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      // 1. 立即停用离职员工账号，保证已发 JWT 下次请求即被 JwtAuthGuard 拦截
      fromUser.status = false
      await txUserRepo.save(fromUser)

      const batch = await txBatchRepo.save(
        txBatchRepo.create({
          batchNo: generateBizNo('HND', now),
          fromUserId: dto.fromUserId,
          toUserId: dto.toUserId,
          operatorId,
          status: CRM_HANDOVER_STATUS.SUCCEEDED,
          summaryCounts: {},
          handoverReason: dto.handoverReason?.trim() ?? null,
          executedAt: now,
        }),
      )

      const handoverItems: CrmHandoverItemEntity[] = []
      const pushItem = (objectType: string, objectId: string, detail: string) => {
        handoverItems.push(
          txItemRepo.create({
            batchId: batch.id,
            objectType,
            objectId,
            status: CRM_HANDOVER_ITEM_STATUS.SUCCEEDED,
            detail,
          }),
        )
      }

      // 2. 转移客户档案归属
      const accountQb = txAccountRepo
        .createQueryBuilder('acc')
        .where('acc.ownerId = :fromUserId', { fromUserId: dto.fromUserId })
      if (dto.siteIds?.length)
        accountQb.andWhere('acc.primarySiteId IN (:...siteIds)', { siteIds: dto.siteIds })
      if (dto.accountIds?.length)
        accountQb.andWhere('acc.id IN (:...accountIds)', { accountIds: dto.accountIds })
      const accounts = await accountQb.getMany()

      if (accounts.length > 0) {
        const accountIdList = accounts.map(a => a.id)
        await txAccountRepo.update({ id: In(accountIdList) }, { ownerId: dto.toUserId })
        await txContactRepo.update(
          { accountId: In(accountIdList), ownerId: dto.fromUserId },
          { ownerId: dto.toUserId },
        )
        for (const acc of accounts)
          pushItem('ACCOUNT', acc.id, `客户 ${acc.accountNo} (${acc.companyName}) 负责人移交`)
      }

      // 3. 转移开放商机归属（含待确认至谈判阶段）
      const oppQb = txOppRepo
        .createQueryBuilder('opp')
        .where('opp.ownerId = :fromUserId', { fromUserId: dto.fromUserId })
        .andWhere('opp.stage NOT IN (:...closedStages)', {
          closedStages: [CRM_OPPORTUNITY_STAGE.WON, CRM_OPPORTUNITY_STAGE.LOST],
        })
      if (dto.siteIds?.length)
        oppQb.andWhere('opp.originSiteId IN (:...siteIds)', { siteIds: dto.siteIds })
      if (dto.accountIds?.length)
        oppQb.andWhere('opp.accountId IN (:...accountIds)', { accountIds: dto.accountIds })
      const opps = await oppQb.getMany()

      if (opps.length > 0) {
        await txOppRepo.update({ id: In(opps.map(o => o.id)) }, { ownerId: dto.toUserId })
        for (const opp of opps)
          pushItem('OPPORTUNITY', opp.id, `商机 ${opp.oppNo} 负责人移交`)
      }

      // 4. 转移未完结询盘归属
      const inquiryQb = txInquiryRepo
        .createQueryBuilder('inq')
        .where('inq.ownerId = :fromUserId', { fromUserId: dto.fromUserId })
        .andWhere('inq.assignmentStatus IN (:...activeStatuses)', {
          activeStatuses: [CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT, CRM_ASSIGNMENT_STATUS.ACCEPTED],
        })
      if (dto.siteIds?.length)
        inquiryQb.andWhere('inq.siteId IN (:...siteIds)', { siteIds: dto.siteIds })
      if (dto.accountIds?.length)
        inquiryQb.andWhere('inq.accountId IN (:...accountIds)', { accountIds: dto.accountIds })
      const inquiries = await inquiryQb.getMany()

      if (inquiries.length > 0) {
        await txInquiryRepo.update({ id: In(inquiries.map(i => i.id)) }, { ownerId: dto.toUserId })
        for (const inq of inquiries)
          pushItem('INQUIRY', inq.id, `询盘 ${inq.inquiryNo} 负责人移交`)
      }

      // 5. 转移全部开放待办
      const todoQb = txTodoRepo
        .createQueryBuilder('todo')
        .where('todo.assigneeId = :fromUserId', { fromUserId: dto.fromUserId })
        .andWhere('todo.status = :pendingStatus', { pendingStatus: CRM_TODO_STATUS.PENDING })
      if (dto.siteIds?.length)
        todoQb.andWhere('todo.siteId IN (:...siteIds)', { siteIds: dto.siteIds })
      const todos = await todoQb.getMany()

      if (todos.length > 0) {
        await txTodoRepo.update({ id: In(todos.map(t => t.id)) }, { assigneeId: dto.toUserId })
        for (const todo of todos)
          pushItem('TODO', todo.id, `待办「${todo.title}」执行人移交`)
      }

      // 6. 转移未关闭售后任务与待处理定向推荐任务
      const afterSalesTasks = await txAfterSalesRepo.find({
        where: {
          ownerId: dto.fromUserId,
          status: In([CRM_AFTER_SALES_TASK_STATUS.PENDING, CRM_AFTER_SALES_TASK_STATUS.IN_PROGRESS]),
        },
      })
      if (afterSalesTasks.length > 0) {
        await txAfterSalesRepo.update(
          { id: In(afterSalesTasks.map(t => t.id)) },
          { ownerId: dto.toUserId },
        )
        for (const task of afterSalesTasks)
          pushItem('AFTER_SALES_TASK', task.id, `售后回访任务 ${task.id} 移交`)
      }

      const recTasks = await txRecRepo.find({
        where: {
          ownerId: dto.fromUserId,
          status: In([
            CRM_RECOMMENDATION_STATUS.CANDIDATE,
            CRM_RECOMMENDATION_STATUS.QUEUED,
            CRM_RECOMMENDATION_STATUS.DEFERRED,
          ]),
        },
      })
      if (recTasks.length > 0) {
        await txRecRepo.update(
          { id: In(recTasks.map(r => r.id)) },
          { ownerId: dto.toUserId },
        )
        for (const rec of recTasks)
          pushItem('RECOMMENDATION_TASK', rec.id, `定向推荐任务 ${rec.id} 移交`)
      }

      // 7. 触发 MailModule 等可扩展交接钩子（同事务接管邮箱路由与历史邮件线程访问权）
      const hookItems = await this.handoverHookRegistry.executeAll(
        {
          batchId: batch.id,
          fromUserId: dto.fromUserId,
          toUserId: dto.toUserId,
          operatorId,
          siteIds: dto.siteIds,
          accountIds: dto.accountIds,
          reason: dto.handoverReason ?? null,
        },
        manager,
      )
      for (const hookItem of hookItems) {
        handoverItems.push(
          txItemRepo.create({
            batchId: batch.id,
            objectType: hookItem.objectType,
            objectId: hookItem.objectId,
            status: hookItem.status,
            detail: hookItem.detail ?? null,
          }),
        )
      }

      const savedItems = handoverItems.length > 0 ? await txItemRepo.save(handoverItems) : []

      const summaryCounts: Record<string, number> = {
        accounts: accounts.length,
        opportunities: opps.length,
        inquiries: inquiries.length,
        todos: todos.length,
        afterSalesTasks: afterSalesTasks.length,
        recommendationTasks: recTasks.length,
        hookItems: hookItems.length,
      }
      batch.summaryCounts = summaryCounts
      const updatedBatch = await txBatchRepo.save(batch)

      await txLogRepo.save(
        txLogRepo.create({
          accountId: null,
          opportunityId: null,
          inquiryId: null,
          actorId: operatorId,
          activityType: 'USER_HANDOVER_EXECUTED',
          summary: `执行离职交接 ${updatedBatch.batchNo}：${fromUser.username} -> ${toUser.username}`,
          metadata: {
            batchId: updatedBatch.id,
            fromUserId: dto.fromUserId,
            toUserId: dto.toUserId,
            summaryCounts,
          },
          occurredAt: now,
        }),
      )

      return this.toBatchVo(updatedBatch, savedItems)
    })
  }

  /** 查看指定离职交接批次详情与逐项结果 */
  async getHandoverDetail(id: string): Promise<HandoverBatchVo> {
    const batch = await this.batchRepo.findOne({ where: { id } })
    if (!batch) {
      throw businessError(CrmErrorCode.HANDOVER_NOT_EXISTS.message, {
        code: CrmErrorCode.HANDOVER_NOT_EXISTS,
      })
    }

    const items = await this.itemRepo.find({
      where: { batchId: batch.id },
      order: { createTime: 'ASC' },
    })

    return this.toBatchVo(batch, items)
  }

  private toBatchVo(
    batch: CrmHandoverBatchEntity,
    items: CrmHandoverItemEntity[],
  ): HandoverBatchVo {
    return {
      id: batch.id,
      batchNo: batch.batchNo,
      fromUserId: batch.fromUserId,
      toUserId: batch.toUserId,
      operatorId: batch.operatorId,
      status: batch.status,
      summaryCounts: batch.summaryCounts ?? {},
      handoverReason: batch.handoverReason,
      executedAt: batch.executedAt,
      items: items.map(item => ({
        id: item.id,
        objectType: item.objectType,
        objectId: item.objectId,
        status: item.status,
        detail: item.detail,
      })),
    }
  }
}
