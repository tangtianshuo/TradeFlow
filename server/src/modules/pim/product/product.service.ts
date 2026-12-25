/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品主档（SPU）服务：分页检索、详情查询（含下属 SKU 列表）、创建编辑与软删
 */
import { Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Not } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { PimCategoryEntity } from '../entities/pim-category.entity'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimSiteProductEntity } from '../entities/pim-site-product.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_PRODUCT_STATUS } from '../pim.constants'
import type { I18nText, ProductParameterItem } from '../pim.constants'
import type {
  ProductCreateDto,
  ProductDetailVo,
  ProductPageDto,
  ProductUpdateDto,
  ProductVo,
} from './dto/product.dto'
import type { SkuVo } from '../sku/dto/sku.dto'

@Injectable()
export class PimProductService {
  constructor(
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimCategoryEntity)
    private readonly categoryRepository: Repository<PimCategoryEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    @Optional()
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository?: Repository<PimSiteProductEntity>,
  ) {}

  /** 分页查询产品主档 */
  async getPage(dto: ProductPageDto): Promise<PageResult<ProductVo>> {
    const qb = this.productRepository
      .createQueryBuilder('product')
      .orderBy('product.createTime', 'DESC')

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere(
        '(product.spuCode ILIKE :kw OR product.brandName ILIKE :kw OR product.model ILIKE :kw OR product.manufacturerModel ILIKE :kw OR product.material ILIKE :kw OR "product"."name_i18n"::text ILIKE :kw)',
        { kw: `%${keyword}%` },
      )
    }

    if (dto.categoryId)
      qb.andWhere('product.categoryId = :categoryId', { categoryId: dto.categoryId })

    if (dto.status !== undefined)
      qb.andWhere('product.status = :status', { status: dto.status })

    const [list, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    const skuCountMap = await this.loadSkuCountMap(list.map(item => item.id))

    return {
      list: list.map(item => this.toVo(item, skuCountMap.get(item.id) ?? 0)),
      total,
    }
  }

  /** 产品详情（附下属 SKU 列表） */
  async getDetail(id: string): Promise<ProductDetailVo> {
    const product = await this.getExistsProduct(id)
    const skus = await this.skuRepository.find({
      where: { productId: product.id },
      order: { createTime: 'ASC', skuCode: 'ASC' },
    })
    return {
      ...this.toVo(product, skus.length),
      skus: skus.map(sku => this.toSkuVo(sku)),
    }
  }

  /** 创建产品主档 */
  async create(dto: ProductCreateDto): Promise<string> {
    const spuCode = dto.spuCode.trim()
    await this.validateSpuCodeAvailable(spuCode)
    await this.validateCategoryExists(dto.categoryId)

    const product = await this.productRepository.save(
      this.productRepository.create({
        spuCode,
        categoryId: dto.categoryId ?? null,
        nameI18n: this.normalizeI18nMap(dto.nameI18n),
        summaryI18n: this.normalizeI18nMap(dto.summaryI18n),
        descriptionI18n: this.normalizeI18nMap(dto.descriptionI18n),
        brandName: this.trimOrNull(dto.brandName),
        model: this.trimOrNull(dto.model),
        manufacturerModel: this.trimOrNull(dto.manufacturerModel),
        material: this.trimOrNull(dto.material),
        featuresI18n: this.normalizeFeatures(dto.featuresI18n),
        applications: this.normalizeApplications(dto.applications),
        parameters: this.normalizeParameters(dto.parameters),
        coverImageKey: this.trimOrNull(dto.coverImageKey),
        status: dto.status ?? PIM_PRODUCT_STATUS.DRAFT,
      }),
    )
    return product.id
  }

  /** 编辑产品主档 */
  async update(id: string, dto: ProductUpdateDto): Promise<void> {
    const product = await this.getExistsProduct(id)
    if (dto.spuCode !== undefined) {
      const spuCode = dto.spuCode.trim()
      if (spuCode) {
        await this.validateSpuCodeAvailable(spuCode, product.id)
        product.spuCode = spuCode
      }
    }

    const targetCategoryId = dto.categoryId === undefined ? product.categoryId : dto.categoryId
    await this.validateCategoryExists(targetCategoryId)

    product.categoryId = targetCategoryId ?? null
    if (dto.nameI18n !== undefined)
      product.nameI18n = this.normalizeI18nMap(dto.nameI18n)
    if (dto.summaryI18n !== undefined)
      product.summaryI18n = this.normalizeI18nMap(dto.summaryI18n)
    if (dto.descriptionI18n !== undefined)
      product.descriptionI18n = this.normalizeI18nMap(dto.descriptionI18n)
    if (dto.brandName !== undefined)
      product.brandName = this.trimOrNull(dto.brandName)
    if (dto.model !== undefined)
      product.model = this.trimOrNull(dto.model)
    if (dto.manufacturerModel !== undefined)
      product.manufacturerModel = this.trimOrNull(dto.manufacturerModel)
    if (dto.material !== undefined)
      product.material = this.trimOrNull(dto.material)
    if (dto.featuresI18n !== undefined)
      product.featuresI18n = this.normalizeFeatures(dto.featuresI18n)
    if (dto.applications !== undefined)
      product.applications = this.normalizeApplications(dto.applications)
    if (dto.parameters !== undefined)
      product.parameters = this.normalizeParameters(dto.parameters)
    if (dto.coverImageKey !== undefined)
      product.coverImageKey = this.trimOrNull(dto.coverImageKey)
    if (dto.status !== undefined)
      product.status = dto.status

    await this.productRepository.save(product)
  }

  /** 软删产品主档：若仍在独立站上架中则阻断删除，否则级联软删下属 SKU */
  async remove(id: string): Promise<void> {
    const product = await this.getExistsProduct(id)
    if (this.siteProductRepository) {
      const publishedSiteProduct = await this.siteProductRepository.findOne({
        where: { productId: product.id, isPublished: true },
      })
      if (publishedSiteProduct)
        throw businessError('该产品仍在独立站处于上架状态，请先从相关站点下架后再删除')
    }

    const childSkus = await this.skuRepository.find({ where: { productId: product.id } })
    if (childSkus.length > 0)
      await this.skuRepository.softRemove(childSkus)

    await this.productRepository.softRemove(product)
  }

  async getExistsProduct(id: string): Promise<PimProductEntity> {
    const product = await this.productRepository.findOne({ where: { id } })
    if (!product) {
      throw businessError(PimErrorCode.PRODUCT_NOT_EXISTS.message, {
        code: PimErrorCode.PRODUCT_NOT_EXISTS,
      })
    }
    return product
  }

  private trimOrNull(val: string | null | undefined): string | null {
    if (typeof val !== 'string')
      return null
    const trimmed = val.trim()
    return trimmed.length > 0 ? trimmed : null
  }

  private normalizeI18nMap(raw: Record<string, unknown> | null | undefined): I18nText {
    if (!raw || typeof raw !== 'object')
      return {}
    const out: I18nText = {}
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'string') {
        const trimmed = v.trim()
        if (trimmed)
          out[k.trim()] = trimmed
      }
    }
    return out
  }

  private normalizeFeatures(raw: I18nText[] | undefined): I18nText[] {
    if (!Array.isArray(raw))
      return []
    return raw
      .map(item => this.normalizeI18nMap(item))
      .filter(item => Object.keys(item).length > 0)
  }

  private normalizeApplications(raw: string[] | undefined): string[] {
    if (!Array.isArray(raw))
      return []
    return [...new Set(raw.map(item => (typeof item === 'string' ? item.trim() : '')).filter(Boolean))]
  }

  private normalizeParameters(raw: ProductParameterItem[] | undefined): ProductParameterItem[] {
    if (!Array.isArray(raw))
      return []
    const result: ProductParameterItem[] = []
    for (const row of raw) {
      if (!row || typeof row !== 'object')
        continue
      const name = this.normalizeI18nMap(row.name)
      const value = this.normalizeI18nMap(row.value)
      const unit = typeof row.unit === 'string' ? row.unit.trim() : ''
      if (Object.keys(name).length === 0 && Object.keys(value).length === 0)
        continue
      result.push({
        name,
        value,
        ...(unit ? { unit } : {}),
      })
    }
    return result
  }

  private async loadSkuCountMap(productIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>()
    if (productIds.length === 0)
      return map
    const skus = await this.skuRepository.find({
      select: ['id', 'productId'],
      where: { productId: In(productIds) },
    })
    for (const sku of skus)
      map.set(sku.productId, (map.get(sku.productId) ?? 0) + 1)
    return map
  }

  private async validateSpuCodeAvailable(spuCode: string, excludeId?: string): Promise<void> {
    const duplicated = await this.productRepository.findOne({
      where: excludeId ? { spuCode, id: Not(excludeId) } : { spuCode },
    })
    if (duplicated) {
      throw businessError(PimErrorCode.PRODUCT_SPU_DUPLICATE.message, {
        code: PimErrorCode.PRODUCT_SPU_DUPLICATE,
      })
    }
  }

  private async validateCategoryExists(categoryId: string | null | undefined): Promise<void> {
    if (!categoryId)
      return
    const category = await this.categoryRepository.findOne({ where: { id: categoryId } })
    if (!category) {
      throw businessError(PimErrorCode.CATEGORY_NOT_EXISTS.message, {
        code: PimErrorCode.CATEGORY_NOT_EXISTS,
      })
    }
  }

  private toVo(product: PimProductEntity, skuCount?: number): ProductVo {
    return {
      id: product.id,
      spuCode: product.spuCode,
      categoryId: product.categoryId,
      nameI18n: product.nameI18n,
      summaryI18n: product.summaryI18n ?? {},
      descriptionI18n: product.descriptionI18n ?? {},
      brandName: product.brandName,
      model: product.model ?? null,
      manufacturerModel: product.manufacturerModel ?? null,
      material: product.material ?? null,
      featuresI18n: product.featuresI18n ?? [],
      applications: product.applications ?? [],
      parameters: product.parameters ?? [],
      coverImageKey: product.coverImageKey,
      ...(skuCount !== undefined ? { skuCount } : {}),
      status: product.status,
      createTime: product.createTime,
      updateTime: product.updateTime,
    }
  }

  private toSkuVo(sku: PimSkuEntity): SkuVo {
    return {
      id: sku.id,
      productId: sku.productId,
      skuCode: sku.skuCode,
      nameI18n: sku.nameI18n,
      unit: sku.unit,
      moq: sku.moq,
      referencePrice: sku.referencePrice !== null ? Number(sku.referencePrice) : null,
      currency: sku.currency,
      hsCode: sku.hsCode,
      specs: sku.specs ?? {},
      images: sku.images ?? [],
      currentVersionId: sku.currentVersionId,
      currentVersionNo: sku.currentVersionNo,
      status: sku.status,
      matchedByAlias: false,
      matchedAliasCode: null,
      aliasHint: null,
      createTime: sku.createTime,
      updateTime: sku.updateTime,
    }
  }
}
