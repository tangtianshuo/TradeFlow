/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SKU 与不可变版本服务：联合别名检索、SHA-256 版本去重快照、原子改码别名留存与停用保护
 */
import { Injectable, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { PimMediaTaskEntity } from '../entities/pim-media-task.entity'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimSkuCodeAliasEntity } from '../entities/pim-sku-code-alias.entity'
import { PimSkuVersionEntity } from '../entities/pim-sku-version.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import {
  PIM_ALIAS_TYPE,
  PIM_MEDIA_FETCH_TASK_TYPE,
  PIM_MEDIA_TASK_STATUS,
  PIM_SKU_STATUS,
} from '../pim.constants'
import {
  computeSkuContentHash,
  formatAliasMatchHint,
  normalizeReferencePrice,
} from '../pim.utils'
import type {
  SkuCodeAliasVo,
  SkuCreateDto,
  SkuDetailVo,
  SkuPageDto,
  SkuRenameCodeDto,
  SkuUpdateDto,
  SkuUpdateStatusDto,
  SkuVersionVo,
  SkuVo,
} from './dto/sku.dto'

export interface SkuLookupResult {
  sku: PimSkuEntity
  matchedByAlias: boolean
  matchedAliasCode: string | null
}

function isRemoteHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim())
}

@Injectable()
export class PimSkuService {
  constructor(
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    @InjectRepository(PimSkuVersionEntity)
    private readonly versionRepository: Repository<PimSkuVersionEntity>,
    @InjectRepository(PimSkuCodeAliasEntity)
    private readonly aliasRepository: Repository<PimSkuCodeAliasEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @Optional()
    private readonly outboxService?: OutboxService,
  ) {}

  /** 分页检索 SKU（支持现行 sku_code、历史 alias_code 与名称联合匹配） */
  async getPage(dto: SkuPageDto): Promise<PageResult<SkuVo>> {
    const qb = this.skuRepository
      .createQueryBuilder('sku')
      .orderBy('sku.createTime', 'DESC')

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere(
        `(
          sku.skuCode ILIKE :kw
          OR "sku"."name_i18n"::text ILIKE :kw
          OR EXISTS (
            SELECT 1 FROM pim_sku_code_alias alias
            WHERE alias.sku_id = sku.id
              AND alias.deleted_at IS NULL
              AND alias.alias_code ILIKE :kw
          )
        )`,
        { kw: `%${keyword}%` },
      )
    }

    if (dto.productId)
      qb.andWhere('sku.productId = :productId', { productId: dto.productId })

    if (dto.status !== undefined)
      qb.andWhere('sku.status = :status', { status: dto.status })

    const [skus, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    if (skus.length === 0)
      return { list: [], total }

    const aliasMap = new Map<string, PimSkuCodeAliasEntity[]>()
    if (keyword) {
      const aliases = await this.aliasRepository.find({
        where: { skuId: In(skus.map(s => s.id)) },
        order: { createTime: 'DESC' },
      })
      for (const alias of aliases) {
        const list = aliasMap.get(alias.skuId) ?? []
        list.push(alias)
        aliasMap.set(alias.skuId, list)
      }
    }

    const list = skus.map((sku) => {
      const match = keyword ? this.detectAliasMatch(sku, aliasMap.get(sku.id) ?? [], keyword) : null
      return this.toVo(sku, match)
    })

    return { list, total }
  }

  /** 获取 SKU 详情（附历史别名与当前生效版本快照） */
  async getDetail(id: string): Promise<SkuDetailVo> {
    const sku = await this.getExistsSku(id)
    const [aliases, currentVersion] = await Promise.all([
      this.aliasRepository.find({
        where: { skuId: sku.id },
        order: { createTime: 'DESC' },
      }),
      sku.currentVersionId
        ? this.versionRepository.findOne({ where: { id: sku.currentVersionId } })
        : Promise.resolve(null),
    ])

    return {
      ...this.toVo(sku, null),
      aliases: aliases.map(alias => this.toAliasVo(alias)),
      currentVersion: currentVersion ? this.toVersionVo(currentVersion) : null,
    }
  }

