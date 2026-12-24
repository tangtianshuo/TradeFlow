/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 统一素材资产与有序实体素材绑定服务：SHA-256 登记、公开授权校验、跨站隔离与多图/PDF 排序维护
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { PimEntityMediaEntity } from '../entities/pim-entity-media.entity'
import { PimMediaAssetEntity } from '../entities/pim-media-asset.entity'
import { PimErrorCode } from '../error-codes'
import type { PimMediaEntityType, PimMediaRole } from '../pim.constants'
import type {
  BindEntityMediaDto,
  CreateMediaAssetDto,
  QueryMediaAssetDto,
} from './dto/media-asset.dto'

@Injectable()
export class PimMediaAssetService {
  constructor(
    @InjectRepository(PimMediaAssetEntity)
    private readonly assetRepository: Repository<PimMediaAssetEntity>,
    @InjectRepository(PimEntityMediaEntity)
    private readonly entityMediaRepository: Repository<PimEntityMediaEntity>,
    private readonly siteScopeService: SiteScopeService,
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

    return toSave.length > 0 ? this.entityMediaRepository.save(toSave) : []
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
