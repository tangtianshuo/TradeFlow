/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站（SafetyBackpack / Poenyhome）品牌逻辑、商品投影、目录筛选、参数拆解与 SEO 规则 1:1 移植
 */

import { categoryDescendants, categoryTree } from './category-tree'
import type { LegacyCatalogCategory } from './category-tree'
import { equipmentFaqs } from './equipment-faqs'
import { procurementGuides } from './procurement-guides'

import type {
  StorefrontCategory,
  StorefrontProductSummary,
  StorefrontSiteExtendedConfig,
  StorefrontSiteInfo,
} from '~/types/storefront'

export const brandLogo = '/assets/brand/join-goal.jpg'
export const applicationsPhoto = '/assets/brand/applications-equipment.webp'
export const homepageSharePhoto = '/assets/brand/equipment-share.jpg'

export const defaultShopLabel = 'Click to Shop'
export const defaultOemLabel = 'CLICK FOR OEM OR ODM'
export const maxEstimatedQuantity = 1_000_000_000
export const catalogPageSize = 12

export const CONSENT_COOKIE = 'sentra_analytics_consent'
export const CONSENT_SECONDS = 90 * 24 * 60 * 60

export const KNOWN_LEGACY_LOCALE_CODES = ['en', 'zh-CN', 'de'] as const

export interface LegacyProjectedCategory {
  id: string
  slug: string
  name: string
  description: string
  parentId: string | null
  imageUrl: string | null
  seoTitle: string
  seoDescription: string
  buyingGuide: string
  comparisonParameters: string
  sort: number
}

export interface LegacyProjectedParameter {
  label: string
  value: string
  unit: string
}

export interface LegacyProjectedSku {
  id: string
  code: string
  parameters: LegacyProjectedParameter[]
}

export interface LegacyProjectedProduct {
  id: string
  productId: string
  slug: string
  title: string
  summary: string
  description: string
  model: string
  manufacturerModel?: string
  productBrand?: string
  material: string
  applications: string[]
  categories: string[]
  mock: boolean
  homePromoted: boolean
  images: { url: string, alt: string }[]
  documents: { url: string, alt: string }[]
  features: string[]
  parameters: LegacyProjectedParameter[]
  skus: LegacyProjectedSku[]
  faq: { question: string, answer: string }[]
  seoTitle: string
  seoDescription: string
  whatsapp: string | null
  whatsappRegion: string | null
  whatsappDisplay?: string
  external: { skuId: string | null, platform: string, kind: 'product' | 'store', url: string }[]
  locales: string[]
}

export interface LegacyProjectedHeroSlide {
  enabled: boolean
  imageUrl: string | null
  imageFilename: string | null
  imageWidth: number | null
  imageHeight: number | null
  categorySlug: string | null
  categoryName: string
  title: string
  description: string
}

export interface LegacyProjectedContent {
  headline: string
  intro: string
  homeSeoTitle: string
  homeSeoDescription: string
  shopEnabled: boolean
  shopLabel: string
  shopUrl: string
  oemLabel: string
  oemDetails: string
  about: string
  contact: string
  privacy: string
  terms: string
  heroSlides: LegacyProjectedHeroSlide[]
}

export function isLegacyBrandSite(site: StorefrontSiteInfo | null | undefined): boolean {
  if (!site)
    return false
  return site.code === 'poenyhome' || site.code === 'safetybackpack'
}

export function isPoenyhomeSite(site: StorefrontSiteInfo | null | undefined): boolean {
  return site?.code === 'poenyhome'
}

export function isJoinGoalSite(site: StorefrontSiteInfo | null | undefined): boolean {
  return site?.code === 'safetybackpack'
}

export function brandName(locale: string): string {
  return locale === 'zh-CN' ? '杰杰高' : 'JOIN GOAL'
}

export function siteExtendedConfig(site: StorefrontSiteInfo | null | undefined): StorefrontSiteExtendedConfig {
  return site?.siteConfig ?? site?.extendedConfig ?? {}
}

