/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 统一素材资产与有序实体素材绑定服务：SHA-256 登记、公开授权校验、跨站隔离与多图/PDF 排序维护
 */
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import { In, IsNull } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { PimEntityMediaEntity } from '../entities/pim-entity-media.entity'
import { PimMediaAssetEntity } from '../entities/pim-media-asset.entity'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_MEDIA_ENTITY_TYPE, PIM_MEDIA_ROLE } from '../pim.constants'
import type { PimMediaEntityType, PimMediaRole } from '../pim.constants'
import type {
  BindEntityMediaDto,
  CreateMediaAssetDto,
  QueryEntityMediaDto,
  QueryMediaAssetDto,
  UploadMediaAssetDto,
  UploadedMediaFile,
} from './dto/media-asset.dto'

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'application/pdf',
])

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
}

function sanitizeUploadFilename(rawName: string): string {
  const popped = rawName.split(/[\\/]/).pop()?.trim() ?? ''
  const base = popped.length > 0 ? popped : 'asset.bin'
  const cleaned = base
    .replaceAll(/[^a-zA-Z0-9._-]/g, '-')
    .replaceAll(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return (cleaned.length > 0 ? cleaned : 'asset.bin').slice(-120)
}

function resolveUploadMimeType(file: UploadedMediaFile): string | null {
  const raw = file.mimetype?.trim().toLowerCase() ?? ''
  if (ALLOWED_UPLOAD_MIMES.has(raw))
    return raw
  const ext = file.originalname.split('.').pop()?.trim().toLowerCase() ?? ''
  return EXT_TO_MIME[ext] ?? null
}

@Injectable()
export class PimMediaAssetService {
  constructor(
    @InjectRepository(PimMediaAssetEntity)
    private readonly assetRepository: Repository<PimMediaAssetEntity>,
    @InjectRepository(PimEntityMediaEntity)
    private readonly entityMediaRepository: Repository<PimEntityMediaEntity>,
    private readonly siteScopeService: SiteScopeService,
    @Optional()
    @Inject(STORAGE_SERVICE)
    private readonly storageService?: StorageService,
    @Optional()
    @InjectRepository(PimProductEntity)
    private readonly productRepository?: Repository<PimProductEntity>,
  ) {}

  async create(dto: CreateMediaAssetDto, userId: string): Promise<PimMediaAssetEntity> {
    if (dto.siteId)
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const entity = this.assetRepository.create({
      siteId: dto.siteId ?? null,
      storageKey: dto.storageKey.trim(),
      sha256: dto.sha256.trim().toLowerCase(),
      mimeType: dto.mimeType.trim(),
      fileSize: dto.fileSize ?? '0',
      originalFilename: dto.originalFilename?.trim() ?? null,
      legacyPublicPath: dto.legacyPublicPath?.trim() ?? null,
      altI18n: dto.altI18n ?? {},
      isPublic: dto.isPublic ?? false,
      locale: dto.locale?.trim() ?? null,
      version: dto.version?.trim() ?? null,
    })

    return this.assetRepository.save(entity)
  }

  /** 浏览器直传图片/PDF 至 S3 并按 SHA-256 幂等登记素材资产 */
  async upload(
    file: UploadedMediaFile | undefined,
    dto: UploadMediaAssetDto,
    userId: string,
  ): Promise<PimMediaAssetEntity> {
    if (!file?.buffer?.length) {
      throw businessError(PimErrorCode.IMPORT_FILE_INVALID.message, {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    const mimeType = resolveUploadMimeType(file)
    if (!mimeType) {
      throw businessError('仅支持上传 JPG / PNG / WebP / GIF / SVG 图片或 PDF 文档', {
        code: PimErrorCode.IMPORT_FILE_INVALID,
      })
    }

    if (!this.storageService)
      throw businessError('对象存储服务未初始化')

    const trimmedSiteId = dto.siteId?.trim() ?? ''
    const siteId = trimmedSiteId.length > 0 ? trimmedSiteId : null
    if (siteId)
      await this.siteScopeService.assertSiteAccess(userId, siteId)

    const isPublic = dto.isPublic === undefined
      ? true
      : dto.isPublic.trim().toLowerCase() !== 'false'

    const sha256 = createHash('sha256').update(file.buffer).digest('hex')
    const existing = await this.assetRepository.findOne({
      where: {
        siteId: siteId ?? IsNull(),
        sha256,
        isPublic,
      },
    })

    if (existing) {
      const existsInS3 = await this.storageService.exists(existing.storageKey)
      if (!existsInS3) {
        await this.storageService.putObject(existing.storageKey, file.buffer, {
          contentType: existing.mimeType,
        })
      }
      return existing
    }

    const safeName = sanitizeUploadFilename(file.originalname)
    const scopeSegment = siteId ?? 'shared'
    const visibilityPrefix = isPublic ? 'public' : 'private'
    const storageKey = `${visibilityPrefix}/${scopeSegment}/assets/${sha256}-${safeName}`

    await this.storageService.putObject(storageKey, file.buffer, { contentType: mimeType })

    const altI18n: Record<string, string> = {}
    if (dto.altEn?.trim())
      altI18n.en = dto.altEn.trim()
    if (dto.altZh?.trim())
      altI18n['zh-CN'] = dto.altZh.trim()

    const trimmedOriginal = file.originalname.trim()
    const trimmedLocale = dto.locale?.trim() ?? ''
    const trimmedVersion = dto.version?.trim() ?? ''
    const entity = this.assetRepository.create({
      siteId,
      storageKey,
      sha256,
      mimeType,
      fileSize: String(file.buffer.byteLength),
      originalFilename: trimmedOriginal.length > 0 ? trimmedOriginal : safeName,
      legacyPublicPath: null,
      altI18n,
      isPublic,
      locale: trimmedLocale.length > 0 ? trimmedLocale : null,
      version: trimmedVersion.length > 0 ? trimmedVersion : null,
    })

    return this.assetRepository.save(entity)
  }

  /** 查询实体当前已绑定的有序素材详情列表（供后台图集/PDF 编辑器回显） */
  async listEntityMedia(
    dto: QueryEntityMediaDto,
    userId: string,
  ): Promise<PimMediaAssetEntity[]> {
    if (dto.siteId)
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const links = await this.entityMediaRepository.find({
      where: {
        entityType: dto.entityType,
        entityId: dto.entityId,
        mediaRole: dto.mediaRole,
      },
      order: { sort: 'ASC', createTime: 'ASC' },
    })
    if (links.length === 0)
      return []

    const assets = await this.assetRepository.find({
      where: { id: In([...new Set(links.map(l => l.assetId))]) },
    })
    const byId = new Map(assets.map(a => [a.id, a]))
    return links
      .map(l => byId.get(l.assetId))
      .filter((a): a is PimMediaAssetEntity => Boolean(a))
  }

  async getPage(dto: QueryMediaAssetDto, userId: string): Promise<PageResult<PimMediaAssetEntity>> {
    const qb = this.assetRepository
      .createQueryBuilder('asset')
      .orderBy('asset.createTime', 'DESC')

    if (dto.siteId) {
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
      qb.andWhere('(asset.siteId = :siteId OR asset.siteId IS NULL)', { siteId: dto.siteId })
    }
    else {
      const scope = await this.siteScopeService.getScopeContext(userId)
      if (!scope.isAllScope && scope.allowedSiteIds !== 'ALL') {
        if (scope.allowedSiteIds.length > 0) {
          qb.andWhere('(asset.siteId IN (:...siteIds) OR asset.siteId IS NULL)', {
            siteIds: scope.allowedSiteIds,
          })
        }
        else {
          qb.andWhere('asset.siteId IS NULL')
        }
      }
    }

    if (dto.isPublic !== undefined)
      qb.andWhere('asset.isPublic = :isPublic', { isPublic: dto.isPublic })

    const [list, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return { list, total }
  }

  /** 按有序 assetIds 绑定实体素材，校验跨站素材隔离 */
  async bindEntityMedia(dto: BindEntityMediaDto, userId: string): Promise<PimEntityMediaEntity[]> {
    if (dto.siteId)
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const uniqueAssetIds = [...new Set(dto.assetIds)]
    if (uniqueAssetIds.length > 0) {
      const assets = await this.assetRepository.find({ where: { id: In(uniqueAssetIds) } })
      const assetById = new Map(assets.map(a => [a.id, a]))
      for (const assetId of uniqueAssetIds) {
        const asset = assetById.get(assetId)
        if (!asset) {
          throw businessError(PimErrorCode.MEDIA_ASSET_NOT_EXISTS.message, {
            code: PimErrorCode.MEDIA_ASSET_NOT_EXISTS,
          })
        }
        if (dto.siteId && asset.siteId !== null && asset.siteId !== dto.siteId) {
          throw businessError(PimErrorCode.MEDIA_ASSET_PUBLIC_FORBIDDEN.message, {
            code: PimErrorCode.MEDIA_ASSET_PUBLIC_FORBIDDEN,
          })
        }
      }
    }

    const existing = await this.entityMediaRepository.find({
      where: {
        entityType: dto.entityType,
        entityId: dto.entityId,
        mediaRole: dto.mediaRole,
      },
    })
    const existingByAssetId = new Map(existing.map(row => [row.assetId, row]))
    const targetSet = new Set(uniqueAssetIds)

    const toDelete = existing.filter(row => !targetSet.has(row.assetId))
    if (toDelete.length > 0)
      await this.entityMediaRepository.softRemove(toDelete)

    const toSave: PimEntityMediaEntity[] = []
    for (let idx = 0; idx < uniqueAssetIds.length; idx += 1) {
      const assetId = uniqueAssetIds[idx]
      const current = existingByAssetId.get(assetId)
      if (current) {
        current.sort = idx
        toSave.push(current)
      }
      else {
        toSave.push(
          this.entityMediaRepository.create({
            entityType: dto.entityType,
            entityId: dto.entityId,
            assetId,
            mediaRole: dto.mediaRole,
            sort: idx,
          }),
        )
      }
    }

    const saved = toSave.length > 0 ? await this.entityMediaRepository.save(toSave) : []

    // 产品主图集变更时，自动将首张公开图片同步至 product.coverImageKey，保持列表缩略图与前台降级一致
    if (
      dto.entityType === PIM_MEDIA_ENTITY_TYPE.PRODUCT
      && dto.mediaRole === PIM_MEDIA_ROLE.GALLERY
      && this.productRepository
    ) {
      let firstPublicKey: string | null = null
      if (uniqueAssetIds.length > 0) {
        const orderedAssets = await this.assetRepository.find({
          where: { id: In(uniqueAssetIds) },
        })
        const map = new Map(orderedAssets.map(a => [a.id, a]))
        for (const id of uniqueAssetIds) {
          const candidate = map.get(id)
          if (candidate?.isPublic && candidate.storageKey.startsWith('public/')) {
            firstPublicKey = candidate.storageKey
            break
          }
        }
      }
      await this.productRepository.update({ id: dto.entityId }, { coverImageKey: firstPublicKey })
    }

    return saved
  }

  /** 批量加载实体的有序公开素材（供发布快照与 Storefront 复用） */
  async listPublicAssetsForEntities(
    entityType: PimMediaEntityType,
    entityIds: string[],
    mediaRole: PimMediaRole,
    siteId: string,
  ): Promise<Map<string, PimMediaAssetEntity[]>> {
    const result = new Map<string, PimMediaAssetEntity[]>()
    if (entityIds.length === 0)
      return result

    const links = await this.entityMediaRepository.find({
      where: { entityType, entityId: In(entityIds), mediaRole },
      order: { sort: 'ASC', createTime: 'ASC' },
    })
    if (links.length === 0)
      return result

    const assetIds = [...new Set(links.map(l => l.assetId))]
    const assets = await this.assetRepository.find({ where: { id: In(assetIds) } })
    const validById = new Map(
      assets
        .filter(a => a.isPublic && (a.siteId === null || a.siteId === siteId))
        .map(a => [a.id, a]),
    )

    for (const link of links) {
      const asset = validById.get(link.assetId)
      if (!asset)
        continue
      const list = result.get(link.entityId) ?? []
      list.push(asset)
      result.set(link.entityId, list)
    }

    return result
  }
}
