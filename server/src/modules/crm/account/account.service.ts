/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户档案与客户合并服务：受 SiteScopeService 数据范围约束，支持完整时间线与合并审计
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_TEAM } from '../../system/system.constants'
import { CRM_ACCOUNT_STATUS } from '../crm.constants'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmAfterSalesIssueEntity } from '../entities/crm-after-sales-issue.entity'
import { CrmAfterSalesTaskEntity } from '../entities/crm-after-sales-task.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmRecommendationTaskEntity } from '../entities/crm-recommendation-task.entity'
import { CrmRepurchaseAttributionEntity } from '../entities/crm-repurchase-attribution.entity'
import { CrmErrorCode } from '../error-codes'
import type {
  AccountDetailVo,
  AccountMergeDto,
  AccountPageDto,
  AccountUpdateDto,
  AccountVo,
} from './dto/account.dto'

@Injectable()
export class CrmAccountService {
  constructor(
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo: Repository<CrmAccountEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepo: Repository<CrmContactEntity>,
    @InjectRepository(CrmActivityLogEntity)
    private readonly activityLogRepo: Repository<CrmActivityLogEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  /** 分页查询客户主档（受 SiteScopeService 范围过滤） */
  async getPage(dto: AccountPageDto, userId: string): Promise<PageResult<AccountVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
      })
    }

    if (dto.siteId)
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const qb = this.accountRepo
      .createQueryBuilder('acc')
      .orderBy('acc.updateTime', 'DESC')

    if (!scope.isAllScope) {
      if (scope.allowedSiteIds !== 'ALL') {
        if (scope.allowedSiteIds.length === 0)
          return { list: [], total: 0 }
        qb.andWhere('acc.primarySiteId IN (:...allowedSites)', { allowedSites: scope.allowedSiteIds })
      }
      if (scope.effectiveScope === DATA_SCOPE_TEAM) {
        const teamIds = scope.teamUserIds === 'ALL' ? [userId] : scope.teamUserIds
        qb.andWhere('acc.ownerId IN (:...teamIds)', { teamIds })
      }
      else if (scope.effectiveScope === DATA_SCOPE_SELF) {
        qb.andWhere('acc.ownerId = :userId', { userId })
      }
    }

    if (dto.siteId)
      qb.andWhere('acc.primarySiteId = :siteId', { siteId: dto.siteId })
    if (dto.ownerId)
      qb.andWhere('acc.ownerId = :ownerId', { ownerId: dto.ownerId })
    if (dto.status !== undefined)
      qb.andWhere('acc.status = :status', { status: dto.status })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere(
        '(acc.accountNo ILIKE :kw OR acc.companyName ILIKE :kw OR acc.emailDomain ILIKE :kw)',
        { kw: `%${keyword}%` },
      )
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(acc => this.toVo(acc)),
      total,
    }
  }

  /** 查看客户详情与完整活动时间线 */
  async getDetail(id: string, userId: string): Promise<AccountDetailVo> {
    const account = await this.getExistsAccount(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: account.primarySiteId,
      ownerId: account.ownerId,
      creatorId: account.creator,
    })

    const [contacts, logs] = await Promise.all([
      this.contactRepo.find({
        where: { accountId: account.id },
        order: { isPrimary: 'DESC', createTime: 'ASC' },
      }),
      this.activityLogRepo.find({
        where: { accountId: account.id },
        order: { occurredAt: 'DESC' },
        take: 100,
      }),
    ])

    return {
      ...this.toVo(account),
      contacts: contacts.map(c => ({
        id: c.id,
        accountId: c.accountId,
        fullName: c.fullName,
        jobTitle: c.jobTitle,
        primaryEmail: c.primaryEmail,
        phone: c.phone,
        locale: c.locale,
        ownerId: c.ownerId,
        isPrimary: c.isPrimary,
      })),
      timeline: logs.map(l => ({
        id: l.id,
        accountId: l.accountId,
        opportunityId: l.opportunityId,
        inquiryId: l.inquiryId,
        actorId: l.actorId,
        activityType: l.activityType,
        summary: l.summary,
        metadata: l.metadata ?? {},
        occurredAt: l.occurredAt,
      })),
    }
  }

  /** 更新客户主档信息 */
  async update(id: string, dto: AccountUpdateDto, userId: string): Promise<AccountVo> {
    const account = await this.getExistsAccount(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: account.primarySiteId,
      ownerId: account.ownerId,
      creatorId: account.creator,
    })

    if (dto.companyName !== undefined)
      account.companyName = dto.companyName.trim()
    if (dto.countryCode !== undefined)
      account.countryCode = dto.countryCode?.trim().toUpperCase() ?? null
    if (dto.emailDomain !== undefined)
      account.emailDomain = dto.emailDomain?.trim().toLowerCase() ?? null
    if (dto.website !== undefined)
      account.website = dto.website?.trim() ?? null
    if (dto.status !== undefined)
      account.status = dto.status

    const saved = await this.dataSource.transaction(async (manager) => {
      const txAccountRepo = manager.getRepository(CrmAccountEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const updated = await txAccountRepo.save(account)
      await txLogRepo.save(
        txLogRepo.create({
          accountId: updated.id,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'ACCOUNT_UPDATED',
          summary: `更新客户档案 ${updated.accountNo} (${updated.companyName})`,
          metadata: { ...dto },
          occurredAt: new Date(),
        }),
      )
      return updated
    })

    return this.toVo(saved)
  }

  /** 合并重复客户公司并保留审计日志 */
  async mergeAccounts(dto: AccountMergeDto, operatorId: string): Promise<AccountVo> {
    if (dto.sourceAccountId === dto.targetAccountId) {
      throw businessError(CrmErrorCode.ACCOUNT_MERGE_SELF_FORBIDDEN.message, {
        code: CrmErrorCode.ACCOUNT_MERGE_SELF_FORBIDDEN,
      })
    }

    const [source, target] = await Promise.all([
      this.getExistsAccount(dto.sourceAccountId),
      this.getExistsAccount(dto.targetAccountId),
    ])

    await this.siteScopeService.assertRecordAccess(operatorId, {
      siteId: source.primarySiteId,
      ownerId: source.ownerId,
      creatorId: source.creator,
    })
    await this.siteScopeService.assertRecordAccess(operatorId, {
      siteId: target.primarySiteId,
      ownerId: target.ownerId,
      creatorId: target.creator,
    })

    const now = new Date()

    const mergedTarget = await this.dataSource.transaction(async (manager) => {
      const txAccountRepo = manager.getRepository(CrmAccountEntity)
      const txContactRepo = manager.getRepository(CrmContactEntity)
      const txOppRepo = manager.getRepository(CrmOpportunityEntity)
      const txInqRepo = manager.getRepository(CrmInquiryEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)
      const txAfterSalesTaskRepo = manager.getRepository(CrmAfterSalesTaskEntity)
      const txAfterSalesIssueRepo = manager.getRepository(CrmAfterSalesIssueEntity)
      const txRecTaskRepo = manager.getRepository(CrmRecommendationTaskEntity)
      const txRepurchaseRepo = manager.getRepository(CrmRepurchaseAttributionEntity)

      await txContactRepo.update({ accountId: source.id }, { accountId: target.id })
      await txOppRepo.update({ accountId: source.id }, { accountId: target.id })
      await txInqRepo.update({ accountId: source.id }, { accountId: target.id })
      await txLogRepo.update({ accountId: source.id }, { accountId: target.id })
      await txAfterSalesTaskRepo.update({ accountId: source.id }, { accountId: target.id })
      await txAfterSalesIssueRepo.update({ accountId: source.id }, { accountId: target.id })
      await txRecTaskRepo.update({ accountId: source.id }, { accountId: target.id })
      await txRepurchaseRepo.update({ accountId: source.id }, { accountId: target.id })

      source.status = CRM_ACCOUNT_STATUS.MERGED_ARCHIVED
      source.mergedIntoId = target.id
      await txAccountRepo.save(source)

      if (!target.ownerId && source.ownerId)
        target.ownerId = source.ownerId
      if (!target.emailDomain && source.emailDomain)
        target.emailDomain = source.emailDomain
      if (!target.countryCode && source.countryCode)
        target.countryCode = source.countryCode
      const savedTarget = await txAccountRepo.save(target)

      await txLogRepo.save(
        txLogRepo.create({
          accountId: target.id,
          opportunityId: null,
          inquiryId: null,
          actorId: operatorId,
          activityType: 'ACCOUNT_MERGED',
          summary: `将客户 ${source.accountNo} (${source.companyName}) 合并到 ${target.accountNo} (${target.companyName})：${dto.reason.trim()}`,
          metadata: {
            sourceAccountId: source.id,
            sourceAccountNo: source.accountNo,
            targetAccountId: target.id,
            reason: dto.reason.trim(),
          },
          occurredAt: now,
        }),
      )

      return savedTarget
    })

    return this.toVo(mergedTarget)
  }

  private async getExistsAccount(id: string): Promise<CrmAccountEntity> {
    const account = await this.accountRepo.findOne({ where: { id } })
    if (!account) {
      throw businessError(CrmErrorCode.ACCOUNT_NOT_EXISTS.message, {
        code: CrmErrorCode.ACCOUNT_NOT_EXISTS,
      })
    }
    return account
  }

  private toVo(entity: CrmAccountEntity): AccountVo {
    return {
      id: entity.id,
      accountNo: entity.accountNo,
      companyName: entity.companyName,
      countryCode: entity.countryCode,
      emailDomain: entity.emailDomain,
      website: entity.website,
      ownerId: entity.ownerId,
      primarySiteId: entity.primarySiteId,
      status: entity.status,
      mergedIntoId: entity.mergedIntoId,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