  /** 按现行编码或历史别名精确检索 SKU（供导入预检与报价选品复用） */
  async findByCodeOrAlias(code: string): Promise<SkuLookupResult | null> {
    const normalized = code.trim()
    if (!normalized)
      return null

    const directSku = await this.skuRepository.findOne({ where: { skuCode: normalized } })
    if (directSku) {
      return {
        sku: directSku,
        matchedByAlias: false,
        matchedAliasCode: null,
      }
    }

    const alias = await this.aliasRepository.findOne({ where: { aliasCode: normalized } })
    if (!alias)
      return null

    const aliasedSku = await this.skuRepository.findOne({ where: { id: alias.skuId } })
    if (!aliasedSku)
      return null

    return {
      sku: aliasedSku,
      matchedByAlias: true,
      matchedAliasCode: alias.aliasCode,
    }
  }

  /** 创建 SKU 并生成第 1 版不可变快照 */
  async create(dto: SkuCreateDto): Promise<string> {
    const skuCode = dto.skuCode.trim()
    const product = await this.productRepository.findOne({ where: { id: dto.productId } })
    if (!product) {
      throw businessError(PimErrorCode.PRODUCT_NOT_EXISTS.message, {
        code: PimErrorCode.PRODUCT_NOT_EXISTS,
      })
    }

    await this.assertCodeAvailable(skuCode)

    const rawImages = (dto.images ?? []).map(item => item.trim()).filter(Boolean)
    const localImages = rawImages.filter(item => !isRemoteHttpUrl(item))
    const remoteUrls = rawImages.filter(item => isRemoteHttpUrl(item))

    const moq = dto.moq ?? 1
    const currency = (dto.currency ?? 'USD').trim().toUpperCase()
    const unit = dto.unit.trim()
    const hsCode = dto.hsCode?.trim() ?? null
    const specs = dto.specs ?? {}
    const normalizedPrice = normalizeReferencePrice(dto.referencePrice)

    const contentHash = computeSkuContentHash({
      nameI18n: dto.nameI18n,
      unit,
      moq,
      referencePrice: normalizedPrice,
      currency,
      hsCode,
      specs,
      images: localImages,
    })

    const createdId = await this.dataSource.transaction(async (manager) => {
      const skuRepo = manager.getRepository(PimSkuEntity)
      const versionRepo = manager.getRepository(PimSkuVersionEntity)

      const sku = await skuRepo.save(
        skuRepo.create({
          productId: product.id,
          skuCode,
          nameI18n: dto.nameI18n,
          unit,
          moq,
          referencePrice: normalizedPrice,
          currency,
          hsCode,
          specs,
          images: localImages,
          currentVersionId: null,
          currentVersionNo: 1,
          status: dto.status ?? PIM_SKU_STATUS.DRAFT,
        }),
      )

      const version = await versionRepo.save(
        versionRepo.create({
          skuId: sku.id,
          versionNo: 1,
          skuCodeSnapshot: sku.skuCode,
          nameI18nSnapshot: sku.nameI18n,
          unitSnapshot: sku.unit,
          moqSnapshot: sku.moq,
          referencePriceSnapshot: sku.referencePrice,
          currencySnapshot: sku.currency,
          hsCodeSnapshot: sku.hsCode,
          specSnapshot: sku.specs,
          imagesSnapshot: sku.images,
          contentHash,
          changeNote: dto.changeNote?.trim() ?? '初始创建',
        }),
      )

      sku.currentVersionId = version.id
      await skuRepo.save(sku)

      if (remoteUrls.length > 0)
        await this.enqueueMediaTasks(manager, sku.id, remoteUrls)

      return sku.id
    })

    return createdId
  }

