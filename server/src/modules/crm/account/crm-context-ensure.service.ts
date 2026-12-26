/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 询盘客户上下文按需懒补建服务（CrmContextEnsureService）：幂等激活公共邮箱个人买家单与旧站历史导入询盘
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CRM_ACCOUNT_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_CUSTOMER_TIER,
  CRM_IDENTITY_TYPE,
  CRM_OPPORTUNITY_STAGE,
} from '../crm.constants'
import { generateBizNo, normalizePhoneValue, parseEmailIdentity } from '../crm.utils'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactIdentityEntity } from '../entities/crm-contact-identity.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmErrorCode } from '../error-codes'

export interface EnsureInquiryCrmContextOptions {
  preferredCompanyName?: string | null
}

export interface EnsuredInquiryCrmContext {
  inquiry: CrmInquiryEntity
  account: CrmAccountEntity
  contact: CrmContactEntity
  opportunity: CrmOpportunityEntity
}

@Injectable()
export class CrmContextEnsureService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  /**
   * 幂等确保询盘关联的联系人、客户主档与采购商机三元组完整：
   * 1. 先经 SiteScopeService 校验当前操作人对询盘的记录/站点访问权限
   * 2. 缺失 contactId / accountId / opportunityId 时在同一事务内自动补建并回写询盘
   * 3. 个人或公共邮箱未填公司名时使用 `${fullName} (个人/待补公司)` 且强制 `emailDomain = null`
   */
  async ensureInquiryCrmContext(
    inquiryId: string,
    userId: string,
    opts?: EnsureInquiryCrmContextOptions,
    manager?: EntityManager,
  ): Promise<EnsuredInquiryCrmContext> {
    if (!manager) {
      return this.dataSource.transaction(txManager =>
        this.ensureInquiryCrmContext(inquiryId, userId, opts, txManager),
      )
    }

    const txInquiryRepo = manager.getRepository(CrmInquiryEntity)
    const txAccountRepo = manager.getRepository(CrmAccountEntity)
    const txContactRepo = manager.getRepository(CrmContactEntity)
    const txIdentityRepo = manager.getRepository(CrmContactIdentityEntity)
    const txOppRepo = manager.getRepository(CrmOpportunityEntity)
    const txLogRepo = manager.getRepository(CrmActivityLogEntity)

    const inquiry = await txInquiryRepo.findOne({
      where: { id: inquiryId },
      lock: { mode: 'pessimistic_write' },
    })
    if (!inquiry) {
      throw businessError(CrmErrorCode.INQUIRY_NOT_EXISTS.message, {
        code: CrmErrorCode.INQUIRY_NOT_EXISTS,
      })
    }

    if (
      !inquiry.ownerId
      && inquiry.assignmentStatus !== CRM_ASSIGNMENT_STATUS.DISPUTED
      && typeof this.siteScopeService.assertSiteAccess === 'function'
    ) {
      await this.siteScopeService.assertSiteAccess(userId, inquiry.siteId)
    }

    await this.siteScopeService.assertRecordAccess(
      userId,
      {
        siteId: inquiry.siteId,
        ownerId: inquiry.ownerId ?? (inquiry.assignmentStatus !== CRM_ASSIGNMENT_STATUS.DISPUTED ? userId : null),
        creatorId: inquiry.creator,
      },
      manager,
    )

    const now = new Date()
    const effectiveOwnerId = inquiry.ownerId ?? userId
    const extracted = this.extractSubmittedContactInfo(inquiry)
    const emailInfo = parseEmailIdentity(extracted.email)
    const normalizedPhone = normalizePhoneValue(extracted.phone)
    const normalizedWhatsapp = normalizePhoneValue(extracted.whatsapp)

    let createdAnything = false

    // 1. 确保联系人与渠道身份存在
    let contact = inquiry.contactId
      ? await txContactRepo.findOne({ where: { id: inquiry.contactId } })
      : null

    contact ??= await this.findReusableContact(txContactRepo, txIdentityRepo, txAccountRepo, {
      siteId: inquiry.siteId,
      effectiveOwnerId,
      email: emailInfo.isSharedMailbox ? null : emailInfo.email,
      whatsapp: normalizedWhatsapp,
      phone: normalizedPhone,
    })

    if (!contact) {
      const fullName = (extracted.fullName ?? emailInfo.localPart ?? '独立站访客').slice(0, 120)
      const inqLocale = inquiry.locale.trim()
      contact = await txContactRepo.save(
        txContactRepo.create({
          accountId: inquiry.accountId ?? null,
          fullName,
          jobTitle: null,
          primaryEmail: emailInfo.email,
          phone: normalizedPhone,
          locale: inqLocale ? inqLocale : 'en',
          ownerId: effectiveOwnerId,
          isPrimary: true,
        }),
      )
      createdAnything = true
    }

    await this.ensureContactIdentities(txIdentityRepo, contact.id, {
      emailInfo,
      phone: normalizedPhone,
      whatsapp: normalizedWhatsapp,
    })

    // 2. 确保客户公司主档存在
    let account: CrmAccountEntity | null = null
    if (inquiry.accountId)
      account = await txAccountRepo.findOne({ where: { id: inquiry.accountId } })
    else if (contact.accountId)
      account = await txAccountRepo.findOne({ where: { id: contact.accountId } })

    if (account?.status === CRM_ACCOUNT_STATUS.MERGED_ARCHIVED && account.mergedIntoId)
      account = await txAccountRepo.findOne({ where: { id: account.mergedIntoId } })

    const trimmedPreferred = opts?.preferredCompanyName?.trim()
    const preferredName = trimmedPreferred && trimmedPreferred.length > 0 ? trimmedPreferred : null
    if (!account) {
      const explicitCompany = preferredName ?? extracted.companyName
      const companyName = (explicitCompany ?? `${contact.fullName} (个人/待补公司)`).slice(0, 180)
      const emailDomain = explicitCompany ? emailInfo.corporateDomain : null

      account = await txAccountRepo.save(
        txAccountRepo.create({
          accountNo: generateBizNo('ACC', now),
          companyName,
          countryCode: inquiry.countryCode,
          emailDomain,
          website: null,
          ownerId: effectiveOwnerId,
          primarySiteId: inquiry.siteId,
          status: CRM_ACCOUNT_STATUS.ACTIVE,
          mergedIntoId: null,
          customerTier: CRM_CUSTOMER_TIER.UNRATED,
          tags: [],
          industry: null,
          aiProfileSummary: null,
        }),
      )
      createdAnything = true
    }
    else if (preferredName && account.companyName.endsWith('(个人/待补公司)')) {
      account.companyName = preferredName.slice(0, 180)
      account = await txAccountRepo.save(account)
    }

    if (contact.accountId !== account.id || (!contact.ownerId && effectiveOwnerId)) {
      contact.accountId = account.id
      contact.ownerId ??= effectiveOwnerId
      contact = await txContactRepo.save(contact)
    }

    // 3. 确保商机存在且与客户/联系人对齐
    let opportunity = inquiry.opportunityId
      ? await txOppRepo.findOne({ where: { id: inquiry.opportunityId } })
      : null

    if (!opportunity) {
      const oppTitle = `${account.companyName} 采购咨询`.slice(0, 180)
      opportunity = await txOppRepo.save(
        txOppRepo.create({
          oppNo: generateBizNo('OPP', now),
          title: oppTitle,
          accountId: account.id,
          primaryContactId: contact.id,
          originSiteId: inquiry.siteId,
          ownerId: effectiveOwnerId,
          stage: CRM_OPPORTUNITY_STAGE.NEW,
          currency: 'USD',
        }),
      )
      createdAnything = true
    }
    else if (
      opportunity.accountId !== account.id
      || !opportunity.primaryContactId
      || (!opportunity.ownerId && effectiveOwnerId)
    ) {
      opportunity.accountId = account.id
      opportunity.primaryContactId ??= contact.id
      opportunity.ownerId ??= effectiveOwnerId
      opportunity = await txOppRepo.save(opportunity)
    }

    // 4. 回写询盘关联键（无主历史单顺带归属当前激活操作人）
    let inquiryDirty = false
    if (inquiry.accountId !== account.id) {
      inquiry.accountId = account.id
      inquiryDirty = true
    }
    if (inquiry.contactId !== contact.id) {
      inquiry.contactId = contact.id
      inquiryDirty = true
    }
    if (inquiry.opportunityId !== opportunity.id) {
      inquiry.opportunityId = opportunity.id
      inquiryDirty = true
    }
    if (!inquiry.ownerId && effectiveOwnerId) {
      inquiry.ownerId = effectiveOwnerId
      if (inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.UNASSIGNED) {
        inquiry.assignmentStatus = CRM_ASSIGNMENT_STATUS.ACCEPTED
        inquiry.acceptedAt ??= now
      }
      inquiryDirty = true
    }

    const savedInquiry = inquiryDirty ? await txInquiryRepo.save(inquiry) : inquiry

    if (createdAnything || inquiryDirty) {
      await txLogRepo.save(
        txLogRepo.create({
          accountId: account.id,
          opportunityId: opportunity.id,
          inquiryId: savedInquiry.id,
          actorId: userId,
          activityType: 'INQUIRY_CONTEXT_ENSURED',
          summary: `补建并激活询盘 ${savedInquiry.inquiryNo} 关联客户档案（${account.companyName}）`,
          metadata: {
            accountId: account.id,
            contactId: contact.id,
            opportunityId: opportunity.id,
          },
          occurredAt: now,
        }),
      )
    }

    return {
      inquiry: savedInquiry,
      account,
      contact,
      opportunity,
    }
  }

  private extractSubmittedContactInfo(inquiry: CrmInquiryEntity): {
    fullName: string | null
    email: string | null
    phone: string | null
    whatsapp: string | null
    companyName: string | null
  } {
    const snapshot: Record<string, unknown> = inquiry.sourceSnapshot ?? {}
    const submitted = (
      typeof snapshot.submittedContact === 'object' && snapshot.submittedContact !== null
        ? snapshot.submittedContact
        : {}
    ) as Record<string, unknown>

    const pickString = (...values: unknown[]): string | null => {
      for (const val of values) {
        if (typeof val === 'string' && val.trim())
          return val.trim()
      }
      return null
    }

    return {
      fullName: pickString(submitted.fullName, snapshot.buyerName, snapshot.fullName, snapshot.name),
      email: pickString(submitted.email, snapshot.buyerEmail, snapshot.email),
      phone: pickString(submitted.phone, snapshot.buyerPhone, snapshot.phone),
      whatsapp: pickString(submitted.whatsapp, snapshot.buyerWhatsapp, snapshot.whatsapp),
      companyName: pickString(submitted.companyName, snapshot.buyerCompany, snapshot.companyName, snapshot.company),
    }
  }

  private async findReusableContact(
    txContactRepo: Repository<CrmContactEntity>,
    txIdentityRepo: Repository<CrmContactIdentityEntity>,
    txAccountRepo: Repository<CrmAccountEntity>,
    params: {
      siteId: string
      effectiveOwnerId: string
      email: string | null
      whatsapp: string | null
      phone: string | null
    },
  ): Promise<CrmContactEntity | null> {
    const candidates: { identityType: number, identityValue: string }[] = []
    if (params.email)
      candidates.push({ identityType: CRM_IDENTITY_TYPE.EMAIL, identityValue: params.email })
    if (params.whatsapp)
      candidates.push({ identityType: CRM_IDENTITY_TYPE.WHATSAPP, identityValue: params.whatsapp })
    if (params.phone)
      candidates.push({ identityType: CRM_IDENTITY_TYPE.PHONE, identityValue: params.phone })

    for (const item of candidates) {
      const hit = await txIdentityRepo.findOne({
        where: {
          identityType: item.identityType,
          identityValue: item.identityValue,
          isSharedMailbox: false,
        },
      })
      if (!hit)
        continue

      const contact = await txContactRepo.findOne({ where: { id: hit.contactId } })
      if (!contact)
        continue

      if (!contact.accountId)
        return contact

      const acc = await txAccountRepo.findOne({ where: { id: contact.accountId } })
      if (acc && (!acc.ownerId || acc.ownerId === params.effectiveOwnerId || acc.primarySiteId === params.siteId))
        return contact
    }

    return null
  }

  private async ensureContactIdentities(
    txIdentityRepo: Repository<CrmContactIdentityEntity>,
    contactId: string,
    params: {
      emailInfo: ReturnType<typeof parseEmailIdentity>
      phone: string | null
      whatsapp: string | null
    },
  ): Promise<void> {
    const items: { identityType: number, identityValue: string, isSharedMailbox: boolean }[] = []
    if (params.emailInfo.email) {
      items.push({
        identityType: CRM_IDENTITY_TYPE.EMAIL,
        identityValue: params.emailInfo.email,
        isSharedMailbox: params.emailInfo.isSharedMailbox,
      })
    }
    if (params.whatsapp) {
      items.push({
        identityType: CRM_IDENTITY_TYPE.WHATSAPP,
        identityValue: params.whatsapp,
        isSharedMailbox: false,
      })
    }
    if (params.phone) {
      items.push({
        identityType: CRM_IDENTITY_TYPE.PHONE,
        identityValue: params.phone,
        isSharedMailbox: false,
      })
    }

    for (const item of items) {
      const existing = await txIdentityRepo.findOne({
        where: {
          identityType: item.identityType,
          identityValue: item.identityValue,
        },
      })
      if (!existing) {
        await txIdentityRepo.save(
          txIdentityRepo.create({
            contactId,
            identityType: item.identityType,
            identityValue: item.identityValue,
            isSharedMailbox: item.isSharedMailbox,
            verified: false,
          }),
        )
      }
    }
  }
}
