/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SLA 临期与超时扫描 Outbox 处理器（crm.sla.check）：触发临期预警、超时升级与自动改派
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, LessThan } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { CrmRoutingService } from './routing.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import {
  NOTIFICATION_BIZ_TYPES,
  NOTIFICATION_EVENT_TYPES,
} from '../../notification/notification.constants'
import { NotificationService } from '../../notification/notification.service'
import {
  CRM_ASSIGNMENT_STATUS,
  CRM_OPPORTUNITY_STAGE,
  CRM_OUTBOX_TASKS,
  CRM_TODO_STATUS,
  CRM_VALIDITY_STATUS,
} from '../crm.constants'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmSlaPolicyEntity } from '../entities/crm-sla-policy.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'

@Injectable()
export class CrmSlaCheckHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(CrmSlaCheckHandler.name)
  readonly taskType = CRM_OUTBOX_TASKS.SLA_CHECK

  constructor(
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo: Repository<CrmInquiryEntity>,
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo: Repository<CrmOpportunityEntity>,
    @InjectRepository(CrmSlaPolicyEntity)
    private readonly policyRepo: Repository<CrmSlaPolicyEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly routingService: CrmRoutingService,
    private readonly notificationService: NotificationService,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const now = typeof task.payload?.now === 'string'
      ? new Date(task.payload.now)
      : new Date()
    const bucket = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}T${String(now.getUTCHours()).padStart(2, '0')}`

    const policies = await this.policyRepo.find({ where: { isEnabled: true } })
    const policyBySite = new Map(policies.map(p => [p.siteId, p]))

    // 1. 扫描待接单询盘：临期预警与超时处理
    const pendingAcceptInquiries = await this.inquiryRepo.find({
      where: {
        assignmentStatus: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT,
        validityStatus: In([CRM_VALIDITY_STATUS.PENDING, CRM_VALIDITY_STATUS.VALID]),
      },
    })

    let acceptWarnCount = 0
    let autoReassignCount = 0
    for (const inquiry of pendingAcceptInquiries) {
      if (!inquiry.acceptDeadlineAt || !inquiry.ownerId)
        continue

      const policy = policyBySite.get(inquiry.siteId)
      const warnBeforeMs = (policy?.warnBeforeMinutes ?? 15) * 60_000
      const overdue = inquiry.acceptDeadlineAt.getTime() <= now.getTime()
      const approaching = inquiry.acceptDeadlineAt.getTime() - warnBeforeMs <= now.getTime()

      if (overdue && policy?.autoReassignOnAcceptTimeout) {
        const reassigned = await this.tryAutoReassign(inquiry, policy, now, bucket)
        if (reassigned) {
          autoReassignCount++
          continue
        }
      }

      if (approaching || overdue) {
        const recipients = [inquiry.ownerId]
        if (overdue && policy?.escalateUserId && policy.escalateUserId !== inquiry.ownerId)
          recipients.push(policy.escalateUserId)

        for (const recipientUserId of recipients) {
          await this.safeNotify({
            recipientUserId,
            siteId: inquiry.siteId,
            eventType: NOTIFICATION_EVENT_TYPES.SLA_ACCEPT_WARN,
            bizType: NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
            bizId: inquiry.id,
            title: overdue ? `【接单已超时】询盘 ${inquiry.inquiryNo}` : `【即将超时】询盘 ${inquiry.inquiryNo}`,
            summary: overdue
              ? '询盘已超过接单 SLA 时限，请立即处理或由主管改派。'
              : '询盘即将到达接单 SLA 截止时间，请及时认领处理。',
            deepLinkPath: `/crm/inquiries/${inquiry.id}`,
            dueAt: inquiry.acceptDeadlineAt,
            bucket: `${bucket}:${overdue ? 'overdue' : 'warn'}`,
          })
        }
        acceptWarnCount++
      }
    }

    // 2. 扫描首复超时的已受理询盘与开放商机
    const overdueInquiries = await this.inquiryRepo.find({
      where: {
        assignmentStatus: In([CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT, CRM_ASSIGNMENT_STATUS.ACCEPTED]),
        validityStatus: In([CRM_VALIDITY_STATUS.PENDING, CRM_VALIDITY_STATUS.VALID]),
        firstReplyDeadlineAt: LessThan(now),
      },
    })

    const oppIds = [...new Set(overdueInquiries.map(i => i.opportunityId).filter((v): v is string => Boolean(v)))]
    const opps = oppIds.length > 0
      ? await this.oppRepo.find({
          where: {
            id: In(oppIds),
            firstResponseAt: IsNull(),
          },
        })
      : []
    const unrespondedOppById = new Map(opps.map(o => [o.id, o]))

    let replyOverdueCount = 0
    for (const inquiry of overdueInquiries) {
      if (!inquiry.opportunityId || !inquiry.ownerId)
        continue
      const opp = unrespondedOppById.get(inquiry.opportunityId)
      if (!opp || opp.stage >= CRM_OPPORTUNITY_STAGE.WON)
        continue

      const policy = policyBySite.get(inquiry.siteId)
      const recipients = [inquiry.ownerId]
      if (policy?.escalateUserId && policy.escalateUserId !== inquiry.ownerId)
        recipients.push(policy.escalateUserId)

      for (const recipientUserId of recipients) {
        await this.safeNotify({
          recipientUserId,
          siteId: inquiry.siteId,
          eventType: NOTIFICATION_EVENT_TYPES.SLA_REPLY_OVERDUE,
          bizType: NOTIFICATION_BIZ_TYPES.CRM_OPPORTUNITY,
          bizId: opp.id,
          title: `【首复 SLA 超时】商机 ${opp.oppNo}`,
          summary: `关联询盘 ${inquiry.inquiryNo} 尚未记录可核实人工首复，请尽快通过品牌邮箱回复买家。`,
          deepLinkPath: `/crm/opportunities/${opp.id}`,
          dueAt: inquiry.firstReplyDeadlineAt,
          bucket: `${bucket}:reply-overdue`,
        })
      }
      replyOverdueCount++
    }

    return {
      outcome: 'succeeded',
      result: {
        checkedAt: now.toISOString(),
        acceptWarnCount,
        autoReassignCount,
        replyOverdueCount,
      },
    }
  }

  private async tryAutoReassign(
    inquiry: CrmInquiryEntity,
    policy: CrmSlaPolicyEntity,
    now: Date,
    bucket: string,
  ): Promise<boolean> {
    const previousOwnerId = inquiry.ownerId
    const nextRoute = await this.routingService.resolveRouting({
      siteId: inquiry.siteId,
      locale: inquiry.locale,
      countryCode: inquiry.countryCode,
      excludeUserId: previousOwnerId,
    })

    const nextOwnerId = nextRoute.ownerId ?? policy.escalateUserId ?? null
    const nextStatus = nextOwnerId
      ? CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT
      : CRM_ASSIGNMENT_STATUS.UNASSIGNED

    await this.dataSource.transaction(async (manager) => {
      const txInqRepo = manager.getRepository(CrmInquiryEntity)
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txTodoRepo = manager.getRepository(CrmTodoEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const deadlines = await this.routingService.computeDeadlines(inquiry.siteId, now, manager)
      await txInqRepo.update(
        { id: inquiry.id },
        {
          ownerId: nextOwnerId,
          assignmentStatus: nextStatus,
          acceptDeadlineAt: deadlines.acceptDeadlineAt,
        },
      )

      if (inquiry.opportunityId && nextOwnerId) {
        await txOppRepo.update({ id: inquiry.opportunityId }, { ownerId: nextOwnerId })
      }

      if (nextOwnerId) {
        await txTodoRepo
          .createQueryBuilder()
          .update(CrmTodoEntity)
          .set({ assigneeId: nextOwnerId, dueAt: deadlines.acceptDeadlineAt })
          .where('inquiry_id = :inquiryId AND status = :status AND deleted_at IS NULL', {
            inquiryId: inquiry.id,
            status: CRM_TODO_STATUS.PENDING,
          })
          .execute()
      }

      await txLogRepo.save(
        txLogRepo.create({
          accountId: inquiry.accountId,
          opportunityId: inquiry.opportunityId,
          inquiryId: inquiry.id,
          actorId: null,
          activityType: 'SLA_AUTO_REASSIGNED',
          summary: nextOwnerId
            ? `接单 SLA 超时自动改派给新负责人 (${nextOwnerId})`
            : '接单 SLA 超时自动退回公海',
          metadata: { previousOwnerId, nextOwnerId },
          occurredAt: now,
        }),
      )
    })

    if (nextOwnerId) {
      await this.safeNotify({
        recipientUserId: nextOwnerId,
        siteId: inquiry.siteId,
        eventType: NOTIFICATION_EVENT_TYPES.INQUIRY_REASSIGNED,
        bizType: NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
        bizId: inquiry.id,
        title: `【超时改派】询盘 ${inquiry.inquiryNo}`,
        summary: '原负责人接单超时，系统已自动改派给您，请及时认领。',
        deepLinkPath: `/crm/inquiries/${inquiry.id}`,
        dueAt: null,
        bucket: `${bucket}:auto-reassign`,
      })
    }

    return true
  }

  private async safeNotify(
    input: Parameters<NotificationService['dispatchNotification']>[0],
  ): Promise<void> {
    try {
      await this.notificationService.dispatchNotification(input)
    }
    catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.warn(`SLA 通知派发失败（不阻断扫描）[bizId=${input.bizId}]：${msg}`)
    }
  }
}