export function siteBusinessEmail(site: StorefrontSiteInfo | null | undefined): string | null {
  const email = site?.contactConfig?.email
  return typeof email === 'string' && email.trim() ? email.trim() : null
}

export function publicBrand(site: StorefrontSiteInfo | null | undefined, locale: string): string {
  const cfg = siteExtendedConfig(site)
  const configured = (cfg.publicBrandNameI18n?.[locale] ?? cfg.publicBrandNameI18n?.en ?? '').trim()
  if (isPoenyhomeSite(site))
    return configured || site?.name || 'poenyhome'
  return !configured || configured.toLowerCase() === 'jiejiegao' ? brandName(locale) : configured
}

export function companyName(site: StorefrontSiteInfo | null | undefined, locale: string): string {
  const cfg = siteExtendedConfig(site)
  const configured = (cfg.organizationNameI18n?.[locale] ?? '').trim()
  if (configured || !isJoinGoalSite(site))
    return configured
  return locale === 'zh-CN'
    ? '杰杰高（张家港）科技有限公司'
    : 'Jiejie Gao (Zhangjiagang) Technology Co., Ltd.'
}

export function equipmentPhotoAlt(locale: string): string {
  return locale === 'zh-CN'
    ? '消防水带、高可视防护服、救生圈及救援工具'
    : 'Fire hose, high-visibility protective clothing, life ring and rescue tools'
}

export function hasJoinGoalEditorial(site: StorefrontSiteInfo | null | undefined, locale: string): boolean {
  return isJoinGoalSite(site) && (locale === 'en' || locale === 'zh-CN')
}

export function publicEditorialPaths(site: StorefrontSiteInfo | null | undefined, locale: string): string[] {
  return hasJoinGoalEditorial(site, locale)
    ? [
      'about',
      'solutions',
      'resources',
      ...[...procurementGuides, ...equipmentFaqs].map(item => `resources/${item.slug}`),
    ]
    : []
}

export function editorialPageCopy(locale: string) {
  return locale === 'zh-CN'
    ? {
      about: {
        title: '关于我们',
        description: '了解杰杰高（张家港）科技有限公司及其消防、应急救援与个人防护装备供应范围。',
      },
      solutions: {
        title: '消防、救援与个人防护装备应用',
        description: '按森林消防备勤、水域救援配备和工业防护补货等采购场景查找装备、规格与资料。',
      },
      resources: {
        title: '消防装备资料与采购指南',
        description: '查询森林消防背包的公开规格，阅读消防水带、救援装备和个人防护用品采购问答及批量询价指南。',
      },
    }
    : {
      about: {
        title: 'About Us',
        description: 'Meet Jiejie Gao (Zhangjiagang) Technology Co., Ltd., a supplier of firefighting, emergency rescue and personal protective equipment.',
      },
      solutions: {
        title: 'Firefighting, Rescue & PPE Applications',
        description: 'Find equipment and specifications for wildland firefighting readiness, water rescue kits and industrial PPE replenishment.',
      },
      resources: {
        title: 'Firefighting Equipment Resources & Buying Guides',
        description: 'Find model specifications, buying guides and procurement FAQs for wildland equipment, fire hoses, rescue equipment and PPE.',
      },
    }
}

export function poenyhomeShopUrl(
  site: StorefrontSiteInfo | null | undefined,
  content: LegacyProjectedContent | null,
): string | null {
  if (!isPoenyhomeSite(site) || !content?.shopEnabled || !content.shopUrl.trim())
    return null
  const trusted = siteExtendedConfig(site).trustedDomains ?? []
  try {
    const parsed = new URL(content.shopUrl.trim())
    if (parsed.protocol !== 'https:')
      return null
    const hostname = parsed.hostname.toLowerCase()
    const allowed = trusted.some((d) => {
      const clean = d.trim().toLowerCase()
      return clean && (hostname === clean || hostname.endsWith(`.${clean}`))
    })
    return allowed ? parsed.href : null
  }
  catch {
    return null
  }
}

