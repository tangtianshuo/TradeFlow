import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { SystemErrorCode } from '../../system/error-codes'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import type { PimEntityMediaEntity } from '../entities/pim-entity-media.entity'
import type { PimMediaAssetEntity } from '../entities/pim-media-asset.entity'
import type { PimProductEntity } from '../entities/pim-product.entity'
import type { PimSiteProductEntity } from '../entities/pim-site-product.entity'
import type { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import { PimMediaAssetService } from './media-asset.service'

const VALID_WEBP_BUFFER = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x14, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from('VP8 ', 'ascii'),
])

const VALID_PDF_BUFFER = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'ascii')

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

  it('服务端反查 site_product 真实归属站点，忽略伪造或省略的 dto.siteId；全局 product 禁止绑定单站素材', async () => {
    const assetRepo = {
      find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        { id: 'asset-a', siteId: siteA, isPublic: true, storageKey: 'public/site-a/1.webp' },
      ]),
    } as unknown as Repository<PimMediaAssetEntity>
    const entityMediaRepo = {
      find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
      save: jest.fn(),
      softRemove: jest.fn(),
    } as unknown as Repository<PimEntityMediaEntity>
    const assertSiteAccess = jest.fn<(userId: string, siteId: string) => Promise<void>>((_u, sid) => {
      if (sid === siteB) {
        return Promise.reject(
          businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
            status: 403,
            code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
          }),
        )
      }
      return Promise.resolve()
    })
    const siteScope = { assertSiteAccess } as unknown as SiteScopeService
    const productRepo = {
      findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue({ id: 'prod-1' }),
    } as unknown as Repository<PimProductEntity>
    const skuRepo = {} as Repository<PimSkuEntity>
    const siteProductRepo = {
      findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue({
        id: 'sp-site-b',
        siteId: siteB,
      }),
    } as unknown as Repository<PimSiteProductEntity>

    const service = new PimMediaAssetService(
      assetRepo,
      entityMediaRepo,
      siteScope,
      undefined,
      productRepo,
      skuRepo,
      siteProductRepo,
    )

    // 调用方仅授权 siteA，不传 dto.siteId 或伪造 dto.siteId=siteA 访问 siteB 的 site_product -> 必须 403
    await expect(
      service.bindEntityMedia(
        {
          entityType: 'site_product',
          entityId: 'sp-site-b',
          mediaRole: 'gallery',
          assetIds: ['asset-a'],
          siteId: siteA,
        },
        'u-site-a',
      ),
    ).rejects.toMatchObject({ status: 403 })
    expect(assertSiteAccess).toHaveBeenCalledWith('u-site-a', siteB)

    // 全局 product 绑定 siteId !== null 的单站素材 -> 拒绝，防污染全局 coverImageKey
    await expect(
      service.bindEntityMedia(
        {
          entityType: 'product',
          entityId: 'prod-1',
          mediaRole: 'gallery',
          assetIds: ['asset-a'],
        },
        'u-site-a',
      ),
    ).rejects.toThrow(PimErrorCode.MEDIA_ASSET_PUBLIC_FORBIDDEN.message)
  })

  it('create 严禁登记 private/* 存储键、SVG MIME 或越权跨站键', async () => {
    const assetRepo = {
      create: jest.fn((d: Record<string, unknown>) => d),
      save: jest.fn((d: Record<string, unknown>) => Promise.resolve(d)),
    } as unknown as Repository<PimMediaAssetEntity>
    const siteScope = {
      assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      getScopeContext: jest.fn<() => Promise<{ isAllScope: boolean }>>().mockResolvedValue({
        isAllScope: false,
      }),
    } as unknown as SiteScopeService

    const service = new PimMediaAssetService(
      assetRepo,
      {} as Repository<PimEntityMediaEntity>,
      siteScope,
    )

    await expect(
      service.create(
        {
          siteId: siteA,
          storageKey: 'private/crm/inquiries/secret.pdf',
          sha256: 'a'.repeat(64),
          mimeType: 'application/pdf',
          isPublic: true,
        },
        'u-1',
      ),
    ).rejects.toThrow(PimErrorCode.MEDIA_ASSET_PUBLIC_FORBIDDEN.message)

    await expect(
      service.create(
        {
          siteId: siteA,
          storageKey: `public/${siteA}/xss.svg`,
          sha256: 'b'.repeat(64),
          mimeType: 'image/svg+xml',
          isPublic: true,
        },
        'u-1',
      ),
    ).rejects.toThrow()

    await expect(
      service.create(
        {
          siteId: siteA,
          storageKey: `public/${siteB}/other.jpg`,
          sha256: 'c'.repeat(64),
          mimeType: 'image/jpeg',
          isPublic: true,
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

  it('直传图片与 PDF 强制校验真实魔数，自动计算 SHA-256 写入 S3 并幂等复用，拦截伪造扩展名与 SVG', async () => {
    const savedAssets: Record<string, unknown>[] = []
    const assetRepo = {
      findOne: jest
        .fn<() => Promise<unknown>>()
        .mockResolvedValueOnce(null)
        .mockImplementationOnce(() => Promise.resolve(savedAssets[0] ?? null))
        .mockResolvedValueOnce(null),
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

    const first = await service.upload(
      {
        originalname: 'hero bottle.webp',
        mimetype: 'image/webp',
        size: VALID_WEBP_BUFFER.length,
        buffer: VALID_WEBP_BUFFER,
      },
      { siteId: siteA, isPublic: 'true', altEn: 'Hero Bottle' },
      'u-1',
    )

    expect(first.id).toBe('asset-new-1')
    expect(first.isPublic).toBe(true)
    expect(first.storageKey).toContain(`public/${siteA}/assets/`)
    expect(first.altI18n).toEqual({ en: 'Hero Bottle' })
    expect(putObjectMock).toHaveBeenCalledTimes(1)

    const second = await service.upload(
      {
        originalname: 'hero bottle.webp',
        mimetype: 'image/webp',
        size: VALID_WEBP_BUFFER.length,
        buffer: VALID_WEBP_BUFFER,
      },
      { siteId: siteA, isPublic: 'true' },
      'u-1',
    )
    expect(second.id).toBe('asset-new-1')
    expect(putObjectMock).toHaveBeenCalledTimes(1)

    const pdfAsset = await service.upload(
      {
        originalname: 'spec.pdf',
        mimetype: 'application/pdf',
        size: VALID_PDF_BUFFER.length,
        buffer: VALID_PDF_BUFFER,
      },
      { siteId: siteA },
      'u-1',
    )
    expect(pdfAsset.mimeType).toBe('application/pdf')

    // 伪造 PNG 头部的 HTML 内容必须被魔数校验拒绝
    const spoofedHtml = Buffer.from('<script>alert(1)</script>', 'utf8')
    await expect(
      service.upload(
        { originalname: 'evil.png', mimetype: 'image/png', size: spoofedHtml.length, buffer: spoofedHtml },
        { siteId: siteA },
        'u-1',
      ),
    ).rejects.toThrow()

    // SVG 上传被直接拒绝
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8')
    await expect(
      service.upload(
        { originalname: 'icon.svg', mimetype: 'image/svg+xml', size: svgBuf.length, buffer: svgBuf },
        { siteId: siteA },
        'u-1',
      ),
    ).rejects.toThrow()
  })
})
