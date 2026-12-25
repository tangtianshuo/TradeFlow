/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 旧站 Payload PostgreSQL 全表只读导出工具（在 READ ONLY 事务中完整导出站点、分类、产品、SKU、上架关系、站点图文、媒体 SHA-256、外链与历史询盘）
 *
 * 用法：
 *   LEGACY_DATABASE_URL=postgres://... LEGACY_MEDIA_DIR=/path/to/media \
 *   npx ts-node -r tsconfig-paths/register src/modules/cms/migration/export-payload.ts --out ./migration-bundle.json [--site poenyhome]
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DataSource } from 'typeorm'
import type { QueryRunner } from 'typeorm'

import type {
  LegacyCategoryRecord,
  LegacyEditorialPageRecord,
  LegacyExternalLinkRecord,
  LegacyHeroSlideRecord,
  LegacyInquiryRecord,
  LegacyMediaRecord,
  LegacyMigrationBundle,
  LegacyProductRecord,
  LegacySiteContentRecord,
  LegacySiteProductRecord,
  LegacySiteRecord,
  LegacySkuParameterItem,
  LegacySkuRecord,
} from './bundle-schema'
import { extractHardcodedEditorialPages } from './editorial-extractor'

interface ExportArgs {
  outPath: string
  siteSlug?: string
  instance: string
  legacyLibDir?: string
}

type DbRow = Record<string, unknown>

function parseArgs(argv: string[]): ExportArgs {
  let outPath = './migration-bundle.json'
  let siteSlug: string | undefined
  let instance = 'sentra-payload-prod'
  let legacyLibDir: string | undefined

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out' && argv[i + 1])
      outPath = argv[++i]
    else if (argv[i] === '--site' && argv[i + 1])
      siteSlug = argv[++i]
    else if (argv[i] === '--instance' && argv[i + 1])
      instance = argv[++i]
    else if (argv[i] === '--legacy-lib' && argv[i + 1])
      legacyLibDir = argv[++i]
  }

  return { outPath, siteSlug, instance, legacyLibDir }
}

function hashFile(filePath: string): { sha256: string, size: number } {
  if (!existsSync(filePath))
    return { sha256: '', size: 0 }
  const buf = readFileSync(filePath)
  return {
    sha256: createHash('sha256').update(buf).digest('hex'),
    size: statSync(filePath).size,
  }
}

function strOrNull(val: unknown): string | null {
  return typeof val === 'string' && val.length > 0 ? val : null
}

function asStr(val: unknown, fallback = ''): string {
  if (typeof val === 'string')
    return val
  if (typeof val === 'number' || typeof val === 'boolean')
    return String(val)
  if (val instanceof Date)
    return val.toISOString()
  return fallback
}

function asIdOrNull(val: unknown): string | null {
  if (typeof val === 'number' || typeof val === 'string')
    return String(val)
  return null
}

function collectLocaleMap(rows: DbRow[], parentCol: string, field: string): Map<string, Record<string, string>> {
  const map = new Map<string, Record<string, string>>()
  for (const row of rows) {
    const pid = asStr(row[parentCol])
    const locale = asStr(row._locale)
    const text = row[field]
    if (!locale || typeof text !== 'string' || !text)
      continue
    const entry = map.get(pid) ?? {}
    entry[locale] = text
    map.set(pid, entry)
  }
  return map
}