  /** 编辑 SKU：计算规格 contentHash，有变更则在单事务内追加不可变新版本 */
  async update(id: string, dto: SkuUpdateDto): Promise<void> {
    const sku = await this.getExistsSku(id)
    const currentVersion = await this.getCurrentVersion(sku)

    const nextNameI18n = dto.nameI18n ?? sku.nameI18n
    const nextUnit = dto.unit !== undefined ? dto.unit.trim() : sku.unit
    const nextMoq = dto.moq ?? sku.moq
    const nextPrice = dto.referencePrice !== undefined
      ? normalizeReferencePrice(dto.referencePrice)
      : normalizeReferencePrice(sku.referencePrice)
    const nextCurrency = dto.currency !== undefined
      ? dto.currency.trim().toUpperCase()
      : sku.currency
    const nextHsCode = dto.hsCode !== undefined
      ? (dto.hsCode?.trim() ?? null)
      : sku.hsCode
    const nextSpecs = dto.specs ?? sku.specs ?? {}

    const rawImages = dto.images !== undefined
      ? dto.images.map(item => item.trim()).filter(Boolean)
      : (sku.images ?? [])
    const nextLocalImages = rawImages.filter(item => !isRemoteHttpUrl(item))
    const remoteUrls = dto.images !== undefined ? rawImages.filter(item => isRemoteHttpUrl(item)) : []

    const nextHash = computeSkuContentHash({
      nameI18n: nextNameI18n,
      unit: nextUnit,
      moq: nextMoq,
      referencePrice: nextPrice,
      currency: nextCurrency,
      hsCode: nextHsCode,
      specs: nextSpecs,
      images: nextLocalImages,
    })

    const hasSpecChange = currentVersion?.contentHash !== nextHash

    await this.dataSource.transaction(async (manager) => {
      const skuRepo = manager.getRepository(PimSkuEntity)
      const versionRepo = manager.getRepository(PimSkuVersionEntity)

      sku.nameI18n = nextNameI18n
      sku.unit = nextUnit
      sku.moq = nextMoq
      sku.referencePrice = nextPrice
      sku.currency = nextCurrency
      sku.hsCode = nextHsCode
      sku.specs = nextSpecs
      sku.images = nextLocalImages
      if (dto.status !== undefined)
        sku.status = dto.status

      if (hasSpecChange) {
        const nextVersionNo = (currentVersion?.versionNo ?? sku.currentVersionNo ?? 0) + 1
        const newVersion = await versionRepo.save(
          versionRepo.create({
            skuId: sku.id,
            versionNo: nextVersionNo,
            skuCodeSnapshot: sku.skuCode,
            nameI18nSnapshot: nextNameI18n,
            unitSnapshot: nextUnit,
            moqSnapshot: nextMoq,
            referencePriceSnapshot: nextPrice,
            currencySnapshot: nextCurrency,
            hsCodeSnapshot: nextHsCode,
            specSnapshot: nextSpecs,
            imagesSnapshot: nextLocalImages,
            contentHash: nextHash,
            changeNote: dto.changeNote?.trim() ?? '规格更新',
          }),
        )
        sku.currentVersionId = newVersion.id
        sku.currentVersionNo = nextVersionNo
      }

      await skuRepo.save(sku)

      if (remoteUrls.length > 0)
        await this.enqueueMediaTasks(manager, sku.id, remoteUrls)
    })
  }

  /** SKU 改码：校验新码不与现行码或别名冲突，同事务留存旧码别名并生成新版本快照 */
  async renameCode(id: string, dto: SkuRenameCodeDto): Promise<void> {
    const newSkuCode = dto.newSkuCode.trim()
    const sku = await this.getExistsSku(id)
    const currentVersion = await this.getCurrentVersion(sku)

    await this.assertCodeAvailable(newSkuCode)

    await this.dataSource.transaction(async (manager) => {
      const skuRepo = manager.getRepository(PimSkuEntity)
      const aliasRepo = manager.getRepository(PimSkuCodeAliasEntity)
      const versionRepo = manager.getRepository(PimSkuVersionEntity)

      await this.assertCodeAvailableInManager(manager, newSkuCode)

      const oldSkuCode = sku.skuCode
      await aliasRepo.save(
        aliasRepo.create({
          skuId: sku.id,
          aliasCode: oldSkuCode,
          aliasType: PIM_ALIAS_TYPE.RENAME_HISTORY,
          reason: dto.reason?.trim() ?? 'SKU 改码留存',
        }),
      )

      const contentHash = currentVersion?.contentHash ?? computeSkuContentHash({
        nameI18n: sku.nameI18n,
        unit: sku.unit,
        moq: sku.moq,
        referencePrice: sku.referencePrice,
        currency: sku.currency,
        hsCode: sku.hsCode,
        specs: sku.specs ?? {},
        images: sku.images ?? [],
      })
      const nextVersionNo = (currentVersion?.versionNo ?? sku.currentVersionNo ?? 0) + 1

      const newVersion = await versionRepo.save(
        versionRepo.create({
          skuId: sku.id,
          versionNo: nextVersionNo,
          skuCodeSnapshot: newSkuCode,
          nameI18nSnapshot: sku.nameI18n,
          unitSnapshot: sku.unit,
          moqSnapshot: sku.moq,
          referencePriceSnapshot: sku.referencePrice,
          currencySnapshot: sku.currency,
          hsCodeSnapshot: sku.hsCode,
          specSnapshot: sku.specs ?? {},
          imagesSnapshot: sku.images ?? [],
          contentHash,
          changeNote: dto.reason?.trim() ?? `SKU 改码：${oldSkuCode} -> ${newSkuCode}`,
        }),
      )

      sku.skuCode = newSkuCode
      sku.currentVersionId = newVersion.id
      sku.currentVersionNo = nextVersionNo
      await skuRepo.save(sku)
    })
  }

