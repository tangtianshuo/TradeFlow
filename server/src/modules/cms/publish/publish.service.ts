/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点预览与发布服务：草稿预览令牌签发/撤销/校验、发布前联检、不可变快照冻结与一键回滚
 */
import { Injectable, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { randomBytes } from 'node:crypto'
import { In } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { OutboxService } from '../../../worker/outbox.service'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductSkuEntity } from '../../pim/entities/pim-site-product-sku.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CMS_DNS_STATUS,
  CMS_OUTBOX_TASKS,
  CMS_PAGE_TYPE,
  CMS_PREVIEW_TOKEN_DEFAULT_TTL_MINUTES,
  CMS_RELEASE_STATUS,
  CMS_SITE_STATUS,
  CMS_TLS_STATUS,
  CMS_URL_LOCALE_MODE,
} from '../cms.constants'
import type { PublishSnapshotPayload } from '../cms.constants'
import { normalizePageSlug, sha256Hex } from '../cms.utils'
import { CmsCollectionEntity } from '../entities/cms-collection.entity'
import { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsPreviewTokenEntity } from '../entities/cms-preview-token.entity'
import { CmsPublishCatalogSnapshotEntity } from '../entities/cms-publish-catalog-snapshot.entity'
import { CmsPublishReleaseEntity } from '../entities/cms-publish-release.entity'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsErrorCode } from '../error-codes'
import { CmsCatalogSnapshotBuilder } from './catalog-snapshot.builder'
import type {
  CreatePreviewTokenDto,
  PreviewTokenVo,
  PublishPrecheckDto,
  PublishPrecheckResultVo,
  PublishReleaseVo,
  PublishSiteDto,
  PublishTriggerResultVo,
  RollbackSiteDto,
} from './dto/publish.dto'
import { SitePublishCheckerRegistry } from './site-publish-checker.registry'
import type { SitePublishCheckItem } from './site-publish-checker.registry'

