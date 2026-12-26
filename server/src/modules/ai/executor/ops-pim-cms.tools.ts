/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: AI 员工站群运维（Ops）、商品动态规格与上架（PIM）、独立站内容维护（CMS）受控工具集构建器
 */
import type { Repository } from 'typeorm'

import type { AiTool, ToolContext } from './ai-tool.registry'
import { OutboxTaskStatus } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { CmsSiteCategoryService } from '../../cms/category/site-category.service'
import type { SiteExtendedConfig, SiteHeroSlideConfig } from '../../cms/cms.constants'
import type { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CMS_PERMISSION_CODES } from '../../cms/permissions'
import type { CmsPublishService } from '../../cms/publish/publish.service'
import type { CmsSiteService } from '../../cms/site/site.service'
import type { PimProductEntity } from '../../pim/entities/pim-product.entity'
import type { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import type { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PERMISSION_CODES } from '../../pim/permissions'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import type { I18nText, ProductParameterItem, SiteProductFaqItem } from '../../pim/pim.constants'
import type { PimProductService } from '../../pim/product/product.service'
import type { PimSiteProductService } from '../../pim/site-product/site-product.service'
import type { PimSkuService } from '../../pim/sku/sku.service'
import { SYSTEM_PERMISSION_CODES } from '../../system/permissions'

export interface OpsPimCmsToolDeps {
  productRepository: Repository<PimProductEntity>
  skuRepository?: Repository<PimSkuEntity>
  siteProductRepository?: Repository<PimSiteProductEntity>
  siteRepository?: Repository<CmsSiteEntity>
  outboxRepository?: Repository<OutboxTaskEntity>
  pimProductService?: PimProductService
  pimSkuService?: PimSkuService
  pimSiteProductService?: PimSiteProductService
  cmsSiteService?: CmsSiteService
  cmsSiteCategoryService?: CmsSiteCategoryService
  cmsPublishService?: CmsPublishService
}

/** 新增的站群运维、商品上架维护与独立站内容工具权限映射 */
export const OPS_PIM_CMS_TOOL_PERMISSIONS: Record<string, string> = {
  inspect_sites_ops: CMS_PERMISSION_CODES.SITE_QUERY,
  trigger_domain_verify: CMS_PERMISSION_CODES.DOMAIN_MANAGE,
  inspect_outbox_tasks: SYSTEM_PERMISSION_CODES.OUTBOX_QUERY,
  precheck_and_preview_site: CMS_PERMISSION_CODES.SITE_PREVIEW,
  publish_site_release: CMS_PERMISSION_CODES.SITE_PUBLISH,
  get_product_detail: PIM_PERMISSION_CODES.PRODUCT_QUERY,
  save_product_spu: PIM_PERMISSION_CODES.PRODUCT_UPDATE,
  save_product_sku: PIM_PERMISSION_CODES.SKU_UPDATE,
  list_site_products: PIM_PERMISSION_CODES.SITE_PRODUCT_QUERY,
  upsert_site_product_listing: PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE,
  list_site_categories: CMS_PERMISSION_CODES.CATEGORY_QUERY,
  save_site_category: CMS_PERMISSION_CODES.CATEGORY_MANAGE,
  manage_site_content: CMS_PERMISSION_CODES.SITE_UPDATE,
}

/** 允许在单聊轻对话（LightChatService）直答中调用的无副作用只读/预览工具及架构师受控造人工具 */
export const LIGHT_CHAT_SAFE_TOOL_NAMES = new Set<string>([
  'query_orders',
  'lookup_customers',
  'lookup_inquiries',
  'lookup_prospects',
  'search_products',
  'get_product_detail',
  'get_inquiry_full_context',
  'research_buyer_company',
  'list_pending_crm_followups',
  'inspect_sites_ops',
  'inspect_outbox_tasks',
  'precheck_and_preview_site',
  'list_site_products',
  'list_site_categories',
  'inspect_ai_blueprint_catalog',
  'upsert_ai_skill_package',
  'provision_ai_worker',
])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function asStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : ''
}

function asStrArray(val: unknown): string[] {
  if (!Array.isArray(val))
    return []
  return val.map(item => asStr(item)).filter(Boolean)
}

function buildI18n(enVal: unknown, zhVal: unknown, fallback?: I18nText | null): I18nText {
  const out: I18nText = { ...(fallback ?? {}) }
  const en = asStr(enVal)
  const zh = asStr(zhVal)
  if (en)
    out.en = en
  if (zh)
    out['zh-CN'] = zh
  return out
}

async function resolveSiteByIdOrCode(
  deps: OpsPimCmsToolDeps,
  siteIdOrCode: string,
  userId: string,
): Promise<{ id: string, code: string, name: string, primaryHost: string | null, urlLocaleMode: string }> {
  const key = siteIdOrCode.trim()
  if (!key)
    throw new Error('请提供 siteId 或站点编码（如 poenyhome / safetybackpack）')
  if (!deps.cmsSiteService)
    throw new Error('站点管理服务未装配')

  if (UUID_RE.test(key)) {
    const site = await deps.cmsSiteService.getById(key, userId)
    return {
      id: site.id,
      code: site.code,
      name: site.name,
      primaryHost: site.primaryHost ?? site.domains?.find(d => d.isPrimary)?.host ?? null,
      urlLocaleMode: site.urlLocaleMode,
    }
  }

  const page = await deps.cmsSiteService.getPage({ pageNo: 1, pageSize: 50, keyword: key }, userId)
  const exact = page.list.find(s => s.code.toLowerCase() === key.toLowerCase()) ?? page.list[0]
  if (!exact)
    throw new Error(`未找到站点：${key}`)
  return {
    id: exact.id,
    code: exact.code,
    name: exact.name,
    primaryHost: exact.primaryHost ?? exact.domains?.find(d => d.isPrimary)?.host ?? null,
    urlLocaleMode: exact.urlLocaleMode,
  }
}

function ownerIdOf(ctx: ToolContext): string {
  const uid = ctx.scope?.userId
  if (!uid)
    throw new Error('缺少有效的主人数据范围上下文')
  return uid
}

