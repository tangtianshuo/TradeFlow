/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品类目服务：类目树组装、唯一编码校验、防成环校验与挂载保护软删
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Not } from 'typeorm'
import type { FindOptionsWhere, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { PimCategoryEntity } from '../entities/pim-category.entity'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_CATEGORY_STATUS } from '../pim.constants'
import type {
  CategoryCreateDto,
  CategoryTreeNodeVo,
  CategoryTreeQueryDto,
  CategoryUpdateDto,
} from './dto/category.dto'

/** 防环上溯深度上限，防止异常数据引发死循环 */
const MAX_ANCESTRY_DEPTH = 100

@Injectable()
export class PimCategoryService {
  constructor(
    @InjectRepository(PimCategoryEntity)
    private readonly categoryRepository: Repository<PimCategoryEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
  ) {}

  /** 获取产品类目树 */
  async getTree(query: CategoryTreeQueryDto = {}): Promise<CategoryTreeNodeVo[]> {
    const where: FindOptionsWhere<PimCategoryEntity> = {}
    if (query.status !== undefined)
      where.status = query.status

    const categories = await this.categoryRepository.find({
      where,
      order: { sort: 'ASC', createTime: 'ASC' },
    })

    const nodeMap = new Map<string, CategoryTreeNodeVo>()
    for (const cat of categories) {
      nodeMap.set(cat.id, {
        id: cat.id,
        parentId: cat.parentId,
        code: cat.code,
        nameI18n: cat.nameI18n,
        sort: cat.sort,
        status: cat.status,
        createTime: cat.createTime,
        children: [],
      })
    }

    const roots: CategoryTreeNodeVo[] = []
    for (const cat of categories) {
      const node = nodeMap.get(cat.id)!
      if (cat.parentId && nodeMap.has(cat.parentId))
        nodeMap.get(cat.parentId)!.children.push(node)
      else
        roots.push(node)
    }

    return roots
  }

  /** 创建类目：编码唯一校验 + 上级存在性校验 */
  async create(dto: CategoryCreateDto): Promise<string> {
    const code = dto.code.trim()
    await this.validateCodeAvailable(code)
    await this.validateParentExists(dto.parentId)

    const category = await this.categoryRepository.save(
      this.categoryRepository.create({
        parentId: dto.parentId ?? null,
        code,
        nameI18n: dto.nameI18n,
        sort: dto.sort ?? 0,
        status: dto.status ?? PIM_CATEGORY_STATUS.ENABLED,
      }),
    )
    return category.id
  }

  /** 更新类目：编码查重排除自身 + 防成环三态校验 */
  async update(id: string, dto: CategoryUpdateDto): Promise<void> {
    const category = await this.getExistsCategory(id)
    const code = dto.code !== undefined ? dto.code.trim() : category.code
    if (dto.code !== undefined)
      await this.validateCodeAvailable(code, category.id)

    const targetParentId = dto.parentId === undefined ? category.parentId : dto.parentId
    await this.validateNoCycle(category.id, targetParentId)

    category.parentId = targetParentId ?? null
    category.code = code
    category.nameI18n = dto.nameI18n
    category.sort = dto.sort ?? category.sort
    category.status = dto.status ?? category.status
    await this.categoryRepository.save(category)
  }

  /** 删除类目：下挂子类目或产品时拒绝删除 */
  async remove(id: string): Promise<void> {
    const category = await this.getExistsCategory(id)
    const child = await this.categoryRepository.findOne({ where: { parentId: category.id } })
    if (child) {
      throw businessError(PimErrorCode.CATEGORY_IN_USE.message, {
        code: PimErrorCode.CATEGORY_IN_USE,
      })
    }

    const product = await this.productRepository.findOne({ where: { categoryId: category.id } })
    if (product) {
      throw businessError(PimErrorCode.CATEGORY_IN_USE.message, {
        code: PimErrorCode.CATEGORY_IN_USE,
      })
    }

    await this.categoryRepository.softRemove(category)
  }

  /** 校验类目存在性（含供产品域复用） */
  async getExistsCategory(id: string): Promise<PimCategoryEntity> {
    const category = await this.categoryRepository.findOne({ where: { id } })
    if (!category) {
      throw businessError(PimErrorCode.CATEGORY_NOT_EXISTS.message, {
        code: PimErrorCode.CATEGORY_NOT_EXISTS,
      })
    }
    return category
  }

  private async validateCodeAvailable(code: string, excludeId?: string): Promise<void> {
    const duplicated = await this.categoryRepository.findOne({
      where: excludeId ? { code, id: Not(excludeId) } : { code },
    })
    if (duplicated) {
      throw businessError(PimErrorCode.CATEGORY_CODE_DUPLICATE.message, {
        code: PimErrorCode.CATEGORY_CODE_DUPLICATE,
      })
    }
  }

  private async validateParentExists(parentId: string | null | undefined): Promise<void> {
    if (!parentId)
      return
    const parent = await this.categoryRepository.findOne({ where: { id: parentId } })
    if (!parent) {
      throw businessError(PimErrorCode.CATEGORY_PARENT_INVALID.message, {
        code: PimErrorCode.CATEGORY_PARENT_INVALID,
      })
    }
  }

  private async validateNoCycle(
    categoryId: string,
    parentId: string | null | undefined,
  ): Promise<void> {
    if (!parentId)
      return
    if (parentId === categoryId) {
      throw businessError(PimErrorCode.CATEGORY_PARENT_INVALID.message, {
        code: PimErrorCode.CATEGORY_PARENT_INVALID,
      })
    }

    const parent = await this.categoryRepository.findOne({ where: { id: parentId } })
    if (!parent) {
      throw businessError(PimErrorCode.CATEGORY_PARENT_INVALID.message, {
        code: PimErrorCode.CATEGORY_PARENT_INVALID,
      })
    }

    let current: PimCategoryEntity | null = parent
    let depth = 0
    while (current !== null && depth < MAX_ANCESTRY_DEPTH) {
      if (current.id === categoryId) {
        throw businessError(PimErrorCode.CATEGORY_PARENT_INVALID.message, {
          code: PimErrorCode.CATEGORY_PARENT_INVALID,
        })
      }
      current = current.parentId === null
        ? null
        : await this.categoryRepository.findOne({ where: { id: current.parentId } })
      depth++
    }

    if (depth >= MAX_ANCESTRY_DEPTH) {
      throw businessError(PimErrorCode.CATEGORY_PARENT_INVALID.message, {
        code: PimErrorCode.CATEGORY_PARENT_INVALID,
      })
    }
  }
}
