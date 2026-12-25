/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Storefront 公开解析与 SEO 控制器：全量免鉴权、免签名、限流保护及裸 XML/TXT 直通输出
 */
import { Controller, Get, Param, Query, Req, Res, StreamableFile } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import type { Request, Response } from 'express'

import {
  StorefrontPagesQueryDto,
  StorefrontProductDetailQueryDto,
  StorefrontProductsQueryDto,
  StorefrontSeoQueryDto,
} from './dto/storefront.dto'
import type {
  StorefrontPageVo,
  StorefrontPublicProductVo,
  StorefrontResolveVo,
} from './dto/storefront.dto'
import { StorefrontPublicService } from './storefront-public.service'
import { Public } from '../../../common/decorators/public.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator'
import { SkipSignature } from '../../../common/signature/decorators/skip-signature.decorator'
import type { SnapshotCatalogCategory } from '../cms.constants'

@ApiTags('Storefront 公开解析与 SEO')
@Public()
@SkipSignature()
@RateLimit({ keyPrefix: 'storefront:public', limit: 1200, windowMs: 60_000 })
@Controller('public/storefront')
export class StorefrontPublicController {
  constructor(private readonly storefrontService: StorefrontPublicService) {}

  @ApiOperation({ summary: '按 Host 与可选预览令牌解析独立站上下文' })
  @Get('resolve')
  async resolve(
    @Query('host') host = '',
    @Query('previewToken') previewToken: string | undefined,
    @Query('path') path: string | undefined,
    @Req() req: Request,
  ): Promise<StorefrontResolveVo> {
    const queryParams: Record<string, string | string[] | undefined> = {}
    for (const [key, value] of Object.entries(req.query)) {
      if (typeof value === 'string' || Array.isArray(value))
        queryParams[key] = value as string | string[]
    }

    return this.storefrontService.resolve(host, {
      previewToken,
      path,
      queryParams,
    })
  }

  @ApiOperation({ summary: '获取独立站页面区块、SEO、canonical 与 hreflang' })
  @Get('pages')
  async getPage(
    @Query() dto: StorefrontPagesQueryDto,
    @Req() req: Request,
  ): Promise<StorefrontPageVo> {
    await this.storefrontService.assertHostMatchesSite(this.extractRequestHost(req), dto.siteId)
    return this.storefrontService.getPage(dto)
  }

  @ApiOperation({ summary: '获取独立站分类树（非预览态读已发布目录快照）' })
  @Get('categories')
  async getCategories(
    @Query('siteId') siteId: string,
    @Query('previewToken') previewToken: string | undefined,
    @Req() req: Request,
  ): Promise<SnapshotCatalogCategory[]> {
    await this.storefrontService.assertHostMatchesSite(this.extractRequestHost(req), siteId)
    return this.storefrontService.getCategories(siteId, previewToken)
  }

  @ApiOperation({ summary: '分页获取独立站已上架公开产品列表' })
  @Get('products')
  async getProducts(
    @Query() dto: StorefrontProductsQueryDto,
    @Req() req: Request,
  ): Promise<PageResult<StorefrontPublicProductVo>> {
    await this.storefrontService.assertHostMatchesSite(this.extractRequestHost(req), dto.siteId)
    return this.storefrontService.getProducts(dto)
  }

  @ApiOperation({ summary: '按 slug 获取独立站单产品公开详情与 SKU 规格' })
  @Get('products/:slug')
  async getProductBySlug(
    @Param('slug') slug: string,
    @Query() dto: StorefrontProductDetailQueryDto,
    @Req() req: Request,
  ): Promise<StorefrontPublicProductVo> {
    await this.storefrontService.assertHostMatchesSite(this.extractRequestHost(req), dto.siteId)
    return this.storefrontService.getProductBySlug(slug, dto)
  }

  @ApiOperation({ summary: '兼容旧站 /api/media/file/:filename 公开素材直出' })
  @Get('media-compat/:filename')
  async getLegacyMedia(
    @Param('filename') filename: string,
    @Query('host') queryHost: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const rawHost = this.extractRequestHost(req) ?? queryHost ?? ''
    const resolved = await this.storefrontService.resolveLegacyPublicMedia(rawHost, filename)
    if (!resolved) {
      res.status(404)
      return new StreamableFile(Buffer.alloc(0))
    }

    res.setHeader('Content-Type', resolved.mimeType)
    res.setHeader('ETag', `"${resolved.etag}"`)
    res.setHeader('Cache-Control', 'public, max-age=86400')
    return new StreamableFile(resolved.buffer)
  }

  @ApiOperation({ summary: '按素材资产 ID 流式直出已授权公开图片/PDF（供后台缩略图与首尔边缘节点缓存回源）' })
  @Get('assets/:assetId')
  async getPublicAsset(
    @Param('assetId') assetId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const rawHost = this.extractRequestHost(req)
    const resolved = await this.storefrontService.resolvePublicMediaAssetById(rawHost, assetId)
    if (!resolved) {
      res.status(404)
      return new StreamableFile(Buffer.alloc(0))
    }

    res.setHeader('Content-Type', resolved.mimeType)
    res.setHeader('ETag', `"${resolved.etag}"`)
    res.setHeader('Cache-Control', 'public, max-age=86400')
    return new StreamableFile(resolved.buffer)
  }

  @ApiOperation({ summary: '流式直出 public/* 公开对象存储文件' })
  @Get('public-file')
  async getPublicStorageFile(
    @Query('key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const resolved = await this.storefrontService.resolvePublicStorageFile(key ?? '')
    if (!resolved) {
      res.status(404)
      return new StreamableFile(Buffer.alloc(0))
    }

    res.setHeader('Content-Type', resolved.mimeType)
    res.setHeader('Cache-Control', 'public, max-age=86400')
    return new StreamableFile(resolved.buffer)
  }

  @ApiOperation({ summary: '输出独立站多语言 Sitemap XML' })
  @Get('seo/sitemap.xml')
  async getSitemap(
    @Query() dto: StorefrontSeoQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const result = await this.storefrontService.buildSitemapXml(dto.host)
    if (!result.found) {
      res.status(404)
      res.setHeader('Content-Type', 'application/xml; charset=utf-8')
      return new StreamableFile(Buffer.from('', 'utf-8'))
    }

    res.setHeader('Content-Type', 'application/xml; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=300')
    return new StreamableFile(Buffer.from(result.xml, 'utf-8'))
  }

  @ApiOperation({ summary: '输出独立站 Robots.txt' })
  @Get('seo/robots.txt')
  async getRobots(
    @Query() dto: StorefrontSeoQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const content = await this.storefrontService.buildRobotsTxt(dto.host, dto.previewToken)
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('Cache-Control', dto.previewToken ? 'private, no-store' : 'public, max-age=300')
    return new StreamableFile(Buffer.from(content, 'utf-8'))
  }

  private extractRequestHost(req: Request): string | undefined {
    const forwarded = req.headers['x-forwarded-host']
    if (typeof forwarded === 'string' && forwarded.trim())
      return forwarded.split(',')[0].trim()
    const host = req.headers.host
    return typeof host === 'string' && host.trim() ? host.trim() : undefined
  }
}
