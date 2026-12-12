import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { BusinessError } from '../../../common/exceptions/business-error'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimSkuCodeAliasEntity } from '../entities/pim-sku-code-alias.entity'
import { PimSkuVersionEntity } from '../entities/pim-sku-version.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_SKU_STATUS } from '../pim.constants'
import { computeSkuContentHash } from '../pim.utils'
import { PimSkuService } from './sku.service'

interface MockRepo<T extends object> {
  repo: Repository<T>
  create: jest.Mock<(data: Partial<T>) => T>
  save: jest.Mock<(entity: T) => Promise<T>>
  find: jest.Mock<(...args: unknown[]) => Promise<T[]>>
  findOne: jest.Mock<(...args: unknown[]) => Promise<T | null>>
}

function createRepoMock<T extends object>(): MockRepo<T> {
  const create = jest.fn((data: Partial<T>) => ({ ...data }) as T)
  const save = jest.fn((entity: T) => Promise.resolve(entity))
  const find = jest.fn(() => Promise.resolve([] as T[]))
  const findOne = jest.fn(() => Promise.resolve(null as T | null))
  return {
    repo: { create, save, find, findOne } as unknown as Repository<T>,
    create,
    save,
    find,
    findOne,
  }
}

describe('PimSkuService', () => {
  let service: PimSkuService
  let skuRepo: MockRepo<PimSkuEntity>
  let versionRepo: MockRepo<PimSkuVersionEntity>
  let aliasRepo: MockRepo<PimSkuCodeAliasEntity>
  let productRepo: MockRepo<PimProductEntity>
  let txSkuRepo: MockRepo<PimSkuEntity>
  let txVersionRepo: MockRepo<PimSkuVersionEntity>
  let txAliasRepo: MockRepo<PimSkuCodeAliasEntity>
  let dataSource: DataSource

  beforeEach(() => {
    skuRepo = createRepoMock<PimSkuEntity>()
    versionRepo = createRepoMock<PimSkuVersionEntity>()
    aliasRepo = createRepoMock<PimSkuCodeAliasEntity>()
    productRepo = createRepoMock<PimProductEntity>()
    txSkuRepo = createRepoMock<PimSkuEntity>()
    txVersionRepo = createRepoMock<PimSkuVersionEntity>()
    txAliasRepo = createRepoMock<PimSkuCodeAliasEntity>()

    const txManager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === PimSkuEntity)
          return txSkuRepo.repo
        if (entity === PimSkuVersionEntity)
          return txVersionRepo.repo
        if (entity === PimSkuCodeAliasEntity)
          return txAliasRepo.repo
        return createRepoMock().repo
      }),
    } as unknown as EntityManager

    dataSource = {
      transaction: jest.fn((cb: (manager: EntityManager) => Promise<unknown>) => cb(txManager)),
    } as unknown as DataSource

    service = new PimSkuService(
      skuRepo.repo,
      versionRepo.repo,
      aliasRepo.repo,
      productRepo.repo,
      dataSource,
    )
  })

  it('编辑 SKU 时若规格哈希未变化应去重，不生成冗余版本快照', async () => {
    const specs = { power: '100W', color: '6000K' }
    const nameI18n = { en: '100W Floodlight', 'zh-CN': '100W 投光灯' }
    const hash = computeSkuContentHash({
      nameI18n,
      unit: 'PCS',
      moq: 10,
      referencePrice: '25.5000',
      currency: 'USD',
      hsCode: '94054090',
      specs,
      images: ['public/shared/pim/sku-1/a.jpg'],
    })

    const existingSku = {
      id: 'sku-1',
      productId: 'prod-1',
      skuCode: 'SKU-100W',
      nameI18n,
      unit: 'PCS',
      moq: 10,
      referencePrice: '25.5000',
      currency: 'USD',
      hsCode: '94054090',
      specs,
      images: ['public/shared/pim/sku-1/a.jpg'],
      currentVersionId: 'ver-1',
      currentVersionNo: 1,
      status: PIM_SKU_STATUS.ACTIVE,
    } as unknown as PimSkuEntity

    const currentVersion = {
      id: 'ver-1',
      skuId: 'sku-1',
      versionNo: 1,
      contentHash: hash,
    } as unknown as PimSkuVersionEntity

    skuRepo.findOne.mockResolvedValue(existingSku)
    versionRepo.findOne.mockResolvedValue(currentVersion)

    await service.update('sku-1', {
      // 对象键顺序不同但语义一致，规范化序列化后哈希应相等
      specs: { color: '6000K', power: '100W' },
      referencePrice: 25.5,
    })

    expect(txVersionRepo.save).not.toHaveBeenCalled()
    expect(txSkuRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        currentVersionId: 'ver-1',
        currentVersionNo: 1,
      }),
    )
  })

  it('编辑 SKU 关键规格变化时应单事务追加不可变新版本并更新当前版本指针', async () => {
    const oldSpecs = { power: '100W' }
    const nameI18n = { en: '100W Floodlight', 'zh-CN': '100W 投光灯' }
    const oldHash = computeSkuContentHash({
      nameI18n,
      unit: 'PCS',
      moq: 10,
      referencePrice: '25.0000',
      currency: 'USD',
      hsCode: null,
      specs: oldSpecs,
      images: [],
    })

    const existingSku = {
      id: 'sku-1',
      productId: 'prod-1',
      skuCode: 'SKU-100W',
      nameI18n,
      unit: 'PCS',
      moq: 10,
      referencePrice: '25.0000',
      currency: 'USD',
      hsCode: null,
      specs: oldSpecs,
      images: [],
      currentVersionId: 'ver-1',
      currentVersionNo: 1,
      status: PIM_SKU_STATUS.ACTIVE,
    } as unknown as PimSkuEntity

    const currentVersion = {
      id: 'ver-1',
      skuId: 'sku-1',
      versionNo: 1,
      contentHash: oldHash,
    } as unknown as PimSkuVersionEntity

    skuRepo.findOne.mockResolvedValue(existingSku)
    versionRepo.findOne.mockResolvedValue(currentVersion)
    txVersionRepo.save.mockImplementation((entity: PimSkuVersionEntity) =>
      Promise.resolve({ ...entity, id: 'ver-2' }),
    )

    await service.update('sku-1', {
      moq: 20,
      referencePrice: 23.8,
      changeNote: '阶梯起订量调整',
    })

    expect(txVersionRepo.save).toHaveBeenCalledTimes(1)
    expect(txVersionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        skuId: 'sku-1',
        versionNo: 2,
        moqSnapshot: 20,
        referencePriceSnapshot: '23.8000',
        changeNote: '阶梯起订量调整',
      }),
    )
    expect(txSkuRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        currentVersionId: 'ver-2',
        currentVersionNo: 2,
      }),
    )
  })

  it('按 versionId 还原不可变快照时应精确返回历史规格数据', async () => {
    const version = {
      id: 'ver-1',
      skuId: 'sku-1',
      versionNo: 1,
      skuCodeSnapshot: 'OLD-SKU-01',
      nameI18nSnapshot: { en: 'Old Spec', 'zh-CN': '旧版规格' },
      unitSnapshot: 'SET',
      moqSnapshot: 5,
      referencePriceSnapshot: '99.5000',
      currencySnapshot: 'USD',
      hsCodeSnapshot: '85044099',
      specSnapshot: { voltage: '220V' },
      imagesSnapshot: ['public/shared/pim/sku-1/old.png'],
      contentHash: 'abc123',
      changeNote: '初始创建',
      createTime: new Date('2026-12-01T00:00:00Z'),
    } as unknown as PimSkuVersionEntity

    versionRepo.findOne.mockResolvedValue(version)

    const snapshot = await service.getVersionSnapshot('ver-1')
    expect(snapshot.skuCodeSnapshot).toBe('OLD-SKU-01')
    expect(snapshot.referencePriceSnapshot).toBe(99.5)
    expect(snapshot.specSnapshot).toEqual({ voltage: '220V' })

    versionRepo.findOne.mockResolvedValueOnce(null)
    await expect(service.getVersionSnapshot('missing-ver')).rejects.toMatchObject({
      code: PimErrorCode.SKU_VERSION_NOT_EXISTS.code,
    })
  })

  it('SKU 改码时应校验冲突并将旧码留存至别名表且生成新快照', async () => {
    const existingSku = {
      id: 'sku-1',
      productId: 'prod-1',
      skuCode: 'SKU-OLD',
      nameI18n: { en: 'Item', 'zh-CN': '商品' },
      unit: 'PCS',
      moq: 1,
      referencePrice: '10.0000',
      currency: 'USD',
      hsCode: null,
      specs: {},
      images: [],
      currentVersionId: 'ver-1',
      currentVersionNo: 1,
      status: PIM_SKU_STATUS.ACTIVE,
    } as unknown as PimSkuEntity

    const currentVersion = {
      id: 'ver-1',
      skuId: 'sku-1',
      versionNo: 1,
      contentHash: 'hash-v1',
    } as unknown as PimSkuVersionEntity

    skuRepo.findOne
      .mockResolvedValueOnce(existingSku)
      .mockResolvedValueOnce(null)
    aliasRepo.findOne.mockResolvedValueOnce(null)
    versionRepo.findOne.mockResolvedValueOnce(currentVersion)

    txSkuRepo.findOne.mockResolvedValueOnce(null)
    txAliasRepo.findOne.mockResolvedValueOnce(null)
    txVersionRepo.save.mockImplementation((entity: PimSkuVersionEntity) =>
      Promise.resolve({ ...entity, id: 'ver-2' }),
    )

    await service.renameCode('sku-1', { newSkuCode: 'SKU-NEW', reason: '编码体系升级' })

    expect(txAliasRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        skuId: 'sku-1',
        aliasCode: 'SKU-OLD',
        reason: '编码体系升级',
      }),
    )
    expect(txVersionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        skuId: 'sku-1',
        versionNo: 2,
        skuCodeSnapshot: 'SKU-NEW',
      }),
    )
    expect(txSkuRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        skuCode: 'SKU-NEW',
        currentVersionId: 'ver-2',
        currentVersionNo: 2,
      }),
    )
  })

  it('SKU 改码若新编码与现行码或历史别名冲突应拦截', async () => {
    const existingSku = {
      id: 'sku-1',
      skuCode: 'SKU-OLD',
      currentVersionId: 'ver-1',
      currentVersionNo: 1,
    } as unknown as PimSkuEntity

    skuRepo.findOne
      .mockResolvedValueOnce(existingSku)
      .mockResolvedValueOnce(null)
    aliasRepo.findOne.mockResolvedValueOnce({
      id: 'alias-1',
      aliasCode: 'SKU-TAKEN',
    } as unknown as PimSkuCodeAliasEntity)
    versionRepo.findOne.mockResolvedValueOnce(null)

    await expect(service.renameCode('sku-1', { newSkuCode: 'SKU-TAKEN' })).rejects.toBeInstanceOf(
      BusinessError,
    )
    expect(txAliasRepo.save).not.toHaveBeenCalled()
  })

  it('停用 SKU 后应允许查询状态更新但拦截新选品复用', async () => {
    const sku = {
      id: 'sku-1',
      skuCode: 'SKU-1',
      status: PIM_SKU_STATUS.ACTIVE,
    } as unknown as PimSkuEntity

    skuRepo.findOne.mockResolvedValue(sku)

    await service.updateStatus('sku-1', { status: PIM_SKU_STATUS.DISABLED })
    expect(sku.status).toBe(PIM_SKU_STATUS.DISABLED)
    expect(skuRepo.save).toHaveBeenCalled()

    await expect(service.assertSkuSelectable('sku-1')).rejects.toMatchObject({
      code: PimErrorCode.SKU_DISABLED_FORBIDDEN.code,
    })
  })
})
