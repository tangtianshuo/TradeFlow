/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 收件路由与品牌发信身份服务：清单批量绑定（地址唯一性与身份就绪冲突检测）、路由增删与身份维护
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { UserEntity } from '../../system/entities/user.entity'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailRouteRuleEntity } from '../entities/mail-route-rule.entity'
import { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MailErrorCode } from '../error-codes'
import { normalizeEmailAddress } from '../mail.utils'
import type {
  MailRouteBatchBindDto,
  MailRouteBatchBindResultVo,
  MailRouteListDto,
  MailRouteRuleVo,
  MailSenderIdentityCreateDto,
  MailSenderIdentityListDto,
  MailSenderIdentityVo,
} from './dto/route.dto'

@Injectable()
export class MailRouteService {
  constructor(
    @InjectRepository(MailRouteRuleEntity)
    private readonly routeRuleRepo: Repository<MailRouteRuleEntity>,
    @InjectRepository(MailSenderIdentityEntity)
    private readonly senderIdentityRepo: Repository<MailSenderIdentityEntity>,
    @InjectRepository(MailMailboxEntity)
    private readonly mailboxRepo: Repository<MailMailboxEntity>,
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepo: Repository<CmsSiteEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  /** 路由规则列表（关联邮箱地址 / 站点名称 / 默认负责人姓名） */
  async getRoutes(dto: MailRouteListDto): Promise<MailRouteRuleVo[]> {
    const where: Record<string, string> = {}
    if (dto.mailboxId)
      where.mailboxId = dto.mailboxId
    if (dto.siteId)
      where.siteId = dto.siteId

    const rules = await this.routeRuleRepo.find({
      where,
      order: { createTime: 'DESC' },
    })

    const [mailboxMap, siteMap, ownerMap] = await Promise.all([
      this.loadMailboxMap(rules.map(rule => rule.mailboxId)),
      this.loadSiteMap(rules.map(rule => rule.siteId)),
      this.loadUserMap(rules.map(rule => rule.defaultOwnerId)),
    ])

    return rules.map(rule => ({
      id: rule.id,
      mailboxId: rule.mailboxId,
      mailboxEmail: mailboxMap.get(rule.mailboxId)?.emailAddress,
      siteId: rule.siteId,
      siteName: siteMap.get(rule.siteId)?.name,
      recipientAddress: rule.recipientAddress,
      routeType: rule.routeType,
      defaultOwnerId: rule.defaultOwnerId,
      defaultOwnerName: rule.defaultOwnerId
        ? (ownerMap.get(rule.defaultOwnerId)?.nickname ?? null)
        : null,
      isEnabled: rule.isEnabled,
      createTime: rule.createTime.getTime(),
    }))
  }

  /**
   * 清单批量绑定（设计文档 §3.1）：逐条校验地址全局唯一性、冲突站点与品牌发信身份就绪；
   * 冲突条目不落库并进入 conflicts 明细，其余条目照常绑定。
   */
  async batchBind(dto: MailRouteBatchBindDto, operatorId: string): Promise<MailRouteBatchBindResultVo> {
    const conflicts: MailRouteBatchBindResultVo['conflicts'] = []
    let boundCount = 0

    const mailboxes = await this.loadMailboxMap(dto.items.map(item => item.mailboxId))
    const sites = await this.loadSiteMap(dto.items.map(item => item.siteId))

    // 清单内地址重复视为内部冲突（以首条为准）
    const seenAddresses = new Set<string>()
    for (const item of dto.items) {
      const recipientAddress = normalizeEmailAddress(item.recipientAddress)

      if (seenAddresses.has(recipientAddress)) {
        conflicts.push({
          recipientAddress,
          conflictSiteName: sites.get(item.siteId)?.name ?? item.siteId,
          reason: '同一清单中该收件地址重复出现，仅绑定首条',
        })
        continue
      }
      seenAddresses.add(recipientAddress)

      if (!mailboxes.has(item.mailboxId)) {
        conflicts.push({
          recipientAddress,
          conflictSiteName: sites.get(item.siteId)?.name ?? item.siteId,
          reason: '物理邮箱配置不存在',
        })
        continue
      }
      if (!sites.has(item.siteId)) {
        conflicts.push({
          recipientAddress,
          conflictSiteName: item.siteId,
          reason: '目标站点不存在',
        })
        continue
      }

      const existing = await this.routeRuleRepo.findOne({
        where: { recipientAddress },
      })
      if (existing && existing.siteId !== item.siteId) {
        conflicts.push({
          recipientAddress,
          conflictSiteName: (await this.loadSiteMap([existing.siteId])).get(existing.siteId)?.name ?? existing.siteId,
          reason: '该收件地址或别名已被其他站点绑定',
        })
        continue
      }

      // 品牌发信身份就绪检查：From 与 Reply-To 至少其一已配置验证身份方可对外收发闭环
      const identityReady = await this.senderIdentityRepo.findOne({
        where: [
          { siteId: item.siteId, fromEmail: recipientAddress },
          { siteId: item.siteId, replyToEmail: recipientAddress },
        ],
      })
      if (!identityReady) {
        conflicts.push({
          recipientAddress,
          conflictSiteName: sites.get(item.siteId)?.name ?? item.siteId,
          reason: '站点尚未配置该地址的品牌发信身份（From/Reply-To），路由已绑定但发信身份待补齐',
        })
      }

      if (existing) {
        existing.mailboxId = item.mailboxId
        existing.routeType = item.routeType
        existing.defaultOwnerId = item.defaultOwnerId ?? null
        existing.isEnabled = item.isEnabled ?? true
        existing.updater = operatorId
        await this.routeRuleRepo.save(existing)
      }
      else {
        await this.routeRuleRepo.save(
          this.routeRuleRepo.create({
            mailboxId: item.mailboxId,
            siteId: item.siteId,
            recipientAddress,
            routeType: item.routeType,
            defaultOwnerId: item.defaultOwnerId ?? null,
            isEnabled: item.isEnabled ?? true,
            creator: operatorId,
            updater: operatorId,
          }),
        )
      }
      boundCount += 1
    }

    return { boundCount, conflicts }
  }

  /** 删除路由规则（软删） */
  async deleteRoute(id: string, operatorId: string): Promise<void> {
    const rule = await this.routeRuleRepo.findOne({ where: { id } })
    if (!rule)
      throw businessError('收件路由规则不存在', { code: MailErrorCode.MAIL_ROUTE_ADDRESS_CONFLICT })

    rule.updater = operatorId
    await this.routeRuleRepo.save(rule)
    await this.routeRuleRepo.softRemove(rule)
  }

  /** 发信身份列表 */
  async getSenderIdentities(dto: MailSenderIdentityListDto): Promise<MailSenderIdentityVo[]> {
    const where: Record<string, string> = {}
    if (dto.siteId)
      where.siteId = dto.siteId
    if (dto.mailboxId)
      where.mailboxId = dto.mailboxId

    const identities = await this.senderIdentityRepo.find({
      where,
      order: { createTime: 'DESC' },
    })

    const [siteMap, mailboxMap] = await Promise.all([
      this.loadSiteMap(identities.map(identity => identity.siteId)),
      this.loadMailboxMap(identities.map(identity => identity.mailboxId)),
    ])

    return identities.map(identity => ({
      id: identity.id,
      siteId: identity.siteId,
      siteName: siteMap.get(identity.siteId)?.name,
      mailboxId: identity.mailboxId,
      mailboxEmail: mailboxMap.get(identity.mailboxId)?.emailAddress,
      displayName: identity.displayName,
      fromEmail: identity.fromEmail,
      replyToEmail: identity.replyToEmail,
      isDefault: identity.isDefault,
      isVerified: identity.isVerified,
      createTime: identity.createTime.getTime(),
    }))
  }

  /** 新增品牌发信身份：(siteId, fromEmail) 唯一；自有地址身份直接视为已验证 */
  async createSenderIdentity(dto: MailSenderIdentityCreateDto, operatorId: string): Promise<MailSenderIdentityVo> {
    const mailbox = await this.mailboxRepo.findOne({ where: { id: dto.mailboxId } })
    if (!mailbox) {
      throw businessError(MailErrorCode.MAILBOX_NOT_EXISTS.message, {
        code: MailErrorCode.MAILBOX_NOT_EXISTS,
      })
    }

    const fromEmail = normalizeEmailAddress(dto.fromEmail)
    const replyToEmail = normalizeEmailAddress(dto.replyToEmail)
    const existing = await this.senderIdentityRepo.findOne({
      where: { siteId: dto.siteId, fromEmail },
    })
    if (existing) {
      throw businessError(MailErrorCode.MAIL_ROUTE_ADDRESS_CONFLICT.message, {
        code: MailErrorCode.MAIL_ROUTE_ADDRESS_CONFLICT,
      })
    }

    // 同站唯一默认身份：置默认时清掉其他默认
    if (dto.isDefault) {
      await this.senderIdentityRepo.update(
        { siteId: dto.siteId, isDefault: true },
        { isDefault: false },
      )
    }

    // 物理邮箱自有地址的身份无需额外验证即视为就绪；外部地址需单独完成所有权验证
    const isSelfOwned = fromEmail === mailbox.emailAddress || replyToEmail === mailbox.emailAddress

    const saved = await this.senderIdentityRepo.save(
      this.senderIdentityRepo.create({
        siteId: dto.siteId,
        mailboxId: dto.mailboxId,
        displayName: dto.displayName.trim(),
        fromEmail,
        replyToEmail,
        isDefault: dto.isDefault ?? false,
        isVerified: isSelfOwned,
        creator: operatorId,
        updater: operatorId,
      }),
    )

    const site = await this.siteRepo.findOne({ where: { id: saved.siteId } })
    return {
      id: saved.id,
      siteId: saved.siteId,
      siteName: site?.name,
      mailboxId: saved.mailboxId,
      mailboxEmail: mailbox.emailAddress,
      displayName: saved.displayName,
      fromEmail: saved.fromEmail,
      replyToEmail: saved.replyToEmail,
      isDefault: saved.isDefault,
      isVerified: saved.isVerified,
      createTime: saved.createTime.getTime(),
    }
  }

  private async loadMailboxMap(ids: string[]): Promise<Map<string, MailMailboxEntity>> {
    const uniqueIds = [...new Set(ids.filter(Boolean))]
    if (uniqueIds.length === 0)
      return new Map()
    const records = await this.mailboxRepo.find({ where: { id: In(uniqueIds) } })
    return new Map(records.map(record => [record.id, record]))
  }

  private async loadSiteMap(ids: string[]): Promise<Map<string, CmsSiteEntity>> {
    const uniqueIds = [...new Set(ids.filter(Boolean))]
    if (uniqueIds.length === 0)
      return new Map()
    const records = await this.siteRepo.find({ where: { id: In(uniqueIds) } })
    return new Map(records.map(record => [record.id, record]))
  }

  private async loadUserMap(ids: (string | null)[]): Promise<Map<string, UserEntity>> {
    const uniqueIds = [...new Set(ids.filter((id): id is string => Boolean(id)))]
    if (uniqueIds.length === 0)
      return new Map()
    const records = await this.userRepo.find({ where: { id: In(uniqueIds) } })
    return new Map(records.map(record => [record.id, record]))
  }
}