export function whatsappRegionLabel(region: string | null | undefined, locale: string): string | null {
  const code = region?.trim().toUpperCase()
  if (!code || !/^[A-Z]{2}$/.test(code))
    return null
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? null
  }
  catch {
    return null
  }
}

export function formatWhatsAppNumber(rawDigits: string): string {
  const digits = rawDigits.replace(/^\+/, '').trim()
  const cnMobile = /^86(\d{3})(\d{4})(\d{4})$/.exec(digits)
  if (cnMobile)
    return `+86 ${cnMobile[1]} ${cnMobile[2]} ${cnMobile[3]}`
  const na = /^1(\d{3})(\d{3})(\d{4})$/.exec(digits)
  if (na)
    return `+1 ${na[1]} ${na[2]} ${na[3]}`
  const hk = /^852(\d{4})(\d{4})$/.exec(digits)
  if (hk)
    return `+852 ${hk[1]} ${hk[2]}`
  return `+${digits}`
}

export function resolveLegacySafetyRedirect(slug: string): string | null {
  const match = /^sentra-(fir|ppe|res)-(\d{3})$/i.exec(slug.trim())
  if (!match)
    return null
  return `safetybackpack-${match[1].toLowerCase()}-${match[2]}`
}

function readSeoLocaleField(
  seoI18n: Record<string, unknown> | null | undefined,
  field: 'title' | 'description',
  locale: string,
): string {
  if (!seoI18n || typeof seoI18n !== 'object')
    return ''
  const nestedByField = seoI18n[field]
  if (nestedByField && typeof nestedByField === 'object') {
    const val = (nestedByField as Record<string, unknown>)[locale]
    if (typeof val === 'string')
      return val.trim()
  }
  const nestedByLocale = seoI18n[locale]
  if (nestedByLocale && typeof nestedByLocale === 'object') {
    const val = (nestedByLocale as Record<string, unknown>)[field]
    if (typeof val === 'string')
      return val.trim()
  }
  return ''
}

export function projectLegacyContent(
  site: StorefrontSiteInfo | null | undefined,
  locale: string,
): LegacyProjectedContent {
  const cfg = siteExtendedConfig(site)
  const seoDefaults = (site?.seoDefaultsI18n ?? {}) as Record<string, unknown>
  return {
    headline: (cfg.headlineI18n?.[locale] ?? '').trim(),
    intro: (cfg.introI18n?.[locale] ?? '').trim(),
    homeSeoTitle: readSeoLocaleField(seoDefaults, 'title', locale),
    homeSeoDescription: readSeoLocaleField(seoDefaults, 'description', locale),
    shopEnabled: Boolean(cfg.shopConfig?.enabled),
    shopLabel: (cfg.shopConfig?.label ?? '').trim(),
    shopUrl: (cfg.shopConfig?.url ?? '').trim(),
    oemLabel: (cfg.oemConfig?.label ?? '').trim(),
    oemDetails: (cfg.oemConfig?.details ?? '').trim(),
    about: (cfg.aboutI18n?.[locale] ?? '').trim(),
    contact: (cfg.contactI18n?.[locale] ?? '').trim(),
    privacy: (cfg.privacyI18n?.[locale] ?? '').trim(),
    terms: (cfg.termsI18n?.[locale] ?? '').trim(),
    heroSlides: (cfg.heroSlides ?? []).map(slide => ({
      enabled: slide.enabled !== false,
      imageUrl: slide.imageUrl ?? null,
      imageFilename: slide.imageFilename ?? null,
      imageWidth: slide.imageWidth ?? null,
      imageHeight: slide.imageHeight ?? null,
      categorySlug: slide.categorySlug ?? null,
      categoryName: (slide.categoryNameI18n?.[locale] ?? '').trim(),
      title: (slide.titleI18n?.[locale] ?? '').trim(),
      description: (slide.descriptionI18n?.[locale] ?? '').trim(),
    })),
  }
}

