import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import type { SiteScopeService } from '../../system/scope/site-scope.service'
import type { PimEntityMediaEntity } from '../entities/pim-entity-media.entity'
import type { PimMediaAssetEntity } from '../entities/pim-media-asset.entity'
import { PimErrorCode } from '../error-codes'
import { PimMediaAssetService } from './media-asset.service'

describe('PimMediaAssetService', () => {
  const siteA = '11111111-1111-4111-8111-111111111111'
  const siteB = '22222222-2222-4222-8222-222222222222'

  it('禁止站点 A 绑定归属站点 B 的素材资产', async () => {
    const assetRepo = {
      find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        { id: 'asset-b', siteId: siteB, isPublic: true },
      ]),
    } as unknown as Repository<PimMediaAssetEntity>
    const entityMediaRepo = {
      find: jest.fn(),
      save: jest.fn(),
      softRemove: jest.fn(),
    } as unknown as Repository<PimEntityMediaEntity>
    const siteScope = {
      assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    } as unknown as SiteScopeService

    const service = new PimMediaAssetService(assetRepo, entityMediaRepo, siteScope)

    await expect(
      service.bindEntityMedia(
        {
          entityType: 'site_product',
          entityId: 'sp-1',
          mediaRole: 'gallery',
          assetIds: ['asset-b'],
          siteId: siteA,
        },
        'u-1',
      ),
    ).rejects.toThrow(PimErrorCode.MEDIA_ASSET_PUBLIC_FORBIDDEN.message)
  })

  it('公开素材查询自动过滤未公开与他站素材并保持顺序', async () => {
    const assetRepo = {
      find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        { id: 'a1', siteId: null, isPublic: true, storageKey: 'public/1.jpg' },
        { id: 'a2', siteId: siteA, isPublic: false, storageKey: 'private/2.jpg' },
        { id: 'a3', siteId: siteB, isPublic: true, storageKey: 'public/3.jpg' },
        { id: 'a4', siteId: siteA, isPublic: true, storageKey: 'public/4.jpg' },
      ]),
    } as unknown as Repository<PimMediaAssetEntity>
    const entityMediaRepo = {
      find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        { entityId: 'p1', assetId: 'a4', sort: 0 },
        { entityId: 'p1', assetId: 'a2', sort: 1 },
        { entityId: 'p1', assetId: 'a3', sort: 2 },
        { entityId: 'p1', assetId: 'a1', sort: 3 },
      ]),
    } as unknown as Repository<PimEntityMediaEntity>
    const siteScope = {} as SiteScopeService

    const service = new PimMediaAssetService(assetRepo, entityMediaRepo, siteScope)
    const map = await service.listPublicAssetsForEntities('product', ['p1'], 'gallery', siteA)

    expect(map.get('p1')?.map(a => a.id)).toEqual(['a4', 'a1'])
  })

  it('直传图片自动计算 SHA-256 写入 S3，重复上传同哈希同站点文件自动幂等复用', async () => {
    const savedAssets: Record<string, unknown>[] = []
    const assetRepo = {
      findOne: jest
        .fn<() => Promise<unknown>>()
        .mockResolvedValueOnce(null)
        .mockImplementationOnce(() => Promise.resolve(savedAssets[0] ?? null)),
      create: jest.fn((input: Record<string, unknown>) => ({ id: 'asset-new-1', ...input })),
      save: jest.fn((entity: Record<string, unknown>) => {
        savedAssets.push(entity)
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<PimMediaAssetEntity>
    const entityMediaRepo = {} as Repository<PimEntityMediaEntity>
    const siteScope = {
      assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    } as unknown as SiteScopeService
    const putObjectMock = jest.fn<() => Promise<unknown>>().mockResolvedValue({})
    const existsMock = jest.fn<() => Promise<boolean>>().mockResolvedValue(true)
    const storage = {
      putObject: putObjectMock,
      exists: existsMock,
    }

    const service = new PimMediaAssetService(
      assetRepo,
      entityMediaRepo,
      siteScope,
      storage as never,
    )

    const buf = Buffer.from('fake-webp-binary-content')
    const first = await service.upload(
      { originalname: 'hero bottle.webp', mimetype: 'image/webp', size: buf.length, buffer: buf },
      { siteId: siteA, isPublic: 'true', altEn: 'Hero Bottle' },
      'u-1',
    )

    expect(first.id).toBe('asset-new-1')
    expect(first.isPublic).toBe(true)
    expect(first.storageKey).toContain(`public/${siteA}/assets/`)
    expect(first.altI18n).toEqual({ en: 'Hero Bottle' })
    expect(putObjectMock).toHaveBeenCalledTimes(1)

    const second = await service.upload(
      { originalname: 'hero bottle.webp', mimetype: 'image/webp', size: buf.length, buffer: buf },
      { siteId: siteA, isPublic: 'true' },
      'u-1',
    )
    expect(second.id).toBe('asset-new-1')
    expect(putObjectMock).toHaveBeenCalledTimes(1)
  })
})
