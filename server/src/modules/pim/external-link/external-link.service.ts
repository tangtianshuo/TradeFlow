/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点商品外链服务：强校验 SiteScope、站点商品归属、SKU 白名单归属与 HTTPS 信任域名白名单
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { PimSiteExternalLinkEntity } from '../entities/pim-site-external-link.entity'
import { PimSiteProductSkuEntity } from '../entities/pim-site-product-sku.entity'
import { PimSiteProductEntity } from '../entities/pim-site-product.entity'
import { PimErrorCode } from '../error-codes'
import type { QueryExternalLinkDto, SaveExternalLinkDto } from './dto/external-link.dto'

/** 校验外链为 HTTPS 且主机名命中站点信任域名白名单（允许精确匹配或子域匹配） */
export function validateTrustedExternalUrl(rawUrl: string, trustedDomains: string[]): string {
  const trimmed = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  }
  catch {
    throw businessError(PimErrorCode.EXTERNAL_LINK_DOMAIN_UNTRUSTED.message, {
      code: PimErrorCode.EXTERNAL_LINK_DOMAIN_UNTRUSTED,
    })
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw businessError(PimErrorCode.EXTERNAL_LINK_DOMAIN_UNTRUSTED.message, {
      code: PimErrorCode.EXTERNAL_LINK_DOMAIN_UNTRUSTED,
    })
  }

  const host = parsed.hostname.toLowerCase()
  const normalizedAllowed = trustedDomains
    .map(d => d.trim().toLowerCase().replace(/^\.+|\.+$/g, ''))
    .filter(Boolean)

  const matched = normalizedAllowed.some(
    domain => host === domain || host.endsWith(`.${domain}`),
  )
  if (!matched) {
    throw businessError(PimErrorCode.EXTERNAL_LINK_DOMAIN_UNTRUSTED.message, {
      code: PimErrorCode.EXTERNAL_LINK_DOMAIN_UNTRUSTED,
    })
  }

  return parsed.toString()
}

@Injectable()
export class PimExternalLinkService {
  constructor(
    @InjectRepository(PimSiteExternalLinkEntity)
    private readonly linkRepository: Repository<PimSiteExternalLinkEntity>,
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository: Repository<PimSiteProductEntity>,
    @InjectRepository(PimSiteProductSkuEntity)
    private readonly siteProductSkuRepository: Repository<PimSiteProductSkuEntity>,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  async list(dto: QueryExternalLinkDto, userId: string): Promise<PimSiteExternalLinkEntity[]> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    return this.linkRepository.find({
      where: dto.productId
        ? { siteId: dto.siteId, productId: dto.productId }
        : { siteId: dto.siteId },
      order: { sort: 'ASC', createTime: 'ASC' },
    })
  }

  async create(
    dto: SaveExternalLinkDto,
    trustedDomains: string[],
    userId: string,
  ): Promise<PimSiteExternalLinkEntity> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    const validatedUrl = validateTrustedExternalUrl(dto.url, trustedDomains)

    const siteProduct = await this.siteProductRepository.findOne({
      where: { siteId: dto.siteId, productId: dto.productId },
    })
    if (!siteProduct) {
      throw businessError(PimErrorCode.SITE_PRODUCT_NOT_EXISTS.message, {
        code: PimErrorCode.SITE_PRODUCT_NOT_EXISTS,
      })
    }

    if (dto.skuId) {
      const boundSku = await this.siteProductSkuRepository.findOne({
        where: { siteProductId: siteProduct.id, skuId: dto.skuId },
      })
      if (!boundSku) {
        throw businessError(PimErrorCode.SITE_PRODUCT_SKU_INVALID.message, {
          code: PimErrorCode.SITE_PRODUCT_SKU_INVALID,
        })
      }
    }

    const entity = this.linkRepository.create({
      siteId: dto.siteId,
      productId: dto.productId,
      skuId: dto.skuId ?? null,
      platform: dto.platform.trim(),
      kind: dto.kind,
      url: validatedUrl,
      enabled: dto.enabled ?? false,
      sort: dto.sort ?? 0,
    })

    return this.linkRepository.save(entity)
  }

  async remove(id: string, userId: string): Promise<{ deleted: true }> {
    const existing = await this.linkRepository.findOne({ where: { id } })
    if (!existing) {
      throw businessError(PimErrorCode.EXTERNAL_LINK_NOT_EXISTS.message, {
        code: PimErrorCode.EXTERNAL_LINK_NOT_EXISTS,
      })
    }
    await this.siteScopeService.assertSiteAccess(userId, existing.siteId)
    await this.linkRepository.softRemove(existing)
    return { deleted: true }
  }
}