@Injectable()
export class CmsPublishService {
  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    @InjectRepository(CmsSiteDomainEntity)
    private readonly domainRepository: Repository<CmsSiteDomainEntity>,
    @InjectRepository(CmsPageEntity)
    private readonly pageRepository: Repository<CmsPageEntity>,
    @InjectRepository(CmsPageBlockEntity)
    private readonly blockRepository: Repository<CmsPageBlockEntity>,
    @InjectRepository(CmsCollectionEntity)
    private readonly collectionRepository: Repository<CmsCollectionEntity>,
    @InjectRepository(CmsPreviewTokenEntity)
    private readonly previewTokenRepository: Repository<CmsPreviewTokenEntity>,
    @InjectRepository(CmsPublishReleaseEntity)
    private readonly releaseRepository: Repository<CmsPublishReleaseEntity>,
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository: Repository<PimSiteProductEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly outboxService: OutboxService,
    private readonly checkerRegistry: SitePublishCheckerRegistry,
    @Optional()
    private readonly catalogSnapshotBuilder?: CmsCatalogSnapshotBuilder,
    @Optional()
    @InjectRepository(PimSiteProductSkuEntity)
    private readonly siteProductSkuRepository?: Repository<PimSiteProductSkuEntity>,
  ) {}

  /** 生成高熵草稿预览令牌（SHA-256 哈希存库，默认 30 分钟过期） */
  async createPreviewToken(
    siteId: string,
    dto: CreatePreviewTokenDto,
    userId: string,
  ): Promise<PreviewTokenVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    const site = await this.getSiteExists(siteId)
    if (site.status === CMS_SITE_STATUS.DISABLED) {
      throw businessError(CmsErrorCode.SITE_DISABLED_FORBIDDEN.message, {
        code: CmsErrorCode.SITE_DISABLED_FORBIDDEN,
      })
    }

    const ttlMinutes = dto.ttlMinutes ?? CMS_PREVIEW_TOKEN_DEFAULT_TTL_MINUTES
    const plainToken = randomBytes(32).toString('base64url')
    const tokenHash = sha256Hex(plainToken)
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000)

    const saved = await this.previewTokenRepository.save(
      this.previewTokenRepository.create({
        siteId,
        tokenHash,
        expiresAt,
        revokedAt: null,
      }),
    )

    return {
      id: saved.id,
      siteId: saved.siteId,
      token: plainToken,
      expiresAt: saved.expiresAt,
      revokedAt: saved.revokedAt,
      createTime: saved.createTime,
    }
  }

  /** 手动撤销草稿预览令牌 */
  async revokePreviewToken(tokenId: string, userId: string): Promise<{ revoked: true }> {
    const tokenRecord = await this.previewTokenRepository.findOne({ where: { id: tokenId } })
    if (!tokenRecord) {
      throw businessError(CmsErrorCode.PREVIEW_TOKEN_INVALID.message, {
        code: CmsErrorCode.PREVIEW_TOKEN_INVALID,
      })
    }

    await this.siteScopeService.assertSiteAccess(userId, tokenRecord.siteId)
    if (!tokenRecord.revokedAt) {
      tokenRecord.revokedAt = new Date()
      await this.previewTokenRepository.save(tokenRecord)
    }

    return { revoked: true }
  }

  /** 校验预览令牌是否对指定站点有效（供 Storefront 公开解析使用） */
  async validatePreviewToken(siteId: string, plainToken: string): Promise<boolean> {
    const trimmed = plainToken.trim()
    if (!trimmed)
      return false

    const tokenHash = sha256Hex(trimmed)
    const record = await this.previewTokenRepository.findOne({
      where: { siteId, tokenHash },
    })
    if (record?.revokedAt !== null)
      return false

    return record.expiresAt.getTime() > Date.now()
  }

  /** 发布前联检（主域、默认语种首页与导航、有效上架商品与可插拔扩展检查） */
  async precheck(
    siteId: string,
    dto: PublishPrecheckDto,
    userId: string,
  ): Promise<PublishPrecheckResultVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    const site = await this.getSiteExists(siteId)

    const [domains, pages, blocks, publishedProductsCount] = await Promise.all([
      this.domainRepository.find({ where: { siteId } }),
      this.pageRepository.find({ where: { siteId } }),
      this.blockRepository.find({ where: { siteId } }),
      this.countPublishableProducts(siteId),
    ])

    const items: SitePublishCheckItem[] = []

    // 1. 站点状态检查
    if (site.status === CMS_SITE_STATUS.DISABLED) {
      items.push({
        key: 'site.status',
        label: '站点状态',
        passed: false,
        blocking: true,
        message: '站点已停用，禁止公开发布',
      })
    }

    // 2. 主域与 DNS/TLS 检查
    const primaryDomains = domains.filter(d => d.isPrimary)
    if (primaryDomains.length !== 1) {
      items.push({
        key: 'domain.primary',
        label: '站点主域',
        passed: false,
        blocking: true,
        message: CmsErrorCode.DOMAIN_PRIMARY_REQUIRED.message,
      })
    }
    else {
      const primary = primaryDomains[0]
      if (primary.dnsStatus === CMS_DNS_STATUS.FAILED) {
        items.push({
          key: 'domain.primary',
          label: '站点主域',
          passed: false,
          blocking: true,
          message: `主域 ${primary.host} DNS 解析异常，请修复后再发布`,
        })
      }
      else {
        items.push({
          key: 'domain.primary',
          label: '站点主域',
          passed: true,
          blocking: true,
          message: `主域 ${primary.host} 配置正常`,
        })
      }

      if (primary.tlsStatus !== CMS_TLS_STATUS.VALID) {
        items.push({
          key: 'domain.tls',
          label: '主域 TLS 证书',
          passed: false,
          blocking: false,
          message: `主域 ${primary.host} TLS 证书尚未就绪或临期，请注意检查`,
        })
      }
    }

    // 3. 默认语种首页与导航检查
    const defaultLocale = site.defaultLocale || 'en'
    const homePage = pages.find(
      p => p.isEnabled && (normalizePageSlug(p.slug) === '/' || p.pageType === CMS_PAGE_TYPE.HOME),
    )
    const hasHomeTitle = Boolean(homePage?.titleI18n?.[defaultLocale]?.trim())
    const navI18n = (site.navigationI18n ?? {})
    const hasNav = Object.keys(navI18n).length > 0

    if (!homePage || !hasHomeTitle || !hasNav) {
      const missingReasons: string[] = []
      if (!homePage)
        missingReasons.push('缺少启用中的首页（/）')
      else if (!hasHomeTitle)
        missingReasons.push(`首页缺少默认语种（${defaultLocale}）标题`)
      if (!hasNav)
        missingReasons.push('缺少站点导航配置（navigationI18n）')

      items.push({
        key: 'content.home_and_nav',
        label: '默认语种首页与导航',
        passed: false,
        blocking: true,
        message: missingReasons.join('；'),
      })
    }
    else {
      items.push({
        key: 'content.home_and_nav',
        label: '默认语种首页与导航',
        passed: true,
        blocking: true,
        message: `默认语种（${defaultLocale}）首页与导航配置完整`,
      })

      const extraLocales = (site.locales ?? []).filter(l => l !== defaultLocale)
      for (const locale of extraLocales) {
        if (!homePage.titleI18n?.[locale]?.trim()) {
          items.push({
            key: `content.locale.${locale}`,
            label: `多语言完整性（${locale}）`,
            passed: false,
            blocking: false,
            message: `首页缺少语种 ${locale} 的标题翻译`,
          })
        }
      }
    }

    // 4. 上架产品与区块引用检查
    if (publishedProductsCount < 1) {
      items.push({
        key: 'catalog.published_products',
        label: '站点上架产品',
        passed: false,
        blocking: true,
        message: '站点至少需要上架 1 个有效产品（且包含非停用 SKU）',
      })
    }
    else {
      items.push({
        key: 'catalog.published_products',
        label: '站点上架产品',
        passed: true,
        blocking: true,
        message: `已检测到 ${publishedProductsCount} 个有效上架产品`,
      })
    }

    const referencedCollectionIds = [
      ...new Set(
        blocks
          .map(b => b.config?.collectionId)
          .filter((val): val is string => typeof val === 'string' && val.length > 0),
      ),
    ]
    if (referencedCollectionIds.length > 0) {
      const cols = await this.collectionRepository.find({
        where: { id: In(referencedCollectionIds) },
      })
      const colIdSet = new Set(cols.map(c => c.id))
      const missingCols = referencedCollectionIds.filter(cid => !colIdSet.has(cid))
      if (missingCols.length > 0) {
        items.push({
          key: 'catalog.block_collection_ref',
          label: '区块产品集合引用',
          passed: false,
          blocking: true,
          message: `页面区块引用的产品集合不存在：${missingCols.join(', ')}`,
        })
      }
    }

    // 4.5 目录合规联检（单品语种、商品外链白名单）
    if (this.catalogSnapshotBuilder) {
      const catalogItems = await this.catalogSnapshotBuilder.validateCatalogForPublish(site)
      items.push(...catalogItems)
    }

    // 5. 可插拔扩展检查（crm/mail 注册器；未注册时执行 Stage 1 默认基础检查）
    const extItems = await this.checkerRegistry.runAll({
      site,
      domains,
      pages,
      blocks,
      publishedProductsCount,
      skipMailRouteCheck: dto.skipMailRouteCheck,
    })
    items.push(...extItems)

    const hasMailChecker = this.checkerRegistry.has('mail:routing')
    if (!hasMailChecker) {
      const contact = (site.contactConfig ?? {})
      const hasContactEmail = Boolean(
        (typeof contact.email === 'string' && contact.email.trim())
        || (typeof contact.inquiryEmail === 'string' && contact.inquiryEmail.trim()),
      )
      if (hasContactEmail) {
        items.push({
          key: 'mail.default_contact',
          label: '站点联系与邮箱入口',
          passed: true,
          blocking: true,
          message: '站点已配置对外联系/询盘邮箱',
        })
      }
      else if (dto.skipMailRouteCheck) {
        items.push({
          key: 'mail.default_contact',
          label: '站点联系与邮箱入口',
          passed: false,
          blocking: false,
          message: '已开启跳过邮箱联检开关（Stage 1 预发布模式）',
        })
      }
      else {
        items.push({
          key: 'mail.default_contact',
          label: '站点联系与邮箱入口',
          passed: false,
          blocking: true,
          message: '未配置站点对外联系邮箱或邮箱路由，请补充 contactConfig.email',
        })
      }
    }

    const blockingFailures = items.filter(item => !item.passed && item.blocking)
    const warnings = items.filter(item => !item.passed && !item.blocking)

    return {
      siteId,
      passed: blockingFailures.length === 0,
      blockingFailures,
      warnings,
      items,
    }
  }

  /** 冻结整站不可变快照并入队 cms.site.publish（发布成功由 Worker 更新生效版） */
  async publish(
    siteId: string,
    dto: PublishSiteDto,
    userId: string,
  ): Promise<PublishTriggerResultVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    const site = await this.getSiteExists(siteId)
    if (site.status === CMS_SITE_STATUS.DISABLED) {
      throw businessError(CmsErrorCode.SITE_DISABLED_FORBIDDEN.message, {
        code: CmsErrorCode.SITE_DISABLED_FORBIDDEN,
      })
    }

    const precheckResult = await this.precheck(siteId, dto, userId)
    if (!precheckResult.passed) {
      throw businessError(CmsErrorCode.PUBLISH_PRECHECK_FAILED.message, {
        code: CmsErrorCode.PUBLISH_PRECHECK_FAILED,
        data: precheckResult,
      })
    }

    const [domains, pages, blocks] = await Promise.all([
      this.domainRepository.find({ where: { siteId } }),
      this.pageRepository.find({
        where: { siteId, isEnabled: true },
        order: { sort: 'ASC', createTime: 'ASC' },
      }),
      this.blockRepository.find({
        where: { siteId, isVisible: true },
        order: { sort: 'ASC', createTime: 'ASC' },
      }),
    ])

    const snapshotPayload = this.buildSnapshotPayload(site, domains, pages, blocks)
    const builtCatalog = this.catalogSnapshotBuilder
      ? await this.catalogSnapshotBuilder.buildCatalogSnapshot(site)
      : null

    return this.dataSource.transaction(async (manager) => {
      const releaseRepo = manager.getRepository(CmsPublishReleaseEntity)
      const latest = await releaseRepo.findOne({
        where: { siteId },
        order: { versionNo: 'DESC' },
      })
      const nextVersionNo = (latest?.versionNo ?? 0) + 1

      const release = await releaseRepo.save(
        releaseRepo.create({
          siteId,
          versionNo: nextVersionNo,
          snapshotPayload,
          releaseNote: dto.releaseNote?.trim() ?? null,
          rollbackFromReleaseId: null,
          status: CMS_RELEASE_STATUS.PUBLISHING,
          errorMessage: null,
          publishedAt: null,
        }),
      )

      if (builtCatalog) {
        const catalogRepo = manager.getRepository(CmsPublishCatalogSnapshotEntity)
        await catalogRepo.save(
          catalogRepo.create({
            releaseId: release.id,
            siteId,
            versionNo: nextVersionNo,
            sourceCatalogReleaseId: null,
            catalogPayload: builtCatalog.payload,
            productCount: builtCatalog.productCount,
            skuCount: builtCatalog.skuCount,
            contentHash: builtCatalog.contentHash,
          }),
        )
      }

      const idempotencyKey = `cms:publish:${siteId}:v${nextVersionNo}`
      const enqueued = await this.outboxService.enqueue(
        {
          taskType: CMS_OUTBOX_TASKS.SITE_PUBLISH,
          idempotencyKey,
          connectionKey: `site:${siteId}`,
          isOutbound: false,
          payload: {
            siteId,
            releaseId: release.id,
            versionNo: nextVersionNo,
          },
        },
        manager,
      )

      return {
        release: this.toReleaseVo(release),
        outboxTaskId: enqueued.task.id,
        idempotencyKey,
      }
    })
  }

  /** 查看站点发布版本历史 */
  async listReleases(siteId: string, userId: string): Promise<PublishReleaseVo[]> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    await this.getSiteExists(siteId)

    const releases = await this.releaseRepository.find({
      where: { siteId },
      order: { versionNo: 'DESC' },
    })

    return releases.map(item => this.toReleaseVo(item))
  }

  /** 一键回滚至指定历史发布版本（原子切换线上版本并触发 Outbox 缓存刷新） */
  async rollback(
    siteId: string,
    releaseId: string,
    dto: RollbackSiteDto,
    userId: string,
  ): Promise<PublishTriggerResultVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    const site = await this.getSiteExists(siteId)
    if (site.status === CMS_SITE_STATUS.DISABLED) {
      throw businessError(CmsErrorCode.SITE_DISABLED_FORBIDDEN.message, {
        code: CmsErrorCode.SITE_DISABLED_FORBIDDEN,
      })
    }

    const targetRelease = await this.releaseRepository.findOne({
      where: { id: releaseId, siteId },
    })
    if (!targetRelease) {
      throw businessError(CmsErrorCode.RELEASE_NOT_EXISTS.message, {
        code: CmsErrorCode.RELEASE_NOT_EXISTS,
      })
    }
    if (targetRelease.status !== CMS_RELEASE_STATUS.SUPERSEDED) {
      throw businessError('仅允许回滚至已归档的历史生效版本（SUPERSEDED）')
    }

    return this.dataSource.transaction(async (manager) => {
      const releaseRepo = manager.getRepository(CmsPublishReleaseEntity)
      const siteRepo = manager.getRepository(CmsSiteEntity)

      const latest = await releaseRepo.findOne({
        where: { siteId },
        order: { versionNo: 'DESC' },
      })
      const nextVersionNo = (latest?.versionNo ?? 0) + 1
      const now = new Date()

      await releaseRepo
        .createQueryBuilder()
        .update(CmsPublishReleaseEntity)
        .set({ status: CMS_RELEASE_STATUS.SUPERSEDED })
        .where('site_id = :siteId AND status = :activeStatus', {
          siteId,
          activeStatus: CMS_RELEASE_STATUS.ACTIVE,
        })
        .execute()

      const trimmedNote = dto.releaseNote?.trim()
      const newRelease = await releaseRepo.save(
        releaseRepo.create({
          siteId,
          versionNo: nextVersionNo,
          snapshotPayload: targetRelease.snapshotPayload,
          releaseNote:
            trimmedNote && trimmedNote.length > 0
              ? trimmedNote
              : `回滚至版本 v${targetRelease.versionNo}`,
          rollbackFromReleaseId: targetRelease.id,
          status: CMS_RELEASE_STATUS.ACTIVE,
          errorMessage: null,
          publishedAt: now,
        }),
      )

      // 同步回滚目录公开投影（零拷贝引用历史目录快照，确保页面与商品/SKU 同步回滚）
      if (this.catalogSnapshotBuilder) {
        const catalogRepo = manager.getRepository(CmsPublishCatalogSnapshotEntity)
        const targetCatalog = await catalogRepo.findOne({
          where: { releaseId: targetRelease.id, siteId },
        })
        if (targetCatalog) {
          await catalogRepo.save(
            catalogRepo.create({
              releaseId: newRelease.id,
              siteId,
              versionNo: nextVersionNo,
              sourceCatalogReleaseId: targetCatalog.sourceCatalogReleaseId ?? targetCatalog.releaseId,
              catalogPayload: null,
              productCount: targetCatalog.productCount,
              skuCount: targetCatalog.skuCount,
              contentHash: targetCatalog.contentHash,
            }),
          )
        }
      }

      await siteRepo.update(siteId, {
        publishedReleaseId: newRelease.id,
        publishedAt: now,
        status: CMS_SITE_STATUS.ACTIVE,
      })

      const idempotencyKey = `cms:publish:${siteId}:v${nextVersionNo}`
      const enqueued = await this.outboxService.enqueue(
        {
          taskType: CMS_OUTBOX_TASKS.SITE_PUBLISH,
          idempotencyKey,
          connectionKey: `site:${siteId}`,
          isOutbound: false,
          payload: {
            siteId,
            releaseId: newRelease.id,
            versionNo: nextVersionNo,
            alreadyActivated: true,
            rollbackFromReleaseId: targetRelease.id,
          },
        },
        manager,
      )

      return {
        release: this.toReleaseVo(newRelease),
        outboxTaskId: enqueued.task.id,
        idempotencyKey,
      }
    })
  }

  private async countPublishableProducts(siteId: string): Promise<number> {
    const siteProducts = await this.siteProductRepository.find({
      where: { siteId, isPublished: true },
    })
    if (siteProducts.length === 0)
      return 0

    const productIds = [...new Set(siteProducts.map(sp => sp.productId))]
    const siteProductIds = siteProducts.map(sp => sp.id)
    const [products, skus, whitelistRows] = await Promise.all([
      this.productRepository.find({ where: { id: In(productIds) } }),
      this.skuRepository.find({ where: { productId: In(productIds) } }),
      this.siteProductSkuRepository && siteProductIds.length > 0
        ? this.siteProductSkuRepository.find({ where: { siteProductId: In(siteProductIds) } })
        : Promise.resolve([] as PimSiteProductSkuEntity[]),
    ])

    const activeProducts = new Set(
      products.filter(p => p.status === PIM_PRODUCT_STATUS.ACTIVE).map(p => p.id),
    )
    const activeSkuById = new Map(
      skus.filter(s => s.status === PIM_SKU_STATUS.ACTIVE).map(s => [s.id, s]),
    )
    const activeSkuProducts = new Set(
      [...activeSkuById.values()].map(s => s.productId),
    )

    const whitelistBySiteProductId = new Map<string, string[]>()
    for (const row of whitelistRows) {
      const list = whitelistBySiteProductId.get(row.siteProductId) ?? []
      list.push(row.skuId)
      whitelistBySiteProductId.set(row.siteProductId, list)
    }

    let count = 0
    for (const sp of siteProducts) {
      if (!activeProducts.has(sp.productId))
        continue

      const wlSkuIds = whitelistBySiteProductId.get(sp.id)
      if (wlSkuIds && wlSkuIds.length > 0) {
        const hasValidWhitelistSku = wlSkuIds.some((skuId) => {
          const sku = activeSkuById.get(skuId)
          return sku?.productId === sp.productId
        })
        if (hasValidWhitelistSku)
          count += 1
      }
      else if (activeSkuProducts.has(sp.productId)) {
        count += 1
      }
    }
    return count
  }

  private buildSnapshotPayload(
    site: CmsSiteEntity,
    domains: CmsSiteDomainEntity[],
    pages: CmsPageEntity[],
    blocks: CmsPageBlockEntity[],
  ): PublishSnapshotPayload {
    const primaryHost = domains.find(d => d.isPrimary)?.host ?? ''
    const aliasHosts = domains.filter(d => !d.isPrimary).map(d => d.host)

    const blocksByPage = new Map<string, CmsPageBlockEntity[]>()
    for (const block of blocks) {
      const list = blocksByPage.get(block.pageId) ?? []
      list.push(block)
      blocksByPage.set(block.pageId, list)
    }

    return {
      site: {
        id: site.id,
        code: site.code,
        name: site.name,
        locales: site.locales ?? ['en'],
        defaultLocale: site.defaultLocale,
        urlLocaleMode: site.urlLocaleMode ?? CMS_URL_LOCALE_MODE.QUERY,
        siteConfig: site.siteConfig ?? {},
        themeConfig: site.themeConfig ?? {},
        contactConfig: site.contactConfig ?? {},
        navigationI18n: site.navigationI18n ?? {},
        seoDefaultsI18n: site.seoDefaultsI18n ?? {},
        defaultCollectionId: site.defaultCollectionId,
      },
      primaryHost,
      aliasHosts,
      pages: pages.map((page) => {
        const pageBlocks = (blocksByPage.get(page.id) ?? []).sort((a, b) => a.sort - b.sort)
        return {
          id: page.id,
          slug: normalizePageSlug(page.slug),
          pageType: page.pageType,
          titleI18n: page.titleI18n ?? {},
          seoI18n: page.seoI18n ?? {},
          sort: page.sort,
          blocks: pageBlocks.map(block => ({
            id: block.id,
            blockKey: block.blockKey,
            blockType: block.blockType,
            config: block.config ?? {},
            contentI18n: block.contentI18n ?? {},
            sort: block.sort,
            isVisible: block.isVisible,
          })),
          updatedAt: page.updateTime ? page.updateTime.toISOString() : new Date().toISOString(),
        }
      }),
      generatedAt: new Date().toISOString(),
    }
  }

  private async getSiteExists(siteId: string): Promise<CmsSiteEntity> {
    const site = await this.siteRepository.findOne({ where: { id: siteId } })
    if (!site) {
      throw businessError(CmsErrorCode.SITE_NOT_EXISTS.message, {
        code: CmsErrorCode.SITE_NOT_EXISTS,
      })
    }
    return site
  }

  private toReleaseVo(release: CmsPublishReleaseEntity): PublishReleaseVo {
    return {
      id: release.id,
      siteId: release.siteId,
      versionNo: release.versionNo,
      snapshotPayload: release.snapshotPayload,
      releaseNote: release.releaseNote,
      rollbackFromReleaseId: release.rollbackFromReleaseId,
      status: release.status,
      errorMessage: release.errorMessage,
      publishedAt: release.publishedAt,
      createTime: release.createTime,
      updateTime: release.updateTime,
    }
  }
}
