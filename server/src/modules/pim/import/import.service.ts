/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量表格导入服务：支持 Excel/CSV 解析、列映射预检、重复行与别名识别、并发幂等提交与图片异步入队
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { parse as parseCsv } from 'csv-parse/sync'
import { Workbook } from 'exceljs'
import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'
import { ILike, In } from 'typeorm'
import type { DataSource, EntityManager, FindOptionsWhere, Repository } from 'typeorm'

/** IMPORTING 孤儿判定阈值：认领后停留超过 30 分钟视为执行进程已丢失，允许自愈重置 */
const PIM_IMPORT_STALE_IMPORTING_MS = 30 * 60 * 1000
/** 单次导入最大有效数据行上限 */
export const MAX_IMPORT_ROWS = 5000

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { PimCategoryEntity } from '../entities/pim-category.entity'
import { PimImportBatchEntity } from '../entities/pim-import-batch.entity'
import { PimImportRowEntity } from '../entities/pim-import-row.entity'
import { PimMediaTaskEntity } from '../entities/pim-media-task.entity'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimSkuCodeAliasEntity } from '../entities/pim-sku-code-alias.entity'
import { PimSkuVersionEntity } from '../entities/pim-sku-version.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import {
  PIM_IMPORTS_STORAGE_PREFIX,
  PIM_IMPORT_ACTION,
  PIM_IMPORT_BATCH_STATUS,
  PIM_IMPORT_RESULT_STATUS,
  PIM_MEDIA_FETCH_TASK_TYPE,
  PIM_MEDIA_TASK_STATUS,
  PIM_PRODUCT_STATUS,
  PIM_SKU_STATUS,
} from '../pim.constants'
import type { I18nText } from '../pim.constants'
import {
  computeSkuContentHash,
  formatAliasMatchHint,
  normalizeReferencePrice,
} from '../pim.utils'
import type {
  ImportBatchVo,
  ImportColumnMapping,
  ImportCommitDto,
  ImportCommitResultVo,
  ImportParseHeadersVo,
  ImportPrecheckDto,
  ImportRowPageDto,
  ImportRowVo,
  UploadedFile,
} from './dto/import.dto'

interface ParsedSpreadsheetRow {
  rowNo: number
  raw: Record<string, string>
}

interface ParsedSpreadsheet {
  headers: string[]
  rows: ParsedSpreadsheetRow[]
}

interface NormalizedImportRowPayload {
  skuCode: string
  spuCode: string
  nameI18n: I18nText
  categoryId: string | null
  unit: string
  moq: number
  referencePrice: string | null
  currency: string
  hsCode: string | null
  brandName: string | null
  specs: Record<string, unknown>
  imageUrls: string[]
  contentHash: string
}

function sanitizeUploadFilename(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'import.csv'
  const cleaned = base.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')
  return cleaned || 'import.csv'
}

function isCsvFile(file: UploadedFile): boolean {
  const ext = extname(file.originalname || '').toLowerCase()
  const mime = (file.mimetype || '').toLowerCase()
  return (
    ext === '.csv'
    || mime === 'text/csv'
    || mime === 'application/csv'
    || mime === 'text/plain'
  )
}

function isXlsxFile(file: UploadedFile): boolean {
  const ext = extname(file.originalname || '').toLowerCase()
  const mime = (file.mimetype || '').toLowerCase()
  return (
    ext === '.xlsx'
    || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )
}

function extractExcelCellText(value: unknown): string {
  if (value === null || value === undefined)
    return ''
  if (typeof value === 'string')
    return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value).trim()
  if (value instanceof Date)
    return value.toISOString()
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => {
          if (!part || typeof part !== 'object')
            return ''
          const text = (part as { text?: unknown }).text
          return typeof text === 'string' ? text : ''
        })
        .join('')
        .trim()
    }
    if ('result' in obj && obj.result !== undefined)
      return extractExcelCellText(obj.result)
    if ('text' in obj && typeof obj.text === 'string')
      return obj.text.trim()
  }
  return ''
}

