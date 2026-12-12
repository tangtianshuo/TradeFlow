/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品集合服务：支持静态选品与规则筛选模式，并向建站/前台提供产品 ID 解析能力
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PIM_PRODUCT_STATUS } from '../../pim/pim.constants'
import { CMS_COLLECTION_MODE, CMS_ENABLE_STATUS } from '../cms.constants'
import { CmsCollectionEntity } from '../entities/cms-collection.entity'
import { CmsErrorCode } from '../error-codes'
import type {
  CollectionCreateDto,
  CollectionPageDto,
  CollectionUpdateDto,
  CollectionVo,
} from './dto/collection.dto'

@Injectable()
export class CmsCollectionService {
  constructor(
    @InjectRepository(CmsCollectionEntity)
    private readonly collectionRepository: Repository<CmsCollectionEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
  ) {}

  async getPage(dto: CollectionPageDto): Promise<PageResult<CollectionVo>> {
    const qb = this.collectionRepository
      .createQueryBuilder('col')
      .orderBy('col.createTime', 'DESC')

    if (dto.selectionMode !== undefined)
      qb.andWhere('col.selectionMode = :selectionMode', { selectionMode: dto.selectionMode })
    if (dto.status !== undefined)
      qb.andWhere('col.status = :status', { status: dto.status })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('(col.code ILIKE :kw OR col.name ILIKE :kw)', { kw: `%${keyword}%` })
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

  async getById(id: string): Promise<CollectionVo> {
    const entity = await this.getExists(id)
    const matchedProductIds = await this.resolveProductIds(entity)
    return this.toVo(entity, matchedProductIds)
  }

  async create(dto: CollectionCreateDto): Promise<CollectionVo> {
    const code = dto.code.trim()
    const duplicated = await this.collectionRepository.findOne({ where: { code } })
    if (duplicated)
      throw businessError('产品集合编码已存在')

    const entity = this.collectionRepository.create({
      code,
      name: dto.name.trim(),
      selectionMode: dto.selectionMode ?? CMS_COLLECTION_MODE.STATIC,
      productIds: [...new Set(dto.productIds ?? [])],
      filterRule: dto.filterRule ?? {},
      status: dto.status ?? CMS_ENABLE_STATUS.ENABLED,
    })

    const saved = await this.collectionRepository.save(entity)
    return this.toVo(saved)
  }

  async update(id: string, dto: CollectionUpdateDto): Promise<CollectionVo> {
    const entity = await this.getExists(id)

    if (dto.name !== undefined)
      entity.name = dto.name.trim()
    if (dto.selectionMode !== undefined)
      entity.selectionMode = dto.selectionMode
    if (dto.productIds !== undefined)
      entity.productIds = [...new Set(dto.productIds)]
    if (dto.filterRule !== undefined)
      entity.filterRule = dto.filterRule
    if (dto.status !== undefined)
      entity.status = dto.status

    const saved = await this.collectionRepository.save(entity)
    return this.toVo(saved)
  }

  async getExists(id: string): Promise<CmsCollectionEntity> {
    const entity = await this.collectionRepository.findOne({ where: { id } })
    if (!entity) {
      throw businessError(CmsErrorCode.COLLECTION_NOT_EXISTS.message, {
        code: CmsErrorCode.COLLECTION_NOT_EXISTS,
      })
    }
    return entity
  }

  /** 解析集合当前匹配到的非停用产品 ID 列表（支持静态与规则筛选） */
  async resolveProductIds(collection: CmsCollectionEntity): Promise<string[]> {
    if (collection.selectionMode === CMS_COLLECTION_MODE.STATIC) {
      const ids = [...new Set(collection.productIds ?? [])]
      if (ids.length === 0)
        return []

      const products = await this.productRepository.find({
        where: { id: In(ids) },
      })
      const activeSet = new Set(
        products.filter(p => p.status !== PIM_PRODUCT_STATUS.DISABLED).map(p => p.id),
      )
      return ids.filter(id => activeSet.has(id))
    }

    const rule = collection.filterRule ?? {}
    const qb = this.productRepository
      .createQueryBuilder('product')
      .where('product.status <> :disabledStatus', { disabledStatus: PIM_PRODUCT_STATUS.DISABLED })
      .orderBy('product.createTime', 'DESC')

    if (Array.isArray(rule.categoryIds) && rule.categoryIds.length > 0)
      qb.andWhere('product.categoryId IN (:...categoryIds)', { categoryIds: rule.categoryIds })

    if (Array.isArray(rule.brandNames) && rule.brandNames.length > 0)
      qb.andWhere('product.brandName IN (:...brandNames)', { brandNames: rule.brandNames })

    if (typeof rule.keyword === 'string' && rule.keyword.trim()) {
      const kw = `%${rule.keyword.trim()}%`
      qb.andWhere(
        '(product.spuCode ILIKE :kw OR product.brandName ILIKE :kw OR "product"."name_i18n"::text ILIKE :kw)',
        { kw },
      )
    }

    const matched = await qb.getMany()
    return matched.map(p => p.id)
  }

  private toVo(entity: CmsCollectionEntity, matchedProductIds?: string[]): CollectionVo {
    return {
      id: entity.id,
      code: entity.code,
      name: entity.name,
      selectionMode: entity.selectionMode,
      productIds: entity.productIds ?? [],
      filterRule: entity.filterRule ?? {},
      status: entity.status,
      ...(matchedProductIds !== undefined ? { matchedProductIds } : {}),
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