export function buildOpsPimCmsTools(deps: OpsPimCmsToolDeps): AiTool[] {
  return [
    // ==================== 1. 站群运维巡检 ====================
    {
      spec: {
        name: 'inspect_sites_ops',
        description: '巡检独立站群运维总览与健康状态（各站点启停状态、主域与别名域 DNS 解析、SSL/TLS 证书状态与到期时间、是否存在异常告警、最近发布时间）。',
        parameters: {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '可选：站点编码、名称或域名关键词（如 poenyhome / safetybackpack）' },
            abnormalOnly: { type: 'boolean', description: '可选：仅看存在 DNS/TLS/主域缺失告警的异常站点' },
          },
        },
      },
      execute: async (args, ctx) => {
        if (!deps.cmsSiteService)
          return { ok: false, error: '站点服务不可用' }
        const overview = await deps.cmsSiteService.getOverview(
          {
            pageNo: 1,
            pageSize: 50,
            keyword: asStr(args.keyword) || undefined,
            abnormalOnly: args.abnormalOnly === true ? true : undefined,
          },
          ownerIdOf(ctx),
        )
        return {
          summary: overview.summary,
          sites: overview.list.map(item => ({
            id: item.site.id,
            code: item.site.code,
            name: item.site.name,
            status: item.site.status,
            locales: item.site.locales,
            defaultLocale: item.site.defaultLocale,
            primaryHost: item.primaryDomain?.host ?? null,
            publishedReleaseId: item.site.publishedReleaseId,
            publishedAt: item.site.publishedAt,
            isAbnormal: item.isAbnormal,
            hasDnsAlert: item.hasDnsAlert,
            hasTlsAlert: item.hasTlsAlert,
            domains: item.domains.map(d => ({
              id: d.id,
              host: d.host,
              isPrimary: d.isPrimary,
              dnsStatus: d.dnsStatus,
              tlsStatus: d.tlsStatus,
              tlsExpiresAt: d.tlsExpiresAt,
              lastCheckedAt: d.lastCheckedAt,
              lastCheckError: d.lastCheckError,
            })),
          })),
        }
      },
    },

    // ==================== 2. 触发域名 DNS/TLS 探测 ====================
    {
      spec: {
        name: 'trigger_domain_verify',
        description: '为指定独立站的某个绑定域名入队触发 DNS 解析与 SSL/TLS 证书有效性探测任务。',
        parameters: {
          type: 'object',
          properties: {
            siteIdOrCode: { type: 'string', description: '站点 UUID 或站点编码（如 poenyhome）' },
            domainIdOrHost: { type: 'string', description: '域名记录 UUID 或域名主机名（如 www.poenyhome.com）' },
          },
          required: ['siteIdOrCode', 'domainIdOrHost'],
        },
      },
      execute: async (args, ctx) => {
        if (!deps.cmsSiteService)
          return { ok: false, error: '站点服务不可用' }
        const userId = ownerIdOf(ctx)
        const siteMeta = await resolveSiteByIdOrCode(deps, asStr(args.siteIdOrCode), userId)
        const siteDetail = await deps.cmsSiteService.getById(siteMeta.id, userId)
        const targetKey = asStr(args.domainIdOrHost).toLowerCase()
        const domain = (siteDetail.domains ?? []).find(
          d => d.id.toLowerCase() === targetKey || d.host.toLowerCase() === targetKey,
        )
        if (!domain)
          return { ok: false, error: `站点 ${siteDetail.code} 下未找到域名：${targetKey}` }
        const res = await deps.cmsSiteService.triggerDomainVerify(siteDetail.id, domain.id, userId)
        return { ok: true, ...res }
      },
    },

    // ==================== 3. Outbox 异步任务队列运维巡检 ====================
    {
      spec: {
        name: 'inspect_outbox_tasks',
        description: '巡检后台 Outbox 异步任务队列健康状态（各状态任务统计，以及最近失败/死信/未知/待重试的任务明细，如抓图、站点发布、域名探测、邮件投递异常）。',
        parameters: {
          type: 'object',
          properties: {
            taskType: { type: 'string', description: '可选：按任务类型过滤，如 cms.site.publish / cms.domain.verify / pim.media.fetch' },
            onlyAbnormal: { type: 'boolean', description: '可选：默认 true 重点返回失败/死信/未知/重试中的任务；传 false 返回最近全部任务' },
          },
        },
      },
      execute: async (args) => {
        if (!deps.outboxRepository)
          return { ok: false, error: 'Outbox 仓储未装配' }
        const rawCounts = await deps.outboxRepository
          .createQueryBuilder('t')
          .select('t.status', 'status')
          .addSelect('COUNT(*)', 'cnt')
          .groupBy('t.status')
          .getRawMany<{ status: number, cnt: string }>()

        const statusLabels: Record<number, string> = {
          [OutboxTaskStatus.PENDING]: 'PENDING(待执行)',
          [OutboxTaskStatus.PROCESSING]: 'PROCESSING(执行中)',
          [OutboxTaskStatus.SUCCEEDED]: 'SUCCEEDED(已成功)',
          [OutboxTaskStatus.FAILED]: 'FAILED(失败)',
          [OutboxTaskStatus.UNKNOWN]: 'UNKNOWN(结果未知待核查)',
          [OutboxTaskStatus.DEAD]: 'DEAD(超过最大重试死信)',
          [OutboxTaskStatus.CANCELLED]: 'CANCELLED(已取消)',
        }
        const statusSummary: Record<string, number> = {}
        for (const row of rawCounts) {
          const code = Number(row.status)
          statusSummary[statusLabels[code] ?? String(code)] = Number(row.cnt)
        }

        const qb = deps.outboxRepository
          .createQueryBuilder('t')
          .orderBy('t.updateTime', 'DESC')
          .take(15)
        const taskType = asStr(args.taskType)
        if (taskType)
          qb.andWhere('t.taskType ILIKE :tt', { tt: `%${taskType}%` })
        if (args.onlyAbnormal !== false) {
          qb.andWhere(
            '(t.status IN (:...abStatuses) OR (t.status = :pending AND t.attempts > 0))',
            {
              abStatuses: [OutboxTaskStatus.FAILED, OutboxTaskStatus.UNKNOWN, OutboxTaskStatus.DEAD],
              pending: OutboxTaskStatus.PENDING,
            },
          )
        }
        const recentTasks = await qb.getMany()
        return {
          statusSummary,
          recentTasks: recentTasks.map(t => ({
            id: t.id,
            taskType: t.taskType,
            status: statusLabels[t.status] ?? t.status,
            attempts: `${t.attempts}/${t.maxAttempts}`,
            lastError: t.lastError ? t.lastError.slice(0, 240) : null,
            nextRunAt: t.nextRunAt,
            updateTime: t.updateTime,
          })),
        }
      },
    },

    // ==================== 4. 发布前联检与受控草稿预览链接生成 ====================
    {
      spec: {
        name: 'precheck_and_preview_site',
        description: '对指定独立站执行发布前安全联检（检查主域、SSL、可发布商品、外链白名单、邮箱路由等），并可选生成 30 分钟有效的草稿预览直达链接供运营验收。',
        parameters: {
          type: 'object',
          properties: {
            siteIdOrCode: { type: 'string', description: '站点 UUID 或站点编码（如 poenyhome / safetybackpack）' },
            generatePreviewLink: { type: 'boolean', description: '是否同时生成 30 分钟受控草稿预览链接（默认 true）' },
            productSlug: { type: 'string', description: '可选：指定单品站内 URL Slug，生成直达该商品详情页的草稿预览链接' },
            locale: { type: 'string', description: '可选：预览语种（如 en 或 zh-CN，默认 en）' },
            skipMailRouteCheck: { type: 'boolean', description: '可选：是否按预发布模式跳过邮箱路由强阻断检查（默认 false）' },
          },
          required: ['siteIdOrCode'],
        },
      },
      execute: async (args, ctx) => {
        if (!deps.cmsPublishService)
          return { ok: false, error: '发布服务不可用' }
        const userId = ownerIdOf(ctx)
        const site = await resolveSiteByIdOrCode(deps, asStr(args.siteIdOrCode), userId)
        const precheck = await deps.cmsPublishService.precheck(
          site.id,
          { skipMailRouteCheck: args.skipMailRouteCheck === true },
          userId,
        )

        let previewUrl: string | null = null
        let previewExpiresAt: Date | null = null
        if (args.generatePreviewLink !== false) {
          const tok = await deps.cmsPublishService.createPreviewToken(site.id, { ttlMinutes: 30 }, userId)
          previewExpiresAt = tok.expiresAt
          const host = site.primaryHost ?? `${site.code}.local`
          const proto = host.includes('localhost') || host.endsWith('.local') ? 'http' : 'https'
          const loc = asStr(args.locale) || 'en'
          const pSlug = asStr(args.productSlug)
          if (pSlug) {
            previewUrl = site.urlLocaleMode === 'query'
              ? `${proto}://${host}/products/${encodeURIComponent(pSlug)}?lang=${encodeURIComponent(loc)}&preview_token=${encodeURIComponent(tok.token)}`
              : `${proto}://${host}/${encodeURIComponent(loc)}/products/${encodeURIComponent(pSlug)}?preview_token=${encodeURIComponent(tok.token)}`
          }
          else {
            previewUrl = `${proto}://${host}/${encodeURIComponent(loc)}?preview_token=${encodeURIComponent(tok.token)}`
          }
        }

        return {
          site: { id: site.id, code: site.code, name: site.name, primaryHost: site.primaryHost },
          passed: precheck.passed,
          blockingCount: precheck.blockingFailures.length,
          warningCount: precheck.warnings.length,
          blockingFailures: precheck.blockingFailures,
          warnings: precheck.warnings,
          previewUrl,
          previewExpiresAt,
        }
      },
    },

    // ==================== 5. 冻结快照并发布站点上线 ====================
    {
      spec: {
        name: 'publish_site_release',
        description: '【线上发布动作】在发布联检通过后，冻结不可变目录快照并将独立站草稿正式发布上线（首尔边缘节点 60 秒内同步生效）。仅在主人明确要求发布上线且 confirmPublish=true 时调用。',
        parameters: {
          type: 'object',
          properties: {
            siteIdOrCode: { type: 'string', description: '站点 UUID 或站点编码（如 poenyhome / safetybackpack）' },
            releaseNote: { type: 'string', description: '本次发布变更备注说明（必填）' },
            confirmPublish: { type: 'boolean', description: '确认已收到主人明确的线上发布指令（必须为 true）' },
            skipMailRouteCheck: { type: 'boolean', description: '可选：仅在主人明确允许跳过邮箱路由检查时传 true' },
          },
          required: ['siteIdOrCode', 'releaseNote', 'confirmPublish'],
        },
      },
      execute: async (args, ctx) => {
        if (!ctx.taskId)
          return { ok: false, error: '线上发布操作必须在正式派单任务中执行（留存完整事件回放审计）' }
        if (args.confirmPublish !== true)
          return { ok: false, error: '未确认发布（confirmPublish 必须为 true）' }
        if (!deps.cmsPublishService)
          return { ok: false, error: '发布服务不可用' }
        const userId = ownerIdOf(ctx)
        const site = await resolveSiteByIdOrCode(deps, asStr(args.siteIdOrCode), userId)
        const result = await deps.cmsPublishService.publish(
          site.id,
          {
            releaseNote: asStr(args.releaseNote).slice(0, 250) || 'AI 员工辅助发布',
            skipMailRouteCheck: args.skipMailRouteCheck === true,
          },
          userId,
        )
        return {
          ok: true,
          siteCode: site.code,
          releaseId: result.release.id,
          versionNo: result.release.versionNo,
          status: result.release.status,
          outboxTaskId: result.outboxTaskId,
        }
      },
    },

    // ==================== 6. 查询单品完整主档、动态规格、SKU 与各站上架详情 ====================
    {
      spec: {
        name: 'get_product_detail',
        description: '按 productId 或 spuCode 查询单个商品的完整主档详情：含中英双语标题/摘要/详情、品牌、型号、厂商编码、主材质、应用场景、全量动态技术参数表 parameters、首屏卖点 featuresI18n、下属全部 SKU 变体规格及在各独立站的上架状态。',
        parameters: {
          type: 'object',
          properties: {
            productIdOrSpuCode: { type: 'string', description: '产品 UUID 或 SPU 编码' },
          },
          required: ['productIdOrSpuCode'],
        },
      },
      execute: async (args) => {
        const key = asStr(args.productIdOrSpuCode)
        if (!key)
          return { product: null, error: '请提供 productId 或 spuCode' }
        const found = UUID_RE.test(key)
          ? await deps.productRepository.findOne({ where: { id: key } })
          : await deps.productRepository.findOne({ where: { spuCode: key } })
            ?? await deps.productRepository
              .createQueryBuilder('p')
              .where('LOWER(p.spuCode) = LOWER(:code)', { code: key })
              .getOne()

        if (!found)
          return { product: null, error: `未找到商品：${key}` }

        const detail = deps.pimProductService
          ? await deps.pimProductService.getDetail(found.id)
          : null

        const siteListings = deps.siteProductRepository
          ? await deps.siteProductRepository.find({ where: { productId: found.id } })
          : []

        return {
          product: detail ?? {
            id: found.id,
            spuCode: found.spuCode,
            nameI18n: found.nameI18n,
            summaryI18n: found.summaryI18n,
            descriptionI18n: found.descriptionI18n,
            brandName: found.brandName,
            model: found.model,
            manufacturerModel: found.manufacturerModel,
            material: found.material,
            applications: found.applications,
            parameters: found.parameters,
            featuresI18n: found.featuresI18n,
            status: found.status,
          },
          siteListings: siteListings.map(sp => ({
            siteProductId: sp.id,
            siteId: sp.siteId,
            siteSlug: sp.siteSlug,
            isPublished: sp.isPublished,
            homePromoted: sp.homePromoted,
            publicLocales: sp.publicLocales,
            faqCount: (sp.faqI18n ?? []).length,
            sort: sp.sort,
          })),
        }
      },
    },

    // ==================== 7. 新增或维护产品主档 SPU 与动态技术参数 ====================
    {
      spec: {
        name: 'save_product_spu',
        description: '新增或更新产品主档（SPU）及其高自定义动态规格：支持维护中英双语标题/摘要/详情、品牌、型号、厂商型号、主材质（联动前台左侧材质筛选）、应用场景标签（联动左侧场景筛选）、有序双语动态技术参数表 parameters（前 2 项自动展示在商品卡片上）与首屏卖点清单 features。仅修改后台草稿库，不影响已发布线上快照。',
        parameters: {
          type: 'object',
          properties: {
            productId: { type: 'string', description: '可选：更新既有商品时传产品 UUID（也可只传已存在的 spuCode 自动定位更新）' },
            spuCode: { type: 'string', description: 'SPU 唯一编码（新建必填；如 SPU-DRINK-450A）' },
            nameEn: { type: 'string', description: '英文产品名称' },
            nameZh: { type: 'string', description: '中文产品名称' },
            summaryEn: { type: 'string', description: '英文核心卖点摘要（独立站上架必填）' },
            summaryZh: { type: 'string', description: '中文核心卖点摘要' },
            descriptionEn: { type: 'string', description: '英文详情描述正文（空行分段）' },
            descriptionZh: { type: 'string', description: '中文详情描述正文（空行分段）' },
            brandName: { type: 'string', description: '品牌或系列名（如 Poenyhome / SafetyBackpack）' },
            model: { type: 'string', description: '产品型号' },
            manufacturerModel: { type: 'string', description: '厂商型号/编码（保温杯站卡片角标优先展示）' },
            material: { type: 'string', description: '主材质（如 316 Stainless Steel / Cordura TPU，自动聚合进目录材质筛选）' },
            applications: {
              type: 'array',
              items: { type: 'string' },
              description: '应用场景标签数组（如 ["Outdoor & Camping", "Daily Commute"]）',
            },
            parameters: {
              type: 'array',
              description: '产品级有序双语动态技术参数数组（前 2 项展示于商品列表卡片，全量展示于详情技术参数表）',
              items: {
                type: 'object',
                properties: {
                  nameEn: { type: 'string', description: '英文参数名（如 Capacity）' },
                  nameZh: { type: 'string', description: '中文参数名（如 容量）' },
                  valueEn: { type: 'string', description: '英文参数值（如 450）' },
                  valueZh: { type: 'string', description: '中文参数值（留空则自动复用 valueEn）' },
                  unit: { type: 'string', description: '单位（可选，如 mL / L / MPa / mm / kg）' },
                },
              },
            },
            features: {
              type: 'array',
              description: '详情页主图旁的对勾核心卖点数组',
              items: {
                type: 'object',
                properties: {
                  en: { type: 'string', description: '英文卖点' },
                  zh: { type: 'string', description: '中文卖点' },
                },
              },
            },
            status: { type: 'integer', enum: [0, 1, 2], description: '主档状态：0=草稿，1=在售（默认 1），2=停用' },
          },
        },
      },
      execute: async (args) => {
        if (!deps.pimProductService)
          return { ok: false, error: '产品主档服务未装配' }

        const inputId = asStr(args.productId)
        const inputCode = asStr(args.spuCode)
        const existing = inputId && UUID_RE.test(inputId)
          ? await deps.productRepository.findOne({ where: { id: inputId } })
          : inputCode
            ? await deps.productRepository.findOne({ where: { spuCode: inputCode } })
            : null

        const parameters: ProductParameterItem[] | undefined = Array.isArray(args.parameters)
          ? args.parameters
              .map((raw) => {
                const r = raw as Record<string, unknown>
                const name = buildI18n(r.nameEn, r.nameZh)
                const valEn = asStr(r.valueEn)
                const valZh = asStr(r.valueZh) || valEn
                const value = buildI18n(valEn, valZh)
                const unit = asStr(r.unit)
                return { name, value, ...(unit ? { unit } : {}) }
              })
              .filter(item => Object.keys(item.name).length > 0 && Object.keys(item.value).length > 0)
          : undefined

        const featuresI18n: I18nText[] | undefined = Array.isArray(args.features)
          ? args.features
              .map((raw) => {
                const r = raw as Record<string, unknown>
                return buildI18n(r.en, r.zh)
              })
              .filter(item => Object.keys(item).length > 0)
          : undefined

        if (existing) {
          await deps.pimProductService.update(existing.id, {
            ...(inputCode ? { spuCode: inputCode } : {}),
            ...(args.nameEn !== undefined || args.nameZh !== undefined
              ? { nameI18n: buildI18n(args.nameEn, args.nameZh, existing.nameI18n) }
              : {}),
            ...(args.summaryEn !== undefined || args.summaryZh !== undefined
              ? { summaryI18n: buildI18n(args.summaryEn, args.summaryZh, existing.summaryI18n) }
              : {}),
            ...(args.descriptionEn !== undefined || args.descriptionZh !== undefined
              ? { descriptionI18n: buildI18n(args.descriptionEn, args.descriptionZh, existing.descriptionI18n) }
              : {}),
            ...(args.brandName !== undefined ? { brandName: asStr(args.brandName) || null } : {}),
            ...(args.model !== undefined ? { model: asStr(args.model) || null } : {}),
            ...(args.manufacturerModel !== undefined ? { manufacturerModel: asStr(args.manufacturerModel) || null } : {}),
            ...(args.material !== undefined ? { material: asStr(args.material) || null } : {}),
            ...(args.applications !== undefined ? { applications: asStrArray(args.applications) } : {}),
            ...(parameters !== undefined ? { parameters } : {}),
            ...(featuresI18n !== undefined ? { featuresI18n } : {}),
            ...(typeof args.status === 'number' ? { status: args.status } : {}),
          })
          return { ok: true, action: 'updated', productId: existing.id, spuCode: inputCode || existing.spuCode }
        }

        if (!inputCode)
          return { ok: false, error: '新建产品时必须提供 spuCode' }
        const nameI18n = buildI18n(args.nameEn, args.nameZh)
        if (!nameI18n.en && !nameI18n['zh-CN'])
          return { ok: false, error: '新建产品时必须提供中英文产品名称（nameEn / nameZh）' }

        const createdId = await deps.pimProductService.create({
          spuCode: inputCode,
          nameI18n,
          summaryI18n: buildI18n(args.summaryEn, args.summaryZh),
          descriptionI18n: buildI18n(args.descriptionEn, args.descriptionZh),
          brandName: asStr(args.brandName) || null,
          model: asStr(args.model) || null,
          manufacturerModel: asStr(args.manufacturerModel) || null,
          material: asStr(args.material) || null,
          applications: asStrArray(args.applications),
          parameters: parameters ?? [],
          featuresI18n: featuresI18n ?? [],
          status: typeof args.status === 'number' ? args.status : PIM_PRODUCT_STATUS.ACTIVE,
        })
        return { ok: true, action: 'created', productId: createdId, spuCode: inputCode }
      },
    },

    // ==================== 8. 新增或维护 SKU 与变体规格（自动留存不可变版本快照） ====================
    {
      spec: {
        name: 'save_product_sku',
        description: '为指定产品新增或更新 SKU 及其变体规格（如颜色 Color、杯盖材质 Cap material、尺寸等），自动同步独立站双语 _parameters 结构并生成不可变 SKU 版本快照。',
        parameters: {
          type: 'object',
          properties: {
            productIdOrSpuCode: { type: 'string', description: '所属产品 UUID 或 SPU 编码（新建 SKU 必填）' },
            skuId: { type: 'string', description: '可选：更新既有 SKU 时传 SKU UUID（也可传已存在的 skuCode 自动定位更新）' },
            skuCode: { type: 'string', description: '唯一 SKU 编码（如 POE-450-GRN-SIL）' },
            nameEn: { type: 'string', description: '英文 SKU 规格名称' },
            nameZh: { type: 'string', description: '中文 SKU 规格名称' },
            unit: { type: 'string', description: '计量单位（如 PCS / SET，默认 PCS）' },
            moq: { type: 'integer', description: '最小起订量（默认 1）' },
            referencePrice: { type: 'number', description: '可选：内部参考 FOB 单价' },
            currency: { type: 'string', description: '可选：币种（默认 USD）' },
            hsCode: { type: 'string', description: '可选：海关编码 HS Code' },
            specAttributes: {
              type: 'array',
              description: '变体属性键值数组（如 [{"labelEn":"Color","labelZh":"颜色","value":"Green"},{"labelEn":"Cap material","labelZh":"杯盖材质","value":"Silicone"}]）',
              items: {
                type: 'object',
                properties: {
                  labelEn: { type: 'string' },
                  labelZh: { type: 'string' },
                  value: { type: 'string' },
                  unit: { type: 'string' },
                },
              },
            },
            status: { type: 'integer', enum: [0, 1, 2], description: 'SKU 状态：0=草稿，1=在售（默认 1），2=停用' },
            changeNote: { type: 'string', description: '版本快照变更备注' },
          },
        },
      },
      execute: async (args) => {
        if (!deps.pimSkuService || !deps.skuRepository)
          return { ok: false, error: 'SKU 服务未装配' }

        const inputSkuId = asStr(args.skuId)
        const inputSkuCode = asStr(args.skuCode).toUpperCase()
        const existingSku = inputSkuId && UUID_RE.test(inputSkuId)
          ? await deps.skuRepository.findOne({ where: { id: inputSkuId } })
          : inputSkuCode
            ? await deps.skuRepository.findOne({ where: { skuCode: inputSkuCode } })
            : null

        let specs: Record<string, unknown> | undefined
        if (Array.isArray(args.specAttributes)) {
          const out: Record<string, unknown> = {}
          const paramList: { labelI18n: Record<string, string>, value: string, unit: string }[] = []
          for (const raw of args.specAttributes) {
            const r = raw as Record<string, unknown>
            const labelEn = asStr(r.labelEn)
            const labelZh = asStr(r.labelZh)
            const value = asStr(r.value)
            const unit = asStr(r.unit)
            if (!labelEn && !labelZh && !value)
              continue
            const effEn = labelEn || labelZh
            const labelI18n: Record<string, string> = {}
            if (effEn) {
              labelI18n.en = effEn
              out[effEn] = value
            }
            if (labelZh)
              labelI18n['zh-CN'] = labelZh
            paramList.push({ labelI18n, value, unit })
          }
          if (paramList.length > 0)
            out._parameters = paramList
          specs = out
        }

        if (existingSku) {
          await deps.pimSkuService.update(existingSku.id, {
            ...(args.nameEn !== undefined || args.nameZh !== undefined
              ? { nameI18n: buildI18n(args.nameEn, args.nameZh, existingSku.nameI18n) }
              : {}),
            ...(args.unit !== undefined ? { unit: asStr(args.unit) || existingSku.unit } : {}),
            ...(typeof args.moq === 'number' ? { moq: Math.max(1, Math.trunc(args.moq)) } : {}),
            ...(args.referencePrice !== undefined
              ? { referencePrice: typeof args.referencePrice === 'number' ? args.referencePrice : null }
              : {}),
            ...(args.currency !== undefined ? { currency: asStr(args.currency) || 'USD' } : {}),
            ...(args.hsCode !== undefined ? { hsCode: asStr(args.hsCode) || null } : {}),
            ...(specs !== undefined ? { specs } : {}),
            ...(typeof args.status === 'number' ? { status: args.status } : {}),
            changeNote: asStr(args.changeNote) || 'AI 员工维护 SKU 规格',
          })
          return { ok: true, action: 'updated', skuId: existingSku.id, skuCode: existingSku.skuCode }
        }

        const prodKey = asStr(args.productIdOrSpuCode)
        if (!prodKey || !inputSkuCode)
          return { ok: false, error: '新建 SKU 时必须提供 productIdOrSpuCode 与 skuCode' }
        const prod = UUID_RE.test(prodKey)
          ? await deps.productRepository.findOne({ where: { id: prodKey } })
          : await deps.productRepository.findOne({ where: { spuCode: prodKey } })
        if (!prod)
          return { ok: false, error: `未找到所属产品：${prodKey}` }

        const nameI18n = buildI18n(args.nameEn ?? inputSkuCode, args.nameZh ?? args.nameEn ?? inputSkuCode)
        const createdSkuId = await deps.pimSkuService.create({
          productId: prod.id,
          skuCode: inputSkuCode,
          nameI18n,
          unit: asStr(args.unit) || 'PCS',
          moq: typeof args.moq === 'number' ? Math.max(1, Math.trunc(args.moq)) : 1,
          referencePrice: typeof args.referencePrice === 'number' ? args.referencePrice : null,
          currency: asStr(args.currency) || 'USD',
          hsCode: asStr(args.hsCode) || null,
          specs: specs ?? {},
          status: typeof args.status === 'number' ? args.status : PIM_SKU_STATUS.ACTIVE,
          changeNote: asStr(args.changeNote) || 'AI 员工创建 SKU',
        })
        return { ok: true, action: 'created', skuId: createdSkuId, skuCode: inputSkuCode }
      },
    },

    // ==================== 9. 查询独立站已上架/已分配商品列表 ====================
    {
      spec: {
        name: 'list_site_products',
        description: '查询指定独立站（如 poenyhome / safetybackpack）下的商品列表、站内 URL Slug、上架状态、排序权重、首页主推标记与启用 SKU 白名单数量。',
        parameters: {
          type: 'object',
          properties: {
            siteIdOrCode: { type: 'string', description: '站点 UUID 或站点编码（如 poenyhome / safetybackpack）' },
            keyword: { type: 'string', description: '可选：匹配 SPU 编码、商品名称或站内 Slug' },
            isPublished: { type: 'boolean', description: '可选：筛选已上架(true)或未上架(false)' },
            pageSize: { type: 'integer', description: '可选：返回条数（默认 20，最大 50）' },
          },
          required: ['siteIdOrCode'],
        },
      },
      execute: async (args, ctx) => {
        if (!deps.pimSiteProductService)
          return { ok: false, error: '站点选品服务未装配' }
        const userId = ownerIdOf(ctx)
        const site = await resolveSiteByIdOrCode(deps, asStr(args.siteIdOrCode), userId)
        const size = typeof args.pageSize === 'number' ? Math.min(50, Math.max(1, Math.trunc(args.pageSize))) : 20
        const page = await deps.pimSiteProductService.getPage(
          {
            siteId: site.id,
            pageNo: 1,
            pageSize: size,
            keyword: asStr(args.keyword) || undefined,
            isPublished: typeof args.isPublished === 'boolean' ? args.isPublished : undefined,
          },
          userId,
        )
        return {
          site: { id: site.id, code: site.code, name: site.name },
          total: page.total,
          items: page.list.map(sp => ({
            siteProductId: sp.id,
            productId: sp.productId,
            spuCode: sp.spuCode,
            title: sp.resolvedTitleI18n,
            siteSlug: sp.siteSlug,
            isPublished: sp.isPublished,
            homePromoted: sp.homePromoted,
            publicLocales: sp.publicLocales,
            enabledSkuCount: sp.enabledSkuIds.length,
            faqCount: sp.faqI18n.length,
            sort: sp.sort,
          })),
        }
      },
    },

    // ==================== 10. 商品上架到独立站与覆写/分类/FAQ 维护 ====================
    {
      spec: {
        name: 'upsert_site_product_listing',
        description: '将商品分配并上架/维护到指定独立站草稿层：支持一站式绑定站点分类（传 categorySlugs 或 categoryIds）、设置站内 URL Slug、展示 SKU 白名单顺序、公开语种、首页主推、双语覆写文案、单品 FAQ 问答及上下架状态。',
        parameters: {
          type: 'object',
          properties: {
            siteIdOrCode: { type: 'string', description: '目标站点 UUID 或编码（如 poenyhome / safetybackpack）' },
            productIdOrSpuCode: { type: 'string', description: '产品 UUID 或 SPU 编码' },
            siteSlug: { type: 'string', description: '可选：站内商品详情页 URL Slug（kebab-case）' },
            categorySlugsOrIds: {
              type: 'array',
              items: { type: 'string' },
              description: '可选：要绑定的本站分类 Slug 或分类 UUID 数组（独立站前台展示商品必须至少绑定 1 个分类）',
            },
            enabledSkuCodesOrIds: {
              type: 'array',
              items: { type: 'string' },
              description: '可选：允许在本站展示的 SKU 编码或 UUID 数组（按数组顺序展示；不传则默认启用该产品下全部在售 SKU）',
            },
            publicLocales: {
              type: 'array',
              items: { type: 'string' },
              description: '可选：公开语种列表，如 ["en", "zh-CN"]',
            },
            isPublished: { type: 'boolean', description: '可选：是否在站点上架展示（默认 true）' },
            homePromoted: { type: 'boolean', description: '可选：是否设为首页主推产品' },
            sort: { type: 'integer', description: '可选：站内排序权重（非负整数）' },
            overrideTitleEn: { type: 'string', description: '可选：站内覆写英文标题' },
            overrideTitleZh: { type: 'string', description: '可选：站内覆写中文标题' },
            overrideSummaryEn: { type: 'string', description: '可选：站内覆写英文摘要' },
            overrideSummaryZh: { type: 'string', description: '可选：站内覆写中文摘要' },
            faqs: {
              type: 'array',
              description: '可选：单品双语常见问答列表（同时生成前台 FAQ 区块与 SEO FAQPage 结构化数据）',
              items: {
                type: 'object',
                properties: {
                  questionEn: { type: 'string' },
                  questionZh: { type: 'string' },
                  answerEn: { type: 'string' },
                  answerZh: { type: 'string' },
                },
              },
            },
          },
          required: ['siteIdOrCode', 'productIdOrSpuCode'],
        },
      },
      execute: async (args, ctx) => {
        if (!deps.pimSiteProductService || !deps.cmsSiteCategoryService || !deps.skuRepository)
          return { ok: false, error: '站点选品或分类服务未装配' }
        const userId = ownerIdOf(ctx)
        const site = await resolveSiteByIdOrCode(deps, asStr(args.siteIdOrCode), userId)

        const prodKey = asStr(args.productIdOrSpuCode)
        const prod = UUID_RE.test(prodKey)
          ? await deps.productRepository.findOne({ where: { id: prodKey } })
          : await deps.productRepository.findOne({ where: { spuCode: prodKey } })
        if (!prod)
          return { ok: false, error: `未找到商品：${prodKey}` }

        // 1. 幂等分配（先以未发布态落记录，防止分类或 Slug 校验失败留下半成品上架项）
        const assigned = await deps.pimSiteProductService.batchAssign(
          { siteId: site.id, productIds: [prod.id], isPublished: false },
          userId,
        )
        const siteProduct = assigned.items.find(i => i.productId === prod.id) ?? assigned.items[0]
        if (!siteProduct)
          return { ok: false, error: '分配站点商品失败' }

        // 2. 解析分类绑定
        const rawCats = asStrArray(args.categorySlugsOrIds)
        let boundCategoryIds: string[] | undefined
        if (rawCats.length > 0) {
          const allCats = await deps.cmsSiteCategoryService.listBySite(site.id, userId)
          const resolvedIds: string[] = []
          for (const key of rawCats) {
            const hit = allCats.find(
              c => c.id.toLowerCase() === key.toLowerCase() || c.slug.toLowerCase() === key.toLowerCase(),
            )
            if (!hit)
              return { ok: false, error: `站点 ${site.code} 下未找到分类：${key}` }
            resolvedIds.push(hit.id)
          }
          await deps.cmsSiteCategoryService.bindProductCategories(
            { siteId: site.id, siteProductId: siteProduct.id, categoryIds: resolvedIds },
            userId,
          )
          boundCategoryIds = resolvedIds
        }

        // 3. 解析 SKU 白名单
        const productSkus = await deps.skuRepository.find({ where: { productId: prod.id } })
        const rawSkus = asStrArray(args.enabledSkuCodesOrIds)
        let enabledSkuIds: string[] | undefined
        if (rawSkus.length > 0) {
          const ids: string[] = []
          for (const key of rawSkus) {
            const hit = productSkus.find(
              s => s.id.toLowerCase() === key.toLowerCase() || s.skuCode.toLowerCase() === key.toLowerCase(),
            )
            if (!hit)
              return { ok: false, error: `商品 ${prod.spuCode} 下未找到 SKU：${key}` }
            ids.push(hit.id)
          }
          enabledSkuIds = ids
        }
        else if (siteProduct.enabledSkuIds.length === 0) {
          enabledSkuIds = productSkus.filter(s => s.status === PIM_SKU_STATUS.ACTIVE).map(s => s.id)
        }

        const faqI18n: SiteProductFaqItem[] | undefined = Array.isArray(args.faqs)
          ? args.faqs
              .map((raw) => {
                const r = raw as Record<string, unknown>
                return {
                  question: buildI18n(r.questionEn, r.questionZh),
                  answer: buildI18n(r.answerEn, r.answerZh),
                }
              })
              .filter(f => Object.keys(f.question).length > 0 && Object.keys(f.answer).length > 0)
          : undefined

        const targetPublished = typeof args.isPublished === 'boolean' ? args.isPublished : true
        const updated = await deps.pimSiteProductService.update(
          siteProduct.id,
          {
            isPublished: targetPublished,
            ...(args.siteSlug !== undefined ? { siteSlug: asStr(args.siteSlug) || null } : {}),
            ...(enabledSkuIds !== undefined ? { enabledSkuIds } : {}),
            ...(Array.isArray(args.publicLocales) ? { publicLocales: asStrArray(args.publicLocales) } : {}),
            ...(typeof args.homePromoted === 'boolean' ? { homePromoted: args.homePromoted } : {}),
            ...(typeof args.sort === 'number' ? { sort: Math.max(0, Math.trunc(args.sort)) } : {}),
            ...(args.overrideTitleEn !== undefined || args.overrideTitleZh !== undefined
              ? { overrideTitleI18n: buildI18n(args.overrideTitleEn, args.overrideTitleZh, siteProduct.overrideTitleI18n) }
              : {}),
            ...(args.overrideSummaryEn !== undefined || args.overrideSummaryZh !== undefined
              ? { overrideSummaryI18n: buildI18n(args.overrideSummaryEn, args.overrideSummaryZh, siteProduct.overrideSummaryI18n) }
              : {}),
            ...(faqI18n !== undefined ? { faqI18n } : {}),
          },
          userId,
        )

        return {
          ok: true,
          siteCode: site.code,
          siteProductId: updated.id,
          siteSlug: updated.siteSlug,
          isPublished: updated.isPublished,
          enabledSkuCount: updated.enabledSkuIds.length,
          boundCategoryIds,
        }
      },
    },

    // ==================== 11. 查询独立站分类树与横向对比参数 ====================
    {
      spec: {
        name: 'list_site_categories',
        description: '查询指定独立站的全部站点分类树，含分类 Slug、父子层级、双语名称与导语、选购指南正文 buyingGuideI18n 及横向型号对比参数清单 comparisonParametersI18n。',
        parameters: {
          type: 'object',
          properties: {
            siteIdOrCode: { type: 'string', description: '站点 UUID 或站点编码（如 poenyhome / safetybackpack）' },
          },
          required: ['siteIdOrCode'],
        },
      },
      execute: async (args, ctx) => {
        if (!deps.cmsSiteCategoryService)
          return { ok: false, error: '站点分类服务未装配' }
        const userId = ownerIdOf(ctx)
        const site = await resolveSiteByIdOrCode(deps, asStr(args.siteIdOrCode), userId)
        const cats = await deps.cmsSiteCategoryService.listBySite(site.id, userId)
        return {
          site: { id: site.id, code: site.code, name: site.name },
          categories: cats.map(c => ({
            id: c.id,
            parentId: c.parentId,
            slug: c.slug,
            nameI18n: c.nameI18n,
            descriptionI18n: c.descriptionI18n,
            buyingGuideI18n: c.buyingGuideI18n,
            comparisonParametersI18n: c.comparisonParametersI18n,
            sort: c.sort,
            isEnabled: c.isEnabled,
          })),
        }
      },
    },

    // ==================== 12. 新增或更新独立站分类（含选购指南与横向对比参数） ====================
    {
      spec: {
        name: 'save_site_category',
        description: '新增或更新指定独立站的分类：支持维护分类 Slug、上级分类、双语名称与导语、双语选购指南 buyingGuide 及分类页横向对比规格参数名（每行一个参数名，最多 8 项，与产品动态技术参数表自动联动生成对比表）。',
        parameters: {
          type: 'object',
          properties: {
            siteIdOrCode: { type: 'string', description: '站点 UUID 或站点编码（如 poenyhome / safetybackpack）' },
            slug: { type: 'string', description: '分类 URL Slug（如 tumblers / wildland-gear；已存在则更新，不存在则新建）' },
            parentSlugOrId: { type: 'string', description: '可选：上级分类 Slug 或 UUID（顶级分类留空）' },
            nameEn: { type: 'string', description: '英文分类名称' },
            nameZh: { type: 'string', description: '中文分类名称' },
            descEn: { type: 'string', description: '可选：英文分类描述导语' },
            descZh: { type: 'string', description: '可选：中文分类描述导语' },
            guideEn: { type: 'string', description: '可选：英文选购指南正文（空行分段）' },
            guideZh: { type: 'string', description: '可选：中文选购指南正文（空行分段）' },
            compareParamsEn: {
              type: 'array',
              items: { type: 'string' },
              description: '可选：英文横向对比参数名数组（最多 8 项，如 ["Capacity", "Weight", "Dimensions"]）',
            },
            compareParamsZh: {
              type: 'array',
              items: { type: 'string' },
              description: '可选：中文横向对比参数名数组（最多 8 项，如 ["容量", "净重", "尺寸"]）',
            },
            sort: { type: 'integer', description: '可选：排序权重' },
            isEnabled: { type: 'boolean', description: '可选：是否启用' },
          },
          required: ['siteIdOrCode', 'slug'],
        },
      },
      execute: async (args, ctx) => {
        if (!deps.cmsSiteCategoryService)
          return { ok: false, error: '站点分类服务未装配' }
        const userId = ownerIdOf(ctx)
        const site = await resolveSiteByIdOrCode(deps, asStr(args.siteIdOrCode), userId)
        const slug = asStr(args.slug)
        const allCats = await deps.cmsSiteCategoryService.listBySite(site.id, userId)
        const existing = allCats.find(c => c.slug.toLowerCase() === slug.toLowerCase())

        let parentId: string | null | undefined
        if (args.parentSlugOrId !== undefined) {
          const pKey = asStr(args.parentSlugOrId)
          if (!pKey) {
            parentId = null
          }
          else {
            const pHit = allCats.find(
              c => c.id.toLowerCase() === pKey.toLowerCase() || c.slug.toLowerCase() === pKey.toLowerCase(),
            )
            if (!pHit)
              return { ok: false, error: `未找到上级分类：${pKey}` }
            parentId = pHit.id
          }
        }

        const compareEn = Array.isArray(args.compareParamsEn)
          ? asStrArray(args.compareParamsEn).slice(0, 8).join('\n')
          : undefined
        const compareZh = Array.isArray(args.compareParamsZh)
          ? asStrArray(args.compareParamsZh).slice(0, 8).join('\n')
          : undefined

        if (existing) {
          const saved = await deps.cmsSiteCategoryService.update(
            existing.id,
            {
              ...(parentId !== undefined ? { parentId } : {}),
              ...(args.nameEn !== undefined || args.nameZh !== undefined
                ? { nameI18n: buildI18n(args.nameEn, args.nameZh, existing.nameI18n) }
                : {}),
              ...(args.descEn !== undefined || args.descZh !== undefined
                ? { descriptionI18n: buildI18n(args.descEn, args.descZh, existing.descriptionI18n) }
                : {}),
              ...(args.guideEn !== undefined || args.guideZh !== undefined
                ? { buyingGuideI18n: buildI18n(args.guideEn, args.guideZh, existing.buyingGuideI18n) }
                : {}),
              ...(compareEn !== undefined || compareZh !== undefined
                ? { comparisonParametersI18n: buildI18n(compareEn, compareZh, existing.comparisonParametersI18n) }
                : {}),
              ...(typeof args.sort === 'number' ? { sort: Math.max(0, Math.trunc(args.sort)) } : {}),
              ...(typeof args.isEnabled === 'boolean' ? { isEnabled: args.isEnabled } : {}),
            },
            userId,
          )
          return { ok: true, action: 'updated', categoryId: saved.id, slug: saved.slug }
        }

        const nameI18n = buildI18n(args.nameEn, args.nameZh)
        if (!nameI18n.en)
          return { ok: false, error: '新建站点分类时必须提供英文分类名称 nameEn' }

        const created = await deps.cmsSiteCategoryService.create(
          {
            siteId: site.id,
            parentId: parentId ?? null,
            slug,
            nameI18n,
            descriptionI18n: buildI18n(args.descEn, args.descZh),
            buyingGuideI18n: buildI18n(args.guideEn, args.guideZh),
            comparisonParametersI18n: buildI18n(compareEn, compareZh),
            sort: typeof args.sort === 'number' ? Math.max(0, Math.trunc(args.sort)) : 0,
            isEnabled: typeof args.isEnabled === 'boolean' ? args.isEnabled : true,
          },
          userId,
        )
        return { ok: true, action: 'created', categoryId: created.id, slug: created.slug }
      },
    },

    // ==================== 13. 查看或更新独立站内容配置（首页轮播图 / OEM / 联系方式） ====================
    {
      spec: {
        name: 'manage_site_content',
        description: '读取或非破坏性更新独立站的品牌与首页内容配置（action="get" 读取当前配置；action="update" 可按需局部更新首页轮播图 heroSlides、首屏主标题 headlineI18n、导语 introI18n、OEM/ODM 说明、联系邮箱与 WhatsApp）。',
        parameters: {
          type: 'object',
          properties: {
            siteIdOrCode: { type: 'string', description: '站点 UUID 或站点编码（如 poenyhome / safetybackpack）' },
            action: { type: 'string', enum: ['get', 'update'], description: 'get=查看当前站点内容；update=局部合并更新站点内容' },
            contactEmail: { type: 'string', description: '可选（update）：对外联系邮箱' },
            whatsapp: { type: 'string', description: '可选（update）：对外 WhatsApp 号码' },
            oemDetails: { type: 'string', description: '可选（update）：OEM/ODM 引导说明文案' },
            headlineEn: { type: 'string', description: '可选（update）：首页英文主标题' },
            headlineZh: { type: 'string', description: '可选（update）：首页中文主标题' },
            introEn: { type: 'string', description: '可选（update）：首页英文导语' },
            introZh: { type: 'string', description: '可选（update）：首页中文导语' },
            heroSlides: {
              type: 'array',
              description: '可选（update）：更新首页轮播帧数组（仅在需要调整轮播图时传入）',
              items: {
                type: 'object',
                properties: {
                  enabled: { type: 'boolean' },
                  imageUrl: { type: 'string' },
                  categorySlug: { type: 'string' },
                  titleEn: { type: 'string' },
                  titleZh: { type: 'string' },
                  descEn: { type: 'string' },
                  descZh: { type: 'string' },
                },
              },
            },
          },
          required: ['siteIdOrCode', 'action'],
        },
      },
      execute: async (args, ctx) => {
        if (!deps.cmsSiteService)
          return { ok: false, error: '站点服务未装配' }
        const userId = ownerIdOf(ctx)
        const siteMeta = await resolveSiteByIdOrCode(deps, asStr(args.siteIdOrCode), userId)
        const detail = await deps.cmsSiteService.getById(siteMeta.id, userId)

        if (args.action !== 'update') {
          return {
            site: {
              id: detail.id,
              code: detail.code,
              name: detail.name,
              locales: detail.locales,
              defaultLocale: detail.defaultLocale,
              primaryHost: detail.primaryHost,
            },
            contactConfig: detail.contactConfig,
            siteConfig: {
              publicBrandNameI18n: detail.siteConfig.publicBrandNameI18n,
              headlineI18n: detail.siteConfig.headlineI18n,
              introI18n: detail.siteConfig.introI18n,
              whatsapp: detail.siteConfig.whatsapp,
              trustedDomains: detail.siteConfig.trustedDomains,
              shopConfig: detail.siteConfig.shopConfig,
              oemConfig: detail.siteConfig.oemConfig,
              heroSlides: detail.siteConfig.heroSlides ?? [],
            },
          }
        }

        const patchSiteConfig: SiteExtendedConfig = {}
        if (args.headlineEn !== undefined || args.headlineZh !== undefined) {
          patchSiteConfig.headlineI18n = buildI18n(args.headlineEn, args.headlineZh, detail.siteConfig.headlineI18n)
        }
        if (args.introEn !== undefined || args.introZh !== undefined) {
          patchSiteConfig.introI18n = buildI18n(args.introEn, args.introZh, detail.siteConfig.introI18n)
        }
        if (args.oemDetails !== undefined) {
          patchSiteConfig.oemConfig = {
            ...(detail.siteConfig.oemConfig ?? {}),
            details: asStr(args.oemDetails),
          }
        }
        if (args.whatsapp !== undefined) {
          patchSiteConfig.whatsapp = asStr(args.whatsapp)
        }
        if (Array.isArray(args.heroSlides)) {
          const prevSlides = detail.siteConfig.heroSlides ?? []
          const nextSlides: SiteHeroSlideConfig[] = args.heroSlides.map((raw, idx) => {
            const r = raw as Record<string, unknown>
            const prev = prevSlides[idx]
            const nextImg = asStr(r.imageUrl)
            const prevImg = prev?.imageUrl ?? null
            return {
              ...(prev ?? {}),
              enabled: r.enabled !== false,
              imageUrl: nextImg.length > 0 ? nextImg : prevImg,
              categorySlug: r.categorySlug !== undefined ? (asStr(r.categorySlug) || null) : (prev?.categorySlug ?? null),
              titleI18n: buildI18n(r.titleEn, r.titleZh, prev?.titleI18n),
              descriptionI18n: buildI18n(r.descEn, r.descZh, prev?.descriptionI18n),
            }
          })
          patchSiteConfig.heroSlides = nextSlides
        }

        const patchContact: Record<string, unknown> = {}
        if (args.contactEmail !== undefined)
          patchContact.email = asStr(args.contactEmail)
        if (args.whatsapp !== undefined)
          patchContact.whatsapp = asStr(args.whatsapp)

        await deps.cmsSiteService.update(
          detail.id,
          {
            ...(Object.keys(patchSiteConfig).length > 0 ? { siteConfig: patchSiteConfig } : {}),
            ...(Object.keys(patchContact).length > 0 ? { contactConfig: patchContact } : {}),
          },
          userId,
        )
        return { ok: true, siteId: detail.id, siteCode: detail.code, updatedKeys: Object.keys(patchSiteConfig) }
      },
    },
  ]
}