export function projectLegacyCategories(
  rawCategories: StorefrontCategory[],
  locale: string,
): LegacyProjectedCategory[] {
  return rawCategories
    .map((cat) => {
      const name = (cat.nameI18n?.[locale] ?? '').trim()
      return {
        id: cat.id,
        slug: cat.slug,
        name,
        description: (cat.descriptionI18n?.[locale] ?? '').trim(),
        parentId: cat.parentId ?? null,
        imageUrl: cat.imageUrl ?? null,
        seoTitle: readSeoLocaleField(cat.seoI18n as Record<string, unknown> | undefined, 'title', locale),
        seoDescription: readSeoLocaleField(cat.seoI18n as Record<string, unknown> | undefined, 'description', locale),
        buyingGuide: (cat.buyingGuideI18n?.[locale] ?? '').trim(),
        comparisonParameters: (cat.comparisonParametersI18n?.[locale] ?? '').trim(),
        sort: cat.sort ?? 0,
      }
    })
    .filter(cat => Boolean(cat.name))
}

export function navigationCategories(categories: LegacyProjectedCategory[]): LegacyCatalogCategory[] {
  return categories.map(({ id, slug, name, parentId }) => ({
    id,
    slug,
    name,
    parentId,
  }))
}

function extractSkuParameters(specs: unknown, locale: string): LegacyProjectedParameter[] {
  if (!specs || typeof specs !== 'object')
    return []
  if (!Array.isArray(specs)) {
    const rawList = (specs as { _parameters?: unknown })._parameters
    if (Array.isArray(rawList)) {
      return rawList
        .map((row) => {
          const item = row as { labelI18n?: Record<string, string>, value?: unknown, unit?: unknown }
          const label = (item.labelI18n?.[locale] ?? item.labelI18n?.en ?? '').trim()
          return {
            label,
            value: typeof item.value === 'string' ? item.value.trim() : String(item.value ?? '').trim(),
            unit: typeof item.unit === 'string' ? item.unit.trim() : '',
          }
        })
        .filter(item => Boolean(item.label))
    }
    return Object.entries(specs as Record<string, unknown>)
      .filter(([key]) => key !== '_parameters')
      .map(([key, val]) => ({
        label: key.trim(),
        value: typeof val === 'string' ? val.trim() : String(val ?? '').trim(),
        unit: '',
      }))
      .filter(item => Boolean(item.label) && Boolean(item.value))
  }
  return []
}

