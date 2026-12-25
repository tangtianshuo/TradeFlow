import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { Workbook } from 'exceljs'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import type { StorageService } from '../../../common/storage/storage.interface'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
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
  PIM_IMPORT_ACTION,
  PIM_IMPORT_BATCH_STATUS,
  PIM_MEDIA_FETCH_TASK_TYPE,
} from '../pim.constants'
import { computeSkuContentHash } from '../pim.utils'
import type { UploadedFile } from './dto/import.dto'
import { PimImportService } from './import.service'

interface MockRepo<T extends object> {
  repo: Repository<T>
  create: jest.Mock<(data: Partial<T>) => T>
  save: jest.Mock<(entity: T) => Promise<T>>
  find: jest.Mock<(...args: unknown[]) => Promise<T[]>>
  findOne: jest.Mock<(...args: unknown[]) => Promise<T | null>>
  createQueryBuilder: jest.Mock<(...args: unknown[]) => unknown>
}

function createRepoMock<T extends object>(): MockRepo<T> {
  const create = jest.fn((data: Partial<T>) => ({ ...data }) as T)
  const save = jest.fn((entity: T) => Promise.resolve(entity))
  const find = jest.fn(() => Promise.resolve([] as T[]))
  const findOne = jest.fn(() => Promise.resolve(null as T | null))
  const createQueryBuilder = jest.fn()
  return {
    repo: {
      create,
      save,
      find,
      findOne,
      findAndCount: jest.fn(() => Promise.resolve([[], 0])),
      update: jest.fn(() => Promise.resolve({ affected: 1 })),
      createQueryBuilder,
    } as unknown as Repository<T>,
    create,
    save,
    find,
    findOne,
    createQueryBuilder,
  }
}