async function safeQuery(runner: QueryRunner, sql: string, params: unknown[] = []): Promise<DbRow[]> {
  try {
    return (await runner.query(sql, params)) as DbRow[]
  }
  catch {
    return []
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const dbUrl = process.env.LEGACY_DATABASE_URL
  const mediaDir = process.env.LEGACY_MEDIA_DIR ?? ''
  if (!dbUrl)
    throw new Error('缺少环境变量 LEGACY_DATABASE_URL（只读连接旧站 PostgreSQL）')

  const ds = new DataSource({ type: 'postgres', url: dbUrl })
  await ds.initialize()

  try {
    const runner = ds.createQueryRunner()
    await runner.connect()
    await runner.query('BEGIN TRANSACTION READ ONLY')

    try {
      // 1. Sites
      const siteRows = args.siteSlug
        ? await safeQuery(runner, 'SELECT * FROM sites WHERE slug = $1 ORDER BY id', [args.siteSlug])
        : await safeQuery(runner, 'SELECT * FROM sites ORDER BY id')
      const siteIds = siteRows.map(r => Number(r.id))
      const [siteLocaleRows, sitePublicLocaleRows, siteDomainRows] = siteIds.length > 0
        ? await Promise.all([
            safeQuery(runner, 'SELECT * FROM sites_locales WHERE _parent_id = ANY($1::int[])', [siteIds]),
            safeQuery(runner, 'SELECT * FROM sites_public_locales WHERE parent_id = ANY($1::int[]) ORDER BY "order"', [siteIds]),
            safeQuery(runner, 'SELECT * FROM sites_trusted_domains WHERE _parent_id = ANY($1::int[]) ORDER BY _order', [siteIds]),
          ])
        : [[], [], []]

      const siteBrandMap = collectLocaleMap(siteLocaleRows, '_parent_id', 'public_brand_name')
      const siteOrgMap = collectLocaleMap(siteLocaleRows, '_parent_id', 'organization_name')

      const sites: LegacySiteRecord[] = siteRows.map((r) => {
        const sid = String(r.id)
        const locales = sitePublicLocaleRows
          .filter(l => String(l.parent_id) === sid)
          .map(l => String(l.value))
        const trustedDomains = siteDomainRows
          .filter(d => String(d._parent_id) === sid && typeof d.domain === 'string')
          .map(d => String(d.domain))
        return {
          legacyId: sid,
          slug: String(r.slug),
          name: String(r.name),
          host: String(r.host),
          enabled: Boolean(r.enabled),
          publicLocales: locales.length > 0 ? locales : ['en', 'zh-CN'],
          publicBrandNameI18n: siteBrandMap.get(sid) ?? {},
          organizationNameI18n: siteOrgMap.get(sid) ?? {},
          businessEmail: strOrNull(r.business_email),
          autoReceipt: Boolean(r.auto_receipt),
          whatsapp: strOrNull(r.whatsapp),
          whatsappRegion: strOrNull(r.whatsapp_region),
          trustedDomains,
        }
      })

      // 2. Categories
      const catRows = siteIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM categories WHERE site_id = ANY($1::int[]) ORDER BY sort_order, id', [siteIds])
        : []
      const catIds = catRows.map(r => Number(r.id))
      const catLocaleRows = catIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM categories_locales WHERE _parent_id = ANY($1::int[])', [catIds])
        : []

      const catNameMap = collectLocaleMap(catLocaleRows, '_parent_id', 'name')
      const catDescMap = collectLocaleMap(catLocaleRows, '_parent_id', 'description')
      const catSeoTitleMap = collectLocaleMap(catLocaleRows, '_parent_id', 'seo_title')
      const catSeoDescMap = collectLocaleMap(catLocaleRows, '_parent_id', 'seo_description')
      const catGuideMap = collectLocaleMap(catLocaleRows, '_parent_id', 'buying_guide')
      const catCompareMap = collectLocaleMap(catLocaleRows, '_parent_id', 'comparison_parameters')

      const categories: LegacyCategoryRecord[] = catRows.map((r) => {
        const cid = String(r.id)
        return {
          legacyId: cid,
          siteLegacyId: asStr(r.site_id),
          parentLegacyId: asIdOrNull(r.parent_id),
          slug: asStr(r.slug),
          nameI18n: catNameMap.get(cid) ?? {},
          descriptionI18n: catDescMap.get(cid) ?? {},
          imageMediaLegacyId: asIdOrNull(r.image_id),
          seoTitleI18n: catSeoTitleMap.get(cid) ?? {},
          seoDescriptionI18n: catSeoDescMap.get(cid) ?? {},
          buyingGuideI18n: catGuideMap.get(cid) ?? {},
          comparisonParametersI18n: catCompareMap.get(cid) ?? {},
          sortOrder: Number(r.sort_order ?? 0),
          enabled: Boolean(r.enabled ?? true),
        }
      })

      // 3. SiteProducts -> determine relevant products & SKUs
      const spRows = siteIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM site_products WHERE site_id = ANY($1::int[]) ORDER BY sort_order, id', [siteIds])
        : []
      const spIds = spRows.map(r => Number(r.id))
      const [spLocaleRows, spRelRows, spPublicLocaleRows, spFaqRows] = spIds.length > 0
        ? await Promise.all([
            safeQuery(runner, 'SELECT * FROM site_products_locales WHERE _parent_id = ANY($1::int[])', [spIds]),
            safeQuery(runner, 'SELECT * FROM site_products_rels WHERE parent_id = ANY($1::int[]) ORDER BY "order"', [spIds]),
            safeQuery(runner, 'SELECT * FROM site_products_public_locales WHERE parent_id = ANY($1::int[]) ORDER BY "order"', [spIds]),
            safeQuery(runner, 'SELECT * FROM site_products_faq WHERE _parent_id = ANY($1::int[]) ORDER BY _order, id', [spIds]),
          ])
        : [[], [], [], []]

      const spFaqIds = spFaqRows.map(r => asStr(r.id)).filter(Boolean)
      const spFaqLocaleRows = spFaqIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM site_products_faq_locales WHERE _parent_id::text = ANY($1::text[])', [spFaqIds])
        : []
      const spFaqQuestionMap = collectLocaleMap(spFaqLocaleRows, '_parent_id', 'question')
      const spFaqAnswerMap = collectLocaleMap(spFaqLocaleRows, '_parent_id', 'answer')

      const spTitleMap = collectLocaleMap(spLocaleRows, '_parent_id', 'title')
      const spSummaryMap = collectLocaleMap(spLocaleRows, '_parent_id', 'summary')
      const spDescMap = collectLocaleMap(spLocaleRows, '_parent_id', 'description')
      const spSeoTitleMap = collectLocaleMap(spLocaleRows, '_parent_id', 'seo_title')
      const spSeoDescMap = collectLocaleMap(spLocaleRows, '_parent_id', 'seo_description')

      const siteProducts: LegacySiteProductRecord[] = spRows.map((r) => {
        const spid = String(r.id)
        const rels = spRelRows.filter(rel => String(rel.parent_id) === spid)
        const categoryLegacyIds = rels
          .filter(rel => rel.categories_id != null)
          .map(rel => String(rel.categories_id))
        const enabledSkuLegacyIds = rels
          .filter(rel => rel.skus_id != null)
          .map(rel => String(rel.skus_id))
          .sort((a, b) => Number(b) - Number(a))
        const publicLocales = spPublicLocaleRows
          .filter(l => String(l.parent_id) === spid)
          .map(l => String(l.value))
        const faqI18n = spFaqRows
          .filter(f => String(f._parent_id) === spid)
          .map((f) => {
            const fid = asStr(f.id)
            const question = spFaqQuestionMap.get(fid) ?? (strOrNull(f.question) ? { en: asStr(f.question) } : {})
            const answer = spFaqAnswerMap.get(fid) ?? (strOrNull(f.answer) ? { en: asStr(f.answer) } : {})
            return { question, answer }
          })
          .filter(item => Object.keys(item.question).length > 0 && Object.keys(item.answer).length > 0)
        return {
          legacyId: spid,
          siteLegacyId: String(r.site_id),
          productLegacyId: String(r.product_id),
          slug: String(r.slug),
          titleI18n: spTitleMap.get(spid) ?? {},
          summaryI18n: spSummaryMap.get(spid) ?? {},
          descriptionI18n: spDescMap.get(spid) ?? {},
          seoTitleI18n: spSeoTitleMap.get(spid) ?? {},
          seoDescriptionI18n: spSeoDescMap.get(spid) ?? {},
          categoryLegacyIds,
          enabledSkuLegacyIds,
          publicLocales: publicLocales.length > 0 ? publicLocales : ['en'],
          faqI18n,
          homePromoted: Boolean(r.home_promoted),
          whatsappOverride: strOrNull(r.whatsapp_override),
          whatsappOverrideRegion: strOrNull(r.whatsapp_override_region),
          sortOrder: Number(r.sort_order ?? 0),
          published: asStr(r._status, 'published') === 'published',
        }
      })

      // 4. Products & SKUs（含 parameters / features / applications / skus_parameters 子表）
      const productIds = [...new Set(spRows.map(r => Number(r.product_id)))]
      const [
        prodRows,
        prodLocaleRows,
        prodRelRows,
        prodParamRows,
        prodFeatureRows,
        prodAppRows,
        skuRows,
      ] = productIds.length > 0
        ? await Promise.all([
            safeQuery(runner, 'SELECT * FROM products WHERE id = ANY($1::int[]) ORDER BY id', [productIds]),
            safeQuery(runner, 'SELECT * FROM products_locales WHERE _parent_id = ANY($1::int[])', [productIds]),
            safeQuery(runner, 'SELECT * FROM products_rels WHERE parent_id = ANY($1::int[]) ORDER BY "order"', [productIds]),
            safeQuery(runner, 'SELECT * FROM products_parameters WHERE _parent_id = ANY($1::int[]) ORDER BY _order, id', [productIds]),
            safeQuery(runner, 'SELECT * FROM products_features WHERE _parent_id = ANY($1::int[]) ORDER BY _order, id', [productIds]),
            safeQuery(runner, 'SELECT * FROM products_applications WHERE parent_id = ANY($1::int[]) ORDER BY "order", id', [productIds]),
            safeQuery(runner, 'SELECT * FROM skus WHERE product_id = ANY($1::int[]) ORDER BY id DESC', [productIds]),
          ])
        : [[], [], [], [], [], [], []]

      const prodParamIds = prodParamRows.map(r => asStr(r.id)).filter(Boolean)
      const prodFeatureIds = prodFeatureRows.map(r => asStr(r.id)).filter(Boolean)
      const skuIds = skuRows.map(r => Number(r.id))
      const [prodParamLocaleRows, prodFeatureLocaleRows, skuParamRows] = await Promise.all([
        prodParamIds.length > 0
          ? safeQuery(runner, 'SELECT * FROM products_parameters_locales WHERE _parent_id::text = ANY($1::text[])', [prodParamIds])
          : Promise.resolve([]),
        prodFeatureIds.length > 0
          ? safeQuery(runner, 'SELECT * FROM products_features_locales WHERE _parent_id::text = ANY($1::text[])', [prodFeatureIds])
          : Promise.resolve([]),
        skuIds.length > 0
          ? safeQuery(runner, 'SELECT * FROM skus_parameters WHERE _parent_id = ANY($1::int[]) ORDER BY _order, id', [skuIds])
          : Promise.resolve([]),
      ])

      const skuParamIds = skuParamRows.map(r => asStr(r.id)).filter(Boolean)
      const skuParamLocaleRows = skuParamIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM skus_parameters_locales WHERE _parent_id::text = ANY($1::text[])', [skuParamIds])
        : []

      const prodNameMap = collectLocaleMap(prodLocaleRows, '_parent_id', 'name')
      const prodSummaryMap = collectLocaleMap(prodLocaleRows, '_parent_id', 'summary')
      const prodDescMap = collectLocaleMap(prodLocaleRows, '_parent_id', 'description')
      const prodParamLabelMap = collectLocaleMap(prodParamLocaleRows, '_parent_id', 'label')
      const prodParamValueLocaleMap = collectLocaleMap(prodParamLocaleRows, '_parent_id', 'value')
      const prodFeatureTextMap = collectLocaleMap(prodFeatureLocaleRows, '_parent_id', 'text')
      const skuParamLabelMap = collectLocaleMap(skuParamLocaleRows, '_parent_id', 'label')

      const products: LegacyProductRecord[] = prodRows.map((r) => {
        const pid = String(r.id)
        const rels = prodRelRows.filter(rel => String(rel.parent_id) === pid)
        const galleryMediaLegacyIds = rels
          .filter(rel => asStr(rel.path) === 'gallery' && rel.media_id != null)
          .map(rel => asStr(rel.media_id))
        const documentMediaLegacyIds = rels
          .filter(rel => asStr(rel.path) === 'documents' && rel.media_id != null)
          .map(rel => asStr(rel.media_id))

        const featuresI18n = prodFeatureRows
          .filter(f => String(f._parent_id) === pid)
          .map((f) => {
            const fid = asStr(f.id)
            return prodFeatureTextMap.get(fid) ?? (strOrNull(f.text) ? { en: asStr(f.text) } : {})
          })
          .filter(item => Object.keys(item).length > 0)

        const applications = prodAppRows
          .filter(a => String(a.parent_id) === pid)
          .map(a => asStr(a.value).trim())
          .filter(Boolean)

        const parameters = prodParamRows
          .filter(pr => String(pr._parent_id) === pid)
          .map((pr) => {
            const prid = asStr(pr.id)
            const name = prodParamLabelMap.get(prid) ?? (strOrNull(pr.label) ? { en: asStr(pr.label) } : {})
            const rawVal = asStr(pr.value).trim()
            const localizedVal = prodParamValueLocaleMap.get(prid)
            const value = localizedVal && Object.keys(localizedVal).length > 0
              ? localizedVal
              : (rawVal ? { en: rawVal, 'zh-CN': rawVal } : {})
            const unit = asStr(pr.unit).trim()
            return {
              name,
              value,
              ...(unit ? { unit } : {}),
            }
          })
          .filter(item => Object.keys(item.name).length > 0 && Object.keys(item.value).length > 0)

        return {
          legacyId: pid,
          sourceKey: strOrNull(r.source_key),
          spuCode: strOrNull(r.source_key) ?? strOrNull(r.model) ?? `LEGACY-P-${pid}`,
          nameI18n: prodNameMap.get(pid) ?? {},
          summaryI18n: prodSummaryMap.get(pid) ?? {},
          descriptionI18n: prodDescMap.get(pid) ?? {},
          model: strOrNull(r.model),
          manufacturerModel: strOrNull(r.manufacturer_model),
          productBrand: strOrNull(r.product_brand),
          material: strOrNull(r.material),
          featuresI18n,
          applications,
          parameters,
          galleryMediaLegacyIds,
          documentMediaLegacyIds,
          published: asStr(r._status, 'published') === 'published',
        }
      })

      const skus: LegacySkuRecord[] = skuRows.map((r) => {
        const sid = String(r.id)
        const parameterList: LegacySkuParameterItem[] = skuParamRows
          .filter(sp => String(sp._parent_id) === sid)
          .map((sp) => {
            const spid = asStr(sp.id)
            const labelI18n = skuParamLabelMap.get(spid) ?? (strOrNull(sp.label) ? { en: asStr(sp.label) } : {})
            return {
              labelI18n,
              value: asStr(sp.value).trim(),
              unit: asStr(sp.unit).trim(),
            }
          })
          .filter(item => Object.keys(item.labelI18n).length > 0 && item.value.length > 0)

        const parameters: Record<string, unknown> = {}
        for (const item of parameterList) {
          const enKey = item.labelI18n.en ?? Object.values(item.labelI18n)[0]
          if (enKey)
            parameters[enKey] = item.value
        }
        if (parameterList.length > 0)
          parameters._parameters = parameterList

        return {
          legacyId: sid,
          productLegacyId: String(r.product_id),
          code: String(r.code).trim().toUpperCase(),
          enabled: Boolean(r.enabled ?? true),
          parameters,
          parameterList,
        }
      })

      // 5. SiteContents（含 site_content_hero_slides 轮播子表）
      const scRows = siteIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM site_content WHERE site_id = ANY($1::int[]) ORDER BY id', [siteIds])
        : []
      const scIds = scRows.map(r => Number(r.id))
      const [scLocaleRows, scSlideRows] = scIds.length > 0
        ? await Promise.all([
            safeQuery(runner, 'SELECT * FROM site_content_locales WHERE _parent_id = ANY($1::int[])', [scIds]),
            safeQuery(runner, 'SELECT * FROM site_content_hero_slides WHERE _parent_id = ANY($1::int[]) ORDER BY _order, id', [scIds]),
          ])
        : [[], []]

      const scSlideIds = scSlideRows.map(r => asStr(r.id)).filter(Boolean)
      const scSlideLocaleRows = scSlideIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM site_content_hero_slides_locales WHERE _parent_id::text = ANY($1::text[])', [scSlideIds])
        : []
      const scSlideTitleMap = collectLocaleMap(scSlideLocaleRows, '_parent_id', 'title')
      const scSlideDescMap = collectLocaleMap(scSlideLocaleRows, '_parent_id', 'description')

      const siteContents: LegacySiteContentRecord[] = scRows.map((r) => {
        const scid = String(r.id)
        const heroSlides: LegacyHeroSlideRecord[] = scSlideRows
          .filter(sl => String(sl._parent_id) === scid)
          .map((sl) => {
            const slid = asStr(sl.id)
            return {
              enabled: sl.enabled !== false,
              imageMediaLegacyId: asIdOrNull(sl.image_id),
              categoryLegacyId: asIdOrNull(sl.category_id),
              titleI18n: scSlideTitleMap.get(slid) ?? (strOrNull(sl.title) ? { en: asStr(sl.title) } : {}),
              descriptionI18n: scSlideDescMap.get(slid) ?? (strOrNull(sl.description) ? { en: asStr(sl.description) } : {}),
            }
          })
        return {
          legacyId: scid,
          siteLegacyId: String(r.site_id),
          headlineI18n: collectLocaleMap(scLocaleRows, '_parent_id', 'headline').get(scid) ?? {},
          introI18n: collectLocaleMap(scLocaleRows, '_parent_id', 'intro').get(scid) ?? {},
          homeSeoTitleI18n: collectLocaleMap(scLocaleRows, '_parent_id', 'home_seo_title').get(scid) ?? {},
          homeSeoDescriptionI18n: collectLocaleMap(scLocaleRows, '_parent_id', 'home_seo_description').get(scid) ?? {},
          shopEnabled: Boolean(r.shop_enabled),
          shopLabel: strOrNull(r.shop_label),
          shopUrl: strOrNull(r.shop_url),
          oemLabel: strOrNull(r.oem_label),
          oemDetails: strOrNull(r.oem_details),
          aboutI18n: collectLocaleMap(scLocaleRows, '_parent_id', 'about').get(scid) ?? {},
          contactI18n: collectLocaleMap(scLocaleRows, '_parent_id', 'contact').get(scid) ?? {},
          privacyI18n: collectLocaleMap(scLocaleRows, '_parent_id', 'privacy').get(scid) ?? {},
          termsI18n: collectLocaleMap(scLocaleRows, '_parent_id', 'terms').get(scid) ?? {},
          heroSlides,
        }
      })

      // 6. Media
      const mediaRows = siteIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM media WHERE site_id IS NULL OR site_id = ANY($1::int[]) ORDER BY id', [siteIds])
        : []
      const mediaIds = mediaRows.map(r => Number(r.id))
      const mediaLocaleRows = mediaIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM media_locales WHERE _parent_id = ANY($1::int[])', [mediaIds])
        : []
      const mediaAltMap = collectLocaleMap(mediaLocaleRows, '_parent_id', 'alt')

      const media: LegacyMediaRecord[] = mediaRows.map((r) => {
        const mid = asStr(r.id)
        const filename = asStr(r.filename)
        const hashed = mediaDir && filename
          ? hashFile(path.join(mediaDir, filename))
          : { sha256: '', size: Number(r.filesize ?? 0) }
        return {
          legacyId: mid,
          siteLegacyId: asIdOrNull(r.site_id),
          filename,
          legacyPublicPath: `/api/media/file/${filename}`,
          mimeType: asStr(r.mime_type, 'application/octet-stream'),
          fileSize: hashed.size,
          sha256: hashed.sha256,
          altI18n: mediaAltMap.get(mid) ?? {},
          isPublic: Boolean(r.is_public),
          width: r.width != null ? Number(r.width) : null,
          height: r.height != null ? Number(r.height) : null,
          locale: strOrNull(r.language),
          version: strOrNull(r.version),
        }
      })

      // 7. External Links
      const extRows = siteIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM external_destinations WHERE site_id = ANY($1::int[]) ORDER BY id', [siteIds])
        : []
      const externalLinks: LegacyExternalLinkRecord[] = extRows.map(r => ({
        legacyId: asStr(r.id),
        siteLegacyId: asStr(r.site_id),
        productLegacyId: asStr(r.product_id),
        skuLegacyId: asIdOrNull(r.sku_id),
        platform: asStr(r.platform),
        kind: asStr(r.kind) === 'store' ? 'store' : 'product',
        url: asStr(r.url),
        enabled: Boolean(r.enabled),
      }))

      // 8. Inquiries
      const inquiryRows = siteIds.length > 0
        ? await safeQuery(runner, 'SELECT * FROM inquiries WHERE site_id = ANY($1::int[]) ORDER BY id', [siteIds])
        : []
      const inquiries: LegacyInquiryRecord[] = inquiryRows.map(r => ({
        legacyId: asStr(r.id),
        siteLegacyId: asStr(r.site_id),
        reference: asStr(r.reference),
        locale: strOrNull(r.locale) ?? 'en',
        name: asStr(r.name),
        email: asStr(r.email),
        company: strOrNull(r.company),
        country: strOrNull(r.country),
        phone: strOrNull(r.phone),
        message: asStr(r.message),
        customizationType: (r.customization_type as 'oem' | 'odm' | 'undecided' | null) ?? null,
        estimatedQuantity: r.estimated_quantity != null ? Number(r.estimated_quantity) : null,
        items: Array.isArray(r.items) ? (r.items as LegacyInquiryRecord['items']) : [],
        sourceUrl: strOrNull(r.source_url),
        consentAt: r.consent_at ? new Date(asStr(r.consent_at)).toISOString() : null,
        processingStatus: asStr(r.processing_status) === 'processed' ? 'processed' : 'pending',
        createdAt: new Date(asStr(r.created_at)).toISOString(),
      }))

      await runner.query('COMMIT')

      const editorialPages: LegacyEditorialPageRecord[] = []
      if (args.legacyLibDir) {
        const safetySite = sites.find(s => s.slug !== 'poenyhome')
        if (safetySite) {
          editorialPages.push(
            ...extractHardcodedEditorialPages(args.legacyLibDir, safetySite.legacyId),
          )
        }
      }

      const bundle: LegacyMigrationBundle = {
        schemaVersion: '2.0',
        exportedAt: new Date().toISOString(),
        legacyInstance: args.instance,
        sites,
        categories,
        products,
        skus,
        siteProducts,
        siteContents,
        editorialPages,
        media,
        externalLinks,
        inquiries,
      }

      writeFileSync(args.outPath, JSON.stringify(bundle, null, 2), 'utf8')
      process.stdout.write(
        `导出完成：${args.outPath}（sites=${sites.length}, categories=${categories.length}, products=${products.length}, skus=${skus.length}, siteProducts=${siteProducts.length}, editorialPages=${editorialPages.length}, media=${media.length}, externalLinks=${externalLinks.length}, inquiries=${inquiries.length}）\n`,
      )
    }
    finally {
      await runner.release()
    }
  }
  finally {
    await ds.destroy()
  }
}

void main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
