/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点模板服务：提供模板 CRUD、变更影响范围预览与保留站点覆写的增量/强制同步
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { CMS_ENABLE_STATUS } from '../cms.constants'
import type { TemplatePageSchema } from '../cms.constants'
import { normalizePageSlug } from '../cms.utils'
import { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsTemplateEntity } from '../entities/cms-template.entity'
import { CmsErrorCode } from '../error-codes'
import type {
  TemplateCreateDto,
  TemplateImpactPreviewVo,
  TemplatePageDto,
  TemplateSiteImpactItemVo,
  TemplateSyncResultVo,
  TemplateSyncSiteDetailVo,
  TemplateSyncSitesDto,
  TemplateUpdateDto,
  TemplateVo,
} from './dto/template.dto'

@Injectable()
export class CmsTemplateService {
  constructor(
    @InjectRepository(CmsTemplateEntity)
    private readonly templateRepository: Repository<CmsTemplateEntity>,
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    @InjectRepository(CmsPageEntity)
    private readonly pageRepository: Repository<CmsPageEntity>,
    @InjectRepository(CmsPageBlockEntity)
    private readonly blockRepository: Repository<CmsPageBlockEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  async getPage(dto: TemplatePageDto): Promise<PageResult<TemplateVo>> {
    const qb = this.templateRepository
      .createQueryBuilder('tpl')
      .orderBy('tpl.createTime', 'DESC')

    if (dto.status !== undefined)
      qb.andWhere('tpl.status = :status', { status: dto.status })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('(tpl.code ILIKE :kw OR tpl.name ILIKE :kw)', { kw: `%${keyword}%` })
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toVo(item)),
      total,
    }
  }

  async getById(id: string): Promise<TemplateVo> {
    const entity = await this.getExists(id)
    return this.toVo(entity)
  }

  async create(dto: TemplateCreateDto): Promise<TemplateVo> {
    const code = dto.code.trim()
    const duplicated = await this.templateRepository.findOne({ where: { code } })
    if (duplicated) {
      throw businessError(CmsErrorCode.TEMPLATE_CODE_DUPLICATE.message, {
        code: CmsErrorCode.TEMPLATE_CODE_DUPLICATE,
      })
    }

    const entity = this.templateRepository.create({
      code,
      name: dto.name.trim(),
      description: dto.description?.trim() ?? null,
      templateVersion: 1,
      themeTokens: dto.themeTokens ?? {},
      defaultPagesSchema: this.normalizePagesSchema(dto.defaultPagesSchema ?? []),
      status: dto.status ?? CMS_ENABLE_STATUS.ENABLED,
    })

    const saved = await this.templateRepository.save(entity)
    return this.toVo(saved)
  }

  async update(id: string, dto: TemplateUpdateDto): Promise<TemplateVo> {
    const entity = await this.getExists(id)

    let schemaOrTokensChanged = false
    if (dto.name !== undefined)
      entity.name = dto.name.trim()
    if (dto.description !== undefined)
      entity.description = dto.description?.trim() ?? null
    if (dto.themeTokens !== undefined) {
      entity.themeTokens = dto.themeTokens
      schemaOrTokensChanged = true
    }
    if (dto.defaultPagesSchema !== undefined) {
      entity.defaultPagesSchema = this.normalizePagesSchema(dto.defaultPagesSchema)
      schemaOrTokensChanged = true
    }
    if (dto.status !== undefined)
      entity.status = dto.status

    if (schemaOrTokensChanged)
      entity.templateVersion += 1

    const saved = await this.templateRepository.save(entity)
    return this.toVo(saved)
  }

  /** 预览模板变更对各关联站点页面/区块的影响范围（受 SiteScope 约束） */
  async impactPreview(id: string, userId: string): Promise<TemplateImpactPreviewVo> {
    const template = await this.getExists(id)
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }

    let sites: CmsSiteEntity[]
    if (!scope.isAllScope && scope.allowedSiteIds !== 'ALL') {
      if (scope.allowedSiteIds.length === 0) {
        sites = []
      }
      else {
        sites = await this.siteRepository.find({
          where: { templateId: id, id: In(scope.allowedSiteIds) },
          order: { createTime: 'DESC' },
        })
      }
    }
    else {
      sites = await this.siteRepository.find({
        where: { templateId: id },
        order: { createTime: 'DESC' },
      })
    }

    if (sites.length === 0) {
      return {
        templateId: template.id,
        templateCode: template.code,
        templateVersion: template.templateVersion,
        affectedSiteCount: 0,
        sites: [],
      }
    }

    const siteIds = sites.map(site => site.id)
    const [pages, blocks] = await Promise.all([
      this.pageRepository.find({ where: { siteId: In(siteIds) } }),
      this.blockRepository.find({ where: { siteId: In(siteIds) } }),
    ])

    const pagesBySite = new Map<string, CmsPageEntity[]>()
    for (const page of pages) {
      const list = pagesBySite.get(page.siteId) ?? []
      list.push(page)
      pagesBySite.set(page.siteId, list)
    }

    const blocksByPage = new Map<string, CmsPageBlockEntity[]>()
    for (const block of blocks) {
      const list = blocksByPage.get(block.pageId) ?? []
      list.push(block)
      blocksByPage.set(block.pageId, list)
    }

    const siteImpacts: TemplateSiteImpactItemVo[] = sites.map((site) => {
      const sitePages = pagesBySite.get(site.id) ?? []
      const pageBySlug = new Map(sitePages.map(p => [normalizePageSlug(p.slug), p]))
      const overriddenBlocks: TemplateSiteImpactItemVo['overriddenBlocks'] = []
      const syncableBlocks: TemplateSiteImpactItemVo['syncableBlocks'] = []
      const missingPages: string[] = []
      const missingBlocks: TemplateSiteImpactItemVo['missingBlocks'] = []

      for (const pageSchema of template.defaultPagesSchema ?? []) {
        const slug = normalizePageSlug(pageSchema.slug)
        const existingPage = pageBySlug.get(slug)
        if (!existingPage) {
          missingPages.push(slug)
          continue
        }

        const pageBlocks = blocksByPage.get(existingPage.id) ?? []
        const blockByKey = new Map(pageBlocks.map(b => [b.blockKey, b]))
        for (const blockSchema of pageSchema.blocks ?? []) {
          const existingBlock = blockByKey.get(blockSchema.blockKey)
          if (!existingBlock) {
            missingBlocks.push({
              pageSlug: slug,
              blockKey: blockSchema.blockKey,
              blockType: blockSchema.blockType,
            })
          }
          else if (existingBlock.isOverridden) {
            overriddenBlocks.push({
              pageSlug: slug,
              blockKey: blockSchema.blockKey,
              blockType: blockSchema.blockType,
            })
          }
          else {
            syncableBlocks.push({
              pageSlug: slug,
              blockKey: blockSchema.blockKey,
              blockType: blockSchema.blockType,
            })
          }
        }
      }

      const themeOverridden = site.themeConfig?.isOverridden === true

      return {
        siteId: site.id,
        siteCode: site.code,
        siteName: site.name,
        syncedTemplateVersion: site.syncedTemplateVersion,
        latestTemplateVersion: template.templateVersion,
        needsSync:
          site.syncedTemplateVersion < template.templateVersion
          || missingPages.length > 0
          || missingBlocks.length > 0,
        themeOverridden,
        overriddenBlocks,
        syncableBlocks,
        missingPages,
        missingBlocks,
      }
    })

    return {
      templateId: template.id,
      templateCode: template.code,
      templateVersion: template.templateVersion,
      affectedSiteCount: siteImpacts.length,
      sites: siteImpacts,
    }
  }

  /** 向选定站点批量同步模板更新：默认跳过 isOverridden=true 的区块与主题覆写，支持 forceOverride */
  async syncSites(
    id: string,
    dto: TemplateSyncSitesDto,
    userId: string,
  ): Promise<TemplateSyncResultVo> {
    const template = await this.getExists(id)
    const uniqueSiteIds = [...new Set(dto.siteIds)]
    const forceOverride = dto.forceOverride ?? false

    for (const siteId of uniqueSiteIds)
      await this.siteScopeService.assertSiteAccess(userId, siteId)

    const details: TemplateSyncSiteDetailVo[] = []

    await this.dataSource.transaction(async (manager) => {
      const siteRepo = manager.getRepository(CmsSiteEntity)
      const pageRepo = manager.getRepository(CmsPageEntity)
      const blockRepo = manager.getRepository(CmsPageBlockEntity)

      for (const siteId of uniqueSiteIds) {
        const site = await siteRepo.findOne({ where: { id: siteId } })
        if (!site) {
          throw businessError(CmsErrorCode.SITE_NOT_EXISTS.message, {
            code: CmsErrorCode.SITE_NOT_EXISTS,
          })
        }

        const detail: TemplateSyncSiteDetailVo = {
          siteId: site.id,
          siteCode: site.code,
          addedPages: 0,
          addedBlocks: 0,
          updatedBlocks: 0,
          skippedOverriddenBlocks: 0,
          themeUpdated: false,
        }

        const currentTheme = (site.themeConfig ?? {})
        if (forceOverride || currentTheme.isOverridden !== true) {
          site.themeConfig = {
            ...currentTheme,
            ...template.themeTokens,
            isOverridden: false,
          }
          detail.themeUpdated = true
        }

        const existingPages = await pageRepo.find({ where: { siteId: site.id } })
        const pageBySlug = new Map(existingPages.map(p => [normalizePageSlug(p.slug), p]))

        const existingBlocks = await blockRepo.find({ where: { siteId: site.id } })
        const blocksByPageId = new Map<string, CmsPageBlockEntity[]>()
        for (const block of existingBlocks) {
          const list = blocksByPageId.get(block.pageId) ?? []
          list.push(block)
          blocksByPageId.set(block.pageId, list)
        }

        for (const pageSchema of template.defaultPagesSchema ?? []) {
          const slug = normalizePageSlug(pageSchema.slug)
          let page = pageBySlug.get(slug)

          if (!page) {
            page = await pageRepo.save(
              pageRepo.create({
                siteId: site.id,
                slug,
                pageType: pageSchema.pageType,
                titleI18n: pageSchema.titleI18n ?? {},
                seoI18n: pageSchema.seoI18n ?? {},
                isEnabled: pageSchema.isEnabled ?? true,
                sort: pageSchema.sort ?? 0,
              }),
            )
            detail.addedPages += 1
            pageBySlug.set(slug, page)
          }

          const pageBlocks = blocksByPageId.get(page.id) ?? []
          const blockByKey = new Map(pageBlocks.map(b => [b.blockKey, b]))

          for (const [index, blockSchema] of (pageSchema.blocks ?? []).entries()) {
            const existingBlock = blockByKey.get(blockSchema.blockKey)
            if (!existingBlock) {
              await blockRepo.save(
                blockRepo.create({
                  siteId: site.id,
                  pageId: page.id,
                  blockKey: blockSchema.blockKey,
                  blockType: blockSchema.blockType,
                  isOverridden: false,
                  config: blockSchema.config ?? {},
                  contentI18n: blockSchema.contentI18n ?? {},
                  sort: blockSchema.sort ?? index,
                  isVisible: blockSchema.isVisible ?? true,
                }),
              )
              detail.addedBlocks += 1
              continue
            }

            if (existingBlock.isOverridden && !forceOverride) {
              detail.skippedOverriddenBlocks += 1
              continue
            }

            existingBlock.blockType = blockSchema.blockType
            existingBlock.config = blockSchema.config ?? {}
            existingBlock.contentI18n = blockSchema.contentI18n ?? {}
            existingBlock.sort = blockSchema.sort ?? index
            existingBlock.isVisible = blockSchema.isVisible ?? true
            existingBlock.isOverridden = false
            await blockRepo.save(existingBlock)
            detail.updatedBlocks += 1
          }
        }

        site.templateId = template.id
        site.syncedTemplateVersion = template.templateVersion
        await siteRepo.save(site)

        details.push(detail)
      }
    })

    return {
      templateId: template.id,
      templateVersion: template.templateVersion,
      forceOverride,
      syncedSiteCount: details.length,
      details,
    }
  }

  async getExists(id: string): Promise<CmsTemplateEntity> {
    const entity = await this.templateRepository.findOne({ where: { id } })
    if (!entity) {
      throw businessError(CmsErrorCode.TEMPLATE_NOT_EXISTS.message, {
        code: CmsErrorCode.TEMPLATE_NOT_EXISTS,
      })
    }
    return entity
  }

  private normalizePagesSchema(schema: TemplatePageSchema[]): TemplatePageSchema[] {
    return schema.map(page => ({
      ...page,
      slug: normalizePageSlug(page.slug),
      blocks: (page.blocks ?? []).map((block, index) => ({
        ...block,
        sort: block.sort ?? index,
        isVisible: block.isVisible ?? true,
      })),
    }))
  }

  private toVo(entity: CmsTemplateEntity): TemplateVo {
    return {
      id: entity.id,
      code: entity.code,
      name: entity.name,
      description: entity.description,
      templateVersion: entity.templateVersion,
      themeTokens: entity.themeTokens ?? {},
      defaultPagesSchema: entity.defaultPagesSchema ?? [],
      status: entity.status,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
