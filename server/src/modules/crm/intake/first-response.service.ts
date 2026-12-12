/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 可核实首次人工对客回复服务（CrmFirstResponseService）：仅采信 Mail 真实发信/归档证据并按工作日历计算首复耗时
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { CRM_TODO_STATUS, CRM_TODO_TYPE } from '../crm.constants'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmRoutingService } from '../routing/routing.service'
import { calcWorkDurationSeconds } from '../routing/sla.utils'

export type VerifiedFirstResponseEvidence = 'SMTP_ACCEPTED' | 'SENT_ARCHIVE'

export interface RecordVerifiedFirstResponseInput {
  opportunityId?: string | null
  inquiryId?: string | null
  respondedAt: Date
  evidenceType: VerifiedFirstResponseEvidence
  mailMessageId?: string | null
  actorId?: string | null
}

export interface RecordVerifiedFirstResponseResult {
  updated: boolean
  firstResponseAt: Date | null
  firstResponseDurationSec: number | null
}

@Injectable()
export class CrmFirstResponseService {
  constructor(
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo: Repository<CrmOpportunityEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly routingService: CrmRoutingService,
  ) {}

  /**
   * 记录可核实的首次人工对客回复时间（取最早一次真实对外发信时刻）：
   * 仅接受 Mail 模块传入的 SMTP_ACCEPTED 或 SENT_ARCHIVE 证据，严禁自动回执或内部备注调用。
   */
  async recordVerifiedFirstResponse(
    input: RecordVerifiedFirstResponseInput,
    manager?: EntityManager,
  ): Promise<RecordVerifiedFirstResponseResult> {
    if (input.evidenceType !== 'SMTP_ACCEPTED' && input.evidenceType !== 'SENT_ARCHIVE') {
      return { updated: false, firstResponseAt: null, firstResponseDurationSec: null }
    }

    const run = async (txManager: EntityManager): Promise<RecordVerifiedFirstResponseResult> => {
      const txOppRepo = txManager.getRepository(CrmOpportunityEntity)
      const txInqRepo = txManager.getRepository(CrmInquiryEntity)
      const txTodoRepo = txManager.getRepository(CrmTodoEntity)
      const txLogRepo = txManager.getRepository(CrmActivityLogEntity)

      let opportunity: CrmOpportunityEntity | null = null
      let baseReceivedAt: Date | null = null

      if (input.opportunityId) {
        opportunity = await txOppRepo.findOne({ where: { id: input.opportunityId } })
      }
      else if (input.inquiryId) {
        const inquiry = await txInqRepo.findOne({ where: { id: input.inquiryId } })
        baseReceivedAt = inquiry?.receivedAt ?? null
        if (inquiry?.opportunityId)
          opportunity = await txOppRepo.findOne({ where: { id: inquiry.opportunityId } })
      }

      if (!opportunity)
        return { updated: false, firstResponseAt: null, firstResponseDurationSec: null }

      if (!baseReceivedAt) {
        const earliestInq = await txInqRepo.findOne({
          where: { opportunityId: opportunity.id },
          order: { receivedAt: 'ASC' },
        })
        baseReceivedAt = earliestInq?.receivedAt ?? opportunity.createTime
      }

      if (
        opportunity.firstResponseAt
        && opportunity.firstResponseAt.getTime() <= input.respondedAt.getTime()
      ) {
        return {
          updated: false,
          firstResponseAt: opportunity.firstResponseAt,
          firstResponseDurationSec: opportunity.firstResponseDurationSec,
        }
      }

      const deadlines = await this.routingService.computeDeadlines(
        opportunity.originSiteId,
        baseReceivedAt,
        txManager,
      )
      const durationSec = calcWorkDurationSeconds(
        baseReceivedAt,
        input.respondedAt,
        deadlines.calendar,
      )

      opportunity.firstResponseAt = input.respondedAt
      opportunity.firstResponseDurationSec = durationSec
      await txOppRepo.save(opportunity)

      await txTodoRepo
        .createQueryBuilder()
        .update(CrmTodoEntity)
        .set({
          status: CRM_TODO_STATUS.COMPLETED,
          completedAt: input.respondedAt,
        })
        .where('opportunity_id = :oppId AND todo_type = :todoType AND status = :pending AND deleted_at IS NULL', {
          oppId: opportunity.id,
          todoType: CRM_TODO_TYPE.FIRST_REPLY,
          pending: CRM_TODO_STATUS.PENDING,
        })
        .execute()

      await txLogRepo.save(
        txLogRepo.create({
          accountId: opportunity.accountId,
          opportunityId: opportunity.id,
          inquiryId: input.inquiryId ?? null,
          actorId: input.actorId ?? null,
          activityType: 'FIRST_RESPONSE_VERIFIED',
          summary: `记录可核实首次人工对客回复（证据：${input.evidenceType}，工时耗时 ${durationSec} 秒）`,
          metadata: {
            evidenceType: input.evidenceType,
            mailMessageId: input.mailMessageId ?? null,
            respondedAt: input.respondedAt.toISOString(),
            durationSec,
          },
          occurredAt: input.respondedAt,
        }),
      )

      return {
        updated: true,
        firstResponseAt: opportunity.firstResponseAt,
        firstResponseDurationSec: opportunity.firstResponseDurationSec,
      }
    }

    if (manager)
      return run(manager)
    return this.dataSource.transaction(run)
  }
}
