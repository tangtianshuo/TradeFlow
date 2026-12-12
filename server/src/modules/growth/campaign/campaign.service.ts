/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 推广活动、追踪链接与公开引导点击归因服务：防开放重定向、白名单过滤、站点范围隔离与独立口径汇总
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { randomBytes } from 'node:crypto'
import { In, Not } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { CMS_SITE_STATUS } from '../../cms/cms.constants'
import { CmsSiteDomainEntity } from '../../cms/entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CmsErrorCode } from '../../cms/error-codes'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { GrowthCampaignEntity } from '../entities/growth-campaign.entity'
import { GrowthLeadClickEventEntity } from '../entities/growth-lead-click-event.entity'
import { GrowthTrackingLinkEntity } from '../entities/growth-tracking-link.entity'
import { GrowthErrorCode } from '../error-codes'
import {
  GROWTH_CAMPAIGN_STATUS,
  GROWTH_UTM_WHITELIST_KEYS,
} from '../growth.constants'
import type {
  AttributionSummaryQueryDto,
  AttributionSummaryVo,
  CampaignCreateDto,
  CampaignPageDto,
  CampaignUpdateDto,
  CampaignVo,
  PublicLeadClickDto,
  PublicLeadClickResultVo,
  TrackingLinkCreateDto,
  TrackingLinkPageDto,
  TrackingLinkVo,
} from './dto/campaign.dto'

const UTM_WHITELIST_SET = new Set<string>(GROWTH_UTM_WHITELIST_KEYS)

@Injectable()
export class GrowthCampaignService {
  constructor(
    @InjectRepository(GrowthCampaignEntity)
    private readonly campaignRepository: Repository<GrowthCampaignEntity>,
    @InjectRepository(GrowthTrackingLinkEntity)
    private readonly trackingLinkRepository: Repository<GrowthTrackingLinkEntity>,
    @InjectRepository(GrowthLeadClickEventEntity)
    private readonly leadClickRepository: Repository<GrowthLeadClickEventEntity>,
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    @InjectRepository(CmsSiteDomainEntity)
    private readonly domainRepository: Repository<CmsSiteDomainEntity>,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  /** 分页查询推广活动（受 SiteScopeService 保护） */
  async getCampaignPage(
    dto: CampaignPageDto,
    userId: string,
  ): Promise<PageResult<CampaignVo>> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId, dto.siteId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0)
      return { list: [], total: 0 }

    const qb = this.campaignRepository
      .createQueryBuilder('campaign')
      .orderBy('campaign.createTime', 'DESC')

    if (dto.siteId) {
      qb.andWhere('campaign.siteId = :siteId', { siteId: dto.siteId })
    }
    else if (allowedSiteIds !== 'ALL') {
      qb.andWhere('campaign.siteId IN (:...siteIds)', { siteIds: allowedSiteIds })
    }

    if (dto.status !== undefined)
      qb.andWhere('campaign.status = :status', { status: dto.status })

