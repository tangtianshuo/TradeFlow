/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 定向推荐实际投递处理器（crm.recommendation.dispatch）：发送前二次五重抑制核验与撤销检查
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { CrmMailPortRegistry } from '../crm-ports.registry'
import { CRM_OUTBOX_TASKS, CRM_RECOMMENDATION_STATUS } from '../crm.constants'
import { CrmLifecycleService } from './lifecycle.service'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmRecommendationTaskEntity } from '../entities/crm-recommendation-task.entity'

@Injectable()
export class CrmRecommendationDispatchHandler implements OutboxTaskHandler {
  readonly taskType = CRM_OUTBOX_TASKS.RECOMMENDATION_DISPATCH

  constructor(
    @InjectRepository(CrmRecommendationTaskEntity)
    private readonly recTaskRepo: Repository<CrmRecommendationTaskEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepo: Repository<CrmContactEntity>,
    @InjectRepository(CrmActivityLogEntity)
    private readonly logRepo: Repository<CrmActivityLogEntity>,
    private readonly lifecycleService: CrmLifecycleService,
    private readonly mailPortRegistry: CrmMailPortRegistry,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const recTaskId = typeof task.payload?.recommendationTaskId === 'string'
      ? task.payload.recommendationTaskId
      : ''
    const scope = typeof task.payload?.scope === 'string' ? task.payload.scope : 'ALL'
    if (!recTaskId)
      throw new Error('定向推荐发送任务缺少 recommendationTaskId')

    const recTask = await this.recTaskRepo.findOne({ where: { id: recTaskId } })
    if (!recTask) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: '推荐记录不存在' },
      }
    }

    // 排队期间已被撤销或已处理的记录不再发信
    if (recTask.status !== CRM_RECOMMENDATION_STATUS.QUEUED) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, status: recTask.status },
      }
    }

    const contact = await this.contactRepo.findOne({ where: { id: recTask.contactId } })
    if (!contact?.primaryEmail) {
      recTask.status = CRM_RECOMMENDATION_STATUS.SKIPPED_SUPPRESSED
      recTask.suppressionReason = '联系人缺少有效邮箱地址'
      await this.recTaskRepo.save(recTask)
      return {
        outcome: 'succeeded',
        result: { suppressed: true, reason: recTask.suppressionReason },
      }
    }

    // 发送前一刻强制二次五重抑制核验
    const suppression = await this.lifecycleService.checkRecommendationSuppression({
      accountId: recTask.accountId,
      contactId: recTask.contactId,
      email: contact.primaryEmail,
      scope,
    })

    if (suppression.suppressed) {
      recTask.status = CRM_RECOMMENDATION_STATUS.SKIPPED_SUPPRESSED
      recTask.suppressionReason = suppression.reason
      await this.recTaskRepo.save(recTask)

      await this.logRepo.save(
        this.logRepo.create({
          accountId: recTask.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: null,
          activityType: 'RECOMMENDATION_SUPPRESSED',
          summary: `发送前二次核验拦截推荐邮件（第 ${suppression.layer} 重）：${suppression.reason}`,
          metadata: {
            recommendationTaskId: recTask.id,
            layer: suppression.layer,
            code: suppression.code,
          },
          occurredAt: new Date(),
        }),
      )

      return {
        outcome: 'succeeded',
        result: {
          suppressed: true,
          layer: suppression.layer,
          reason: suppression.reason,
        },
      }
    }

    const mailResult = await this.mailPortRegistry.enqueueOneToOneMail({
      recommendationTaskId: recTask.id,
      siteId: recTask.siteId,
      accountId: recTask.accountId,
      contactId: recTask.contactId,
      toEmail: contact.primaryEmail,
      senderIdentityId: recTask.senderIdentityId,
      subject: recTask.emailSubject ?? recTask.reasonText,
      bodyHtml: recTask.emailBodyHtml ?? recTask.reasonText,
      ownerId: recTask.ownerId,
    })

    const now = new Date()
    recTask.status = CRM_RECOMMENDATION_STATUS.SENT
    recTask.mailMessageId = mailResult.mailMessageId
    recTask.sentAt = now
    await this.recTaskRepo.save(recTask)

    await this.logRepo.save(
      this.logRepo.create({
        accountId: recTask.accountId,
        opportunityId: null,
        inquiryId: null,
        actorId: recTask.ownerId,
        activityType: 'RECOMMENDATION_SENT',
        summary: `已通过品牌邮箱发出定向推荐邮件：${recTask.emailSubject ?? recTask.id}`,
        metadata: {
          recommendationTaskId: recTask.id,
          mailMessageId: mailResult.mailMessageId,
        },
        occurredAt: now,
      }),
    )

    return {
      outcome: 'succeeded',
      result: {
        sent: true,
        recommendationTaskId: recTask.id,
        mailMessageId: mailResult.mailMessageId,
      },
    }
  }
}