  /** 更新 SKU 状态（停用后不再允许加入新选品/新询盘，历史快照保持可追溯） */
  async updateStatus(id: string, dto: SkuUpdateStatusDto): Promise<void> {
    const sku = await this.getExistsSku(id)
    sku.status = dto.status
    await this.skuRepository.save(sku)
  }

  /** 校验 SKU 可被新选品或报价选用（停用态抛出 SKU_DISABLED_FORBIDDEN） */
  async assertSkuSelectable(id: string): Promise<PimSkuEntity> {
    const sku = await this.getExistsSku(id)
    if (sku.status === PIM_SKU_STATUS.DISABLED) {
      throw businessError(PimErrorCode.SKU_DISABLED_FORBIDDEN.message, {
        code: PimErrorCode.SKU_DISABLED_FORBIDDEN,
      })
    }
    return sku
  }

  /** 查询 SKU 全量不可变版本历史（按版本号降序） */
  async getVersions(id: string): Promise<SkuVersionVo[]> {
    const sku = await this.getExistsSku(id)
    const versions = await this.versionRepository.find({
      where: { skuId: sku.id },
      order: { versionNo: 'DESC' },
    })
    return versions.map(version => this.toVersionVo(version))
  }

  /** 按 versionId 还原不可变 SKU 快照（供历史询盘/报价/订单调用） */
  async getVersionSnapshot(versionId: string): Promise<SkuVersionVo> {
    const version = await this.versionRepository.findOne({ where: { id: versionId } })
    if (!version) {
      throw businessError(PimErrorCode.SKU_VERSION_NOT_EXISTS.message, {
        code: PimErrorCode.SKU_VERSION_NOT_EXISTS,
      })
    }
    return this.toVersionVo(version)
  }

  async getExistsSku(id: string): Promise<PimSkuEntity> {
    const sku = await this.skuRepository.findOne({ where: { id } })
    if (!sku) {
      throw businessError(PimErrorCode.SKU_NOT_EXISTS.message, {
        code: PimErrorCode.SKU_NOT_EXISTS,
      })
    }
    return sku
  }

  private async getCurrentVersion(sku: PimSkuEntity): Promise<PimSkuVersionEntity | null> {
    if (sku.currentVersionId) {
      const current = await this.versionRepository.findOne({ where: { id: sku.currentVersionId } })
      if (current)
        return current
    }
    return this.versionRepository.findOne({
      where: { skuId: sku.id },
      order: { versionNo: 'DESC' },
    })
  }

  private async assertCodeAvailable(code: string): Promise<void> {
    const [existingSku, existingAlias] = await Promise.all([
      this.skuRepository.findOne({ where: { skuCode: code } }),
      this.aliasRepository.findOne({ where: { aliasCode: code } }),
    ])
    if (existingSku || existingAlias) {
      throw businessError(PimErrorCode.SKU_CODE_DUPLICATE.message, {
        code: PimErrorCode.SKU_CODE_DUPLICATE,
      })
    }
  }