function parseSpecsField(raw: string): { specs: Record<string, unknown>, valid: boolean } {
  const trimmed = raw.trim()
  if (!trimmed)
    return { specs: {}, valid: true }

  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        return { specs: {}, valid: false }
      return { specs: parsed as Record<string, unknown>, valid: true }
    }
    catch {
      return { specs: {}, valid: false }
    }
  }

  const specs: Record<string, unknown> = {}
  const pairs = trimmed.split(/[;\n]+/).map(item => item.trim()).filter(Boolean)
  for (const pair of pairs) {
    const sepIdx = pair.includes(':') ? pair.indexOf(':') : pair.indexOf('=')
    if (sepIdx <= 0)
      return { specs: {}, valid: false }
    const key = pair.slice(0, sepIdx).trim()
    const val = pair.slice(sepIdx + 1).trim()
    if (!key)
      return { specs: {}, valid: false }
    specs[key] = val
  }
  return { specs, valid: true }
}

function parseImageUrlsField(raw: string): { urls: string[], invalidUrls: string[] } {
  const trimmed = raw.trim()
  if (!trimmed)
    return { urls: [], invalidUrls: [] }

  const parts = trimmed.split(/[,;\s\n]+/).map(item => item.trim()).filter(Boolean)
  const urls: string[] = []
  const invalidUrls: string[] = []

  for (const part of parts) {
    try {
      const parsed = new URL(part)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
        invalidUrls.push(part)
      else
        urls.push(part)
    }
    catch {
      invalidUrls.push(part)
    }
  }

  return { urls: [...new Set(urls)], invalidUrls }
}

@Injectable()
export class PimImportService {
  private readonly logger = new Logger(PimImportService.name)

  constructor(
    @InjectRepository(PimImportBatchEntity)
    private readonly batchRepository: Repository<PimImportBatchEntity>,
    @InjectRepository(PimImportRowEntity)
    private readonly rowRepository: Repository<PimImportRowEntity>,
    @InjectRepository(PimCategoryEntity)
    private readonly categoryRepository: Repository<PimCategoryEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    @InjectRepository(PimSkuVersionEntity)
    private readonly versionRepository: Repository<PimSkuVersionEntity>,
    @InjectRepository(PimSkuCodeAliasEntity)
    private readonly aliasRepository: Repository<PimSkuCodeAliasEntity>,
    @InjectRepository(PimMediaTaskEntity)
    private readonly mediaTaskRepository: Repository<PimMediaTaskEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
    private readonly outboxService: OutboxService,
  ) {}

  /** 解析上传 CSV/XLSX 表头与前 5 行样本预览 */
  async parseHeaders(file: UploadedFile | undefined): Promise<ImportParseHeadersVo> {
    const parsed = await this.parseSpreadsheet(file)
    return {
      fileName: file!.originalname,
      headers: parsed.headers,
      previewRows: parsed.rows.slice(0, 5).map(row => row.raw),
      totalRows: parsed.rows.length,
    }
  }