describe('PimImportService', () => {
  let service: PimImportService
  let batchRepo: MockRepo<PimImportBatchEntity>
  let rowRepo: MockRepo<PimImportRowEntity>
  let categoryRepo: MockRepo<PimCategoryEntity>
  let skuRepo: MockRepo<PimSkuEntity>
  let versionRepo: MockRepo<PimSkuVersionEntity>
  let aliasRepo: MockRepo<PimSkuCodeAliasEntity>
  let mediaTaskRepo: MockRepo<PimMediaTaskEntity>

  let txRowRepo: MockRepo<PimImportRowEntity>
  let txProductRepo: MockRepo<PimProductEntity>
  let txSkuRepo: MockRepo<PimSkuEntity>
  let txVersionRepo: MockRepo<PimSkuVersionEntity>
  let txMediaRepo: MockRepo<PimMediaTaskEntity>
  let txBatchRepo: MockRepo<PimImportBatchEntity>

  let putObjectMock: jest.Mock<(key: string, data: Buffer, options?: unknown) => Promise<unknown>>
  let enqueueMock: jest.Mock<(input: unknown, manager?: EntityManager) => Promise<unknown>>
  let dataSource: DataSource

  beforeEach(() => {
    batchRepo = createRepoMock<PimImportBatchEntity>()
    rowRepo = createRepoMock<PimImportRowEntity>()
    categoryRepo = createRepoMock<PimCategoryEntity>()
    skuRepo = createRepoMock<PimSkuEntity>()
    versionRepo = createRepoMock<PimSkuVersionEntity>()
    aliasRepo = createRepoMock<PimSkuCodeAliasEntity>()
    mediaTaskRepo = createRepoMock<PimMediaTaskEntity>()

    txRowRepo = createRepoMock<PimImportRowEntity>()
    txProductRepo = createRepoMock<PimProductEntity>()
    txSkuRepo = createRepoMock<PimSkuEntity>()
    txVersionRepo = createRepoMock<PimSkuVersionEntity>()
    txMediaRepo = createRepoMock<PimMediaTaskEntity>()
    txBatchRepo = createRepoMock<PimImportBatchEntity>()

    const txManager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === PimImportRowEntity)
          return txRowRepo.repo
        if (entity === PimProductEntity)
          return txProductRepo.repo
        if (entity === PimSkuEntity)
          return txSkuRepo.repo
        if (entity === PimSkuVersionEntity)
          return txVersionRepo.repo
        if (entity === PimMediaTaskEntity)
          return txMediaRepo.repo
        if (entity === PimImportBatchEntity)
          return txBatchRepo.repo
        return createRepoMock().repo
      }),
    } as unknown as EntityManager

    dataSource = {
      transaction: jest.fn((cb: (manager: EntityManager) => Promise<unknown>) => cb(txManager)),
    } as unknown as DataSource

    putObjectMock = jest.fn((key: string, data: Buffer) =>
      Promise.resolve({ key, size: data.length, isPublic: false }),
    )
    const storageService = {
      putObject: putObjectMock,
      getObject: jest.fn(),
      deleteObject: jest.fn(),
      exists: jest.fn(),
      getPublicUrl: jest.fn(),
    } as unknown as StorageService

    enqueueMock = jest.fn(() =>
      Promise.resolve({
        task: { id: 'outbox-1' } as OutboxTaskEntity,
        deduplicated: false,
      }),
    )
    const outboxService = {
      enqueue: enqueueMock,
    } as unknown as OutboxService

    service = new PimImportService(
      batchRepo.repo,
      rowRepo.repo,
      categoryRepo.repo,
      skuRepo.repo,
      versionRepo.repo,
      aliasRepo.repo,
      mediaTaskRepo.repo,
      dataSource,
      storageService,
      outboxService,
    )
  })

  it('应正确解析 CSV 与 XLSX 文件的表头与样本行', async () => {
    const csvBuffer = Buffer.from(
      '\uFEFFSKU编码,英文名称,单价\nSKU-01,Lamp,12.5\nSKU-02,Bulb,3.2\n',
      'utf8',
    )
    const csvFile: UploadedFile = {
      originalname: 'catalog.csv',
      mimetype: 'text/csv',
      size: csvBuffer.length,
      buffer: csvBuffer,
    }

    const csvParsed = await service.parseHeaders(csvFile)
    expect(csvParsed.headers).toEqual(['SKU编码', '英文名称', '单价'])
    expect(csvParsed.totalRows).toBe(2)
    expect(csvParsed.previewRows[0]).toEqual({
      SKU编码: 'SKU-01',
      英文名称: 'Lamp',
      单价: '12.5',
    })

    const wb = new Workbook()
    const sheet = wb.addWorksheet('Sheet1')
    sheet.addRow(['sku_code', 'name_en', 'unit'])
    sheet.addRow(['XLSX-01', 'Solar Panel', 'PCS'])
    const xlsxRaw = await wb.xlsx.writeBuffer()
    const xlsxBuffer = Buffer.from(xlsxRaw)
    const xlsxFile: UploadedFile = {
      originalname: 'catalog.xlsx',
      mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: xlsxBuffer.length,
      buffer: xlsxBuffer,
    }

    const xlsxParsed = await service.parseHeaders(xlsxFile)
    expect(xlsxParsed.headers).toEqual(['sku_code', 'name_en', 'unit'])
    expect(xlsxParsed.totalRows).toBe(1)
    expect(xlsxParsed.previewRows[0]).toEqual({
      sku_code: 'XLSX-01',
      name_en: 'Solar Panel',
      unit: 'PCS',
    })
  })

  it('预检时同一文件内出现重复 skuCode 应直接标为 ERROR 并提示首次出现行号', async () => {
    const csv = [
      'SKU,NameEn,Price',
      'DUP-01,First Product,10',
      'DUP-01,Duplicate Product,12',
    ].join('\n')
    const file: UploadedFile = {
      originalname: 'dup.csv',
      mimetype: 'text/csv',
      size: Buffer.byteLength(csv),
      buffer: Buffer.from(csv, 'utf8'),
    }

    let savedRows: PimImportRowEntity[] = []
    rowRepo.save.mockImplementation(((entities: PimImportRowEntity[]) => {
      savedRows = entities
      return Promise.resolve(entities)
    }) as never)

    const batch = await service.precheck(file, {
      columnMapping: {
        skuCode: 'SKU',
        nameEn: 'NameEn',
        referencePrice: 'Price',
      },
    })

    expect(putObjectMock).toHaveBeenCalledWith(
      expect.stringMatching(/^private\/pim\/imports\/.+\/dup\.csv$/),
      file.buffer,
      expect.any(Object),
    )
    expect(batch.createCount).toBe(1)
    expect(batch.errorCount).toBe(1)
    expect(savedRows[0].action).toBe(PIM_IMPORT_ACTION.CREATE)
    expect(savedRows[1].action).toBe(PIM_IMPORT_ACTION.ERROR)
    expect(savedRows[1].errorMessages[0]).toContain('首次出现于第 2 行')
  })

  it('二次重复导入相同合法样表时应命中既有 SKU 且哈希一致标为 SKIP（幂等增量）', async () => {
    const csv = [
      'SKU,NameEn,Unit,Price,MOQ,ImageUrls',
      'SKU-IDEM-1,LED Driver,PCS,15.5,10,https://cdn.example.com/driver.jpg',
      'SKU-IDEM-2,LED Chip,PCS,2.0,100,',
    ].join('\n')
    const file: UploadedFile = {
      originalname: 'idem.csv',
      mimetype: 'text/csv',
      size: Buffer.byteLength(csv),
      buffer: Buffer.from(csv, 'utf8'),
    }

    const hash1 = computeSkuContentHash({
      nameI18n: { en: 'LED Driver' },
      unit: 'PCS',
      moq: 10,
      referencePrice: '15.5000',
      currency: 'USD',
      hsCode: null,
      specs: {},
      images: [],
    })
    const hash2Changed = computeSkuContentHash({
      nameI18n: { en: 'LED Chip' },
      unit: 'PCS',
      moq: 50,
      referencePrice: '2.0000',
      currency: 'USD',
      hsCode: null,
      specs: {},
      images: [],
    })

    skuRepo.find.mockResolvedValueOnce([
      {
        id: 'sku-1',
        skuCode: 'SKU-IDEM-1',
        currentVersionId: 'ver-1',
        images: [],
      } as unknown as PimSkuEntity,
      {
        id: 'sku-2',
        skuCode: 'SKU-IDEM-2',
        currentVersionId: 'ver-2',
        images: [],
      } as unknown as PimSkuEntity,
    ])
    versionRepo.find.mockResolvedValueOnce([
      { id: 'ver-1', contentHash: hash1 } as unknown as PimSkuVersionEntity,
      { id: 'ver-2', contentHash: hash2Changed } as unknown as PimSkuVersionEntity,
    ])
    mediaTaskRepo.find.mockResolvedValueOnce([
      {
        id: 'mt-1',
        skuId: 'sku-1',
        sourceUrl: 'https://cdn.example.com/driver.jpg',
      } as unknown as PimMediaTaskEntity,
    ])

    let savedRows: PimImportRowEntity[] = []
    rowRepo.save.mockImplementation(((entities: PimImportRowEntity[]) => {
      savedRows = entities
      return Promise.resolve(entities)
    }) as never)

    const batch = await service.precheck(file, {
      columnMapping: {
        skuCode: 'SKU',
        nameEn: 'NameEn',
        unit: 'Unit',
        referencePrice: 'Price',
        moq: 'MOQ',
        imageUrls: 'ImageUrls',
      },
    })

    expect(batch.skipCount).toBe(1)
    expect(batch.updateCount).toBe(1)
    expect(batch.createCount).toBe(0)
    expect(savedRows[0].action).toBe(PIM_IMPORT_ACTION.SKIP)
    expect(savedRows[1].action).toBe(PIM_IMPORT_ACTION.UPDATE)
  })

  it('并发重复 commit 同一批次应通过条件更新保障仅执行一次，并正确落库与入队图片 Outbox 任务', async () => {
    const batch = {
      id: 'batch-1',
      sourceFileName: 'ok.csv',
      sourceFileKey: 'private/pim/imports/batch-1/ok.csv',
      columnMapping: { skuCode: 'SKU' },
      status: PIM_IMPORT_BATCH_STATUS.PRECHECKED,
      totalRows: 1,
      createCount: 1,
      updateCount: 0,
      skipCount: 0,
      errorCount: 0,
      executedAt: null,
    } as unknown as PimImportBatchEntity

    const createRow = {
      id: 'row-1',
      batchId: 'batch-1',
      rowNo: 2,
      skuCode: 'SKU-NEW-1',
      matchedSkuId: null,
      matchedByAlias: false,
      action: PIM_IMPORT_ACTION.CREATE,
      rawData: { SKU: 'SKU-NEW-1' },
      normalizedData: {
        skuCode: 'SKU-NEW-1',
        spuCode: 'SPU-NEW-1',
        nameI18n: { en: 'New Lamp' },
        categoryId: null,
        unit: 'PCS',
        moq: 1,
        referencePrice: '19.9000',
        currency: 'USD',
        hsCode: null,
        brandName: null,
        specs: {},
        imageUrls: ['https://cdn.example.com/lamp.jpg'],
        contentHash: 'hash-new-1',
      },
      errorMessages: [],
      resultStatus: 0,
    } as unknown as PimImportRowEntity

    const executeClaimFirst = jest.fn(() => Promise.resolve({ affected: 1 }))
    const executeClaimSecond = jest.fn(() => Promise.resolve({ affected: 0 }))

    const makeClaimQb = (executeFn: () => Promise<{ affected: number }>) => ({
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: executeFn,
    })

    batchRepo.findOne.mockResolvedValue(batch)
    // 每次 commit 入口先跑一次孤儿批次自愈（无条件 UPDATE，不命中即可），再走 claim 条件更新
    batchRepo.createQueryBuilder
      .mockReturnValueOnce(makeClaimQb(jest.fn(() => Promise.resolve({ affected: 0 }))))
      .mockReturnValueOnce(makeClaimQb(executeClaimFirst))
      .mockReturnValueOnce(makeClaimQb(jest.fn(() => Promise.resolve({ affected: 0 }))))
      .mockReturnValueOnce(makeClaimQb(executeClaimSecond))

    txRowRepo.find.mockResolvedValueOnce([createRow])
    txProductRepo.findOne.mockResolvedValueOnce(null)
    txProductRepo.save.mockImplementation((entity: PimProductEntity) =>
      Promise.resolve({ ...entity, id: 'prod-created-1' }),
    )
    txSkuRepo.save.mockImplementation((entity: PimSkuEntity) =>
      Promise.resolve({ ...entity, id: 'sku-created-1' }),
    )
    txVersionRepo.save.mockImplementation((entity: PimSkuVersionEntity) =>
      Promise.resolve({ ...entity, id: 'ver-created-1' }),
    )
    txMediaRepo.save.mockImplementation((entity: PimMediaTaskEntity) =>
      Promise.resolve({ ...entity, id: 'media-task-1' }),
    )

    const commitRes = await service.commit('batch-1', {})
    expect(commitRes.appliedCount).toBe(1)
    expect(commitRes.mediaTaskCount).toBe(1)
    expect(commitRes.batch.status).toBe(PIM_IMPORT_BATCH_STATUS.COMPLETED)
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: PIM_MEDIA_FETCH_TASK_TYPE,
        idempotencyKey: 'pim:media:media-task-1:v0',
        isOutbound: false,
      }),
      expect.anything(),
    )

    // 模拟并发第二次请求抢占失败
    batch.status = PIM_IMPORT_BATCH_STATUS.PRECHECKED
    await expect(service.commit('batch-1', {})).rejects.toMatchObject({
      code: PimErrorCode.IMPORT_BATCH_STATUS_INVALID.code,
    })
  })

  it('commit 入口应尝试自愈滞留 IMPORTING 的孤儿批次（仅重置超时批次）', async () => {
    const batch = {
      id: 'batch-1',
      sourceFileName: 'ok.csv',
      sourceFileKey: 'private/pim/imports/batch-1/ok.csv',
      columnMapping: { skuCode: 'SKU' },
      status: PIM_IMPORT_BATCH_STATUS.IMPORTING,
      totalRows: 0,
      createCount: 0,
      updateCount: 0,
      skipCount: 0,
      errorCount: 0,
    } as unknown as PimImportBatchEntity
    batchRepo.findOne.mockResolvedValue(batch)
    const recoverExecute = jest.fn(() => Promise.resolve({ affected: 1 }))
    const claimExecute = jest.fn(() => Promise.resolve({ affected: 0 }))
    const qbOf = (executeFn: () => Promise<{ affected: number }>) => ({
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: executeFn,
    })
    batchRepo.createQueryBuilder
      .mockReturnValueOnce(qbOf(recoverExecute))
      .mockReturnValueOnce(qbOf(claimExecute))

    await expect(service.commit('batch-1', {})).rejects.toMatchObject({
      code: PimErrorCode.IMPORT_BATCH_STATUS_INVALID.code,
    })

    // 自愈条件更新：仅命中 IMPORTING 且 update_time 早于阈值，正在执行的批次不受影响
    const recoverCall = batchRepo.createQueryBuilder.mock.calls.length > 0
    expect(recoverCall).toBe(true)
    const recoverQb = batchRepo.createQueryBuilder.mock.results[0]?.value as {
      where: jest.Mock
    }
    expect(recoverQb.where).toHaveBeenCalledWith(
      'id = :id AND status = :importing AND update_time < :staleBefore',
      expect.objectContaining({ importing: PIM_IMPORT_BATCH_STATUS.IMPORTING }),
    )
  })

  it('列映射指向原型属性名（如 toString / constructor）时不应崩溃，且支持按 keyword 检索批次行', async () => {
    const csv = ['SKU,NameEn', 'SAFE-01,Safe Bottle'].join('\n')
    const file: UploadedFile = {
      originalname: 'proto.csv',
      mimetype: 'text/csv',
      size: Buffer.byteLength(csv),
      buffer: Buffer.from(csv, 'utf8'),
    }

    const batch = await service.precheck(file, {
      columnMapping: {
        skuCode: 'SKU',
        nameEn: 'NameEn',
        spuCode: 'constructor',
        brandName: 'toString',
      },
    })
    expect(batch.createCount).toBe(1)

    batchRepo.findOne.mockResolvedValueOnce({ id: 'batch-kw' } as PimImportBatchEntity)
    const findAndCountSpy = jest.spyOn(rowRepo.repo, 'findAndCount')
    await service.getBatchRows('batch-kw', { pageNo: 1, pageSize: 20, keyword: 'SAFE' })
    expect(findAndCountSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ batchId: 'batch-kw', skuCode: expect.anything() }),
      }),
    )
  })
})
