/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 按已有客户归属和邮箱身份幂等接收企业及采购联系人
 */
import { Injectable } from '@nestjs/common'
import { DataSource, type EntityManager, In, QueryFailedError } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { CRM_ACCOUNT_STATUS, CRM_IDENTITY_TYPE } from '../../crm/crm.constants'
import { generateBizNo, parseEmailIdentity } from '../../crm/crm.utils'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CrmContactIdentityEntity } from '../../crm/entities/crm-contact-identity.entity'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CRM_PERMISSION_CODES } from '../../crm/permissions'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'
import { corporateDomain, type Person } from './hunter.client'
import { HunterService, prospectQuery } from './hunter.service'
import type { AcceptDto } from './prospect.dto'
import { HunterJob, Prospect } from './prospect.entity'
import { ProspectService } from './prospect.service'

function conflict(): never {
  throw businessError('客户或邮箱归属存在冲突，请在 CRM 中核对站点、域名与联系人', { status: 409 })
}

@Injectable()
export class ProspectCrmService {
  constructor(
    private readonly db: DataSource,
    private readonly prospects: ProspectService,
    private readonly hunter: HunterService,
    private readonly scope: SiteScopeService,
  ) {}

  async customer(user: string, id: string) {
    const p = await prospectQuery(this.db.manager, id).getOne()
    if (!p?.crmAccountId) throw businessError('尚未关联客户')
    await this.prospects.assertAccess(user, p.siteId, [CRM_PERMISSION_CODES.ACCOUNT_QUERY])
    const account = await this.db.getRepository(CrmAccountEntity).findOneBy({ id: p.crmAccountId })
    if (account?.status !== CRM_ACCOUNT_STATUS.ACTIVE || account.primarySiteId !== p.siteId)
      conflict()
    await this.scope.assertRecordAccess(user, {
      siteId: account.primarySiteId, ownerId: account.ownerId, creatorId: account.creator,
    })
    return { accountId: account.id }
  }