  private async assertCodeAvailableInManager(
    manager: EntityManager,
    code: string,
  ): Promise<void> {
    const [existingSku, existingAlias] = await Promise.all([
      manager.getRepository(PimSkuEntity).findOne({ where: { skuCode: code } }),
      manager.getRepository(PimSkuCodeAliasEntity).findOne({ where: { aliasCode: code } }),
    ])
    if (existingSku || existingAlias) {
      throw businessError(PimErrorCode.SKU_CODE_DUPLICATE.message, {
        code: PimErrorCode.SKU_CODE_DUPLICATE,
      })
    }
  }

  private async enqueueMediaTasks(
    manager: EntityManager,
    skuId: string,
    remoteUrls: string[],
  ): Promise<void> {
    const mediaRepo = manager.getRepository(PimMediaTaskEntity)
    for (const sourceUrl of remoteUrls) {
      const task = await mediaRepo.save(
        mediaRepo.create({
          batchId: null,
          skuId,
          sourceUrl,
          targetStorageKey: null,
          status: PIM_MEDIA_TASK_STATUS.PENDING,
          retryCount: 0,
          lastError: null,
          outboxTaskId: null,
        }),
      )

      if (this.outboxService) {
        const { task: outboxTask } = await this.outboxService.enqueue(
          {
            taskType: PIM_MEDIA_FETCH_TASK_TYPE,
            idempotencyKey: `pim:media:${task.id}:v0`,
            payload: { mediaTaskId: task.id, skuId, sourceUrl },
            connectionKey: null,
            isOutbound: false,
          },
          manager,
        )
        task.outboxTaskId = outboxTask.id
        await mediaRepo.save(task)
      }
    }
  }

  private detectAliasMatch(
    sku: PimSkuEntity,
    aliases: PimSkuCodeAliasEntity[],
    keyword: string,
  ): { matchedByAlias: boolean, matchedAliasCode: string } | null {
    const kwLower = keyword.toLowerCase()
    const skuLower = sku.skuCode.toLowerCase()
    if (skuLower === kwLower)
      return null

    const exactAlias = aliases.find(alias => alias.aliasCode.toLowerCase() === kwLower)
    if (exactAlias)
      return { matchedByAlias: true, matchedAliasCode: exactAlias.aliasCode }

    if (skuLower.includes(kwLower))
      return null

    const partialAlias = aliases.find(alias => alias.aliasCode.toLowerCase().includes(kwLower))
    if (partialAlias)
      return { matchedByAlias: true, matchedAliasCode: partialAlias.aliasCode }

    return null
  }

  private toVo(
    sku: PimSkuEntity,
    aliasMatch: { matchedByAlias: boolean, matchedAliasCode: string } | null,
  ): SkuVo {
    const matchedByAlias = aliasMatch?.matchedByAlias ?? false
    const matchedAliasCode = aliasMatch?.matchedAliasCode ?? null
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
      matchedByAlias,
      matchedAliasCode,
      aliasHint:
        matchedByAlias && matchedAliasCode
          ? formatAliasMatchHint(matchedAliasCode, sku.skuCode)
          : null,
      createTime: sku.createTime,
      updateTime: sku.updateTime,
    }
  }

  private toAliasVo(alias: PimSkuCodeAliasEntity): SkuCodeAliasVo {
    return {
      id: alias.id,
      skuId: alias.skuId,
      aliasCode: alias.aliasCode,
      aliasType: alias.aliasType,
      reason: alias.reason,
      createTime: alias.createTime,
    }
  }

  private toVersionVo(version: PimSkuVersionEntity): SkuVersionVo {
    return {
      id: version.id,
      skuId: version.skuId,
      versionNo: version.versionNo,
      skuCodeSnapshot: version.skuCodeSnapshot,
      nameI18nSnapshot: version.nameI18nSnapshot,
      unitSnapshot: version.unitSnapshot,
      moqSnapshot: version.moqSnapshot,
      referencePriceSnapshot:
        version.referencePriceSnapshot !== null ? Number(version.referencePriceSnapshot) : null,
      currencySnapshot: version.currencySnapshot,
      hsCodeSnapshot: version.hsCodeSnapshot,
      specSnapshot: version.specSnapshot ?? {},
      imagesSnapshot: version.imagesSnapshot ?? [],
      contentHash: version.contentHash,
      changeNote: version.changeNote,
      createTime: version.createTime,
    }
  }
}
