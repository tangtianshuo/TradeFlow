import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import type { PimCategoryEntity } from '../entities/pim-category.entity'
import type { PimProductEntity } from '../entities/pim-product.entity'
import type { PimSkuEntity } from '../entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS } from '../pim.constants'
import { PimProductService } from './product.service'

interface MockRepo<T extends object> {
  repo: Repository<T>
  create: jest.Mock<(data: Partial<T>) => T>
  save: jest.Mock<(entity: T) => Promise<T>>
  find: jest.Mock<(...args: unknown[]) => Promise<T[]>>
  findOne: jest.Mock<(...args: unknown[]) => Promise<T | null>>
}

function createRepoMock<T extends object>(): MockRepo<T> {
  const create = jest.fn((data: Partial<T>) => ({ ...data }) as T)
  const save = jest.fn((entity: T) => Promise.resolve({ id: 'prod-1', ...entity }))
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

describe('PimProductService', () => {
  let service: PimProductService
  let productRepo: MockRepo<PimProductEntity>
  let categoryRepo: MockRepo<PimCategoryEntity>
  let skuRepo: MockRepo<PimSkuEntity>

  beforeEach(() => {
    productRepo = createRepoMock<PimProductEntity>()
    categoryRepo = createRepoMock<PimCategoryEntity>()
    skuRepo = createRepoMock<PimSkuEntity>()
    service = new PimProductService(productRepo.repo, categoryRepo.repo, skuRepo.repo)
  })

  it('创建产品时应持久化型号、材质、双语特性、应用场景与有序技术参数并过滤空行', async () => {
    const id = await service.create({
      spuCode: ' SPU-TUMBLER-450 ',
      nameI18n: { en: '450mL Tumbler', 'zh-CN': '450mL 保温杯' },
      brandName: ' Poenyhome ',
      model: ' POE-450 ',
      manufacturerModel: ' MFR-450-SS ',
      material: ' 316 Stainless Steel ',
      featuresI18n: [
        { en: 'Double-wall vacuum', 'zh-CN': '双层真空锁温' },
        { en: '   ', 'zh-CN': '' },
      ],
      applications: [' Outdoor ', 'Daily Commute', 'Outdoor', ''],
      parameters: [
        {
          name: { en: 'Capacity', 'zh-CN': '容量' },
          value: { en: '450', 'zh-CN': '450' },
          unit: ' mL ',
        },
        {
          name: { en: '', 'zh-CN': '  ' },
          value: { en: '', 'zh-CN': '' },
          unit: 'mm',
        },
      ],
      status: PIM_PRODUCT_STATUS.ACTIVE,
    })

    expect(id).toBe('prod-1')
    expect(productRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        spuCode: 'SPU-TUMBLER-450',
        brandName: 'Poenyhome',
        model: 'POE-450',
        manufacturerModel: 'MFR-450-SS',
        material: '316 Stainless Steel',
        featuresI18n: [{ en: 'Double-wall vacuum', 'zh-CN': '双层真空锁温' }],
        applications: ['Outdoor', 'Daily Commute'],
        parameters: [
          {
            name: { en: 'Capacity', 'zh-CN': '容量' },
            value: { en: '450', 'zh-CN': '450' },
            unit: 'mL',
          },
        ],
      }),
    )
  })

  it('局部更新产品且不传 spuCode 时应保留原编码并更新动态参数表', async () => {
    productRepo.findOne.mockResolvedValueOnce({
      id: 'prod-1',
      spuCode: 'SPU-FIRE-18L',
      categoryId: null,
      nameI18n: { en: 'Fire Backpack', 'zh-CN': '消防水袋背包' },
      summaryI18n: {},
      descriptionI18n: {},
      brandName: 'SafetyBackpack',
      model: 'SB-18',
      manufacturerModel: null,
      material: 'TPU',
      featuresI18n: [],
      applications: [],
      parameters: [],
      coverImageKey: null,
      status: PIM_PRODUCT_STATUS.ACTIVE,
      createTime: new Date(),
      updateTime: new Date(),
    } as unknown as PimProductEntity)

    await service.update('prod-1', {
      material: 'Cordura / TPU',
      parameters: [
        {
          name: { en: 'Tank Capacity', 'zh-CN': '水箱容量' },
          value: { en: '18' },
          unit: 'L',
        },
      ],
    })

    expect(productRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        spuCode: 'SPU-FIRE-18L',
        material: 'Cordura / TPU',
        parameters: [
          {
            name: { en: 'Tank Capacity', 'zh-CN': '水箱容量' },
            value: { en: '18' },
            unit: 'L',
          },
        ],
      }),
    )
  })

  it('查询产品详情时应完整返回自定义参数、材质、特性与 SKU 数量', async () => {
    productRepo.findOne.mockResolvedValueOnce({
      id: 'prod-1',
      spuCode: 'SPU-FIRE-18L',
      categoryId: null,
      nameI18n: { en: 'Fire Backpack', 'zh-CN': '消防水袋背包' },
      summaryI18n: { en: 'Summary' },
      descriptionI18n: { en: 'Desc' },
      brandName: 'SafetyBackpack',
      model: 'SB-18',
      manufacturerModel: 'JG-18',
      material: 'TPU',
      featuresI18n: [{ en: 'Ergonomic harness', 'zh-CN': '人体工学背带' }],
      applications: ['Wildland Firefighting'],
      parameters: [{ name: { en: 'Capacity', 'zh-CN': '容量' }, value: { en: '18' }, unit: 'L' }],
      coverImageKey: null,
      status: PIM_PRODUCT_STATUS.ACTIVE,
      createTime: new Date(),
      updateTime: new Date(),
    } as unknown as PimProductEntity)
    skuRepo.find.mockResolvedValueOnce([
      {
        id: 'sku-1',
        productId: 'prod-1',
        skuCode: 'SB-18-STD',
        nameI18n: { en: 'Standard' },
        unit: 'SET',
        moq: 10,
        referencePrice: 45,
        currency: 'USD',
        hsCode: null,
        specs: {},
        images: [],
        currentVersionId: 'ver-1',
        currentVersionNo: 1,
        status: 1,
        createTime: new Date(),
        updateTime: new Date(),
      } as unknown as PimSkuEntity,
    ])

    const detail = await service.getDetail('prod-1')
    expect(detail.model).toBe('SB-18')
    expect(detail.manufacturerModel).toBe('JG-18')
    expect(detail.material).toBe('TPU')
    expect(detail.skuCount).toBe(1)
    expect(detail.parameters).toHaveLength(1)
    expect(detail.featuresI18n).toHaveLength(1)
    expect(detail.applications).toEqual(['Wildland Firefighting'])
  })
})
