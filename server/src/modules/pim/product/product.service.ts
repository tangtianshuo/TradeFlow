/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品主档（SPU）服务：分页检索、详情查询（含下属 SKU 列表）、创建编辑与软删
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Not } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { PimCategoryEntity } from '../entities/pim-category.entity'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_PRODUCT_STATUS } from '../pim.constants'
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
  ) {}

  /** 分页查询产品主档 */
  async getPage(dto: ProductPageDto): Promise<PageResult<ProductVo>> {
    const qb = this.productRepository
      .createQueryBuilder('product')
      .orderBy('product.createTime', 'DESC')

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere(
        '(product.spuCode ILIKE :kw OR product.brandName ILIKE :kw OR "product"."name_i18n"::text ILIKE :kw)',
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

    return { list: list.map(item => this.toVo(item)), total }
  }

  /** 产品详情（附下属 SKU 列表） */
  async getDetail(id: string): Promise<ProductDetailVo> {
    const product = await this.getExistsProduct(id)
    const skus = await this.skuRepository.find({
      where: { productId: product.id },
      order: { createTime: 'ASC', skuCode: 'ASC' },
    })
    return {
      ...this.toVo(product),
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
        nameI18n: dto.nameI18n,
        summaryI18n: dto.summaryI18n ?? {},
        descriptionI18n: dto.descriptionI18n ?? {},
        brandName: dto.brandName?.trim() ?? null,
        coverImageKey: dto.coverImageKey?.trim() ?? null,
        status: dto.status ?? PIM_PRODUCT_STATUS.DRAFT,
      }),
    )
    return product.id
  }

  /** 编辑产品主档 */
  async update(id: string, dto: ProductUpdateDto): Promise<void> {
    const product = await this.getExistsProduct(id)
    const spuCode = dto.spuCode.trim()
    await this.validateSpuCodeAvailable(spuCode, product.id)

    const targetCategoryId = dto.categoryId === undefined ? product.categoryId : dto.categoryId
    await this.validateCategoryExists(targetCategoryId)

    product.spuCode = spuCode
    product.categoryId = targetCategoryId ?? null
    product.nameI18n = dto.nameI18n
    product.summaryI18n = dto.summaryI18n ?? product.summaryI18n
    product.descriptionI18n = dto.descriptionI18n ?? product.descriptionI18n
    if (dto.brandName !== undefined)
      product.brandName = dto.brandName?.trim() ?? null
    if (dto.coverImageKey !== undefined)
      product.coverImageKey = dto.coverImageKey?.trim() ?? null
    if (dto.status !== undefined)
      product.status = dto.status

    await this.productRepository.save(product)
  }

  /** 软删产品主档 */
  async remove(id: string): Promise<void> {
    const product = await this.getExistsProduct(id)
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

  private toVo(product: PimProductEntity): ProductVo {
    return {
      id: product.id,
      spuCode: product.spuCode,
      categoryId: product.categoryId,
      nameI18n: product.nameI18n,
      summaryI18n: product.summaryI18n ?? {},
      descriptionI18n: product.descriptionI18n ?? {},
      brandName: product.brandName,
      coverImageKey: product.coverImageKey,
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
