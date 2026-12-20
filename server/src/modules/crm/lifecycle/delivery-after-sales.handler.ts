/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 订单交付确认事件处理器（order.delivery.confirmed）：幂等生成售后回访任务与待办
 */
import { Injectable } from '@nestjs/common'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { type AfterSalesSkuSummaryItem, CRM_OUTBOX_TASKS } from '../crm.constants'
import { CrmLifecycleService } from './lifecycle.service'

@Injectable()
export class CrmDeliveryAfterSalesHandler implements OutboxTaskHandler {
  readonly taskType = CRM_OUTBOX_TASKS.ORDER_DELIVERY_CONFIRMED

  constructor(private readonly lifecycleService: CrmLifecycleService) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const payload = task.payload ?? {}
    const sourceOrderId = typeof payload.sourceOrderId === 'string' ? payload.sourceOrderId : ''
    const accountId = typeof payload.accountId === 'string' ? payload.accountId : ''
    const siteId = typeof payload.siteId === 'string' ? payload.siteId : ''
    const ownerId = typeof payload.ownerId === 'string' ? payload.ownerId : ''
    const contactId = typeof payload.contactId === 'string' ? payload.contactId : null
    const fulfillmentBatchId = typeof payload.fulfillmentBatchId === 'string'
      ? payload.fulfillmentBatchId
      : null
    const taskType = typeof payload.taskType === 'number' ? payload.taskType : undefined
    const skuSummary = Array.isArray(payload.skuSummary)
      ? (payload.skuSummary as AfterSalesSkuSummaryItem[])
      : []

    if (!sourceOrderId || !siteId || !ownerId)
      throw new Error('交付确认售后任务载荷缺少必要字段')

    if (!accountId) {
      const todoId = await this.lifecycleService.requestDeliveryAccount(sourceOrderId, fulfillmentBatchId, siteId, ownerId)
      return { outcome: 'succeeded', result: { todoId, missingAccount: true } }
    }
    const result = await this.lifecycleService.createAfterSalesFromDelivery({
      sourceOrderId,
      fulfillmentBatchId,
      taskType,
      accountId,
      contactId,
      siteId,
      ownerId,
      skuSummary,
    })

    return {
      outcome: 'succeeded',
      result: {
        afterSalesTaskId: result.task.id,
        deduplicated: result.deduplicated,
      },
    }
  }
}
