/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多项目商机服务：支持列表筛选、新增、状态机阶段推进校验与授权主管丢单重开
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_TEAM } from '../../system/system.constants'
import { CRM_OPPORTUNITY_STAGE } from '../crm.constants'
import { generateBizNo } from '../crm.utils'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmErrorCode } from '../error-codes'
import type {
  OpportunityCreateDto,
  OpportunityPageDto,
  OpportunityReopenDto,
  OpportunityUpdateDto,
  OpportunityVo,
} from './dto/opportunity.dto'

const ALLOWED_STAGE_TRANSITIONS: Record<number, readonly number[]> = {
  [CRM_OPPORTUNITY_STAGE.NEW]: [
    CRM_OPPORTUNITY_STAGE.NEW,
    CRM_OPPORTUNITY_STAGE.QUALIFYING,
  ],
  [CRM_OPPORTUNITY_STAGE.QUALIFYING]: [
    CRM_OPPORTUNITY_STAGE.QUALIFYING,
    CRM_OPPORTUNITY_STAGE.QUOTED,
    CRM_OPPORTUNITY_STAGE.LOST,
  ],
  [CRM_OPPORTUNITY_STAGE.QUOTED]: [
    CRM_OPPORTUNITY_STAGE.QUOTED,
    CRM_OPPORTUNITY_STAGE.NEGOTIATING,
    CRM_OPPORTUNITY_STAGE.LOST,
  ],
  [CRM_OPPORTUNITY_STAGE.NEGOTIATING]: [
    CRM_OPPORTUNITY_STAGE.NEGOTIATING,
    CRM_OPPORTUNITY_STAGE.WON,
    CRM_OPPORTUNITY_STAGE.LOST,
  ],
  [CRM_OPPORTUNITY_STAGE.WON]: [CRM_OPPORTUNITY_STAGE.WON],
  [CRM_OPPORTUNITY_STAGE.LOST]: [CRM_OPPORTUNITY_STAGE.LOST],
}

