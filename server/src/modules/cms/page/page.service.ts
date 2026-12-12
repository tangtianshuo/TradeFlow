/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站内双语页面与区块服务：维护站内页面 CRUD、区块编排保存及人工覆写标记（isOverridden=true）
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In, Not } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { normalizePageSlug } from '../cms.utils'
import { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsErrorCode } from '../error-codes'
import type {
  CreateSitePageDto,
  PageBlockVo,
  SavePageBlocksDto,
  SitePageVo,
  UpdateSitePageDto,
} from './dto/page.dto'

@Injectable()
export class CmsPageService {
  constructor(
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

  async listBySite(siteId: string, userId: string): Promise<SitePageVo[]> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    await this.assertSiteExists(siteId)

    const pages = await this.pageRepository.find({
      where: { siteId },
      order: { sort: 'ASC', createTime: 'ASC' },
    })

    if (pages.length === 0)
      return []

    const blocks = await this.blockRepository.find({
      where: { pageId: In(pages.map(p => p.id)) },
      order: { sort: 'ASC', createTime: 'ASC' },
    })
    const blocksByPage = new Map<string, CmsPageBlockEntity[]>()
    for (const block of blocks) {
      const list = blocksByPage.get(block.pageId) ?? []
      list.push(block)
      blocksByPage.set(block.pageId, list)
    }

    return pages.map(page => this.toPageVo(page, blocksByPage.get(page.id) ?? []))
  }

  async createPage(
    siteId: string,
    dto: CreateSitePageDto,
    userId: string,
  ): Promise<SitePageVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    await this.assertSiteExists(siteId)

    const slug = normalizePageSlug(dto.slug)
    const duplicated = await this.pageRepository.findOne({ where: { siteId, slug } })
    if (duplicated) {
      throw businessError(CmsErrorCode.PAGE_SLUG_DUPLICATE.message, {
        code: CmsErrorCode.PAGE_SLUG_DUPLICATE,
      })
    }

    const page = await this.pageRepository.save(
      this.pageRepository.create({
        siteId,
        slug,
        pageType: dto.pageType,
        titleI18n: dto.titleI18n,
        seoI18n: dto.seoI18n ?? {},
        isEnabled: dto.isEnabled ?? true,
        sort: dto.sort ?? 0,
      }),
    )

    return this.toPageVo(page, [])
  }

  async updatePage(
    pageId: string,
    dto: UpdateSitePageDto,
    userId: string,
  ): Promise<SitePageVo> {
    const page = await this.getPageExists(pageId)
    await this.siteScopeService.assertSiteAccess(userId, page.siteId)

    if (dto.slug !== undefined) {
      const slug = normalizePageSlug(dto.slug)
      const duplicated = await this.pageRepository.findOne({
        where: { siteId: page.siteId, slug, id: Not(page.id) },
      })
      if (duplicated) {
        throw businessError(CmsErrorCode.PAGE_SLUG_DUPLICATE.message, {
          code: CmsErrorCode.PAGE_SLUG_DUPLICATE,
        })
      }
      page.slug = slug
    }

    if (dto.pageType !== undefined)
      page.pageType = dto.pageType
    if (dto.titleI18n !== undefined)
      page.titleI18n = dto.titleI18n
    if (dto.seoI18n !== undefined)
      page.seoI18n = dto.seoI18n
    if (dto.isEnabled !== undefined)
      page.isEnabled = dto.isEnabled
    if (dto.sort !== undefined)
      page.sort = dto.sort

    const saved = await this.pageRepository.save(page)
    const blocks = await this.blockRepository.find({
      where: { pageId: saved.id },
      order: { sort: 'ASC', createTime: 'ASC' },
    })

    return this.toPageVo(saved, blocks)
  }

  /** 保存页面区块编排与双语文案（标记 isOverridden=true 以在模板同步时保留站点定制） */
  async saveBlocks(
    pageId: string,
    dto: SavePageBlocksDto,
    userId: string,
  ): Promise<SitePageVo> {
    const page = await this.getPageExists(pageId)
    await this.siteScopeService.assertSiteAccess(userId, page.siteId)

    const seenKeys = new Set<string>()
    for (const block of dto.blocks) {
      const key = block.blockKey.trim()
      if (seenKeys.has(key))
        throw businessError(`页面下存在重复区块标识：${key}`)
      seenKeys.add(key)
    }

    const savedBlocks = await this.dataSource.transaction(async (manager) => {
      const blockRepo = manager.getRepository(CmsPageBlockEntity)
      const existing = await blockRepo.find({ where: { pageId: page.id } })
      const existingByKey = new Map(existing.map(b => [b.blockKey, b]))

      const retainedIds = new Set<string>()
      const result: CmsPageBlockEntity[] = []

      for (const [index, input] of dto.blocks.entries()) {
        const blockKey = input.blockKey.trim()
        const matched = existingByKey.get(blockKey)

        if (matched) {
          matched.blockType = input.blockType.trim()
          matched.config = input.config ?? {}
          matched.contentI18n = input.contentI18n ?? {}
          matched.sort = input.sort ?? index
          matched.isVisible = input.isVisible ?? true
          matched.isOverridden = true
          const updated = await blockRepo.save(matched)
          retainedIds.add(updated.id)
          result.push(updated)
        }
        else {
          const created = await blockRepo.save(
            blockRepo.create({
              siteId: page.siteId,
              pageId: page.id,
              blockKey,
              blockType: input.blockType.trim(),
              isOverridden: true,
              config: input.config ?? {},
              contentI18n: input.contentI18n ?? {},
              sort: input.sort ?? index,
              isVisible: input.isVisible ?? true,
            }),
          )
          retainedIds.add(created.id)
          result.push(created)
        }
      }

      const toDeleteIds = existing.filter(b => !retainedIds.has(b.id)).map(b => b.id)
      if (toDeleteIds.length > 0)
        await blockRepo.softDelete(toDeleteIds)

      return result.sort((a, b) => a.sort - b.sort)
    })

    return this.toPageVo(page, savedBlocks)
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

  private async getPageExists(pageId: string): Promise<CmsPageEntity> {
    const page = await this.pageRepository.findOne({ where: { id: pageId } })
    if (!page) {
      throw businessError(CmsErrorCode.PAGE_NOT_EXISTS.message, {
        code: CmsErrorCode.PAGE_NOT_EXISTS,
      })
    }
    return page
  }

  private toBlockVo(block: CmsPageBlockEntity): PageBlockVo {
    return {
      id: block.id,
      siteId: block.siteId,
      pageId: block.pageId,
      blockKey: block.blockKey,
      blockType: block.blockType,
      isOverridden: block.isOverridden,
      config: block.config ?? {},
      contentI18n: block.contentI18n ?? {},
      sort: block.sort,
      isVisible: block.isVisible,
      createTime: block.createTime,
      updateTime: block.updateTime,
    }
  }

  private toPageVo(page: CmsPageEntity, blocks: CmsPageBlockEntity[]): SitePageVo {
    return {
      id: page.id,
      siteId: page.siteId,
      slug: page.slug,
      pageType: page.pageType,
      titleI18n: page.titleI18n ?? {},
      seoI18n: page.seoI18n ?? {},
      isEnabled: page.isEnabled,
      sort: page.sort,
      blocks: blocks.map(b => this.toBlockVo(b)),
      createTime: page.createTime,
      updateTime: page.updateTime,
    }
  }
}
