/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点发布前可插拔联检注册表：供 crm/mail 等后续模块注册表单与邮箱路由联检器
 */
import { Injectable } from '@nestjs/common'

import type { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import type { CmsPageEntity } from '../entities/cms-page.entity'
import type { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import type { CmsSiteEntity } from '../entities/cms-site.entity'

/** 单项联检结果 */
export interface SitePublishCheckItem {
  key: string
  label: string
  passed: boolean
  blocking: boolean
  message: string
  details?: Record<string, unknown>
}

/** 联检执行上下文 */
export interface SitePublishCheckContext {
  site: CmsSiteEntity
  domains: CmsSiteDomainEntity[]
  pages: CmsPageEntity[]
  blocks: CmsPageBlockEntity[]
  publishedProductsCount: number
  skipMailRouteCheck?: boolean
}

/** 可插拔站点发布联检器接口 */
export interface SitePublishChecker {
  readonly name: string
  check(context: SitePublishCheckContext): Promise<SitePublishCheckItem[]>
}

@Injectable()
export class SitePublishCheckerRegistry {
  private readonly checkers = new Map<string, SitePublishChecker>()

  /** 注册站点发布联检器（重复名称抛出异常防止静默覆盖） */
  register(checker: SitePublishChecker): void {
    if (this.checkers.has(checker.name))
      throw new Error(`重复注册站点发布联检器：${checker.name}`)
    this.checkers.set(checker.name, checker)
  }

  has(name: string): boolean {
    return this.checkers.has(name)
  }

  list(): readonly SitePublishChecker[] {
    return [...this.checkers.values()]
  }

  async runAll(context: SitePublishCheckContext): Promise<SitePublishCheckItem[]> {
    const results: SitePublishCheckItem[] = []
    for (const checker of this.checkers.values()) {
      const items = await checker.check(context)
      results.push(...items)
    }
    return results
  }
}
