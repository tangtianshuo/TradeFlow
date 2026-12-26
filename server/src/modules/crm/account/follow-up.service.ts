/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 人工跟进小记服务（CrmFollowUpService）：支持按询盘自动懒补建上下文、写跟进活动日志、推进商机阶段与同步跟进到期销售待办
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CRM_OPPORTUNITY_STAGE,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
} from '../crm.constants'
import type { CrmFollowUpChannel } from '../crm.constants'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import { CrmContextEnsureService } from './crm-context-ensure.service'
import type { FollowUpCreateDto, FollowUpVo } from './dto/account.dto'

const FOLLOW_UP_CHANNEL_LABELS: Record<CrmFollowUpChannel, string> = {
  WHATSAPP: 'WhatsApp',
  PHONE: '电话',
  EXTERNAL_MAIL: '外部邮件',
  MEETING: '线下会面',
  NOTE: '内部备注',
}

function trimToNull(raw?: string | null): string | null {
  const trimmed = raw?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : null
}

@Injectable()
export class CrmFollowUpService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly contextEnsureService: CrmContextEnsureService,
  ) {}

  /** 登记跟进小记（WhatsApp / 电话 / 外部邮件 / 会面 / 备注），可选同步推进商机阶段与下次跟进待办 */
  async createFollowUp(dto: FollowUpCreateDto, userId: string): Promise<FollowUpVo> {
    if (!dto.inquiryId && !dto.opportunityId && !dto.accountId)
      throw businessError('请至少指定关联的询盘、商机或客户档案')

    return this.dataSource.transaction(async (manager) => {
      const txAccountRepo = manager.getRepository(CrmAccountEntity)
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txTodoRepo = manager.getRepository(CrmTodoEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      let inquiry: CrmInquiryEntity | null = null
      let account: CrmAccountEntity | null = null
      let opportunity: CrmOpportunityEntity | null = null

      if (dto.inquiryId) {
        const ensured = await this.contextEnsureService.ensureInquiryCrmContext(
          dto.inquiryId,
          userId,
          undefined,
          manager,
        )
        inquiry = ensured.inquiry
        account = ensured.account
        opportunity = ensured.opportunity

        if (dto.opportunityId && dto.opportunityId !== opportunity.id) {
          const explicitOpp = await txOppRepo.findOne({ where: { id: dto.opportunityId } })
          if (!explicitOpp) {
            throw businessError(CrmErrorCode.OPPORTUNITY_NOT_EXISTS.message, {
              code: CrmErrorCode.OPPORTUNITY_NOT_EXISTS,
            })
          }
          await this.siteScopeService.assertRecordAccess(
            userId,
            {
              siteId: explicitOpp.originSiteId,
              ownerId: explicitOpp.ownerId,
              creatorId: explicitOpp.creator,
            },
            manager,
          )
          opportunity = explicitOpp
        }
      }
      else if (dto.opportunityId) {
        opportunity = await txOppRepo.findOne({ where: { id: dto.opportunityId } })
        if (!opportunity) {
          throw businessError(CrmErrorCode.OPPORTUNITY_NOT_EXISTS.message, {
            code: CrmErrorCode.OPPORTUNITY_NOT_EXISTS,
          })
        }
        await this.siteScopeService.assertRecordAccess(
          userId,
          {
            siteId: opportunity.originSiteId,
            ownerId: opportunity.ownerId,
            creatorId: opportunity.creator,
          },
          manager,
        )

        const resolvedAccountId = opportunity.accountId ?? dto.accountId ?? null
        if (resolvedAccountId)
          account = await txAccountRepo.findOne({ where: { id: resolvedAccountId } })
      }
      else if (dto.accountId) {
        account = await txAccountRepo.findOne({ where: { id: dto.accountId } })
        if (!account) {
          throw businessError(CrmErrorCode.ACCOUNT_NOT_EXISTS.message, {
            code: CrmErrorCode.ACCOUNT_NOT_EXISTS,
          })
        }
        await this.siteScopeService.assertRecordAccess(
          userId,
          {
            siteId: account.primarySiteId,
            ownerId: account.ownerId,
            creatorId: account.creator,
          },
          manager,
        )

        if (dto.advanceStage !== undefined) {
          const opps = await txOppRepo.find({ where: { accountId: account.id } })
          const openOpp = opps.find(
            o => o.stage !== CRM_OPPORTUNITY_STAGE.WON && o.stage !== CRM_OPPORTUNITY_STAGE.LOST,
          )
          if (!openOpp) {
            throw businessError(CrmErrorCode.OPPORTUNITY_NOT_EXISTS.message, {
              code: CrmErrorCode.OPPORTUNITY_NOT_EXISTS,
            })
          }
          opportunity = openOpp
        }
      }

      const now = new Date()
      const nextFollowDate = dto.nextFollowAt ? new Date(dto.nextFollowAt) : null
      const prevStage = opportunity?.stage

      if (opportunity) {
        let oppChanged = false
        if (dto.advanceStage !== undefined && dto.advanceStage !== opportunity.stage) {
          if (
            opportunity.stage === CRM_OPPORTUNITY_STAGE.WON
            || opportunity.stage === CRM_OPPORTUNITY_STAGE.LOST
            || dto.advanceStage < opportunity.stage
          ) {
            throw businessError(CrmErrorCode.OPPORTUNITY_STAGE_INVALID.message, {
              code: CrmErrorCode.OPPORTUNITY_STAGE_INVALID,
            })
          }
          opportunity.stage = dto.advanceStage
          if (dto.advanceStage === CRM_OPPORTUNITY_STAGE.LOST && !opportunity.lostReason) {
            opportunity.lostReason = (trimToNull(dto.lostReason) ?? dto.content.trim()).slice(0, 255)
          }
          oppChanged = true
        }

        if (dto.nextStep !== undefined) {
          opportunity.nextStep = trimToNull(dto.nextStep)
          oppChanged = true
        }
        if (dto.nextFollowAt !== undefined) {
          opportunity.nextFollowAt = nextFollowDate
          oppChanged = true
        }

        if (oppChanged)
          opportunity = await txOppRepo.save(opportunity)
      }

      let todo: CrmTodoEntity | null = null
      const effectiveSiteId = opportunity?.originSiteId ?? inquiry?.siteId ?? account?.primarySiteId ?? null
      const effectiveAssigneeId = opportunity?.ownerId ?? inquiry?.ownerId ?? account?.ownerId ?? userId

      if (nextFollowDate && effectiveSiteId) {
        const todoTitle = (
          dto.nextStep?.trim()
            ? `跟进计划：${dto.nextStep.trim()}`
            : `跟进到期提醒：${opportunity?.title ?? account?.companyName ?? dto.content.trim()}`
        ).slice(0, 200)

        const pendingTodos = opportunity
          ? await txTodoRepo.find({
              where: {
                opportunityId: opportunity.id,
                todoType: CRM_TODO_TYPE.FOLLOW_UP,
                status: CRM_TODO_STATUS.PENDING,
              },
            })
          : []
        const reusableTodo = pendingTodos.find(t => !t.mailThreadId) ?? null

        if (reusableTodo) {
          reusableTodo.title = todoTitle
          reusableTodo.dueAt = nextFollowDate
          reusableTodo.assigneeId = effectiveAssigneeId
          if (inquiry && !reusableTodo.inquiryId)
            reusableTodo.inquiryId = inquiry.id
          todo = await txTodoRepo.save(reusableTodo)
        }
        else {
          todo = await txTodoRepo.save(
            txTodoRepo.create({
              mailThreadId: null,
              siteId: effectiveSiteId,
              opportunityId: opportunity?.id ?? null,
              inquiryId: inquiry?.id ?? null,
              assigneeId: effectiveAssigneeId,
              todoType: CRM_TODO_TYPE.FOLLOW_UP,
              title: todoTitle,
              dueAt: nextFollowDate,
              status: CRM_TODO_STATUS.PENDING,
              completedAt: null,
            }),
          )
        }
      }

      const channelLabel = FOLLOW_UP_CHANNEL_LABELS[dto.channel] ?? dto.channel
      const trimmedContent = dto.content.trim()
      const effectiveAccountId = account?.id ?? opportunity?.accountId ?? inquiry?.accountId ?? null

      const activityLog = await txLogRepo.save(
        txLogRepo.create({
          accountId: effectiveAccountId,
          opportunityId: opportunity?.id ?? null,
          inquiryId: inquiry?.id ?? null,
          actorId: userId,
          activityType: 'MANUAL_FOLLOW_UP',
          summary: `【${channelLabel}跟进】${trimmedContent.slice(0, 200)}`,
          metadata: {
            channel: dto.channel,
            content: trimmedContent,
            nextStep: dto.nextStep?.trim() ?? null,
            nextFollowAt: nextFollowDate ? nextFollowDate.toISOString() : null,
            ...(prevStage !== undefined && opportunity && prevStage !== opportunity.stage
              ? { prevStage, nextStage: opportunity.stage }
              : {}),
            ...(todo ? { todoId: todo.id } : {}),
          },
          occurredAt: now,
        }),
      )

      return {
        activityLogId: activityLog.id,
        accountId: effectiveAccountId,
        opportunityId: opportunity?.id ?? null,
        inquiryId: inquiry?.id ?? null,
        stage: opportunity?.stage ?? null,
        nextStep: opportunity?.nextStep ?? trimToNull(dto.nextStep),
        nextFollowAt: opportunity?.nextFollowAt ?? nextFollowDate,
        todoId: todo?.id ?? null,
        occurredAt: now,
      }
    })
  }
}
