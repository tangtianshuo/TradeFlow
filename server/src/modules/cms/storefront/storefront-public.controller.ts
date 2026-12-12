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

@ApiTags('Storefront 公开解析与 SEO')
@Public()
@SkipSignature()
@RateLimit({ keyPrefix: 'storefront:public', limit: 120, windowMs: 60_000 })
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
  async getPage(@Query() dto: StorefrontPagesQueryDto): Promise<StorefrontPageVo> {
    return this.storefrontService.getPage(dto)
  }

  @ApiOperation({ summary: '分页获取独立站已上架公开产品列表' })
  @Get('products')
  async getProducts(
    @Query() dto: StorefrontProductsQueryDto,
  ): Promise<PageResult<StorefrontPublicProductVo>> {
    return this.storefrontService.getProducts(dto)
  }

  @ApiOperation({ summary: '按 slug 获取独立站单产品公开详情与 SKU 规格' })
  @Get('products/:slug')
  async getProductBySlug(
    @Param('slug') slug: string,
    @Query() dto: StorefrontProductDetailQueryDto,
  ): Promise<StorefrontPublicProductVo> {
    return this.storefrontService.getProductBySlug(slug, dto)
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
}