  /** 执行列映射预检：保存原文件至私有存储，识别同批重复/错误行/别名命中/增量状态 */
  async precheck(
    file: UploadedFile | undefined,
    dto: ImportPrecheckDto,
  ): Promise<ImportBatchVo> {
    const mapping = this.normalizeColumnMapping(dto.columnMapping)
    const parsed = await this.parseSpreadsheet(file)
    if (parsed.rows.length === 0) {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    const batchId = randomUUID()
    const safeFileName = sanitizeUploadFilename(file!.originalname)
    const sourceFileKey = `${PIM_IMPORTS_STORAGE_PREFIX}/${batchId}/${safeFileName}`

    await this.storageService.putObject(sourceFileKey, file!.buffer, {
      contentType: file!.mimetype || 'application/octet-stream',
    })

    const batch = await this.batchRepository.save(
      this.batchRepository.create({
        id: batchId,
        sourceFileName: file!.originalname,
        sourceFileKey,
        columnMapping: mapping as Record<string, string>,
        status: PIM_IMPORT_BATCH_STATUS.PRECHECKING,
        totalRows: parsed.rows.length,
        createCount: 0,
        updateCount: 0,
        skipCount: 0,
        errorCount: 0,
        executedAt: null,
      }),
    )

    const { categoryByCode, skuLookupMap, versionById, mediaUrlsBySkuId }
      = await this.preloadReferenceData(parsed.rows, mapping)

    const seenSkuCodes = new Map<string, number>()
    const rowEntities: PimImportRowEntity[] = []
    let createCount = 0
    let updateCount = 0
    let skipCount = 0
    let errorCount = 0

    for (const row of parsed.rows) {
      const readField = (key: keyof ImportColumnMapping): string => {
        const colName = mapping[key]
        if (!colName || !Object.hasOwn(row.raw, colName))
          return ''
        const cell = row.raw[colName]
        return typeof cell === 'string' ? cell.trim() : ''
      }

      const skuCode = readField('skuCode')
      const spuCode = readField('spuCode') || skuCode
      const nameEn = readField('nameEn')
      const nameZh = readField('nameZh')
      const categoryCode = readField('categoryPath')
      const unit = readField('unit') || 'PCS'
      const rawPrice = readField('referencePrice')
      const currency = (readField('currency') || 'USD').toUpperCase()
      const rawMoq = readField('moq')
      const hsCode = readField('hsCode') || null
      const brandName = readField('brandName') || null
      const rawSpecs = readField('specs')
      const rawImages = readField('imageUrls')

      const errors: string[] = []

      if (!skuCode) {
        errors.push('SKU 编码不能为空')
      }
      else if (seenSkuCodes.has(skuCode)) {
        errors.push(`文件内 SKU 编码重复（首次出现于第 ${seenSkuCodes.get(skuCode)} 行）`)
      }
      else {
        seenSkuCodes.set(skuCode, row.rowNo)
      }

      if (!nameEn && !nameZh)
        errors.push('中文名称与英文名称至少填写一项')

      let referencePrice: string | null = null
      if (rawPrice) {
        const num = Number(rawPrice)
        if (!Number.isFinite(num) || num < 0)
          errors.push(`参考单价格式非法：${rawPrice}`)
        else
          referencePrice = normalizeReferencePrice(num)
      }

      let moq = 1
      if (rawMoq) {
        const parsedMoq = Number(rawMoq)
        if (!Number.isInteger(parsedMoq) || parsedMoq < 1)
          errors.push(`最小起订量（MOQ）必须为正整数：${rawMoq}`)
        else
          moq = parsedMoq
      }

      let categoryId: string | null = null
      if (categoryCode) {
        const category = categoryByCode.get(categoryCode)
        if (!category)
          errors.push(`类目编码不存在：${categoryCode}`)
        else
          categoryId = category.id
      }

      const { specs, valid: specsValid } = parseSpecsField(rawSpecs)
      if (!specsValid)
        errors.push('规格参数格式不正确（需为 JSON 对象或 key:value 分号分隔）')

      const { urls: imageUrls, invalidUrls } = parseImageUrlsField(rawImages)
      if (invalidUrls.length > 0)
        errors.push(`图片 URL 格式非法：${invalidUrls.join(', ')}`)

      if (errors.length > 0) {
        errorCount++
        rowEntities.push(
          this.rowRepository.create({
            batchId: batch.id,
            rowNo: row.rowNo,
            skuCode: skuCode || null,
            matchedSkuId: null,
            matchedByAlias: false,
            action: PIM_IMPORT_ACTION.ERROR,
            rawData: row.raw,
            normalizedData: null,
            errorMessages: errors,
            resultStatus: PIM_IMPORT_RESULT_STATUS.PENDING,
          }),
        )
        continue
      }

      const nameI18n: I18nText = {}
      if (nameEn)
        nameI18n.en = nameEn
      if (nameZh)
        nameI18n['zh-CN'] = nameZh

      const existingMatch = skuLookupMap.get(skuCode) ?? null
      const matchedSku = existingMatch?.sku ?? null
      const matchedByAlias = existingMatch?.matchedByAlias ?? false

      let imagesForHash: string[] = []
      if (matchedSku) {
        const knownUrls = mediaUrlsBySkuId.get(matchedSku.id) ?? new Set<string>()
        const newUrls = imageUrls.filter(url => !knownUrls.has(url))
        imagesForHash = newUrls.length > 0
          ? [...(matchedSku.images ?? []), ...newUrls]
          : (matchedSku.images ?? [])
      }

      const contentHash = computeSkuContentHash({
        nameI18n,
        unit,
        moq,
        referencePrice,
        currency,
        hsCode,
        specs,
        images: imagesForHash,
      })

      let action: number = PIM_IMPORT_ACTION.CREATE
      if (matchedSku) {
        const currentVersion = matchedSku.currentVersionId
          ? versionById.get(matchedSku.currentVersionId)
          : undefined
        if (currentVersion?.contentHash === contentHash) {
          action = PIM_IMPORT_ACTION.SKIP
          skipCount++
        }
        else {
          action = PIM_IMPORT_ACTION.UPDATE
          updateCount++
        }
      }
      else {
        createCount++
      }

      const normalizedData: NormalizedImportRowPayload = {
        skuCode,
        spuCode,
        nameI18n,
        categoryId,
        unit,
        moq,
        referencePrice,
        currency,
        hsCode,
        brandName,
        specs,
        imageUrls,
        contentHash,
      }

      rowEntities.push(
        this.rowRepository.create({
          batchId: batch.id,
          rowNo: row.rowNo,
          skuCode,
          matchedSkuId: matchedSku?.id ?? null,
          matchedByAlias,
          action,
          rawData: row.raw,
          normalizedData: normalizedData as unknown as Record<string, unknown>,
          errorMessages: [],
          resultStatus: PIM_IMPORT_RESULT_STATUS.PENDING,
        }),
      )
    }

    await this.rowRepository.save(rowEntities, { chunk: 500 })

    batch.status = PIM_IMPORT_BATCH_STATUS.PRECHECKED
    batch.createCount = createCount
    batch.updateCount = updateCount
    batch.skipCount = skipCount
    batch.errorCount = errorCount
    await this.batchRepository.save(batch)

    return this.toBatchVo(batch)
  }

  /** 查看导入批次详情 */
  async getBatch(batchId: string): Promise<ImportBatchVo> {
    const batch = await this.getExistsBatch(batchId)
    return this.toBatchVo(batch)
  }

  /** 分页查询预检行明细与错误原因 */
  async getBatchRows(batchId: string, dto: ImportRowPageDto): Promise<PageResult<ImportRowVo>> {
    await this.getExistsBatch(batchId)

    const where: FindOptionsWhere<PimImportRowEntity> = { batchId }
    if (dto.action !== undefined)
      where.action = dto.action
    if (dto.resultStatus !== undefined)
      where.resultStatus = dto.resultStatus
    const keyword = dto.keyword?.trim()
    if (keyword)
      where.skuCode = ILike(`%${keyword}%`)

    const [rows, total] = await this.rowRepository.findAndCount({
      where,
      skip: (dto.pageNo - 1) * dto.pageSize,
      take: dto.pageSize,
      order: { rowNo: 'ASC' },
    })

    const aliasedSkuIds = rows
      .filter(row => row.matchedByAlias && row.matchedSkuId)
      .map(row => row.matchedSkuId!)
    const currentCodeBySkuId = new Map<string, string>()
    if (aliasedSkuIds.length > 0) {
      const skus = await this.skuRepository.find({ where: { id: In(aliasedSkuIds) } })
      for (const sku of skus)
        currentCodeBySkuId.set(sku.id, sku.skuCode)
    }

    return {
      list: rows.map((row) => {
        const currentCode = row.matchedSkuId ? currentCodeBySkuId.get(row.matchedSkuId) : undefined
        const aliasHint
          = row.matchedByAlias && row.skuCode && currentCode
            ? formatAliasMatchHint(row.skuCode, currentCode)
            : null
        return this.toRowVo(row, aliasHint)
      }),
      total,
    }
  }

  /** 确认执行增量导入：条件更新保证并发幂等，仅执行一次并入队图片转存 Outbox 任务 */
  async commit(batchId: string, dto: ImportCommitDto = {}): Promise<ImportCommitResultVo> {
    await this.recoverStaleImportingBatch(batchId)
    const batch = await this.getExistsBatch(batchId)
    if (batch.status !== PIM_IMPORT_BATCH_STATUS.PRECHECKED) {
      throw businessError(PimErrorCode.IMPORT_BATCH_STATUS_INVALID.message, {
        code: PimErrorCode.IMPORT_BATCH_STATUS_INVALID,
      })
    }

    if (batch.errorCount > 0 && !dto.skipErrors) {
      throw businessError('存在预检错误行，请先修正或勾选跳过错误行后再执行导入', {
        code: PimErrorCode.IMPORT_BATCH_STATUS_INVALID,
      })
    }

    const claimResult = await this.batchRepository
      .createQueryBuilder()
      .update(PimImportBatchEntity)
      .set({ status: PIM_IMPORT_BATCH_STATUS.IMPORTING })
      .where('id = :id AND status = :expectedStatus', {
        id: batch.id,
        expectedStatus: PIM_IMPORT_BATCH_STATUS.PRECHECKED,
      })
      .execute()

    if ((claimResult.affected ?? 0) === 0) {
      throw businessError(PimErrorCode.IMPORT_BATCH_STATUS_INVALID.message, {
        code: PimErrorCode.IMPORT_BATCH_STATUS_INVALID,
      })
    }

    try {
      const { appliedCount, mediaTaskCount, finalBatch } = await this.dataSource.transaction(
        async (manager) => {
          return this.executeCommitTransaction(manager, batch)
        },
      )

      return {
        batch: this.toBatchVo(finalBatch),
        appliedCount,
        mediaTaskCount,
      }
    }
    catch (err: unknown) {
      await this.batchRepository.update(
        { id: batch.id },
        { status: PIM_IMPORT_BATCH_STATUS.FAILED },
      )
      const stack = err instanceof Error ? err.stack : String(err)
      this.logger.error(`导入批次执行失败 [batchId=${batch.id}]`, stack)
      throw err
    }
  }

  private async executeCommitTransaction(
    manager: EntityManager,
    batch: PimImportBatchEntity,
  ): Promise<{
    appliedCount: number
    mediaTaskCount: number
    finalBatch: PimImportBatchEntity
  }> {
    const rowRepo = manager.getRepository(PimImportRowEntity)
    const productRepo = manager.getRepository(PimProductEntity)
    const skuRepo = manager.getRepository(PimSkuEntity)
    const versionRepo = manager.getRepository(PimSkuVersionEntity)
    const mediaRepo = manager.getRepository(PimMediaTaskEntity)
    const batchRepo = manager.getRepository(PimImportBatchEntity)

    const rows = await rowRepo.find({
      where: {
        batchId: batch.id,
        action: In([PIM_IMPORT_ACTION.CREATE, PIM_IMPORT_ACTION.UPDATE]),
      },
      order: { rowNo: 'ASC' },
    })

    const productCache = new Map<string, PimProductEntity>()
    let appliedCount = 0
    let mediaTaskCount = 0

    for (const row of rows) {
      const payload = row.normalizedData as unknown as NormalizedImportRowPayload | null
      if (!payload)
        continue

      if (row.action === PIM_IMPORT_ACTION.CREATE) {
        let product = productCache.get(payload.spuCode)
        if (!product) {
          product = (await productRepo.findOne({ where: { spuCode: payload.spuCode } })) ?? undefined
          product ??= await productRepo.save(
            productRepo.create({
              spuCode: payload.spuCode,
              categoryId: payload.categoryId,
              nameI18n: payload.nameI18n,
              summaryI18n: {},
              descriptionI18n: {},
              brandName: payload.brandName,
              coverImageKey: null,
              status: PIM_PRODUCT_STATUS.ACTIVE,
            }),
          )
          productCache.set(payload.spuCode, product)
        }

        const sku = await skuRepo.save(
          skuRepo.create({
            productId: product.id,
            skuCode: payload.skuCode,
            nameI18n: payload.nameI18n,
            unit: payload.unit,
            moq: payload.moq,
            referencePrice: payload.referencePrice,
            currency: payload.currency,
            hsCode: payload.hsCode,
            specs: payload.specs,
            images: [],
            currentVersionId: null,
            currentVersionNo: 1,
            status: PIM_SKU_STATUS.ACTIVE,
          }),
        )

        const version = await versionRepo.save(
          versionRepo.create({
            skuId: sku.id,
            versionNo: 1,
            skuCodeSnapshot: sku.skuCode,
            nameI18nSnapshot: payload.nameI18n,
            unitSnapshot: payload.unit,
            moqSnapshot: payload.moq,
            referencePriceSnapshot: payload.referencePrice,
            currencySnapshot: payload.currency,
            hsCodeSnapshot: payload.hsCode,
            specSnapshot: payload.specs,
            imagesSnapshot: [],
            contentHash: payload.contentHash,
            changeNote: `表格导入新增（批次 ${batch.id}）`,
          }),
        )

        sku.currentVersionId = version.id
        await skuRepo.save(sku)

        mediaTaskCount += await this.enqueueMediaForSku(
          manager,
          mediaRepo,
          batch.id,
          sku.id,
          payload.imageUrls,
        )
      }
      else if (row.action === PIM_IMPORT_ACTION.UPDATE && row.matchedSkuId) {
        const sku = await skuRepo.findOne({ where: { id: row.matchedSkuId } })
        if (!sku) {
          row.resultStatus = PIM_IMPORT_RESULT_STATUS.FAILED
          row.errorMessages = [...row.errorMessages, '目标 SKU 已不存在']
          await rowRepo.save(row)
          continue
        }

        const currentVersion = sku.currentVersionId
          ? await versionRepo.findOne({ where: { id: sku.currentVersionId } })
          : await versionRepo.findOne({
              where: { skuId: sku.id },
              order: { versionNo: 'DESC' },
            })

        const nextVersionNo = (currentVersion?.versionNo ?? sku.currentVersionNo ?? 0) + 1
        const newVersion = await versionRepo.save(
          versionRepo.create({
            skuId: sku.id,
            versionNo: nextVersionNo,
            skuCodeSnapshot: sku.skuCode,
            nameI18nSnapshot: payload.nameI18n,
            unitSnapshot: payload.unit,
            moqSnapshot: payload.moq,
            referencePriceSnapshot: payload.referencePrice,
            currencySnapshot: payload.currency,
            hsCodeSnapshot: payload.hsCode,
            specSnapshot: payload.specs,
            imagesSnapshot: sku.images ?? [],
            contentHash: payload.contentHash,
            changeNote: `表格增量导入更新（批次 ${batch.id}）`,
          }),
        )

        sku.nameI18n = payload.nameI18n
        sku.unit = payload.unit
        sku.moq = payload.moq
        sku.referencePrice = payload.referencePrice
        sku.currency = payload.currency
        sku.hsCode = payload.hsCode
        sku.specs = payload.specs
        sku.currentVersionId = newVersion.id
        sku.currentVersionNo = nextVersionNo
        await skuRepo.save(sku)

        const existingTasks = await mediaRepo.find({ where: { skuId: sku.id } })
        const existingUrlSet = new Set(existingTasks.map(task => task.sourceUrl))
        const newUrls = payload.imageUrls.filter(url => !existingUrlSet.has(url))

        mediaTaskCount += await this.enqueueMediaForSku(
          manager,
          mediaRepo,
          batch.id,
          sku.id,
          newUrls,
        )
      }

      row.resultStatus = PIM_IMPORT_RESULT_STATUS.SUCCEEDED
      await rowRepo.save(row)
      appliedCount++
    }

    batch.status
      = batch.errorCount > 0
        ? PIM_IMPORT_BATCH_STATUS.PARTIAL_SUCCESS
        : PIM_IMPORT_BATCH_STATUS.COMPLETED
    batch.executedAt = new Date()
    const finalBatch = await batchRepo.save(batch)

    return { appliedCount, mediaTaskCount, finalBatch }
  }

  private async enqueueMediaForSku(
    manager: EntityManager,
    mediaRepo: Repository<PimMediaTaskEntity>,
    batchId: string,
    skuId: string,
    urls: string[],
  ): Promise<number> {
    let created = 0
    for (const sourceUrl of urls) {
      const mediaTask = await mediaRepo.save(
        mediaRepo.create({
          batchId,
          skuId,
          sourceUrl,
          targetStorageKey: null,
          status: PIM_MEDIA_TASK_STATUS.PENDING,
          retryCount: 0,
          lastError: null,
          outboxTaskId: null,
        }),
      )

      const { task: outboxTask } = await this.outboxService.enqueue(
        {
          taskType: PIM_MEDIA_FETCH_TASK_TYPE,
          idempotencyKey: `pim:media:${mediaTask.id}:v0`,
          payload: {
            mediaTaskId: mediaTask.id,
            skuId,
            sourceUrl,
          },
          connectionKey: null,
          isOutbound: false,
        },
        manager,
      )

      mediaTask.outboxTaskId = outboxTask.id
      await mediaRepo.save(mediaTask)
      created++
    }
    return created
  }

  private async preloadReferenceData(
    rows: ParsedSpreadsheetRow[],
    mapping: ImportColumnMapping,
  ): Promise<{
    categoryByCode: Map<string, PimCategoryEntity>
    skuLookupMap: Map<string, { sku: PimSkuEntity, matchedByAlias: boolean }>
    versionById: Map<string, PimSkuVersionEntity>
    mediaUrlsBySkuId: Map<string, Set<string>>
  }> {
    const categoryCodes = new Set<string>()
    const candidateSkuCodes = new Set<string>()

    for (const row of rows) {
      const skuCol = mapping.skuCode
      const catCol = mapping.categoryPath
      if (skuCol && Object.hasOwn(row.raw, skuCol)) {
        const rawCode = row.raw[skuCol]
        const code = typeof rawCode === 'string' ? rawCode.trim() : ''
        if (code)
          candidateSkuCodes.add(code)
      }
      if (catCol && Object.hasOwn(row.raw, catCol)) {
        const rawCat = row.raw[catCol]
        const cat = typeof rawCat === 'string' ? rawCat.trim() : ''
        if (cat)
          categoryCodes.add(cat)
      }
    }

    const categoryByCode = new Map<string, PimCategoryEntity>()
    if (categoryCodes.size > 0) {
      const categories = await this.categoryRepository.find({
        where: { code: In([...categoryCodes]) },
      })
      for (const cat of categories)
        categoryByCode.set(cat.code, cat)
    }

    const skuLookupMap = new Map<string, { sku: PimSkuEntity, matchedByAlias: boolean }>()
    const matchedSkuIds = new Set<string>()

    if (candidateSkuCodes.size > 0) {
      const codeList = [...candidateSkuCodes]
      const directSkus = await this.skuRepository.find({ where: { skuCode: In(codeList) } })
      for (const sku of directSkus) {
        skuLookupMap.set(sku.skuCode, { sku, matchedByAlias: false })
        matchedSkuIds.add(sku.id)
      }

      const remainingCodes = codeList.filter(code => !skuLookupMap.has(code))
      if (remainingCodes.length > 0) {
        const aliases = await this.aliasRepository.find({
          where: { aliasCode: In(remainingCodes) },
        })
        if (aliases.length > 0) {
          const aliasedSkus = await this.skuRepository.find({
            where: { id: In(aliases.map(a => a.skuId)) },
          })
          const skuById = new Map(aliasedSkus.map(s => [s.id, s]))
          for (const alias of aliases) {
            const sku = skuById.get(alias.skuId)
            if (sku) {
              skuLookupMap.set(alias.aliasCode, { sku, matchedByAlias: true })
              matchedSkuIds.add(sku.id)
            }
          }
        }
      }
    }

    const versionById = new Map<string, PimSkuVersionEntity>()
    const mediaUrlsBySkuId = new Map<string, Set<string>>()

    if (matchedSkuIds.size > 0) {
      const versionIds = [...skuLookupMap.values()]
        .map(item => item.sku.currentVersionId)
        .filter((id): id is string => Boolean(id))

      if (versionIds.length > 0) {
        const versions = await this.versionRepository.find({ where: { id: In(versionIds) } })
        for (const version of versions)
          versionById.set(version.id, version)
      }

      const mediaTasks = await this.mediaTaskRepository.find({
        where: { skuId: In([...matchedSkuIds]) },
      })
      for (const task of mediaTasks) {
        const set = mediaUrlsBySkuId.get(task.skuId) ?? new Set<string>()
        set.add(task.sourceUrl)
        mediaUrlsBySkuId.set(task.skuId, set)
      }
    }

    return { categoryByCode, skuLookupMap, versionById, mediaUrlsBySkuId }
  }

  private normalizeColumnMapping(mapping: ImportColumnMapping): ImportColumnMapping {
    const skuCode = typeof mapping?.skuCode === 'string' ? mapping.skuCode.trim() : ''
    if (!skuCode) {
      throw businessError('列映射必须指定 skuCode 对应列名', {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    const normalized: ImportColumnMapping = { skuCode }
    for (const [key, val] of Object.entries(mapping)) {
      if (typeof val === 'string' && val.trim())
        normalized[key] = val.trim()
    }
    return normalized
  }

  private async parseSpreadsheet(file: UploadedFile | undefined): Promise<ParsedSpreadsheet> {
    if (!file?.buffer || file.buffer.length === 0) {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    if (isCsvFile(file))
      return this.parseCsvBuffer(file.buffer)

    if (isXlsxFile(file))
      return this.parseXlsxBuffer(file.buffer)

    throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
      code: PimErrorCode.IMPORT_FILE_INVALID,
    })
  }

  private parseCsvBuffer(buffer: Buffer): ParsedSpreadsheet {
    const content = buffer.toString('utf8').replace(/^\uFEFF/, '')
    if (!content.trim()) {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    let matrix: string[][]
    try {
      matrix = parseCsv(content, {
        relax_column_count: true,
        skip_empty_lines: true,
        trim: false,
      })
    }
    catch {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    if (matrix.length === 0) {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    const headers = matrix[0].map(cell => String(cell ?? '').trim())
    if (headers.every(h => !h)) {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    const rows: ParsedSpreadsheetRow[] = []
    for (let i = 1; i < matrix.length; i++) {
      const cells = matrix[i]
      const raw: Record<string, string> = {}
      let hasValue = false

      for (let colIdx = 0; colIdx < headers.length; colIdx++) {
        const header = headers[colIdx]
        if (!header)
          continue
        const val = String(cells[colIdx] ?? '').trim()
        raw[header] = val
        if (val)
          hasValue = true
      }

      if (hasValue) {
        if (rows.length >= MAX_IMPORT_ROWS) {
          throw businessError(`单次导入数据行不能超过 ${MAX_IMPORT_ROWS} 行`, {
            code: PimErrorCode.IMPORT_FILE_INVALID,
          })
        }
        rows.push({ rowNo: i + 1, raw })
      }
    }

    return {
      headers: headers.filter(Boolean),
      rows,
    }
  }

  private async parseXlsxBuffer(buffer: Buffer): Promise<ParsedSpreadsheet> {
    const workbook = new Workbook()
    try {
      await workbook.xlsx.load(buffer)
    }
    catch {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    const sheet = workbook.worksheets[0]
    if (!sheet || sheet.rowCount < 1) {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    const headerRow = sheet.getRow(1)
    const headers: string[] = []
    const headerColIndexes: number[] = []

    headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const text = extractExcelCellText(cell.value)
      if (text) {
        headers.push(text)
        headerColIndexes.push(colNumber)
      }
    })

    if (headers.length === 0) {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    const rows: ParsedSpreadsheetRow[] = []
    sheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
      if (rowNumber <= 1)
        return
      const raw: Record<string, string> = {}
      let hasValue = false

      for (let idx = 0; idx < headers.length; idx++) {
        const header = headers[idx]
        const colNumber = headerColIndexes[idx]
        const text = extractExcelCellText(excelRow.getCell(colNumber).value)
        raw[header] = text
        if (text)
          hasValue = true
      }

      if (hasValue) {
        if (rows.length >= MAX_IMPORT_ROWS) {
          throw businessError(`单次导入数据行不能超过 ${MAX_IMPORT_ROWS} 行`, {
            code: PimErrorCode.IMPORT_FILE_INVALID,
          })
        }
        rows.push({ rowNo: rowNumber, raw })
      }
    })

    return { headers, rows }
  }

  /**
   * 自愈孤儿批次：认领（置 IMPORTING）后、业务事务开始前进程崩溃会长期停留在 IMPORTING。
   * 条件更新把停留超过阈值的 IMPORTING 批次重置为 PRECHECKED，允许重新提交；
   * 正在执行的批次 update_time 持续新鲜（或执行时长小于阈值）不受影响
   */
  private async recoverStaleImportingBatch(batchId: string): Promise<void> {
    const staleBefore = new Date(Date.now() - PIM_IMPORT_STALE_IMPORTING_MS)
    await this.batchRepository
      .createQueryBuilder()
      .update(PimImportBatchEntity)
      .set({ status: PIM_IMPORT_BATCH_STATUS.PRECHECKED })
      .where('id = :id AND status = :importing AND update_time < :staleBefore', {
        id: batchId,
        importing: PIM_IMPORT_BATCH_STATUS.IMPORTING,
        staleBefore,
      })
      .execute()
  }

  private async getExistsBatch(batchId: string): Promise<PimImportBatchEntity> {
    const batch = await this.batchRepository.findOne({ where: { id: batchId } })
    if (!batch) {
      throw businessError(PimErrorCode.IMPORT_BATCH_NOT_EXISTS.message, {
        code: PimErrorCode.IMPORT_BATCH_NOT_EXISTS,
      })
    }
    return batch
  }

  private toBatchVo(batch: PimImportBatchEntity): ImportBatchVo {
    return {
      id: batch.id,
      sourceFileName: batch.sourceFileName,
      sourceFileKey: batch.sourceFileKey,
      columnMapping: batch.columnMapping ?? {},
      status: batch.status,
      totalRows: batch.totalRows,
      createCount: batch.createCount,
      updateCount: batch.updateCount,
      skipCount: batch.skipCount,
      errorCount: batch.errorCount,
      executedAt: batch.executedAt,
      createTime: batch.createTime,
      updateTime: batch.updateTime,
    }
  }

  private toRowVo(row: PimImportRowEntity, aliasHint: string | null): ImportRowVo {
    return {
      id: row.id,
      batchId: row.batchId,
      rowNo: row.rowNo,
      skuCode: row.skuCode,
      matchedSkuId: row.matchedSkuId,
      matchedByAlias: row.matchedByAlias,
      aliasHint,
      action: row.action,
      rawData: row.rawData ?? {},
      normalizedData: row.normalizedData ?? null,
      errorMessages: row.errorMessages ?? [],
      resultStatus: row.resultStatus,
    }
  }
}