export function projectSingleLegacyProduct(
  raw: StorefrontProductSummary,
  site: StorefrontSiteInfo | null | undefined,
  locale: string,
  validCategoryIds: Set<string>,
): LegacyProjectedProduct | null {
  const locales = raw.publicLocales?.length ? raw.publicLocales : (site?.locales ?? ['en'])
  if (!locales.includes(locale))
    return null

  const title = (raw.titleI18n?.[locale] ?? '').trim()
  const summary = (raw.summaryI18n?.[locale] ?? '').trim()
  if (!title || !summary)
    return null

  const categories = (raw.categoryIds ?? []).filter(id => validCategoryIds.has(id))
  if (categories.length === 0 || !raw.skus?.length)
    return null

  const cfg = siteExtendedConfig(site)
  const images = (raw.gallery ?? [])
    .filter(item => Boolean(item.url))
    .map(item => ({
      url: item.url,
      alt: (item.altI18n?.[locale] ?? item.altI18n?.en ?? '').trim(),
    }))
  if (images.length === 0 && raw.coverImageUrl) {
    images.push({ url: raw.coverImageUrl, alt: title })
  }

  const documents = (raw.documents ?? [])
    .filter(doc => Boolean(doc.url))
    .map(doc => ({
      url: doc.url,
      alt: (doc.altI18n?.[locale] ?? doc.altI18n?.en ?? '').trim(),
    }))

  const features = (raw.featuresI18n ?? [])
    .map(item => (item?.[locale] ?? '').trim())
    .filter(Boolean)

  const parameters: LegacyProjectedParameter[] = (raw.parameters ?? [])
    .map((item) => {
      const label = (item.name?.[locale] ?? '').trim()
      const value = (item.value?.[locale] ?? item.value?.en ?? '').trim()
      const unit = (item.unit ?? '').trim()
      return { label, value, unit }
    })
    .filter(item => Boolean(item.label))

  const skus: LegacyProjectedSku[] = raw.skus.map(s => ({
    id: s.id,
    code: s.skuCode,
    parameters: extractSkuParameters(s.specs, locale),
  }))

  const faq = (raw.faqI18n ?? [])
    .map(f => ({
      question: (f.question?.[locale] ?? '').trim(),
      answer: (f.answer?.[locale] ?? '').trim(),
    }))
    .filter(f => Boolean(f.question) && Boolean(f.answer))

  const seoTitle = readSeoLocaleField(raw.seoI18n as Record<string, unknown> | null | undefined, 'title', locale) || title
  const seoDescription = readSeoLocaleField(raw.seoI18n as Record<string, unknown> | null | undefined, 'description', locale) || summary

  const whatsapp = (raw.whatsappOverride?.trim() || cfg.whatsapp?.trim()) ?? null
  const regionCode = raw.whatsappOverride?.trim() ? raw.whatsappOverrideRegion : cfg.whatsappRegion
  const whatsappRegion = whatsappRegionLabel(regionCode, locale)
  const whatsappDisplay = whatsapp && whatsappRegion ? formatWhatsAppNumber(whatsapp) : undefined

  const external = (raw.externalLinks ?? []).map(d => ({
    skuId: d.skuId ?? null,
    platform: d.platform,
    kind: (d.kind === 'store' ? 'store' : 'product') as 'product' | 'store',
    url: d.url,
  }))

  return {
    id: raw.id,
    productId: raw.productId,
    slug: raw.siteSlug,
    title,
    summary,
    description: (raw.descriptionI18n?.[locale] ?? '').trim(),
    model: (raw.model ?? '').trim(),
    manufacturerModel: raw.manufacturerModel?.trim() || undefined,
    productBrand: raw.brandName?.trim() || undefined,
    material: (raw.material ?? '').trim(),
    applications: raw.applications ?? [],
    categories,
    mock: false,
    homePromoted: Boolean(raw.homePromoted),
    images,
    documents,
    features,
    parameters,
    skus,
    faq,
    seoTitle,
    seoDescription,
    whatsapp,
    whatsappRegion,
    whatsappDisplay,
    external,
    locales,
  }
}

export function projectLegacyProducts(
  rawProducts: StorefrontProductSummary[],
  categories: LegacyProjectedCategory[],
  site: StorefrontSiteInfo | null | undefined,
  locale: string,
): LegacyProjectedProduct[] {
  const validCategoryIds = new Set(categories.map(c => c.id))
  return rawProducts.flatMap((raw) => {
    const projected = projectSingleLegacyProduct(raw, site, locale, validCategoryIds)
    return projected ? [projected] : []
  })
}

export function relatedLegacyProducts(
  allProducts: LegacyProjectedProduct[],
  current: LegacyProjectedProduct,
): LegacyProjectedProduct[] {
  const targetCats = new Set(current.categories)
  return allProducts
    .filter(p => p.id !== current.id && p.categories.some(cid => targetCats.has(cid)))
    .slice(0, 4)
}

export function catalogPage(value: string | null, count: number): { pages: number, displayPage: number } {
  const pages = Math.max(1, Math.ceil(count / catalogPageSize))
  const requested = value && /^[1-9]\d*$/.test(value) ? Number(value) : 1
  return { pages, displayPage: Math.min(requested, pages) }
}

export function capMaterials(product: LegacyProjectedProduct): string[] {
  return product.skus.flatMap(sku =>
    sku.parameters
      .filter(row => row.label === 'Cap material')
      .map(row => row.value.trim()),
  )
}

