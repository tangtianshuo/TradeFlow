/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点独立分类树服务：支持同站父级校验、防环检测（深度 <= 50）、删除/停用引用保护与商品多分类绑定
 */
import { Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Not } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimErrorCode } from '../../pim/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import { CmsSiteProductCategoryEntity } from '../entities/cms-site-product-category.entity'
import { CmsErrorCode } from '../error-codes'
import type {
  BindSiteProductCategoriesDto,
  CreateSiteCategoryDto,
  UpdateSiteCategoryDto,
} from './dto/site-category.dto'

const MAX_CATEGORY_DEPTH = 50

@Injectable()
export class CmsSiteCategoryService {
  constructor(
    @InjectRepository(CmsSiteCategoryEntity)
    private readonly categoryRepository: Repository<CmsSiteCategoryEntity>,
    @InjectRepository(CmsSiteProductCategoryEntity)
    private readonly productCategoryRepository: Repository<CmsSiteProductCategoryEntity>,
    private readonly siteScopeService: SiteScopeService,
    @Optional()
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository?: Repository<PimSiteProductEntity>,
  ) {}

  async listBySite(siteId: string, userId: string): Promise<CmsSiteCategoryEntity[]> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    return this.categoryRepository.find({
      where: { siteId },
      order: { sort: 'ASC', createTime: 'ASC' },
    })
  }

  async create(dto: CreateSiteCategoryDto, userId: string): Promise<CmsSiteCategoryEntity> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    const slug = dto.slug.trim()

    await this.assertSlugUnique(dto.siteId, slug)
    const isEnabled = dto.isEnabled ?? true
    if (dto.parentId)
      await this.assertValidParent(dto.siteId, null, dto.parentId, isEnabled)

    const entity = this.categoryRepository.create({
      siteId: dto.siteId,
      parentId: dto.parentId ?? null,
      slug,
      nameI18n: dto.nameI18n,
      descriptionI18n: dto.descriptionI18n ?? {},
      imageAssetId: dto.imageAssetId ?? null,
      seoI18n: dto.seoI18n ?? {},
      buyingGuideI18n: dto.buyingGuideI18n ?? {},
      comparisonParametersI18n: dto.comparisonParametersI18n ?? {},
      sort: dto.sort ?? 0,
      isEnabled: dto.isEnabled ?? true,
    })

    return this.categoryRepository.save(entity)
  }

  async update(
    id: string,
    dto: UpdateSiteCategoryDto,
    userId: string,
  ): Promise<CmsSiteCategoryEntity> {
    const existing = await this.categoryRepository.findOne({ where: { id } })
    if (!existing) {
      throw businessError(CmsErrorCode.SITE_CATEGORY_NOT_EXISTS.message, {
        code: CmsErrorCode.SITE_CATEGORY_NOT_EXISTS,
      })
    }

    await this.siteScopeService.assertSiteAccess(userId, existing.siteId)

    if (dto.slug !== undefined) {
      const slug = dto.slug.trim()
      if (slug !== existing.slug)
        await this.assertSlugUnique(existing.siteId, slug, existing.id)
      existing.slug = slug
    }

    const nextIsEnabled = dto.isEnabled ?? existing.isEnabled
    const nextParentId = dto.parentId !== undefined ? dto.parentId : existing.parentId

    if (
      nextParentId !== null
      && (dto.parentId !== undefined || (dto.isEnabled === true && !existing.isEnabled))
    ) {
      await this.assertValidParent(existing.siteId, existing.id, nextParentId, nextIsEnabled)
    }
    if (dto.parentId !== undefined)
      existing.parentId = dto.parentId

    if (dto.isEnabled === false && existing.isEnabled)
      await this.assertNotInUse(existing.siteId, existing.id)

    if (dto.nameI18n !== undefined)
      existing.nameI18n = dto.nameI18n
    if (dto.descriptionI18n !== undefined)
      existing.descriptionI18n = dto.descriptionI18n
    if (dto.imageAssetId !== undefined)
      existing.imageAssetId = dto.imageAssetId
    if (dto.seoI18n !== undefined)
      existing.seoI18n = dto.seoI18n
    if (dto.buyingGuideI18n !== undefined)
      existing.buyingGuideI18n = dto.buyingGuideI18n
    if (dto.comparisonParametersI18n !== undefined)
      existing.comparisonParametersI18n = dto.comparisonParametersI18n
    if (dto.sort !== undefined)
      existing.sort = dto.sort
    if (dto.isEnabled !== undefined)
      existing.isEnabled = dto.isEnabled

    return this.categoryRepository.save(existing)
  }

  async remove(id: string, userId: string): Promise<{ deleted: true }> {
    const existing = await this.categoryRepository.findOne({ where: { id } })
    if (!existing) {
      throw businessError(CmsErrorCode.SITE_CATEGORY_NOT_EXISTS.message, {
        code: CmsErrorCode.SITE_CATEGORY_NOT_EXISTS,
      })
    }

    await this.siteScopeService.assertSiteAccess(userId, existing.siteId)
    await this.assertNotInUse(existing.siteId, existing.id)
    await this.categoryRepository.softRemove(existing)
    return { deleted: true }
  }

  /** 为站点上架商品绑定本站启用的分类列表 */
  async bindProductCategories(
    dto: BindSiteProductCategoriesDto,
    userId: string,
  ): Promise<CmsSiteProductCategoryEntity[]> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    if (this.siteProductRepository) {
      const siteProduct = await this.siteProductRepository.findOne({
        where: { id: dto.siteProductId, siteId: dto.siteId },
      })
      if (!siteProduct) {
        throw businessError(PimErrorCode.SITE_PRODUCT_NOT_EXISTS.message, {
          code: PimErrorCode.SITE_PRODUCT_NOT_EXISTS,
        })
      }
    }
    const uniqueCategoryIds = [...new Set(dto.categoryIds)]

    if (uniqueCategoryIds.length > 0) {
      const categories = await this.categoryRepository.find({
        where: { id: In(uniqueCategoryIds) },
      })
      const catById = new Map(categories.map(c => [c.id, c]))
      for (const catId of uniqueCategoryIds) {
        const cat = catById.get(catId)
        if (cat?.siteId !== dto.siteId || !cat.isEnabled) {
          throw businessError(CmsErrorCode.SITE_CATEGORY_NOT_EXISTS.message, {
            code: CmsErrorCode.SITE_CATEGORY_NOT_EXISTS,
          })
        }
      }
    }

    const existing = await this.productCategoryRepository.find({
      where: { siteId: dto.siteId, siteProductId: dto.siteProductId },
    })
    const existingByCatId = new Map(existing.map(row => [row.categoryId, row]))
    const targetSet = new Set(uniqueCategoryIds)

    const toDelete = existing.filter(row => !targetSet.has(row.categoryId))
    if (toDelete.length > 0)
      await this.productCategoryRepository.softRemove(toDelete)

    const toSave: CmsSiteProductCategoryEntity[] = []
    for (let idx = 0; idx < uniqueCategoryIds.length; idx += 1) {
      const categoryId = uniqueCategoryIds[idx]
      const current = existingByCatId.get(categoryId)
      if (current) {
        current.sort = idx
        toSave.push(current)
      }
      else {
        toSave.push(
          this.productCategoryRepository.create({
            siteId: dto.siteId,
            siteProductId: dto.siteProductId,
            categoryId,
            sort: idx,
          }),
        )
      }
    }

    return toSave.length > 0 ? this.productCategoryRepository.save(toSave) : []
  }

  async listProductCategoryIds(
    siteId: string,
    siteProductId: string,
    userId: string,
  ): Promise<string[]> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    const rows = await this.productCategoryRepository.find({
      where: { siteId, siteProductId },
      order: { sort: 'ASC', createTime: 'ASC' },
    })
    return rows.map(row => row.categoryId)
  }

  private async assertSlugUnique(
    siteId: string,
    slug: string,
    excludeId?: string,
  ): Promise<void> {
    const duplicated = await this.categoryRepository.findOne({
      where: excludeId
        ? { siteId, slug, id: Not(excludeId) }
        : { siteId, slug },
    })
    if (duplicated) {
      throw businessError(CmsErrorCode.SITE_CATEGORY_SLUG_DUPLICATE.message, {
        code: CmsErrorCode.SITE_CATEGORY_SLUG_DUPLICATE,
      })
    }
  }

  private async assertValidParent(
    siteId: string,
    currentId: string | null,
    parentId: string,
    childIsEnabled = true,
  ): Promise<void> {
    if (currentId && parentId === currentId) {
      throw businessError(CmsErrorCode.SITE_CATEGORY_PARENT_INVALID.message, {
        code: CmsErrorCode.SITE_CATEGORY_PARENT_INVALID,
      })
    }

    let cursor: string | null = parentId
    const visited = new Set<string>()
    while (cursor) {
      if (visited.size >= MAX_CATEGORY_DEPTH || visited.has(cursor) || cursor === currentId) {
        throw businessError(CmsErrorCode.SITE_CATEGORY_PARENT_INVALID.message, {
          code: CmsErrorCode.SITE_CATEGORY_PARENT_INVALID,
        })
      }
      visited.add(cursor)
      const parent = await this.categoryRepository.findOne({ where: { id: cursor } })
      if (parent?.siteId !== siteId || (childIsEnabled && !parent.isEnabled)) {
        throw businessError(CmsErrorCode.SITE_CATEGORY_PARENT_INVALID.message, {
          code: CmsErrorCode.SITE_CATEGORY_PARENT_INVALID,
        })
      }
      cursor = parent.parentId
    }
  }

  private async assertNotInUse(siteId: string, categoryId: string): Promise<void> {
    const [childCount, productCount] = await Promise.all([
      this.categoryRepository.count({ where: { siteId, parentId: categoryId } }),
      this.productCategoryRepository.count({ where: { siteId, categoryId } }),
    ])
    if (childCount > 0 || productCount > 0) {
      throw businessError(CmsErrorCode.SITE_CATEGORY_IN_USE.message, {
        code: CmsErrorCode.SITE_CATEGORY_IN_USE,
      })
    }
  }
}
