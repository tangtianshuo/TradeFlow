/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 起草、排队和投递前共用的站点、采购身份与联系许可边界
 */
import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'

import { eligible, type Person } from './hunter.client'
import { blocked, prospectQuery } from './hunter.service'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CRM_ACCOUNT_STATUS, CRM_IDENTITY_TYPE } from '../../crm/crm.constants'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmContactIdentityEntity } from '../../crm/entities/crm-contact-identity.entity'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CRM_PERMISSION_CODES as C } from '../../crm/permissions'
import { MAIL_PERMISSION_CODES as M } from '../../mail/permissions'
import { PermissionService } from '../../system/permission.service'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'

@Injectable()
export class LetterPolicy {
  constructor(
    private readonly crypto: CredentialsCryptoService,
    private readonly scope: SiteScopeService,
    private readonly permissions: PermissionService,
  ) {}

  async allowed(user: string, required: string[], site?: string) {
    if (site && !await this.scope.canAccessSite(user, site)) return false
    const codes = await this.permissions.getUserPermissionCodes(user)
    return required.every(code => codes.includes(code))
  }

  async recipient(m: EntityManager, user: string, id: string, candidate: string, sending = false) {
    const query = prospectQuery(m, id)
    if (m.queryRunner?.isTransactionActive) query.setLock('pessimistic_write')
    const p = await query.getOne()
    if (!p?.crmAccountId || p.status === 'ignored' || !p.hunterSnapshot)
      throw businessError('请先恢复潜客并关联 CRM 联系人')
    const siteId = p.siteId
    await this.scope.assertSiteAccess(user, siteId)
    const codes = await this.permissions.getUserPermissionCodes(user)
    const has = (code: string) => codes.includes(code)
    const canSend = [M.MESSAGE_QUERY, M.MESSAGE_SEND, C.ACCOUNT_UPDATE].every(has)
    if (
      ![P.PROSPECT_QUERY, P.PROSPECT_HUNTER, P.PROSPECT_LETTER, C.ACCOUNT_QUERY].every(has)
      || (sending && !canSend)
      || !(await m.existsBy(CmsSiteEntity, { id: siteId }))
    )
      throw businessError('缺少开发信或客户邮件权限', { status: 403 })
    const person = (JSON.parse(this.crypto.decrypt(p.hunterSnapshot)) as Person[]).find(
      c => c.id === candidate,
    )
    if (!person?.joined || !eligible(person) || person.email.split('@')[1] !== p.hunterDomain)
      throw businessError('请重新验证已关联采购联系人')
    if ((await blocked(m, [person.email])).size) throw businessError('此邮箱已被抑制或处于冷静期')
    const account = await m.findOneBy(CrmAccountEntity, {
      id: p.crmAccountId,
      primarySiteId: siteId,
      status: CRM_ACCOUNT_STATUS.ACTIVE,
    })
    const identity = await m.findOneBy(CrmContactIdentityEntity, {
      identityType: CRM_IDENTITY_TYPE.EMAIL,
      identityValue: person.email,
      isSharedMailbox: false,
    })
    if (
      !account
      || account.mergedIntoId
      || account.emailDomain?.toLowerCase() !== p.hunterDomain
      || !identity
    )
      throw businessError('请核对客户域名或邮箱归属')
    const contact = await m.findOneBy(CrmContactEntity, { id: identity.contactId, accountId: account.id })
    if (!contact || (contact.primaryEmail && contact.primaryEmail.toLowerCase() !== person.email))
      throw businessError('CRM 联系人或主邮箱已变更')
    await this.scope.assertRecordAccess(
      user,
      { siteId, ownerId: account.ownerId, creatorId: account.creator },
      m,
    )
    await this.scope.assertRecordAccess(
      user,
      { siteId, ownerId: contact.ownerId ?? account.ownerId, creatorId: contact.creator },
      m,
    )
    return {
      p,
      person,
      account,
      contact,
      canSend,
      canModel: has(P.AI_GENERATE),
      canReadMail: has(M.MESSAGE_QUERY),
    }
  }
}