export function filterLegacyProducts(
  products: LegacyProjectedProduct[],
  categories: LegacyProjectedCategory[],
  params: URLSearchParams,
): LegacyProjectedProduct[] {
  let filtered = products
  const categorySlug = params.get('category')
  const query = params.get('q')?.toLowerCase().trim()

  if (categorySlug) {
    const tree = categoryTree(navigationCategories(categories))
    const ids = new Set(categoryDescendants(tree, categorySlug).map(cat => cat.id))
    filtered = filtered.filter(product => product.categories.some(id => ids.has(id)))
  }

  if (query) {
    filtered = filtered.filter((p) => {
      const catNames = categories
        .filter(c => p.categories.includes(c.id))
        .map(c => c.name)
        .join(' ')
      const haystack = `${p.title} ${p.model} ${p.manufacturerModel ?? ''} ${p.skus.map(s => s.code).join(' ')} ${catNames}`.toLowerCase()
      return haystack.includes(query)
    })
  }

  for (const key of ['material', 'application'] as const) {
    const values = params.getAll(key).map(val => val.trim()).filter(Boolean)
    if (values.length > 0) {
      filtered = filtered.filter(p =>
        key === 'material'
          ? values.includes(p.material.trim())
          : p.applications.some(v => values.includes(v.trim())),
      )
    }
  }

  const caps = params.getAll('cap').map(val => val.trim()).filter(Boolean)
  if (caps.length > 0) {
    filtered = filtered.filter(product => capMaterials(product).some(val => caps.includes(val)))
  }

  return filtered
}

export function productDetails(
  product: Pick<
    LegacyProjectedProduct,
    'description' | 'summary' | 'parameters' | 'model' | 'manufacturerModel' | 'productBrand' | 'skus' | 'material'
  >,
  labels: { model: string, productBrand: string, material: string, application: string },
) {
  const overview: string[] = []
  const specifications = [...product.parameters]
  const lists: { title: string, items: string[] }[] = []

  if (product.description.trim()) {
    for (const paragraph of product.description.trim().split(/\r?\n\s*\r?\n/)) {
      const [heading, ...lines] = paragraph.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      if (!heading)
        continue

      if (heading === 'Specifications' && lines.length > 0) {
        const parsed = lines.map(line => /^([^:：]+)[:：]\s*(.+)$/.exec(line))
        if (parsed.every(row => row !== null)) {
          for (const row of parsed) {
            if (row)
              specifications.push({ label: row[1].trim(), value: row[2].trim(), unit: '' })
          }
          continue
        }
      }

      if ((heading === 'Features' || heading === 'Applications') && lines.length > 0) {
        lists.push({ title: heading === 'Features' ? heading : labels.application, items: lines })
        continue
      }

      if (paragraph.trim() !== product.summary.trim())
        overview.push(paragraph.trim())
    }
  }

  const model = product.manufacturerModel
    || (product.skus.some(sku => sku.code === product.model) ? '' : product.model)

  const identityLabels = new Set<string>()
  if (product.manufacturerModel) {
    for (const label of [labels.model, 'Model Number', 'Manufacturer Model', '制造商型号', '产品型号']) {
      identityLabels.add(label.toLowerCase())
    }
  }
  if (product.productBrand)
    identityLabels.add(labels.productBrand.toLowerCase())

  const rows = [
    ...(product.productBrand ? [{ label: labels.productBrand, value: product.productBrand, unit: '' }] : []),
    ...(model ? [{ label: labels.model, value: model, unit: '' }] : []),
    ...(product.material ? [{ label: labels.material, value: product.material, unit: '' }] : []),
    ...specifications.filter(row => !identityLabels.has(row.label.trim().toLowerCase())),
  ].filter(row => Boolean(row.label.trim()) && Boolean(row.value.trim()))

  return { overview, lists, rows }
}

export function classifyLegacyPage(pathname: string): string | null {
  const [, , ...segments] = pathname.replace(/\/$/, '').split('/')
  const path = segments.join('/')
  if (!path)
    return 'home'
  if (path === 'products')
    return 'catalog'
  if (path === 'enquiry/received')
    return 'receipt'
  if (segments.length === 2 && segments[0] === 'products')
    return 'product'
  if (segments.length === 2 && segments[0] === 'categories')
    return 'category'
  if (path === 'privacy' || path === 'terms')
    return 'policy'
  if (['enquiry', 'contact', 'solutions', 'resources', 'about'].includes(path))
    return path
  return null
}
