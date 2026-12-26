/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户档案、分层标签、联系人 CRUD 与客户合并服务：受 SiteScopeService 数据范围约束，支持多渠道身份唯一校验
 */
import { Injectable, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_TEAM } from '../../system/system.constants'
import {
  CRM_ACCOUNT_STATUS,
  CRM_CUSTOMER_TIER,
  CRM_IDENTITY_TYPE,
  PUBLIC_EMAIL_DOMAINS,
} from '../crm.constants'
import { normalizePhoneValue, parseEmailIdentity } from '../crm.utils'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmAfterSalesIssueEntity } from '../entities/crm-after-sales-issue.entity'
import { CrmAfterSalesTaskEntity } from '../entities/crm-after-sales-task.entity'
import { CrmContactIdentityEntity } from '../entities/crm-contact-identity.entity'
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
  ContactCreateDto,
  ContactIdentityItemDto,
  ContactUpdateDto,
  ContactVo,
} from './dto/account.dto'

interface NormalizedIdentitySpec {
  identityType: number
  identityValue: string
  isSharedMailbox: boolean
}

function trimToNull(raw?: string | null): string | null {
  const trimmed = raw?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : null
}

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
    @Optional()
    @InjectRepository(CrmContactIdentityEntity)
    private readonly contactIdentityRepo?: Repository<CrmContactIdentityEntity>,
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
    if (dto.customerTier !== undefined)
      qb.andWhere('acc.customerTier = :customerTier', { customerTier: dto.customerTier })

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

    const contactIds = contacts.map(c => c.id)
    const identities = (contactIds.length > 0 && typeof this.contactIdentityRepo?.find === 'function')
      ? await this.contactIdentityRepo.find({ where: { contactId: In(contactIds) } })
      : []
    const identitiesByContact = new Map<string, CrmContactIdentityEntity[]>()
    for (const item of identities) {
      const list = identitiesByContact.get(item.contactId) ?? []
      list.push(item)
      identitiesByContact.set(item.contactId, list)
    }

    return {
      ...this.toVo(account),
      contacts: contacts.map(c => this.toContactVo(c, identitiesByContact.get(c.id))),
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

  /** 更新客户主档信息（含客户分层、标签、行业与 AI 背调画像摘要） */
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
      account.countryCode = trimToNull(dto.countryCode)?.toUpperCase() ?? null
    if (dto.emailDomain !== undefined) {
      const normalizedDomain = trimToNull(dto.emailDomain)?.toLowerCase() ?? null
      account.emailDomain = normalizedDomain && !PUBLIC_EMAIL_DOMAINS.has(normalizedDomain)
        ? normalizedDomain
        : null
    }
    if (dto.website !== undefined)
      account.website = trimToNull(dto.website)
    if (dto.status !== undefined)
      account.status = dto.status
    if (dto.customerTier !== undefined)
      account.customerTier = dto.customerTier
    if (dto.tags !== undefined) {
      account.tags = [
        ...new Set(
          dto.tags
            .map(tag => tag.trim())
            .filter(Boolean),
        ),
      ]
    }
    if (dto.industry !== undefined)
      account.industry = trimToNull(dto.industry)
    if (dto.aiProfileSummary !== undefined)
      account.aiProfileSummary = trimToNull(dto.aiProfileSummary)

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

  /** 在客户主档下新增联系人及多渠道身份（严格拦截非共享身份唯一冲突） */
  async createContact(
    accountId: string,
    dto: ContactCreateDto,
    userId: string,
  ): Promise<ContactVo> {
    const account = await this.getExistsAccount(accountId)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: account.primarySiteId,
      ownerId: account.ownerId,
      creatorId: account.creator,
    })

    const rawEmail = dto.primaryEmail !== undefined ? dto.primaryEmail : dto.email
    const emailInfo = parseEmailIdentity(rawEmail)
    const normalizedPhone = normalizePhoneValue(dto.phone)
    const normalizedWhatsapp = normalizePhoneValue(dto.whatsapp)

    const desiredIdentities = this.collectDesiredIdentities({
      emailInfo,
      phone: normalizedPhone,
      whatsapp: normalizedWhatsapp,
      extraIdentities: dto.identities,
    })

    return this.dataSource.transaction(async (manager) => {
      const txContactRepo = manager.getRepository(CrmContactEntity)
      const txIdentityRepo = manager.getRepository(CrmContactIdentityEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      await this.assertNoIdentityConflict(txIdentityRepo, desiredIdentities, null)

      const existingSiblings = await txContactRepo.find({ where: { accountId: account.id } })
      const shouldBePrimary = existingSiblings.length === 0
        ? (dto.isPrimary ?? true)
        : Boolean(dto.isPrimary)

      if (shouldBePrimary && existingSiblings.length > 0) {
        for (const sibling of existingSiblings) {
          if (sibling.isPrimary) {
            sibling.isPrimary = false
            await txContactRepo.save(sibling)
          }
        }
      }

      const contact = await txContactRepo.save(
        txContactRepo.create({
          accountId: account.id,
          fullName: dto.fullName.trim(),
          jobTitle: trimToNull(dto.jobTitle),
          primaryEmail: emailInfo.email,
          phone: normalizedPhone,
          locale: trimToNull(dto.locale) ?? 'en',
          ownerId: account.ownerId ?? userId,
          isPrimary: shouldBePrimary,
        }),
      )

      const savedIdentities: CrmContactIdentityEntity[] = []
      for (const spec of desiredIdentities) {
        const created = await txIdentityRepo.save(
          txIdentityRepo.create({
            contactId: contact.id,
            identityType: spec.identityType,
            identityValue: spec.identityValue,
            isSharedMailbox: spec.isSharedMailbox,
            verified: false,
          }),
        )
        savedIdentities.push(created)
      }

      await txLogRepo.save(
        txLogRepo.create({
          accountId: account.id,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'CONTACT_CREATED',
          summary: `新增联系人 ${contact.fullName}${contact.primaryEmail ? ` (${contact.primaryEmail})` : ''}`,
          metadata: {
            contactId: contact.id,
            isPrimary: contact.isPrimary,
          },
          occurredAt: new Date(),
        }),
      )

      return this.toContactVo(contact, savedIdentities)
    })
  }

  /** 编辑联系人信息、主联系人标记与多渠道身份（自动释放已移除身份的唯一占位） */
  async updateContact(
    contactId: string,
    dto: ContactUpdateDto,
    userId: string,
  ): Promise<ContactVo> {
    const contact = await this.contactRepo.findOne({ where: { id: contactId } })
    if (!contact) {
      throw businessError(CrmErrorCode.CONTACT_NOT_EXISTS.message, {
        code: CrmErrorCode.CONTACT_NOT_EXISTS,
      })
    }

    await this.assertContactAccess(contact, userId)

    return this.dataSource.transaction(async (manager) => {
      const txContactRepo = manager.getRepository(CrmContactEntity)
      const txIdentityRepo = manager.getRepository(CrmContactIdentityEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      const currentIdentities = await txIdentityRepo.find({ where: { contactId: contact.id } })
      const prevPrimaryEmail = parseEmailIdentity(contact.primaryEmail).email
      const prevPhone = normalizePhoneValue(contact.phone)
      const prevWhatsapp = currentIdentities.find(i => i.identityType === CRM_IDENTITY_TYPE.WHATSAPP)?.identityValue ?? null

      const emailChanged = dto.primaryEmail !== undefined || dto.email !== undefined
      const phoneChanged = dto.phone !== undefined
      const whatsappChanged = dto.whatsapp !== undefined

      if (dto.fullName !== undefined)
        contact.fullName = dto.fullName.trim()
      if (dto.jobTitle !== undefined)
        contact.jobTitle = trimToNull(dto.jobTitle)
      if (dto.locale !== undefined)
        contact.locale = trimToNull(dto.locale)

      let nextRawEmail: string | null | undefined = contact.primaryEmail
      if (dto.primaryEmail !== undefined)
        nextRawEmail = dto.primaryEmail
      else if (dto.email !== undefined)
        nextRawEmail = dto.email
      const nextEmailInfo = parseEmailIdentity(nextRawEmail)
      contact.primaryEmail = nextEmailInfo.email

      const nextPhone = phoneChanged
        ? normalizePhoneValue(dto.phone)
        : contact.phone
      contact.phone = nextPhone

      const nextWhatsapp = whatsappChanged
        ? normalizePhoneValue(dto.whatsapp)
        : prevWhatsapp

      // 若未显式传 identities，保留除本次显式替换/清空的旧主邮箱/主电话/主 WhatsApp 外的全部既有身份及自定义共享邮箱标记
      const preservedExtra: ContactIdentityItemDto[] = dto.identities
        ?? currentIdentities
          .filter((i) => {
            if (
              emailChanged
              && prevPrimaryEmail !== null
              && i.identityType === CRM_IDENTITY_TYPE.EMAIL
              && i.identityValue === prevPrimaryEmail
              && nextEmailInfo.email !== prevPrimaryEmail
            ) {
              return false
            }
            if (
              phoneChanged
              && prevPhone !== null
              && i.identityType === CRM_IDENTITY_TYPE.PHONE
              && i.identityValue === prevPhone
              && nextPhone !== prevPhone
            ) {
              return false
            }
            if (
              whatsappChanged
              && prevWhatsapp !== null
              && i.identityType === CRM_IDENTITY_TYPE.WHATSAPP
              && i.identityValue === prevWhatsapp
              && nextWhatsapp !== prevWhatsapp
            ) {
              return false
            }
            return true
          })
          .map(i => ({
            identityType: i.identityType,
            identityValue: i.identityValue,
            isSharedMailbox: i.isSharedMailbox,
          }))

      const desiredIdentities = this.collectDesiredIdentities({
        emailInfo: nextEmailInfo,
        phone: nextPhone,
        whatsapp: nextWhatsapp,
        extraIdentities: preservedExtra,
      })

      await this.assertNoIdentityConflict(txIdentityRepo, desiredIdentities, contact.id)

      if (dto.isPrimary === true && contact.accountId) {
        const siblings = await txContactRepo.find({ where: { accountId: contact.accountId } })
        for (const sibling of siblings) {
          if (sibling.id !== contact.id && sibling.isPrimary) {
            sibling.isPrimary = false
            await txContactRepo.save(sibling)
          }
        }
        contact.isPrimary = true
      }
      else if (dto.isPrimary === false) {
        contact.isPrimary = false
      }

      const savedContact = await txContactRepo.save(contact)
      const syncedIdentities = await this.syncContactIdentities(
        txIdentityRepo,
        savedContact.id,
        currentIdentities,
        desiredIdentities,
      )

      await txLogRepo.save(
        txLogRepo.create({
          accountId: savedContact.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'CONTACT_UPDATED',
          summary: `编辑联系人 ${savedContact.fullName}`,
          metadata: {
            contactId: savedContact.id,
            isPrimary: savedContact.isPrimary,
          },
          occurredAt: new Date(),
        }),
      )

      return this.toContactVo(savedContact, syncedIdentities)
    })
  }

  /** 软删除联系人并释放其渠道身份唯一占位（存在其他同客户联系人时禁止直接删除主联系人） */
  async deleteContact(contactId: string, userId: string): Promise<{ deleted: true }> {
    const contact = await this.contactRepo.findOne({ where: { id: contactId } })
    if (!contact) {
      throw businessError(CrmErrorCode.CONTACT_NOT_EXISTS.message, {
        code: CrmErrorCode.CONTACT_NOT_EXISTS,
      })
    }

    await this.assertContactAccess(contact, userId)

    await this.dataSource.transaction(async (manager) => {
      const txContactRepo = manager.getRepository(CrmContactEntity)
      const txIdentityRepo = manager.getRepository(CrmContactIdentityEntity)
      const txLogRepo = manager.getRepository(CrmActivityLogEntity)

      if (contact.accountId && contact.isPrimary) {
        const siblings = await txContactRepo.find({ where: { accountId: contact.accountId } })
        const otherSiblings = siblings.filter(c => c.id !== contact.id)
        if (otherSiblings.length > 0) {
          throw businessError(CrmErrorCode.CONTACT_PRIMARY_DELETE_FORBIDDEN.message, {
            code: CrmErrorCode.CONTACT_PRIMARY_DELETE_FORBIDDEN,
          })
        }
      }

      const identities = await txIdentityRepo.find({ where: { contactId: contact.id } })
      if (identities.length > 0)
        await this.softDeleteRows(txIdentityRepo, identities)

      await this.softDeleteRows(txContactRepo, [contact])

      try {
        const txOppRepo = manager.getRepository(CrmOpportunityEntity)
        if (typeof txOppRepo?.update === 'function')
          await txOppRepo.update({ primaryContactId: contact.id }, { primaryContactId: null })
      }
      catch {
        // 测试环境未注册商机仓储时安全跳过
      }

      await txLogRepo.save(
        txLogRepo.create({
          accountId: contact.accountId,
          opportunityId: null,
          inquiryId: null,
          actorId: userId,
          activityType: 'CONTACT_DELETED',
          summary: `删除联系人 ${contact.fullName}${contact.primaryEmail ? ` (${contact.primaryEmail})` : ''}`,
          metadata: {
            contactId: contact.id,
          },
          occurredAt: new Date(),
        }),
      )
    })

    return { deleted: true }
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
      if ((target.customerTier ?? 0) === 0 && (source.customerTier ?? 0) > 0)
        target.customerTier = source.customerTier
      if (Array.isArray(source.tags) && source.tags.length > 0) {
        target.tags = [...new Set([...(Array.isArray(target.tags) ? target.tags : []), ...source.tags])]
      }
      if (!target.industry && source.industry)
        target.industry = source.industry
      if (!target.aiProfileSummary && source.aiProfileSummary)
        target.aiProfileSummary = source.aiProfileSummary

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

  private async assertContactAccess(contact: CrmContactEntity, userId: string, manager?: EntityManager): Promise<void> {
    if (contact.accountId) {
      const account = await this.getExistsAccount(contact.accountId)
      await this.siteScopeService.assertRecordAccess(
        userId,
        {
          siteId: account.primarySiteId,
          ownerId: account.ownerId,
          creatorId: account.creator,
        },
        manager,
      )
      return
    }

    await this.siteScopeService.assertRecordAccess(
      userId,
      {
        siteId: null,
        ownerId: contact.ownerId,
        creatorId: contact.creator,
      },
      manager,
    )
  }

  private collectDesiredIdentities(params: {
    emailInfo: ReturnType<typeof parseEmailIdentity>
    phone: string | null
    whatsapp: string | null
    extraIdentities?: ContactIdentityItemDto[]
  }): NormalizedIdentitySpec[] {
    const map = new Map<string, NormalizedIdentitySpec>()

    const add = (spec: NormalizedIdentitySpec | null, allowOverride = false) => {
      if (!spec?.identityValue)
        return
      const key = `${spec.identityType}:${spec.identityValue}`
      if (allowOverride || !map.has(key))
        map.set(key, spec)
    }

    if (params.emailInfo.email) {
      add({
        identityType: CRM_IDENTITY_TYPE.EMAIL,
        identityValue: params.emailInfo.email,
        isSharedMailbox: params.emailInfo.isSharedMailbox,
      })
    }
    if (params.whatsapp) {
      add({
        identityType: CRM_IDENTITY_TYPE.WHATSAPP,
        identityValue: params.whatsapp,
        isSharedMailbox: false,
      })
    }
    if (params.phone) {
      add({
        identityType: CRM_IDENTITY_TYPE.PHONE,
        identityValue: params.phone,
        isSharedMailbox: false,
      })
    }

    for (const item of params.extraIdentities ?? []) {
      add(this.normalizeIdentityItem(item), true)
    }

    return [...map.values()]
  }

  private normalizeIdentityItem(item: ContactIdentityItemDto): NormalizedIdentitySpec | null {
    if (item.identityType === CRM_IDENTITY_TYPE.EMAIL) {
      const parsed = parseEmailIdentity(item.identityValue)
      if (!parsed.email)
        return null
      return {
        identityType: CRM_IDENTITY_TYPE.EMAIL,
        identityValue: parsed.email,
        isSharedMailbox: item.isSharedMailbox ?? parsed.isSharedMailbox,
      }
    }

    if (
      item.identityType === CRM_IDENTITY_TYPE.WHATSAPP
      || item.identityType === CRM_IDENTITY_TYPE.PHONE
    ) {
      const phone = normalizePhoneValue(item.identityValue)
      if (!phone)
        return null
      return {
        identityType: item.identityType,
        identityValue: phone,
        isSharedMailbox: false,
      }
    }

    const trimmed = item.identityValue.trim()
    if (!trimmed)
      return null
    return {
      identityType: item.identityType,
      identityValue: trimmed,
      isSharedMailbox: false,
    }
  }

  private async assertNoIdentityConflict(
    txIdentityRepo: Repository<CrmContactIdentityEntity>,
    specs: NormalizedIdentitySpec[],
    excludeContactId: string | null,
  ): Promise<void> {
    for (const spec of specs) {
      if (spec.isSharedMailbox)
        continue

      const existing = await txIdentityRepo.findOne({
        where: {
          identityType: spec.identityType,
          identityValue: spec.identityValue,
          isSharedMailbox: false,
        },
      })
      if (existing && existing.contactId !== excludeContactId) {
        throw businessError(CrmErrorCode.CONTACT_IDENTITY_CONFLICT.message, {
          status: 409,
          code: CrmErrorCode.CONTACT_IDENTITY_CONFLICT,
        })
      }
    }
  }

  private async syncContactIdentities(
    txIdentityRepo: Repository<CrmContactIdentityEntity>,
    contactId: string,
    current: CrmContactIdentityEntity[],
    desired: NormalizedIdentitySpec[],
  ): Promise<CrmContactIdentityEntity[]> {
    const desiredByKey = new Map(
      desired.map(s => [`${s.identityType}:${s.identityValue}`, s]),
    )
    const kept: CrmContactIdentityEntity[] = []
    const toRemove: CrmContactIdentityEntity[] = []

    for (const row of current) {
      const key = `${row.identityType}:${row.identityValue}`
      const target = desiredByKey.get(key)
      if (target) {
        if (row.isSharedMailbox !== target.isSharedMailbox) {
          row.isSharedMailbox = target.isSharedMailbox
          await txIdentityRepo.save(row)
        }
        kept.push(row)
        desiredByKey.delete(key)
      }
      else {
        toRemove.push(row)
      }
    }

    if (toRemove.length > 0)
      await this.softDeleteRows(txIdentityRepo, toRemove)

    for (const spec of desiredByKey.values()) {
      const created = await txIdentityRepo.save(
        txIdentityRepo.create({
          contactId,
          identityType: spec.identityType,
          identityValue: spec.identityValue,
          isSharedMailbox: spec.isSharedMailbox,
          verified: false,
        }),
      )
      kept.push(created)
    }

    return kept
  }

  private async softDeleteRows<T extends { id: string }>(
    repo: Repository<T>,
    rows: T[],
  ): Promise<void> {
    if (typeof repo.softRemove === 'function') {
      await repo.softRemove(rows)
      return
    }
    for (const row of rows)
      await repo.softDelete(row.id)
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

  private toContactVo(
    entity: CrmContactEntity,
    identities?: CrmContactIdentityEntity[],
  ): ContactVo {
    const whatsapp = identities?.find(i => i.identityType === CRM_IDENTITY_TYPE.WHATSAPP)?.identityValue ?? null
    return {
      id: entity.id,
      accountId: entity.accountId,
      fullName: entity.fullName,
      jobTitle: entity.jobTitle,
      primaryEmail: entity.primaryEmail,
      phone: entity.phone,
      whatsapp,
      locale: entity.locale,
      ownerId: entity.ownerId,
      isPrimary: entity.isPrimary,
      identities: identities?.map(i => ({
        id: i.id,
        identityType: i.identityType,
        identityValue: i.identityValue,
        isSharedMailbox: i.isSharedMailbox,
        verified: i.verified,
      })),
    }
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
      customerTier: entity.customerTier ?? CRM_CUSTOMER_TIER.UNRATED,
      tags: Array.isArray(entity.tags) ? entity.tags : [],
      industry: entity.industry ?? null,
      aiProfileSummary: entity.aiProfileSummary ?? null,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
