/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站与域名管理服务：站群总览、站点范围过滤、域名归一化/唯一性冲突保护与探测任务入队
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CMS_DNS_STATUS,
  CMS_OUTBOX_TASKS,
  CMS_PAGE_TYPE,
  CMS_SITE_STATUS,
  CMS_TLS_STATUS,
} from '../cms.constants'
import { normalizeHost, normalizePageSlug } from '../cms.utils'
import { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsTemplateEntity } from '../entities/cms-template.entity'
import { CmsErrorCode } from '../error-codes'
import type {
  DomainVerifyEnqueueVo,
  SiteCreateDto,
  SiteDomainBindDto,
  SiteDomainVo,
  SiteOverviewItemVo,
  SiteOverviewQueryDto,
  SiteOverviewResultVo,
  SiteOverviewSummaryVo,
  SitePageDto,
  SiteStatusUpdateDto,
  SiteUpdateDto,
  SiteVo,
} from './dto/site.dto'

@Injectable()
export class CmsSiteService {
  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    @InjectRepository(CmsSiteDomainEntity)
    private readonly domainRepository: Repository<CmsSiteDomainEntity>,
    @InjectRepository(CmsTemplateEntity)
    private readonly templateRepository: Repository<CmsTemplateEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly outboxService: OutboxService,
  ) {}

  /** 站群分页列表（受 SiteScopeService 范围过滤） */
  async getPage(dto: SitePageDto, userId: string): Promise<PageResult<SiteVo>> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0)
      return { list: [], total: 0 }

    const qb = this.siteRepository
      .createQueryBuilder('site')
      .orderBy('site.createTime', 'DESC')

    if (allowedSiteIds !== 'ALL')
      qb.andWhere('site.id IN (:...siteIds)', { siteIds: allowedSiteIds })

    if (dto.status !== undefined)
      qb.andWhere('site.status = :status', { status: dto.status })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere(
        '(site.code ILIKE :kw OR site.name ILIKE :kw OR EXISTS (SELECT 1 FROM cms_site_domain d WHERE d.site_id = site.id AND d.deleted_at IS NULL AND d.host ILIKE :kw))',
        { kw: `%${keyword}%` },
      )
    }

    const [sites, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    if (sites.length === 0)
      return { list: [], total }

    const domains = await this.domainRepository.find({
      where: { siteId: In(sites.map(site => site.id)) },
      order: { isPrimary: 'DESC', createTime: 'ASC' },
    })
    const domainsBySite = this.groupDomainsBySite(domains)

    return {
      list: sites.map(site => this.toVo(site, domainsBySite.get(site.id) ?? [])),
      total,
    }
  }

  /** 站群运维总览（受 SiteScopeService 范围保护，支持状态/DNS/TLS/异常筛选与聚合统计） */
  async getOverview(dto: SiteOverviewQueryDto, userId: string): Promise<SiteOverviewResultVo> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0) {
      return {
        summary: {
          totalSites: 0,
          activeSites: 0,
          draftSites: 0,
          disabledSites: 0,
          dnsAbnormalSites: 0,
          tlsAlertSites: 0,
          missingPrimarySites: 0,
        },
        list: [],
        total: 0,
      }
    }

    const qb = this.siteRepository
      .createQueryBuilder('site')
      .orderBy('site.createTime', 'DESC')

    if (allowedSiteIds !== 'ALL')
      qb.andWhere('site.id IN (:...siteIds)', { siteIds: allowedSiteIds })

    const allSites = await qb.getMany()
    if (allSites.length === 0) {
      return {
        summary: {
          totalSites: 0,
          activeSites: 0,
          draftSites: 0,
          disabledSites: 0,
          dnsAbnormalSites: 0,
          tlsAlertSites: 0,
          missingPrimarySites: 0,
        },
        list: [],
        total: 0,
      }
    }

    const allDomains = await this.domainRepository.find({
      where: { siteId: In(allSites.map(site => site.id)) },
      order: { isPrimary: 'DESC', createTime: 'ASC' },
    })
    const domainsBySite = this.groupDomainsBySite(allDomains)

    const items: SiteOverviewItemVo[] = allSites.map((site) => {
      const siteDomains = domainsBySite.get(site.id) ?? []
      const primaryDomain = siteDomains.find(d => d.isPrimary) ?? null
      const hasPrimaryDomain = Boolean(primaryDomain)
      const hasDnsAlert = siteDomains.some(d => d.dnsStatus === CMS_DNS_STATUS.FAILED)
      const hasTlsAlert = siteDomains.some(
        d => d.tlsStatus === CMS_TLS_STATUS.EXPIRING || d.tlsStatus === CMS_TLS_STATUS.ERROR,
      )
      const isAbnormal = !hasPrimaryDomain || hasDnsAlert || hasTlsAlert

      return {
        site: this.toVo(site, siteDomains),
        primaryDomain: primaryDomain ? this.toDomainVo(primaryDomain) : null,
        domains: siteDomains.map(d => this.toDomainVo(d)),
        hasPrimaryDomain,
        hasDnsAlert,
        hasTlsAlert,
        isAbnormal,
      }
    })

    const summary: SiteOverviewSummaryVo = {
      totalSites: items.length,
      activeSites: items.filter(i => i.site.status === CMS_SITE_STATUS.ACTIVE).length,
      draftSites: items.filter(i => i.site.status === CMS_SITE_STATUS.DRAFT).length,
      disabledSites: items.filter(i => i.site.status === CMS_SITE_STATUS.DISABLED).length,
      dnsAbnormalSites: items.filter(i => i.hasDnsAlert).length,
      tlsAlertSites: items.filter(i => i.hasTlsAlert).length,
      missingPrimarySites: items.filter(i => !i.hasPrimaryDomain).length,
    }

    const keyword = dto.keyword?.trim().toLowerCase()
    const filtered = items.filter((item) => {
      if (dto.status !== undefined && item.site.status !== dto.status)
        return false
      if (dto.dnsStatus !== undefined && !item.domains.some(d => d.dnsStatus === dto.dnsStatus))
        return false
      if (dto.tlsStatus !== undefined && !item.domains.some(d => d.tlsStatus === dto.tlsStatus))
        return false
      if (dto.abnormalOnly && !item.isAbnormal)
        return false
      if (keyword) {
        const hitSite = item.site.code.toLowerCase().includes(keyword)
          || item.site.name.toLowerCase().includes(keyword)
        const hitDomain = item.domains.some(d => d.host.toLowerCase().includes(keyword))
        if (!hitSite && !hitDomain)
          return false
      }
      return true
    })

    const start = (dto.pageNo - 1) * dto.pageSize
    const paged = filtered.slice(start, start + dto.pageSize)

    return {
      summary,
      list: paged,
      total: filtered.length,
    }
  }

  async getById(id: string, userId: string): Promise<SiteVo> {
    await this.siteScopeService.assertSiteAccess(userId, id)
    const site = await this.getExists(id)
    const domains = await this.domainRepository.find({
      where: { siteId: id },
      order: { isPrimary: 'DESC', createTime: 'ASC' },
    })
    return this.toVo(site, domains)
  }

  async create(dto: SiteCreateDto): Promise<SiteVo> {
    const code = dto.code.trim()
    const existing = await this.siteRepository.findOne({ where: { code } })
    if (existing) {
      throw businessError(CmsErrorCode.SITE_CODE_DUPLICATE.message, {
        code: CmsErrorCode.SITE_CODE_DUPLICATE,
      })
    }

    let template: CmsTemplateEntity | null = null
    if (dto.templateId) {
      template = await this.templateRepository.findOne({ where: { id: dto.templateId } })
      if (!template) {
        throw businessError(CmsErrorCode.TEMPLATE_NOT_EXISTS.message, {
          code: CmsErrorCode.TEMPLATE_NOT_EXISTS,
        })
      }
    }

    const normalizedHost = dto.primaryHost ? normalizeHost(dto.primaryHost) : null
    if (normalizedHost) {
      const hostTaken = await this.domainRepository.findOne({ where: { host: normalizedHost } })
      if (hostTaken) {
        throw businessError(CmsErrorCode.DOMAIN_HOST_DUPLICATE.message, {
          code: CmsErrorCode.DOMAIN_HOST_DUPLICATE,
        })
      }
    }

    const locales = dto.locales && dto.locales.length > 0
      ? [...new Set(dto.locales.map(l => l.trim()).filter(Boolean))]
      : ['en', 'zh-CN']
    const trimmedDefaultLocale = dto.defaultLocale?.trim()
    const defaultLocale = trimmedDefaultLocale && trimmedDefaultLocale.length > 0
      ? trimmedDefaultLocale
      : locales[0]
    if (!locales.includes(defaultLocale))
      locales.unshift(defaultLocale)

    const result = await this.dataSource.transaction(async (manager) => {
      const siteRepo = manager.getRepository(CmsSiteEntity)
      const domainRepo = manager.getRepository(CmsSiteDomainEntity)
      const pageRepo = manager.getRepository(CmsPageEntity)
      const blockRepo = manager.getRepository(CmsPageBlockEntity)

      const site = await siteRepo.save(
        siteRepo.create({
          code,
          name: dto.name.trim(),
          templateId: template?.id ?? null,
          syncedTemplateVersion: template?.templateVersion ?? 1,
          defaultCollectionId: dto.defaultCollectionId ?? null,
          locales,
          defaultLocale,
          themeConfig: {
            ...(template?.themeTokens ?? {}),
            ...(dto.themeConfig ?? {}),
          },
          contactConfig: dto.contactConfig ?? {},
          navigationI18n: dto.navigationI18n ?? {},
          seoDefaultsI18n: dto.seoDefaultsI18n ?? {},
          urlLocaleMode: dto.urlLocaleMode ?? 'prefix',
          siteConfig: dto.siteConfig ?? {},
          publishedReleaseId: null,
          publishedAt: null,
          status: CMS_SITE_STATUS.DRAFT,
        }),
      )

      const domains: CmsSiteDomainEntity[] = []
      if (normalizedHost) {
        const domain = await domainRepo.save(
          domainRepo.create({
            siteId: site.id,
            host: normalizedHost,
            isPrimary: true,
            dnsStatus: CMS_DNS_STATUS.PENDING,
            tlsStatus: CMS_TLS_STATUS.UNISSUED,
          }),
        )
        domains.push(domain)
      }

      const pagesSchema = template?.defaultPagesSchema && template.defaultPagesSchema.length > 0
        ? template.defaultPagesSchema
        : [
            {
              slug: '/',
              pageType: CMS_PAGE_TYPE.HOME,
              titleI18n: { [defaultLocale]: site.name },
              blocks: [],
            },
          ]

      for (const [pageIdx, pageSchema] of pagesSchema.entries()) {
        const page = await pageRepo.save(
          pageRepo.create({
            siteId: site.id,
            slug: normalizePageSlug(pageSchema.slug),
            pageType: pageSchema.pageType,
            titleI18n: pageSchema.titleI18n ?? { [defaultLocale]: site.name },
            seoI18n: pageSchema.seoI18n ?? {},
            isEnabled: pageSchema.isEnabled ?? true,
            sort: pageSchema.sort ?? pageIdx,
          }),
        )

        for (const [blockIdx, blockSchema] of (pageSchema.blocks ?? []).entries()) {
          await blockRepo.save(
            blockRepo.create({
              siteId: site.id,
              pageId: page.id,
              blockKey: blockSchema.blockKey,
              blockType: blockSchema.blockType,
              isOverridden: false,
              config: blockSchema.config ?? {},
              contentI18n: blockSchema.contentI18n ?? {},
              sort: blockSchema.sort ?? blockIdx,
              isVisible: blockSchema.isVisible ?? true,
            }),
          )
        }
      }

      return { site, domains }
    })

    return this.toVo(result.site, result.domains)
  }

  async update(id: string, dto: SiteUpdateDto, userId: string): Promise<SiteVo> {
    await this.siteScopeService.assertSiteAccess(userId, id)
    const site = await this.getExists(id)

    if (dto.name !== undefined)
      site.name = dto.name.trim()
    if (dto.templateId !== undefined)
      site.templateId = dto.templateId
    if (dto.defaultCollectionId !== undefined)
      site.defaultCollectionId = dto.defaultCollectionId
    if (dto.locales !== undefined) {
      const nextLocales = [...new Set(dto.locales.map(l => l.trim()).filter(Boolean))]
      if (nextLocales.length > 0)
        site.locales = nextLocales
    }
    if (dto.defaultLocale !== undefined) {
      const nextDefault = dto.defaultLocale.trim()
      if (nextDefault) {
        site.defaultLocale = nextDefault
        if (!site.locales.includes(nextDefault))
          site.locales = [nextDefault, ...site.locales]
      }
    }
    if (dto.themeConfig !== undefined)
      site.themeConfig = { ...(site.themeConfig ?? {}), ...dto.themeConfig }
    if (dto.contactConfig !== undefined)
      site.contactConfig = { ...(site.contactConfig ?? {}), ...dto.contactConfig }
    if (dto.navigationI18n !== undefined)
      site.navigationI18n = { ...(site.navigationI18n ?? {}), ...dto.navigationI18n }
    if (dto.seoDefaultsI18n !== undefined)
      site.seoDefaultsI18n = { ...(site.seoDefaultsI18n ?? {}), ...dto.seoDefaultsI18n }
    if (dto.urlLocaleMode !== undefined)
      site.urlLocaleMode = dto.urlLocaleMode
    if (dto.siteConfig !== undefined)
      site.siteConfig = { ...(site.siteConfig ?? {}), ...dto.siteConfig }

    const saved = await this.siteRepository.save(site)
    const domains = await this.domainRepository.find({
      where: { siteId: id },
      order: { isPrimary: 'DESC', createTime: 'ASC' },
    })
    return this.toVo(saved, domains)
  }

  /** 启用或停用站点（启用状态要求存在已生效的发布快照） */
  async updateStatus(id: string, dto: SiteStatusUpdateDto, userId: string): Promise<SiteVo> {
    await this.siteScopeService.assertSiteAccess(userId, id)
    const site = await this.getExists(id)

    if (dto.status === CMS_SITE_STATUS.ACTIVE && !site.publishedReleaseId) {
      throw businessError(CmsErrorCode.RELEASE_NOT_EXISTS.message, {
        code: CmsErrorCode.RELEASE_NOT_EXISTS,
      })
    }

    site.status = dto.status
    const saved = await this.siteRepository.save(site)
    const domains = await this.domainRepository.find({
      where: { siteId: id },
      order: { isPrimary: 'DESC', createTime: 'ASC' },
    })
    return this.toVo(saved, domains)
  }

  /** 为站点绑定主域或别名域（host 归一化小写、全局唯一与单主域唯一保护） */
  async bindDomain(siteId: string, dto: SiteDomainBindDto, userId: string): Promise<SiteDomainVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    await this.getExists(siteId)

    const host = normalizeHost(dto.host)
    const isPrimary = dto.isPrimary ?? false

    const existingHost = await this.domainRepository.findOne({ where: { host } })
    if (existingHost) {
      throw businessError(CmsErrorCode.DOMAIN_HOST_DUPLICATE.message, {
        code: CmsErrorCode.DOMAIN_HOST_DUPLICATE,
      })
    }

    if (isPrimary) {
      const existingPrimary = await this.domainRepository.findOne({
        where: { siteId, isPrimary: true },
      })
      if (existingPrimary) {
        throw businessError(CmsErrorCode.DOMAIN_PRIMARY_CONFLICT.message, {
          code: CmsErrorCode.DOMAIN_PRIMARY_CONFLICT,
        })
      }
    }

    const domain = this.domainRepository.create({
      siteId,
      host,
      isPrimary,
      dnsStatus: CMS_DNS_STATUS.PENDING,
      tlsStatus: CMS_TLS_STATUS.UNISSUED,
      tlsExpiresAt: null,
      lastCheckedAt: null,
      lastCheckError: null,
    })

    const saved = await this.domainRepository.save(domain)
    return this.toDomainVo(saved)
  }

  /** 解绑站点域名（软删以立即释放部分唯一索引） */
  async unbindDomain(siteId: string, domainId: string, userId: string): Promise<{ deleted: true }> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    await this.getExists(siteId)

    const domain = await this.domainRepository.findOne({ where: { id: domainId, siteId } })
    if (!domain)
      throw businessError('站点域名记录不存在', { status: 404 })

    await this.domainRepository.softDelete(domain.id)
    return { deleted: true }
  }

  /** 手动触发 DNS 与 TLS 状态探测（入队 Outbox cms.domain.verify） */
  async triggerDomainVerify(
    siteId: string,
    domainId: string,
    userId: string,
  ): Promise<DomainVerifyEnqueueVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    await this.getExists(siteId)

    const domain = await this.domainRepository.findOne({ where: { id: domainId, siteId } })
    if (!domain)
      throw businessError('站点域名记录不存在', { status: 404 })

    const minuteBucket = Math.floor(Date.now() / 60_000)
    const idempotencyKey = `cms:domain:verify:${domain.id}:${minuteBucket}`

    const enqueued = await this.outboxService.enqueue({
      taskType: CMS_OUTBOX_TASKS.DOMAIN_VERIFY,
      idempotencyKey,
      connectionKey: `domain:${domain.id}`,
      isOutbound: false,
      payload: {
        siteId,
        domainId: domain.id,
        host: domain.host,
      },
    })

    return {
      taskId: enqueued.task.id,
      domainId: domain.id,
      host: domain.host,
      idempotencyKey,
      deduplicated: enqueued.deduplicated,
    }
  }

  async getExists(id: string): Promise<CmsSiteEntity> {
    const site = await this.siteRepository.findOne({ where: { id } })
    if (!site) {
      throw businessError(CmsErrorCode.SITE_NOT_EXISTS.message, {
        code: CmsErrorCode.SITE_NOT_EXISTS,
      })
    }
    return site
  }

  private async resolveAllowedSiteIds(userId: string): Promise<string[] | 'ALL'> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }
    return scope.isAllScope ? 'ALL' : scope.allowedSiteIds
  }

  private groupDomainsBySite(domains: CmsSiteDomainEntity[]): Map<string, CmsSiteDomainEntity[]> {
    const map = new Map<string, CmsSiteDomainEntity[]>()
    for (const domain of domains) {
      const list = map.get(domain.siteId) ?? []
      list.push(domain)
      map.set(domain.siteId, list)
    }
    return map
  }

  private toDomainVo(domain: CmsSiteDomainEntity): SiteDomainVo {
    return {
      id: domain.id,
      siteId: domain.siteId,
      host: domain.host,
      isPrimary: domain.isPrimary,
      dnsStatus: domain.dnsStatus,
      tlsStatus: domain.tlsStatus,
      tlsExpiresAt: domain.tlsExpiresAt,
      lastCheckedAt: domain.lastCheckedAt,
      lastCheckError: domain.lastCheckError,
      createTime: domain.createTime,
      updateTime: domain.updateTime,
    }
  }

  private toVo(site: CmsSiteEntity, domains?: CmsSiteDomainEntity[]): SiteVo {
    const domainVos = domains?.map(d => this.toDomainVo(d))
    const primaryDomain = domains?.find(d => d.isPrimary)
    return {
      id: site.id,
      code: site.code,
      name: site.name,
      templateId: site.templateId,
      syncedTemplateVersion: site.syncedTemplateVersion,
      defaultCollectionId: site.defaultCollectionId,
      locales: site.locales ?? ['en'],
      defaultLocale: site.defaultLocale,
      urlLocaleMode: site.urlLocaleMode ?? 'prefix',
      siteConfig: site.siteConfig ?? {},
      themeConfig: site.themeConfig ?? {},
      contactConfig: site.contactConfig ?? {},
      navigationI18n: site.navigationI18n ?? {},
      seoDefaultsI18n: site.seoDefaultsI18n ?? {},
      publishedReleaseId: site.publishedReleaseId,
      publishedAt: site.publishedAt,
      status: site.status,
      ...(domainVos !== undefined ? { domains: domainVos, primaryHost: primaryDomain?.host ?? null } : {}),
      createTime: site.createTime,
      updateTime: site.updateTime,
    }
  }
}
