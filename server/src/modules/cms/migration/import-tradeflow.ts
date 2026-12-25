/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: TradeFlow 迁移包预检与幂等导入 CLI（默认 --dry-run 只预检不写库；--apply 连接 TradeFlow DB 执行全链路幂等导入并输出对账报告）
 *
 * 用法：
 *   npx ts-node -r tsconfig-paths/register src/modules/cms/migration/import-tradeflow.ts \
 *     --bundle ./migration-bundle.json [--site poenyhome] [--media-dir /path/to/media] [--report ./reconcile.json] [--dry-run | --apply]
 */
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

import { precheckMigrationBundle } from './bundle-schema'
import type { LegacyMigrationBundle } from './bundle-schema'
import { CmsLegacyMigrationImportService } from './legacy-migration-import.service'
import AppDataSource from '../../../data-source'
import { PimEntityMediaEntity } from '../../pim/entities/pim-entity-media.entity'
import { PimMediaAssetEntity } from '../../pim/entities/pim-media-asset.entity'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteExternalLinkEntity } from '../../pim/entities/pim-site-external-link.entity'
import { PimSiteProductSkuEntity } from '../../pim/entities/pim-site-product-sku.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { CmsLegacyMigrationMapEntity } from '../entities/cms-legacy-migration-map.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteProductCategoryEntity } from '../entities/cms-site-product-category.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'

interface CliArgs {
  bundlePath: string
  apply: boolean
  updateExisting: boolean
  siteSlug?: string
  mediaDir?: string
  reportPath?: string
  batchId: string
}

function parseArgs(argv: string[]): CliArgs {
  let bundlePath = ''
  let apply = false
  let updateExisting = false
  let siteSlug: string | undefined
  let mediaDir: string | undefined
  let reportPath: string | undefined
  let batchId = `mig-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 6)}`

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--bundle' && argv[i + 1])
      bundlePath = argv[++i]
    else if (argv[i] === '--apply')
      apply = true
    else if (argv[i] === '--update-existing')
      updateExisting = true
    else if (argv[i] === '--dry-run')
      apply = false
    else if (argv[i] === '--site' && argv[i + 1])
      siteSlug = argv[++i]
    else if (argv[i] === '--media-dir' && argv[i + 1])
      mediaDir = argv[++i]
    else if (argv[i] === '--report' && argv[i + 1])
      reportPath = argv[++i]
    else if (argv[i] === '--batch' && argv[i + 1])
      batchId = argv[++i]
  }

  if (!bundlePath)
    throw new Error('请通过 --bundle <path> 指定迁移包 JSON 路径')

  return { bundlePath, apply, updateExisting, siteSlug, mediaDir, reportPath, batchId }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const raw = readFileSync(args.bundlePath, 'utf8')
  const bundle = JSON.parse(raw) as LegacyMigrationBundle

  if (args.siteSlug) {
    const targetSites = bundle.sites.filter(s => s.slug === args.siteSlug)
    const allowedSiteIds = new Set(targetSites.map(s => s.legacyId))
    bundle.sites = targetSites
    bundle.categories = bundle.categories.filter(c => allowedSiteIds.has(c.siteLegacyId))
    bundle.siteProducts = bundle.siteProducts.filter(sp => allowedSiteIds.has(sp.siteLegacyId))
    bundle.siteContents = (bundle.siteContents ?? []).filter(sc => allowedSiteIds.has(sc.siteLegacyId))
    bundle.editorialPages = (bundle.editorialPages ?? []).filter(ep => allowedSiteIds.has(ep.siteLegacyId))
    bundle.externalLinks = bundle.externalLinks.filter(l => allowedSiteIds.has(l.siteLegacyId))
    bundle.inquiries = bundle.inquiries.filter(i => allowedSiteIds.has(i.siteLegacyId))
    bundle.media = bundle.media.filter(m => m.siteLegacyId === null || allowedSiteIds.has(m.siteLegacyId))
  }

  if (!args.apply) {
    const report = precheckMigrationBundle(bundle)
    const payload = JSON.stringify({ mode: 'dry-run', batchId: args.batchId, report }, null, 2)
    process.stdout.write(`${payload}\n`)
    if (args.reportPath)
      writeFileSync(args.reportPath, payload, 'utf8')
    if (!report.passed) {
      process.stderr.write(`预检发现 ${report.errors.length} 项阻断冲突，已中止。\n`)
      process.exit(2)
    }
    process.stdout.write('dry-run 预检通过，未对数据库执行任何写入。\n')
    return
  }

  await AppDataSource.initialize()
  try {
    const importer = new CmsLegacyMigrationImportService(
      AppDataSource.getRepository(CmsSiteEntity),
      AppDataSource.getRepository(CmsSiteDomainEntity),
      AppDataSource.getRepository(CmsSiteCategoryEntity),
      AppDataSource.getRepository(CmsSiteProductCategoryEntity),
      AppDataSource.getRepository(CmsPageEntity),
      AppDataSource.getRepository(CmsLegacyMigrationMapEntity),
      AppDataSource.getRepository(PimProductEntity),
      AppDataSource.getRepository(PimSkuEntity),
      AppDataSource.getRepository(PimSiteProductEntity),
      AppDataSource.getRepository(PimSiteProductSkuEntity),
      AppDataSource.getRepository(PimMediaAssetEntity),
      AppDataSource.getRepository(PimEntityMediaEntity),
      AppDataSource.getRepository(PimSiteExternalLinkEntity),
    )

    const report = await importer.importBundle(bundle, {
      importBatchId: args.batchId,
      dryRun: false,
      mediaSourceDir: args.mediaDir,
      updateExisting: args.updateExisting,
    })

    const payload = JSON.stringify(report, null, 2)
    process.stdout.write(`${payload}\n`)
    if (args.reportPath)
      writeFileSync(args.reportPath, payload, 'utf8')

    if (!report.passed) {
      process.stderr.write(`迁移存在 ${report.totalConflicts} 项冲突或预检失败，请核对对账报告。\n`)
      process.exit(2)
    }
  }
  finally {
    await AppDataSource.destroy()
  }
}

void main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