    if (dto.channel)
      qb.andWhere('campaign.channel = :channel', { channel: dto.channel })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('(campaign.code ILIKE :kw OR campaign.name ILIKE :kw)', {
        kw: `%${keyword}%`,
      })
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toCampaignVo(item)),
      total,
    }
  }

  /** 创建推广活动（跨站全局活动仅 ALL 权限可创建） */
  async createCampaign(dto: CampaignCreateDto, userId: string): Promise<CampaignVo> {
    const targetSiteId = dto.siteId ?? null
    await this.assertCampaignSitePermission(userId, targetSiteId)

    if (targetSiteId)
      await this.assertSiteExists(targetSiteId)

    const code = dto.code.trim()
    const duplicated = await this.campaignRepository.findOne({ where: { code } })
    if (duplicated) {
      throw businessError(GrowthErrorCode.CAMPAIGN_CODE_DUPLICATE.message, {
        code: GrowthErrorCode.CAMPAIGN_CODE_DUPLICATE,
      })
    }

    const startAt = dto.startAt ? new Date(dto.startAt) : null
    const endAt = dto.endAt ? new Date(dto.endAt) : null
    this.assertDateRangeValid(startAt, endAt)

    const entity = this.campaignRepository.create({
      siteId: targetSiteId,
      code,
      name: dto.name.trim(),
      channel: dto.channel,
      budgetAmount: dto.budgetAmount !== undefined && dto.budgetAmount !== null
        ? dto.budgetAmount.toFixed(2)
        : null,
      budgetCurrency: (dto.budgetCurrency ?? 'USD').trim().toUpperCase(),
      startAt,
      endAt,
      status: dto.status ?? GROWTH_CAMPAIGN_STATUS.ACTIVE,
      remark: dto.remark?.trim() ?? null,
    })

    const saved = await this.campaignRepository.save(entity)
    return this.toCampaignVo(saved)
  }

  /** 更新推广活动 */
  async updateCampaign(
    id: string,
    dto: CampaignUpdateDto,
    userId: string,
  ): Promise<CampaignVo> {
    const campaign = await this.getCampaignExists(id)
    await this.assertCampaignSitePermission(userId, campaign.siteId)

    if (dto.siteId !== undefined && dto.siteId !== campaign.siteId) {
      const nextSiteId = dto.siteId ?? null
      await this.assertCampaignSitePermission(userId, nextSiteId)
      if (nextSiteId)
        await this.assertSiteExists(nextSiteId)
      campaign.siteId = nextSiteId
    }

    if (dto.code !== undefined) {
      const code = dto.code.trim()
      const duplicated = await this.campaignRepository.findOne({
        where: { code, id: Not(campaign.id) },
      })
      if (duplicated) {
        throw businessError(GrowthErrorCode.CAMPAIGN_CODE_DUPLICATE.message, {
          code: GrowthErrorCode.CAMPAIGN_CODE_DUPLICATE,
        })
      }
      campaign.code = code
    }

    if (dto.name !== undefined)
      campaign.name = dto.name.trim()
    if (dto.channel !== undefined)
      campaign.channel = dto.channel
    if (dto.budgetAmount !== undefined) {
      campaign.budgetAmount = dto.budgetAmount !== null
        ? dto.budgetAmount.toFixed(2)
        : null
    }
    if (dto.budgetCurrency !== undefined)
      campaign.budgetCurrency = dto.budgetCurrency.trim().toUpperCase()
    if (dto.startAt !== undefined)
      campaign.startAt = dto.startAt ? new Date(dto.startAt) : null
    if (dto.endAt !== undefined)
      campaign.endAt = dto.endAt ? new Date(dto.endAt) : null
    if (dto.status !== undefined)
      campaign.status = dto.status
    if (dto.remark !== undefined)
      campaign.remark = dto.remark?.trim() ?? null

    this.assertDateRangeValid(campaign.startAt, campaign.endAt)

    const saved = await this.campaignRepository.save(campaign)
    return this.toCampaignVo(saved)
  }

  /** 分页查询追踪链接 */
  async getTrackingLinkPage(
    dto: TrackingLinkPageDto,
    userId: string,
  ): Promise<PageResult<TrackingLinkVo>> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId, dto.siteId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0)
      return { list: [], total: 0 }

    const qb = this.trackingLinkRepository
      .createQueryBuilder('link')
      .orderBy('link.createTime', 'DESC')

    if (dto.siteId) {
      qb.andWhere('link.siteId = :siteId', { siteId: dto.siteId })
    }
    else if (allowedSiteIds !== 'ALL') {
      qb.andWhere('link.siteId IN (:...siteIds)', { siteIds: allowedSiteIds })
    }

    if (dto.campaignId)
      qb.andWhere('link.campaignId = :campaignId', { campaignId: dto.campaignId })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere(
        '(link.linkCode ILIKE :kw OR link.label ILIKE :kw OR link.utmSource ILIKE :kw OR link.utmCampaign ILIKE :kw)',
        { kw: `%${keyword}%` },
      )
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toTrackingLinkVo(item)),
      total,
    }
  }

  /** 生成标准 UTM 追踪链接（基于 cms_site_domain 主域 + 合法相对路径防开放重定向） */
  async createTrackingLink(
    dto: TrackingLinkCreateDto,
    userId: string,
  ): Promise<TrackingLinkVo> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const campaign = await this.getCampaignExists(dto.campaignId)
    if (campaign.siteId && campaign.siteId !== dto.siteId) {
      throw businessError('该推广活动已绑定其他站点，无法跨站生成链接', {
        code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID,
      })
    }

    await this.assertSiteExists(dto.siteId)

    const primaryDomain = await this.domainRepository.findOne({
      where: { siteId: dto.siteId, isPrimary: true },
    })
    if (!primaryDomain?.host) {
      throw businessError('目标站点未配置主域，无法生成标准追踪链接', {
        code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID,
      })
    }

    const linkCode = await this.resolveUniqueLinkCode(dto.linkCode)
    const utmContent = this.nonEmpty(dto.utmContent)
    const { landingPath, fullUrl } = this.buildTrackingUrl(primaryDomain.host, dto.landingPath ?? '/', {
      utmSource: dto.utmSource.trim(),
      utmMedium: dto.utmMedium.trim(),
      utmCampaign: dto.utmCampaign.trim(),
      utmContent,
      tfCid: linkCode,
    })

    const entity = this.trackingLinkRepository.create({
      campaignId: campaign.id,
      siteId: dto.siteId,
      linkCode,
      label: dto.label.trim(),
      landingPath,
      utmSource: dto.utmSource.trim(),
      utmMedium: dto.utmMedium.trim(),
      utmCampaign: dto.utmCampaign.trim(),
      utmContent,
      fullUrl,
    })

    const saved = await this.trackingLinkRepository.save(entity)
    return this.toTrackingLinkVo(saved)
  }

  /** 软删除追踪链接 */
  async deleteTrackingLink(id: string, userId: string): Promise<{ deleted: true }> {
    const link = await this.trackingLinkRepository.findOne({ where: { id } })
    if (!link) {
      throw businessError('追踪链接不存在', {
        code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID,
      })
    }

    await this.siteScopeService.assertSiteAccess(userId, link.siteId)
    await this.trackingLinkRepository.softDelete(link.id)
    return { deleted: true }
  }

  /**
   * 归因汇总统计：按站点、活动与渠道返回引导点击与可核实来源汇总（严格独立于 GSC 口径）。
   */
  async getAttributionSummary(
    dto: AttributionSummaryQueryDto,
    userId: string,
  ): Promise<AttributionSummaryVo> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId, dto.siteId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0) {
      return {
        totalLeadClicks: 0,
        uniqueVisitors: 0,
        verifiableLeadClicks: 0,
        unknownSourceClicks: 0,
        bySite: [],
        byCampaign: [],
        bySource: [],
        byChannelType: [],
      }
    }

    const qb = this.leadClickRepository.createQueryBuilder('event')

    if (dto.siteId) {
      qb.andWhere('event.siteId = :siteId', { siteId: dto.siteId })
    }
    else if (allowedSiteIds !== 'ALL') {
      qb.andWhere('event.siteId IN (:...siteIds)', { siteIds: allowedSiteIds })
    }

    if (dto.startAt)
      qb.andWhere('event.occurredAt >= :startAt', { startAt: new Date(dto.startAt) })
    if (dto.endAt)
      qb.andWhere('event.occurredAt <= :endAt', { endAt: new Date(dto.endAt) })

    const events = await qb.getMany()

    const tfCids = [
      ...new Set(
        events
          .map(e => this.nonEmpty(e.tfCid) ?? this.extractSnapshotString(e.utmSnapshot, 'tf_cid'))
          .filter((v): v is string => Boolean(v)),
      ),
    ]

    const links = tfCids.length > 0
      ? await this.trackingLinkRepository.find({ where: { linkCode: In(tfCids) } })
      : []
    const linkByCode = new Map(links.map(link => [link.linkCode, link]))

    const campaignIds = [...new Set(links.map(link => link.campaignId))]
    const campaigns = campaignIds.length > 0
      ? await this.campaignRepository.find({ where: { id: In(campaignIds) } })
      : []
    const campaignById = new Map(campaigns.map(c => [c.id, c]))

    const filteredEvents = dto.campaignId
      ? events.filter((e) => {
          const cid = this.nonEmpty(e.tfCid) ?? this.extractSnapshotString(e.utmSnapshot, 'tf_cid')
          const link = cid ? linkByCode.get(cid) : undefined
          return link?.campaignId === dto.campaignId
        })
      : events

    const visitorHashes = new Set<string>()
    let verifiableLeadClicks = 0
    let unknownSourceClicks = 0

    const siteMap = new Map<
      string,
      { siteId: string, totalClicks: number, verifiableClicks: number, unknownSourceClicks: number }
    >()
    const campaignMap = new Map<
      string,
      { campaignId: string | null, campaignCode: string | null, campaignName: string, channel: string, totalClicks: number }
    >()
    const sourceMap = new Map<string, { source: string, medium: string, totalClicks: number }>()
    const channelTypeMap = new Map<string, number>()

    for (const event of filteredEvents) {
      if (event.visitorHash)
        visitorHashes.add(event.visitorHash)

      const cid = this.nonEmpty(event.tfCid) ?? this.extractSnapshotString(event.utmSnapshot, 'tf_cid')
      const link = cid ? linkByCode.get(cid) : undefined
      const campaign = link ? campaignById.get(link.campaignId) : undefined

      const utmSource = this.nonEmpty(link?.utmSource)
        ?? this.extractSnapshotString(event.utmSnapshot, 'utm_source')
        ?? this.inferClickIdSource(event.utmSnapshot)
      const utmMedium = this.nonEmpty(link?.utmMedium)
        ?? this.extractSnapshotString(event.utmSnapshot, 'utm_medium')
        ?? (utmSource ? 'cpc_or_referral' : 'unknown')

      const isVerifiable = Boolean(link ?? utmSource)
      if (isVerifiable)
        verifiableLeadClicks += 1
      else
        unknownSourceClicks += 1

      const siteBucket = siteMap.get(event.siteId) ?? {
        siteId: event.siteId,
        totalClicks: 0,
        verifiableClicks: 0,
        unknownSourceClicks: 0,
      }
      siteBucket.totalClicks += 1
      if (isVerifiable)
        siteBucket.verifiableClicks += 1
      else
        siteBucket.unknownSourceClicks += 1
      siteMap.set(event.siteId, siteBucket)

      const campaignKey = campaign?.id ?? '__unknown__'
      const campaignBucket = campaignMap.get(campaignKey) ?? {
        campaignId: campaign?.id ?? null,
        campaignCode: campaign?.code ?? null,
        campaignName: campaign?.name ?? '未知',
        channel: campaign?.channel ?? 'unknown',
        totalClicks: 0,
      }
      campaignBucket.totalClicks += 1
      campaignMap.set(campaignKey, campaignBucket)

      const sourceName = utmSource ?? '未知'
      const mediumName = utmSource ? utmMedium : '未知'
      const sourceKey = `${sourceName}::${mediumName}`
      const sourceBucket = sourceMap.get(sourceKey) ?? {
        source: sourceName,
        medium: mediumName,
        totalClicks: 0,
      }
      sourceBucket.totalClicks += 1
      sourceMap.set(sourceKey, sourceBucket)

      channelTypeMap.set(event.channelType, (channelTypeMap.get(event.channelType) ?? 0) + 1)
    }

    return {
      totalLeadClicks: filteredEvents.length,
      uniqueVisitors: visitorHashes.size,
      verifiableLeadClicks,
      unknownSourceClicks,
      bySite: [...siteMap.values()],
      byCampaign: [...campaignMap.values()].sort((a, b) => b.totalClicks - a.totalClicks),
      bySource: [...sourceMap.values()].sort((a, b) => b.totalClicks - a.totalClicks),
      byChannelType: [...channelTypeMap.entries()].map(([channelType, totalClicks]) => ({
        channelType,
        totalClicks,
      })),
    }
  }

  /**
   * 公开引导入口点击采集：校验目标 siteId 存在且已启用，白名单过滤 utm_snapshot 后写入事件表（不建 CRM 询盘）。
   */
  async recordPublicLeadClick(dto: PublicLeadClickDto): Promise<PublicLeadClickResultVo> {
    const site = await this.siteRepository.findOne({ where: { id: dto.siteId } })
    if (site?.status !== CMS_SITE_STATUS.ACTIVE) {
      throw businessError('站点不存在或未启用，拒绝采集引导点击事件', {
        status: 400,
        code: CmsErrorCode.SITE_DISABLED_FORBIDDEN,
      })
    }

    const sanitizedSnapshot = this.sanitizeUtmSnapshot(dto.utmSnapshot)
    const normalizedTfCid = this.nonEmpty(dto.tfCid) ?? this.extractSnapshotString(sanitizedSnapshot, 'tf_cid')

    const entity = this.leadClickRepository.create({
      siteId: site.id,
      channelType: dto.channelType,
      pageUrl: dto.pageUrl.trim(),
      tfCid: normalizedTfCid,
      utmSnapshot: sanitizedSnapshot,
      visitorHash: this.nonEmpty(dto.visitorHash),
      occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : new Date(),
    })

    const saved = await this.leadClickRepository.save(entity)
    return {
      recorded: true,
      id: saved.id,
    }
  }

  /**
   * 严格校验并构造标准追踪 URL（防开放重定向）：
   * 仅允许以单个 '/' 开头的站内相对路径，禁止外域 URL、协议相对路径 '//'、反斜杠及路径穿越。
   */
  buildTrackingUrl(
    primaryHost: string,
    rawLandingPath: string,
    params: {
      utmSource: string
      utmMedium: string
      utmCampaign: string
      utmContent: string | null
      tfCid: string
    },
  ): { landingPath: string, fullUrl: string } {
    const trimmed = rawLandingPath.trim()
    if (!trimmed) {
      throw businessError(GrowthErrorCode.TRACKING_LINK_LANDING_INVALID.message, {
        code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID,
      })
    }

    if (
      !trimmed.startsWith('/')
      || trimmed.startsWith('//')
      || trimmed.includes('\\')
      || /[\r\n\0]/.test(trimmed)
      || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
      || trimmed.includes('://')
      || trimmed.split(/[/?#]/).some(segment => segment === '..')
    ) {
      throw businessError(GrowthErrorCode.TRACKING_LINK_LANDING_INVALID.message, {
        code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID,
      })
    }

    const baseOrigin = `https://${primaryHost}`
    let targetUrl: URL
    try {
      targetUrl = new URL(trimmed, baseOrigin)
    }
    catch {
      throw businessError(GrowthErrorCode.TRACKING_LINK_LANDING_INVALID.message, {
        code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID,
      })
    }

    if (targetUrl.origin !== baseOrigin || targetUrl.hostname !== primaryHost) {
      throw businessError(GrowthErrorCode.TRACKING_LINK_LANDING_INVALID.message, {
        code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID,
      })
    }

    targetUrl.searchParams.set('utm_source', params.utmSource)
    targetUrl.searchParams.set('utm_medium', params.utmMedium)
    targetUrl.searchParams.set('utm_campaign', params.utmCampaign)
    if (params.utmContent)
      targetUrl.searchParams.set('utm_content', params.utmContent)
    targetUrl.searchParams.set('tf_cid', params.tfCid)

    return {
      landingPath: targetUrl.pathname,
      fullUrl: targetUrl.toString(),
    }
  }

  /** 白名单过滤 UTM 与点击 ID 快照（支持顶层平铺及 firstTouch/submitTouch 双触点） */
  sanitizeUtmSnapshot(raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      return {}

    const source = raw as Record<string, unknown>
    const result: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(source)) {
      if (UTM_WHITELIST_SET.has(key)) {
        const sanitized = this.sanitizeScalarValue(value)
        if (sanitized !== null)
          result[key] = sanitized
        continue
      }

      if (
        (key === 'firstTouch' || key === 'submitTouch' || key === 'first_touch' || key === 'submit_touch')
        && value
        && typeof value === 'object'
        && !Array.isArray(value)
      ) {
        const nested: Record<string, string> = {}
        for (const [subKey, subVal] of Object.entries(value as Record<string, unknown>)) {
          if (!UTM_WHITELIST_SET.has(subKey))
            continue
          const sanitized = this.sanitizeScalarValue(subVal)
          if (sanitized !== null)
            nested[subKey] = sanitized
        }
        if (Object.keys(nested).length > 0)
          result[key] = nested
      }
    }

    return result
  }

  private nonEmpty(value: string | null | undefined): string | null {
    const trimmed = value?.trim()
    return trimmed && trimmed.length > 0 ? trimmed : null
  }

  private sanitizeScalarValue(value: unknown): string | null {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      return trimmed ? trimmed.slice(0, 500) : null
    }
    if (typeof value === 'number' || typeof value === 'boolean')
      return String(value)
    return null
  }

  private extractSnapshotString(snapshot: Record<string, unknown>, key: string): string | null {
    const direct = snapshot[key]
    if (typeof direct === 'string' && direct.trim())
      return direct.trim()

    for (const touchKey of ['submitTouch', 'submit_touch', 'firstTouch', 'first_touch']) {
      const touch = snapshot[touchKey]
      if (touch && typeof touch === 'object' && !Array.isArray(touch)) {
        const val = (touch as Record<string, unknown>)[key]
        if (typeof val === 'string' && val.trim())
          return val.trim()
      }
    }
    return null
  }

  private inferClickIdSource(snapshot: Record<string, unknown>): string | null {
    if (this.extractSnapshotString(snapshot, 'gclid'))
      return 'google'
    if (this.extractSnapshotString(snapshot, 'fbclid'))
      return 'facebook'
    if (this.extractSnapshotString(snapshot, 'li_fat_id'))
      return 'linkedin'
    if (this.extractSnapshotString(snapshot, 'ttclid'))
      return 'tiktok'
    if (this.extractSnapshotString(snapshot, 'msclkid'))
      return 'bing'
    return null
  }

  private async resolveUniqueLinkCode(requestedCode?: string): Promise<string> {
    if (requestedCode?.trim()) {
      const normalized = requestedCode.trim()
      const existing = await this.trackingLinkRepository.findOne({
        where: { linkCode: normalized },
      })
      if (existing) {
        throw businessError('追踪编码已被占用，请更换或留空自动生成', {
          code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID,
        })
      }
      return normalized
    }

    for (let i = 0; i < 5; i++) {
      const candidate = `tf_${randomBytes(6).toString('hex')}`
      const existing = await this.trackingLinkRepository.findOne({
        where: { linkCode: candidate },
      })
      if (!existing)
        return candidate
    }
    return `tf_${randomBytes(8).toString('hex')}`
  }

  private async resolveAllowedSiteIds(
    userId: string,
    requestedSiteId?: string,
  ): Promise<string[] | 'ALL'> {
    if (requestedSiteId) {
      await this.siteScopeService.assertSiteAccess(userId, requestedSiteId)
      return [requestedSiteId]
    }
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }
    return scope.isAllScope ? 'ALL' : scope.allowedSiteIds
  }

  private async assertCampaignSitePermission(
    userId: string,
    siteId: string | null,
  ): Promise<void> {
    if (siteId) {
      await this.siteScopeService.assertSiteAccess(userId, siteId)
      return
    }
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope || !scope.isAllScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }
  }

  private async assertSiteExists(siteId: string): Promise<CmsSiteEntity> {
    const site = await this.siteRepository.findOne({ where: { id: siteId } })
    if (!site) {
      throw businessError(CmsErrorCode.SITE_NOT_EXISTS.message, {
        code: CmsErrorCode.SITE_NOT_EXISTS,
      })
    }
    return site
  }

  private async getCampaignExists(id: string): Promise<GrowthCampaignEntity> {
    const campaign = await this.campaignRepository.findOne({ where: { id } })
    if (!campaign) {
      throw businessError(GrowthErrorCode.CAMPAIGN_NOT_EXISTS.message, {
        code: GrowthErrorCode.CAMPAIGN_NOT_EXISTS,
      })
    }
    return campaign
  }

  private assertDateRangeValid(startAt: Date | null, endAt: Date | null): void {
    if (startAt && endAt && endAt.getTime() < startAt.getTime())
      throw businessError('活动结束时间不能早于开始时间')
  }

  private toCampaignVo(entity: GrowthCampaignEntity): CampaignVo {
    return {
      id: entity.id,
      siteId: entity.siteId,
      code: entity.code,
      name: entity.name,
      channel: entity.channel,
      budgetAmount: entity.budgetAmount !== null && entity.budgetAmount !== undefined
        ? Number(entity.budgetAmount)
        : null,
      budgetCurrency: entity.budgetCurrency,
      startAt: entity.startAt,
      endAt: entity.endAt,
      status: entity.status,
      remark: entity.remark,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }

  private toTrackingLinkVo(entity: GrowthTrackingLinkEntity): TrackingLinkVo {
    return {
      id: entity.id,
      campaignId: entity.campaignId,
      siteId: entity.siteId,
      linkCode: entity.linkCode,
      label: entity.label,
      landingPath: entity.landingPath,
      utmSource: entity.utmSource,
      utmMedium: entity.utmMedium,
      utmCampaign: entity.utmCampaign,
      utmContent: entity.utmContent,
      fullUrl: entity.fullUrl,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