  async accept(user: string, id: string, input: AcceptDto) {
    const p = await this.db.getRepository(Prospect).findOneBy({ id })
    if (!p) throw businessError('潜客不存在')
    const rights: string[] = [
      P.PROSPECT_ACCEPT,
      CRM_PERMISSION_CODES.ACCOUNT_QUERY,
      CRM_PERMISSION_CODES.ACCOUNT_UPDATE,
    ]
    if (input.candidateId) rights.push(P.PROSPECT_HUNTER)
    await this.prospects.assertAccess(user, p.siteId, rights)
    const domain = input.domain?.trim() ? corporateDomain(input.domain) : null
    try {
      return await this.db.transaction(async (m) => {
        const current = await prospectQuery(m, id).setLock('pessimistic_write').getOneOrFail()
        if (current.status === 'ignored' || current.siteId !== p.siteId)
          throw businessError('请先核对潜客归属并恢复已忽略的企业')
        if (current.name.length > 180) throw businessError('企业名称超过 CRM 的 180 字限制，请先核对公司名称')
        if (
          input.candidateId
          && (await m.existsBy(HunterJob, { prospectId: id, state: In(['queued', 'running']) }))
        )
          throw businessError('请等待 Hunter 任务完成')
        const person = input.candidateId
          ? await this.hunter.personForImport(m, current, input.candidateId, domain ?? '')
          : null
        const email = person?.email
        // 按同一顺序锁定跨潜客复用的标识，避免两个采集来源并发创建相同的公司。
        const keys = ['company:' + current.name.trim().toLowerCase()]
        if (domain) keys.push('domain:' + domain)
        if (email) keys.push('email:' + email)
        for (const key of keys.sort())
          await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['prospect-crm:' + key])
        const account = await this.resolveAccount(m, user, current, domain)
        const contact = person ? await this.resolveContact(m, account, person, user) : null
        const first = !current.crmAccountId
        const attach = !!person && !person.joined
        if (first || attach) {
          await m.update(Prospect, id, {
            crmAccountId: account.id,
            crmJoinedAt: current.crmJoinedAt ?? new Date(),
            ...(person ? { hunterSnapshot: this.hunter.markJoined(current, person.id) } : {}),
          })
          await m.save(CrmActivityLogEntity, {
            accountId: account.id,
            actorId: user,
            occurredAt: new Date(),
            activityType: 'prospect.accept',
            summary: person
              ? 'AI 获客中心关联采购联系人，邮箱可投递性已核验，营销许可未确认'
              : 'AI 获客中心关联企业档案',
            metadata: {
              prospectId: id,
              siteId: current.siteId,
              contactId: contact?.id ?? null,
              source: person ? 'Hunter' : 'prospect',
              verifiedOn: person?.verifiedOn ?? null,
            },
          })
        }
        return {
          accountId: account.id,
          accountNo: account.accountNo,
          contactId: contact?.id ?? null,
          existing: !first && !attach,
        }
      })
    }
    catch (e) {
      if (e instanceof QueryFailedError && (e.driverError as { code?: string }).code === '23505') conflict()
      throw e
    }
  }

  private async resolveAccount(m: EntityManager, user: string, p: Prospect, domain: string | null) {
    const repo = m.getRepository(CrmAccountEntity)
    const name = p.name.trim().toLowerCase()
    const qb = repo.createQueryBuilder('a').where('LOWER(TRIM(a.companyName)) = :name', { name })
    if (domain) qb.orWhere('LOWER(a.emailDomain) = :domain', { domain })
    if (p.crmAccountId) qb.orWhere('a.id = :linked', { linked: p.crmAccountId })
    const matches = await qb.orderBy('a.id').setLock('pessimistic_write').getMany()
    if (matches.length > 1) conflict()
    const account = matches[0]
    if (p.crmAccountId && account?.id !== p.crmAccountId) conflict()
    if (account) {
      if (
        account.primarySiteId !== p.siteId
        || account.status !== CRM_ACCOUNT_STATUS.ACTIVE
        || account.mergedIntoId
      )
        conflict()
      await this.scope.assertRecordAccess(
        user,
        { siteId: account.primarySiteId, ownerId: account.ownerId, creatorId: account.creator },
        m,
      )
      if (domain && account.emailDomain && domain !== account.emailDomain.toLowerCase()) conflict()
      if (!p.crmAccountId) {
        // 纯同名不能证明同一主体。只有唯一的企业域名命中才可复用。
        if (!domain || !account.emailDomain) conflict()
        if (
          account.companyName.trim().toLowerCase() !== name
          && name !== domain
          && account.companyName.toLowerCase() !== domain
        )
          conflict()
      }
      if (domain && !account.emailDomain) {
        await repo.update(account.id, { emailDomain: domain })
        account.emailDomain = domain
      }
      return account
    }
    return repo.save(
      repo.create({
        accountNo: generateBizNo('ACC'),
        companyName: p.name,
        countryCode: p.market === 'UNK' || p.identity.startsWith('host:') ? null : p.market,
        emailDomain: domain,
        website: domain ? 'https://' + domain : null,
        ownerId: user,
        primarySiteId: p.siteId,
        status: CRM_ACCOUNT_STATUS.ACTIVE,
      }),
    )
  }

  private async resolveContact(m: EntityManager, account: CrmAccountEntity, person: Person, user: string) {
    const { email, corporateDomain: domain, isSharedMailbox } = parseEmailIdentity(person.email)
    if (!email || isSharedMailbox || domain !== account.emailDomain?.toLowerCase()) conflict()
    const identities = m.getRepository(CrmContactIdentityEntity)
    const contacts = m.getRepository(CrmContactEntity)
    const hits = await identities.findBy({ identityType: CRM_IDENTITY_TYPE.EMAIL, identityValue: email })
    if (hits.some(x => x.isSharedMailbox) || hits.length > 1) conflict()
    const qb = contacts.createQueryBuilder('c').where('LOWER(c.primaryEmail)=:email', { email })
    if (hits.length) qb.orWhere('c.id=:contactId', { contactId: hits[0].contactId })
    const matches = await qb.setLock('pessimistic_write').getMany()
    if (matches.length > 1 || (hits.length && hits[0].contactId !== matches[0]?.id)) conflict()
    let contact = matches[0]
    if (contact) {
      if (contact.accountId !== account.id) conflict()
      await this.scope.assertRecordAccess(
        user,
        {
          siteId: account.primarySiteId,
          ownerId: contact.ownerId ?? account.ownerId,
          creatorId: contact.creator,
        },
        m,
      )
    }
    else {
      const primary = !(await contacts.existsBy({ accountId: account.id }))
      contact = await contacts.save(
        contacts.create({
          accountId: account.id,
          jobTitle: person.title,
          fullName: person.name,
          primaryEmail: email,
          ownerId: account.ownerId ?? user,
          isPrimary: primary,
        }),
      )
    }
    if (!hits.length)
      await identities.insert({
        contactId: contact.id,
        identityType: CRM_IDENTITY_TYPE.EMAIL,
        identityValue: email,
        isSharedMailbox: false,
        verified: false,
      })
    return contact
  }
}
