/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 耗材补货周期扫描处理器（crm.recommendation.scan_due）：生成候选推荐待办提醒，不自动发信
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { CrmOrderLookupRegistry } from '../crm-ports.registry'
import {
  CRM_AFTER_SALES_ISSUE_STATUS,
  CRM_OUTBOX_TASKS,
  CRM_RECOMMENDATION_STATUS,
  CRM_RECOMMENDATION_TRIGGER,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
} from '../crm.constants'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmAfterSalesIssueEntity } from '../entities/crm-after-sales-issue.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmRecommendationRuleEntity } from '../entities/crm-recommendation-rule.entity'
import { CrmRecommendationTaskEntity } from '../entities/crm-recommendation-task.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'

@Injectable()
export class CrmRecommendationScanDueHandler implements OutboxTaskHandler {
  readonly taskType = CRM_OUTBOX_TASKS.RECOMMENDATION_SCAN_DUE

  constructor(
    @InjectRepository(CrmRecommendationRuleEntity)
    private readonly ruleRepo: Repository<CrmRecommendationRuleEntity>,
    @InjectRepository(CrmRecommendationTaskEntity)
    private readonly recTaskRepo: Repository<CrmRecommendationTaskEntity>,
    @InjectRepository(CrmAfterSalesIssueEntity)
    private readonly issueRepo: Repository<CrmAfterSalesIssueEntity>,
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo: Repository<CrmAccountEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepo: Repository<CrmContactEntity>,
    @InjectRepository(CrmTodoEntity)
    private readonly todoRepo: Repository<CrmTodoEntity>,
    private readonly orderLookupRegistry: CrmOrderLookupRegistry,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const now = typeof task.payload?.now === 'string' ? new Date(task.payload.now) : new Date()
    const cycleRules = await this.ruleRepo.find({
      where: {
        isEnabled: true,
        triggerType: CRM_RECOMMENDATION_TRIGGER.REPLENISHMENT_CYCLE,
      },
    })

    if (cycleRules.length === 0 || !this.orderLookupRegistry.hasPort()) {
      return {
        outcome: 'succeeded',
        result: { scannedAccounts: 0, candidatesGenerated: 0 },
      }
    }

    const accounts = await this.accountRepo.find({ take: 200 })
    let candidatesGenerated = 0

    for (const account of accounts) {
      if (!account.ownerId)
        continue

      // 存在未解决售后问题时直接跳过，不生成推荐候选
      const openIssueCount = await this.issueRepo.count({
        where: {
          accountId: account.id,
          status: In([CRM_AFTER_SALES_ISSUE_STATUS.OPEN, CRM_AFTER_SALES_ISSUE_STATUS.IN_PROGRESS]),
        },
      })
      if (openIssueCount > 0)
        continue

      const primaryContact = await this.contactRepo.findOne({
        where: { accountId: account.id },
        order: { isPrimary: 'DESC', createTime: 'ASC' },
      })
      if (!primaryContact)
        continue

      const orders = await this.orderLookupRegistry.listDeliveredOrdersByAccount(account.id)
      for (const order of orders) {
        if (!order.deliveredAt)
          continue
        const purchasedSet = new Set(order.purchasedSkuIds)

        for (const rule of cycleRules) {
          const cycleDays = rule.cycleDays ?? 30
          const dueAt = new Date(order.deliveredAt.getTime() + cycleDays * 24 * 60 * 60 * 1000)
          if (dueAt.getTime() > now.getTime())
            continue
          if (!rule.sourceSkuIds.some(id => purchasedSet.has(id)))
            continue

          const exists = await this.recTaskRepo.findOne({
            where: {
              accountId: account.id,
              originOrderId: order.orderId,
              ruleId: rule.id,
            },
          })
          if (exists)
            continue

          const candidate = await this.recTaskRepo.save(
            this.recTaskRepo.create({
              accountId: account.id,
              contactId: primaryContact.id,
              siteId: order.siteId,
              originOrderId: order.orderId,
              ruleId: rule.id,
              recommendedSkus: rule.targetSkuIds.map(skuId => ({ skuId })),
              reasonText: rule.reasonTemplate,
              ownerId: account.ownerId,
              status: CRM_RECOMMENDATION_STATUS.CANDIDATE,
            }),
          )

          await this.todoRepo.save(
            this.todoRepo.create({
              siteId: order.siteId,
              opportunityId: null,
              inquiryId: null,
              assigneeId: account.ownerId,
              todoType: CRM_TODO_TYPE.REPURCHASE,
              title: `补货周期推荐待审核：${account.companyName}`,
              dueAt: now,
              status: CRM_TODO_STATUS.PENDING,
            }),
          )

          candidatesGenerated++
          void candidate
        }
      }
    }

    return {
      outcome: 'succeeded',
      result: {
        scannedAccounts: accounts.length,
        candidatesGenerated,
      },
    }
  }
}