@Injectable()
export class CrmOpportunityService {
  constructor(
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo: Repository<CrmOpportunityEntity>,
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo: Repository<CrmAccountEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepo: Repository<CrmContactEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  /** 分页检索商机（受 SiteScopeService 数据范围约束） */
  async getPage(dto: OpportunityPageDto, userId: string): Promise<PageResult<OpportunityVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
      })
    }

    if (dto.originSiteId)
      await this.siteScopeService.assertSiteAccess(userId, dto.originSiteId)

    const qb = this.oppRepo
      .createQueryBuilder('opp')
      .orderBy('opp.updateTime', 'DESC')

    if (!scope.isAllScope) {
      if (scope.allowedSiteIds !== 'ALL') {
        if (scope.allowedSiteIds.length === 0)
          return { list: [], total: 0 }
        qb.andWhere('opp.originSiteId IN (:...allowedSites)', { allowedSites: scope.allowedSiteIds })
      }
      if (scope.effectiveScope === DATA_SCOPE_TEAM) {
        const teamIds = scope.teamUserIds === 'ALL' ? [userId] : scope.teamUserIds
        qb.andWhere('opp.ownerId IN (:...teamIds)', { teamIds })
      }
      else if (scope.effectiveScope === DATA_SCOPE_SELF) {
        qb.andWhere('opp.ownerId = :userId', { userId })
      }
    }

    if (dto.originSiteId)
      qb.andWhere('opp.originSiteId = :originSiteId', { originSiteId: dto.originSiteId })
    if (dto.accountId)
      qb.andWhere('opp.accountId = :accountId', { accountId: dto.accountId })
    if (dto.ownerId)
      qb.andWhere('opp.ownerId = :ownerId', { ownerId: dto.ownerId })
    if (dto.stage !== undefined)
      qb.andWhere('opp.stage = :stage', { stage: dto.stage })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('(opp.oppNo ILIKE :kw OR opp.title ILIKE :kw)', {
        kw: `%${keyword}%`,
      })
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(opp => this.toVo(opp)),
      total,
    }
  }

  /** 新建独立项目商机 */
  async create(dto: OpportunityCreateDto, userId: string): Promise<OpportunityVo> {
    await this.siteScopeService.assertSiteAccess(userId, dto.originSiteId)

    if (dto.accountId) {
      const account = await this.accountRepo.findOne({ where: { id: dto.accountId } })
      if (!account) {
        throw businessError(CrmErrorCode.ACCOUNT_NOT_EXISTS.message, {
          code: CrmErrorCode.ACCOUNT_NOT_EXISTS,
        })
      }
    }

    if (dto.primaryContactId) {
      const contact = await this.contactRepo.findOne({ where: { id: dto.primaryContactId } })
      if (!contact) {
        throw businessError(CrmErrorCode.CONTACT_NOT_EXISTS.message, {
          code: CrmErrorCode.CONTACT_NOT_EXISTS,
        })
      }
    }

    const now = new Date()

    const created = await this.dataSource.transaction(async (manager) => {
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const saved = await txOppRepo.save(
        txOppRepo.create({
          oppNo: generateBizNo('OPP', now),
          title: dto.title.trim(),
          accountId: dto.accountId ?? null,
          primaryContactId: dto.primaryContactId ?? null,
          originSiteId: dto.originSiteId,
          ownerId: userId,
          stage: CRM_OPPORTUNITY_STAGE.QUALIFYING,
          estimatedAmount: dto.estimatedAmount !== undefined ? dto.estimatedAmount.toFixed(2) : null,
          currency: (dto.currency ?? 'USD').trim().toUpperCase(),
          nextStep: dto.nextStep?.trim() ?? null,
          nextFollowAt: dto.nextFollowAt ? new Date(dto.nextFollowAt) : null,
        }),
      )

      await txLogRepo.save(
        txLogRepo.create({
          accountId: saved.accountId,
          opportunityId: saved.id,
          inquiryId: null,
          actorId: userId,
          activityType: 'OPPORTUNITY_CREATED',
          summary: `新建项目商机 ${saved.oppNo}：${saved.title}`,
          metadata: { originSiteId: saved.originSiteId },
          occurredAt: now,
        }),
      )

      return saved
    })

    return this.toVo(created)
  }

  /** 推进商机阶段与更新下一步跟进计划 */
  async update(id: string, dto: OpportunityUpdateDto, userId: string): Promise<OpportunityVo> {
    const opp = await this.getExistsOpp(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: opp.originSiteId,
      ownerId: opp.ownerId,
      creatorId: opp.creator,
    })

    const prevStage = opp.stage
    if (dto.stage !== undefined) {
      const allowedNext = ALLOWED_STAGE_TRANSITIONS[prevStage] ?? []
      if (!allowedNext.includes(dto.stage)) {
        throw businessError(
          `当前阶段（${prevStage}）不允许变更为目标阶段（${dto.stage}）`,
          { code: CrmErrorCode.OPPORTUNITY_STAGE_INVALID },
        )
      }
      if (dto.stage === CRM_OPPORTUNITY_STAGE.LOST && !dto.lostReason?.trim() && !opp.lostReason) {
        throw businessError('变更为丢单阶段时必须填写丢单原因', {
          code: CrmErrorCode.OPPORTUNITY_STAGE_INVALID,
        })
      }
      opp.stage = dto.stage
    }

    if (dto.title !== undefined)
      opp.title = dto.title.trim()
    if (dto.estimatedAmount !== undefined)
      opp.estimatedAmount = dto.estimatedAmount.toFixed(2)
    if (dto.currency !== undefined)
      opp.currency = dto.currency.trim().toUpperCase()
    if (dto.nextStep !== undefined)
      opp.nextStep = dto.nextStep?.trim() ?? null
    if (dto.nextFollowAt !== undefined)
      opp.nextFollowAt = dto.nextFollowAt ? new Date(dto.nextFollowAt) : null
    if (dto.lostReason !== undefined)
      opp.lostReason = dto.lostReason?.trim() ?? null

    const saved = await this.dataSource.transaction(async (manager) => {
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const updated = await txOppRepo.save(opp)
      await txLogRepo.save(
        txLogRepo.create({
          accountId: updated.accountId,
          opportunityId: updated.id,
          inquiryId: null,
          actorId: userId,
          activityType: prevStage !== updated.stage
            ? 'OPPORTUNITY_STAGE_CHANGED'
            : 'OPPORTUNITY_UPDATED',
          summary: prevStage !== updated.stage
            ? `推进商机 ${updated.oppNo} 阶段：${prevStage} -> ${updated.stage}`
            : `更新商机 ${updated.oppNo} 跟进计划`,
          metadata: {
            prevStage,
            nextStage: updated.stage,
            lostReason: updated.lostReason,
          },
          occurredAt: new Date(),
        }),
      )
      return updated
    })

    return this.toVo(saved)
  }

  /** 获授权主管重开已丢单商机（LOST -> QUALIFYING） */
  async reopen(id: string, dto: OpportunityReopenDto, userId: string): Promise<OpportunityVo> {
    const opp = await this.getExistsOpp(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: opp.originSiteId,
      ownerId: opp.ownerId,
      creatorId: opp.creator,
    })

    if (opp.stage !== CRM_OPPORTUNITY_STAGE.LOST) {
      throw businessError('仅已丢单状态的商机允许执行重开操作', {
        code: CrmErrorCode.OPPORTUNITY_STAGE_INVALID,
      })
    }

    const previousLostReason = opp.lostReason
    opp.stage = CRM_OPPORTUNITY_STAGE.QUALIFYING
    opp.lostReason = null
    if (dto.nextStep !== undefined)
      opp.nextStep = dto.nextStep.trim()

    const saved = await this.dataSource.transaction(async (manager) => {
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const reopened = await txOppRepo.save(opp)
      await txLogRepo.save(
        txLogRepo.create({
          accountId: reopened.accountId,
          opportunityId: reopened.id,
          inquiryId: null,
          actorId: userId,
          activityType: 'OPPORTUNITY_REOPENED',
          summary: `主管重开丢单商机 ${reopened.oppNo}${dto.reason?.trim() ? `：${dto.reason.trim()}` : ''}`,
          metadata: {
            previousLostReason,
            reopenReason: dto.reason?.trim() ?? null,
          },
          occurredAt: new Date(),
        }),
      )
      return reopened
    })

    return this.toVo(saved)
  }

  private async getExistsOpp(id: string): Promise<CrmOpportunityEntity> {
    const opp = await this.oppRepo.findOne({ where: { id } })
    if (!opp) {
      throw businessError(CrmErrorCode.OPPORTUNITY_NOT_EXISTS.message, {
        code: CrmErrorCode.OPPORTUNITY_NOT_EXISTS,
      })
    }
    return opp
  }

  toVo(entity: CrmOpportunityEntity): OpportunityVo {
    return {
      id: entity.id,
      oppNo: entity.oppNo,
      title: entity.title,
      accountId: entity.accountId,
      primaryContactId: entity.primaryContactId,
      originSiteId: entity.originSiteId,
      ownerId: entity.ownerId,
      stage: entity.stage,
      estimatedAmount: entity.estimatedAmount !== null ? Number(entity.estimatedAmount) : null,
      currency: entity.currency,
      nextStep: entity.nextStep,
      nextFollowAt: entity.nextFollowAt,
      firstResponseAt: entity.firstResponseAt,
      firstResponseDurationSec: entity.firstResponseDurationSec,
      lostReason: entity.lostReason,
      originOrderId: entity.originOrderId,
      originRecommendationId: entity.originRecommendationId,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
