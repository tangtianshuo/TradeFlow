/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: AI 结构化类型卡片提取器：将工具执行输出与上传附件元数据映射为前端可一键交互的强类型业务卡片
 */
import type { AiAttachmentKind, AiParsedAttachmentVo } from '../attachment/ai-attachment.service'

export interface AiFileParseCard {
  kind: 'file_parse'
  id: string
  attachmentId: string
  fileName: string
  mimeType: string
  size: number
  fileKind: AiAttachmentKind
  summary: string
  sheetNames?: string[]
  columns?: string[]
  rowCount?: number
  previewRows?: Record<string, string>[]
  pageCount?: number
  excerpt?: string
  width?: number
  height?: number
  previewDataUrl?: string
}

export interface AiSiteOpsCard {
  kind: 'site_ops'
  summary: Record<string, unknown>
  sites: Record<string, unknown>[]
}

export interface AiSitePreviewCard {
  kind: 'site_preview'
  siteCode: string
  siteName: string
  primaryHost: string | null
  passed: boolean
  blockingCount: number
  warningCount: number
  warnings: unknown[]
  blockingFailures: unknown[]
  previewUrl: string | null
  previewExpiresAt: string | null
}

export interface AiOutboxHealthCard {
  kind: 'outbox_health'
  statusSummary: Record<string, number>
  abnormalTasks: Record<string, unknown>[]
}

export interface AiProductSpecCardItem {
  id: string
  spuCode: string
  nameEn: string
  nameZh: string
  brandName: string | null
  material: string | null
  status: number
  skuCount?: number
  topParameters: { label: string, value: string }[]
  publishedSites?: string[]
}

export interface AiProductSpecCard {
  kind: 'product_spec'
  products: AiProductSpecCardItem[]
}

export interface AiWorkerCreatedSkillItem {
  id: string
  name: string
  title: string
  description: string
  tools: string[]
  isNew: boolean
}

export interface AiWorkerCreatedCard {
  kind: 'worker_created'
  action: 'created' | 'updated'
  worker: {
    id: string
    name: string
    username: string
    roleDesc: string
    modelName: string
    monthlyBudget: number | null
    enableCodeExec: boolean
    enableTaskOrchestration: boolean
    grantedPermissionCount: number
  }
  skills: AiWorkerCreatedSkillItem[]
}

export type AiTypedCard
  = | AiFileParseCard
    | AiSiteOpsCard
    | AiSitePreviewCard
    | AiOutboxHealthCard
    | AiProductSpecCard
    | AiWorkerCreatedCard

const TOOL_LABELS: Record<string, string> = {
  inspect_sites_ops: '巡检独立站群状态',
  trigger_domain_verify: '触发域名 DNS/TLS 探测',
  inspect_outbox_tasks: '巡检异步任务队列',
  precheck_and_preview_site: '执行发布联检与生成预览',
  publish_site_release: '冻结快照并发布站点上线',
  get_product_detail: '读取商品与动态规格详情',
  search_products: '检索商品主档',
  save_product_spu: '维护商品 SPU 与动态规格',
  save_product_sku: '维护 SKU 与变体规格',
  list_site_products: '查询站点上架商品',
  upsert_site_product_listing: '维护独立站商品上架',
  list_site_categories: '查询站点分类与对比参数',
  save_site_category: '维护站点分类与选购指南',
  manage_site_content: '维护独立站品牌与轮播内容',
  query_orders: '查询销售订单',
  lookup_customers: '查询客户联系人',
  lookup_inquiries: '查询询盘记录',
  lookup_prospects: '检索潜客线索证据',
  get_inquiry_full_context: '读取询盘全景上下文与 PIM 规格',
  research_buyer_company: '执行买家企业与公开官网背调',
  save_inquiry_ai_triage: '保存询盘 AI 分诊与首复邮件草稿',
  create_quote_draft_from_inquiry: '基于询盘预建报价单草稿',
  list_pending_crm_followups: '巡检待首复询盘与跟进待办',
  inspect_ai_blueprint_catalog: '盘点平台能力目录与员工技能库',
  upsert_ai_skill_package: '创建或更新 AI 技能包',
  provision_ai_worker: '铸造新 AI 员工并装载专属技能',
  run_script: '执行沙箱脚本',
  report_result: '提交任务结论',
}

/** 工具名称 → 中文友好展示名 */
export function getToolLabel(toolName: string): string {
  return TOOL_LABELS[toolName] ?? toolName
}

/** 生成工具调用入参简短摘要（供流式轨迹展示，≤ 80 字符） */
export function summarizeToolArgs(_toolName: string, args: Record<string, unknown>): string {
  const parts: string[] = []
  const priorityKeys = [
    'siteIdOrCode',
    'productIdOrSpuCode',
    'spuCode',
    'skuCode',
    'keyword',
    'inquiryNo',
    'taskType',
    'productSlug',
    'slug',
    'name',
    'title',
  ]
  for (const key of priorityKeys) {
    const val = args[key]
    if (typeof val === 'string' && val.trim())
      parts.push(val.trim())
  }
  if (args.abnormalOnly === true)
    parts.push('仅看异常')
  if (typeof args.isPublished === 'boolean')
    parts.push(args.isPublished ? '已上架' : '未上架')

  const joined = parts.join(' · ')
  return joined.length > 80 ? `${joined.slice(0, 77)}...` : joined
}

/** 将已解析附件元数据包装为 file_parse 业务卡片 */
export function buildAttachmentCard(att: AiParsedAttachmentVo): AiFileParseCard {
  return {
    kind: 'file_parse',
    id: att.id,
    attachmentId: att.id,
    fileName: att.fileName,
    mimeType: att.mimeType,
    size: att.size,
    fileKind: att.kind,
    summary: att.summary,
    ...(att.sheetNames !== undefined ? { sheetNames: att.sheetNames } : {}),
    ...(att.columns !== undefined ? { columns: att.columns } : {}),
    ...(att.rowCount !== undefined ? { rowCount: att.rowCount } : {}),
    ...(att.previewRows !== undefined ? { previewRows: att.previewRows } : {}),
    ...(att.pageCount !== undefined ? { pageCount: att.pageCount } : {}),
    ...(att.excerpt !== undefined ? { excerpt: att.excerpt } : {}),
    ...(att.width !== undefined ? { width: att.width } : {}),
    ...(att.height !== undefined ? { height: att.height } : {}),
    ...(att.previewDataUrl !== undefined ? { previewDataUrl: att.previewDataUrl } : {}),
  }
}

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null
}

function asStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : ''
}

function extractTopParameters(rawParams: unknown): { label: string, value: string }[] {
  if (!Array.isArray(rawParams))
    return []
  const result: { label: string, value: string }[] = []
  for (const item of rawParams) {
    if (result.length >= 4)
      break
    const obj = asObj(item)
    if (!obj)
      continue
    const nameMap = asObj(obj.name)
    const valMap = asObj(obj.value)
    const nameEn = asStr(nameMap?.en ?? obj.nameEn)
    const nameZh = asStr(nameMap?.['zh-CN'] ?? nameMap?.zh ?? obj.nameZh)
    const label = nameEn && nameZh && nameEn !== nameZh
      ? `${nameEn} / ${nameZh}`
      : (nameEn || nameZh)

    const valEn = asStr(valMap?.en ?? obj.valueEn)
    const valZh = asStr(valMap?.['zh-CN'] ?? valMap?.zh ?? obj.valueZh)
    const rawVal = valEn || valZh
    const unit = asStr(obj.unit)

    if (!label || !rawVal)
      continue
    const value = unit && !rawVal.toLowerCase().endsWith(unit.toLowerCase())
      ? `${rawVal} ${unit}`
      : rawVal
    result.push({ label, value })
  }
  return result
}

function mapRawProductToCardItem(
  prod: Record<string, unknown>,
  siteListings?: unknown[],
): AiProductSpecCardItem | null {
  const id = asStr(prod.id) || asStr(prod.productId) || asStr(prod.siteProductId)
  const spuCode = asStr(prod.spuCode)
  if (!id && !spuCode)
    return null

  const nameI18n = asObj(prod.nameI18n) ?? asObj(prod.title)
  const nameEn = asStr(prod.nameEn) || asStr(nameI18n?.en)
  const nameZh = asStr(prod.nameZh) || asStr(nameI18n?.['zh-CN']) || asStr(nameI18n?.zh)
  const brandName = asStr(prod.brandName) || null
  const material = asStr(prod.material) || null
  const status = typeof prod.status === 'number'
    ? prod.status
    : (prod.isPublished === false ? 0 : 1)

  const skus = Array.isArray(prod.skus) ? prod.skus : undefined
  const skuCount = typeof prod.skuCount === 'number'
    ? prod.skuCount
    : typeof prod.enabledSkuCount === 'number'
      ? prod.enabledSkuCount
      : skus?.length

  const topParameters = extractTopParameters(prod.parameters)

  const publishedSites: string[] = []
  if (Array.isArray(siteListings)) {
    for (const raw of siteListings) {
      const sp = asObj(raw)
      if (!sp || sp.isPublished === false)
        continue
      const siteCode = asStr(sp.siteCode) || asStr(sp.siteId).slice(0, 8)
      const siteSlug = asStr(sp.siteSlug)
      if (siteCode) {
        publishedSites.push(siteSlug ? `${siteCode} (/${siteSlug})` : siteCode)
      }
      else if (siteSlug) {
        publishedSites.push(`/${siteSlug}`)
      }
    }
  }

  return {
    id,
    spuCode,
    nameEn,
    nameZh,
    brandName,
    material,
    status,
    ...(skuCount !== undefined ? { skuCount } : {}),
    topParameters,
    ...(publishedSites.length > 0 ? { publishedSites } : {}),
  }
}

/** 从只读/预览工具执行结果中派生结构化类型卡片 */
export function extractCardsFromToolResult(
  toolName: string,
  output: Record<string, unknown>,
): AiTypedCard[] {
  if (output.ok === false)
    return []

  if (toolName === 'inspect_sites_ops') {
    if (!Array.isArray(output.sites))
      return []
    return [
      {
        kind: 'site_ops',
        summary: asObj(output.summary) ?? {},
        sites: output.sites.filter((s): s is Record<string, unknown> => Boolean(asObj(s))),
      },
    ]
  }

  if (toolName === 'precheck_and_preview_site') {
    const siteObj = asObj(output.site)
    const siteCode = asStr(siteObj?.code ?? output.siteCode)
    const siteName = asStr(siteObj?.name ?? output.siteName) || siteCode
    if (!siteCode && !siteName && output.passed === undefined)
      return []
    const primaryHostRaw = siteObj?.primaryHost ?? output.primaryHost
    const primaryHost = typeof primaryHostRaw === 'string' && primaryHostRaw.trim()
      ? primaryHostRaw.trim()
      : null
    const warnings = Array.isArray(output.warnings) ? output.warnings : []
    const blockingFailures = Array.isArray(output.blockingFailures) ? output.blockingFailures : []
    const rawExpires = output.previewExpiresAt
    const previewExpiresAt = rawExpires instanceof Date
      ? rawExpires.toISOString()
      : (typeof rawExpires === 'string' && rawExpires.trim() ? rawExpires.trim() : null)

    return [
      {
        kind: 'site_preview',
        siteCode,
        siteName,
        primaryHost,
        passed: Boolean(output.passed),
        blockingCount: typeof output.blockingCount === 'number' ? output.blockingCount : blockingFailures.length,
        warningCount: typeof output.warningCount === 'number' ? output.warningCount : warnings.length,
        warnings,
        blockingFailures,
        previewUrl: typeof output.previewUrl === 'string' && output.previewUrl.trim() ? output.previewUrl.trim() : null,
        previewExpiresAt,
      },
    ]
  }

  if (toolName === 'inspect_outbox_tasks') {
    const statusSummaryObj = asObj(output.statusSummary)
    if (!statusSummaryObj)
      return []
    const statusSummary: Record<string, number> = {}
    for (const [k, v] of Object.entries(statusSummaryObj)) {
      if (typeof v === 'number')
        statusSummary[k] = v
    }
    const rawRecent = Array.isArray(output.recentTasks)
      ? output.recentTasks
      : (Array.isArray(output.abnormalTasks) ? output.abnormalTasks : [])
    const abnormalTasks = rawRecent
      .filter((t): t is Record<string, unknown> => Boolean(asObj(t)))
      .slice(0, 6)

    return [
      {
        kind: 'outbox_health',
        statusSummary,
        abnormalTasks,
      },
    ]
  }

  if (toolName === 'get_product_detail') {
    const prod = asObj(output.product)
    if (!prod)
      return []
    const listings = Array.isArray(output.siteListings) ? output.siteListings : undefined
    const item = mapRawProductToCardItem(prod, listings)
    return item ? [{ kind: 'product_spec', products: [item] }] : []
  }

  if (toolName === 'search_products') {
    if (!Array.isArray(output.products))
      return []
    const products = output.products
      .slice(0, 8)
      .map(raw => asObj(raw))
      .filter((p): p is Record<string, unknown> => p !== null)
      .map(p => mapRawProductToCardItem(p))
      .filter((p): p is AiProductSpecCardItem => p !== null)
    return products.length > 0 ? [{ kind: 'product_spec', products }] : []
  }

  if (toolName === 'list_site_products') {
    if (!Array.isArray(output.items))
      return []
    const siteObj = asObj(output.site)
    const siteCode = asStr(siteObj?.code)
    const products = output.items
      .slice(0, 8)
      .map(raw => asObj(raw))
      .filter((sp): sp is Record<string, unknown> => sp !== null)
      .map((sp) => {
        const listing = sp.isPublished !== false && siteCode
          ? [{ siteCode, siteSlug: sp.siteSlug, isPublished: true }]
          : []
        return mapRawProductToCardItem(sp, listing)
      })
      .filter((p): p is AiProductSpecCardItem => p !== null)
    return products.length > 0 ? [{ kind: 'product_spec', products }] : []
  }

  if (toolName === 'provision_ai_worker') {
    const workerObj = asObj(output.worker)
    if (!workerObj)
      return []
    const workerId = asStr(workerObj.id)
    const workerName = asStr(workerObj.name)
    if (!workerId || !workerName)
      return []

    const rawSkills = Array.isArray(output.skills) ? output.skills : []
    const skills: AiWorkerCreatedSkillItem[] = rawSkills
      .map(s => asObj(s))
      .filter((s): s is Record<string, unknown> => s !== null)
      .map(s => ({
        id: asStr(s.id),
        name: asStr(s.name),
        title: asStr(s.title) || asStr(s.name),
        description: asStr(s.description),
        tools: Array.isArray(s.tools) ? s.tools.map(t => asStr(t)).filter(Boolean) : [],
        isNew: s.isNew !== false,
      }))

    return [
      {
        kind: 'worker_created',
        action: output.action === 'updated' ? 'updated' : 'created',
        worker: {
          id: workerId,
          name: workerName,
          username: asStr(workerObj.username),
          roleDesc: asStr(workerObj.roleDesc),
          modelName: asStr(workerObj.modelName) || 'deepseek-flash',
          monthlyBudget: typeof workerObj.monthlyBudget === 'number' ? workerObj.monthlyBudget : null,
          enableCodeExec: workerObj.enableCodeExec === true,
          enableTaskOrchestration: workerObj.enableTaskOrchestration === true,
          grantedPermissionCount: typeof workerObj.grantedPermissionCount === 'number'
            ? workerObj.grantedPermissionCount
            : 0,
        },
        skills,
      },
    ]
  }

  return []
}

/** 生成工具返回结果的简短可读摘要（80 字以内，供步骤轨迹展示） */
export function summarizeToolResult(
  toolName: string,
  output: Record<string, unknown>,
): string {
  const clamp = (s: string) => (s.length > 80 ? `${s.slice(0, 77)}...` : s)

  if (output.ok === false && typeof output.error === 'string' && output.error.trim())
    return clamp(`未通过：${output.error.trim()}`)
  if (typeof output.error === 'string' && output.error.trim() && !output.product)
    return clamp(output.error.trim())

  if (toolName === 'inspect_sites_ops') {
    const summary = asObj(output.summary)
    const sites = Array.isArray(output.sites) ? output.sites : []
    const total = typeof summary?.totalSites === 'number' ? summary.totalSites : sites.length
    const abnormal = typeof summary?.abnormalSites === 'number'
      ? summary.abnormalSites
      : sites.filter(s => asObj(s)?.isAbnormal === true).length
    return clamp(`巡检 ${total} 个站点（${abnormal} 异常）`)
  }

  if (toolName === 'precheck_and_preview_site') {
    const passed = Boolean(output.passed)
    const blocking = typeof output.blockingCount === 'number' ? output.blockingCount : 0
    const hasPreview = typeof output.previewUrl === 'string' && output.previewUrl.length > 0
    if (hasPreview) {
      return clamp(
        passed
          ? '联检通过，已生成 30 分钟草稿预览链接'
          : `存在 ${blocking} 项阻断，已生成 30 分钟草稿预览链接`,
      )
    }
    return clamp(passed ? '发布前安全联检通过' : `联检未通过（${blocking} 项阻断）`)
  }

  if (toolName === 'inspect_outbox_tasks') {
    const recent = Array.isArray(output.recentTasks) ? output.recentTasks : []
    return clamp(
      recent.length > 0
        ? `队列巡检完成（${recent.length} 条异常/待查任务）`
        : '队列巡检完成（0 异常）',
    )
  }

  if (toolName === 'get_product_detail') {
    const prod = asObj(output.product)
    const spu = asStr(prod?.spuCode)
    return clamp(prod ? `已读取商品 ${spu || '详情'} 与动态规格` : '未找到指定商品')
  }

  if (toolName === 'search_products') {
    const list = Array.isArray(output.products) ? output.products : []
    return clamp(`命中 ${list.length} 款商品`)
  }

  if (toolName === 'list_site_products') {
    const items = Array.isArray(output.items) ? output.items : []
    const total = typeof output.total === 'number' ? output.total : items.length
    return clamp(`站点共 ${total} 款商品（返回 ${items.length} 款）`)
  }

  if (toolName === 'list_site_categories') {
    const cats = Array.isArray(output.categories) ? output.categories : []
    return clamp(`查询到 ${cats.length} 个站点分类`)
  }

  if (toolName === 'query_orders') {
    const orders = Array.isArray(output.orders) ? output.orders : []
    return clamp(`命中 ${orders.length} 笔销售订单`)
  }

  if (toolName === 'lookup_customers') {
    const contacts = Array.isArray(output.contacts) ? output.contacts : []
    return clamp(`命中 ${contacts.length} 位客户联系人`)
  }

  if (toolName === 'lookup_inquiries') {
    const inq = asObj(output.inquiry)
    return clamp(inq ? `已定位询盘 ${asStr(inq.inquiryNo)}` : '未找到对应询盘')
  }

  if (toolName === 'lookup_prospects') {
    const ev = Array.isArray(output.evidence) ? output.evidence : []
    return clamp(`命中 ${ev.length} 条潜客线索`)
  }

  if (toolName === 'get_inquiry_full_context') {
    const inq = asObj(output.inquiry)
    return clamp(inq ? `已加载询盘 ${asStr(inq.inquiryNo)} 全景上下文` : '未找到指定询盘')
  }

  if (toolName === 'research_buyer_company') {
    const dom = asStr(output.domain)
    const web = asObj(output.websiteResearch)
    return clamp(
      web?.fetched === true
        ? `已完成域名 ${dom} 背调并提取官网摘要`
        : `已完成买家背调（${asStr(web?.skippedReason) || dom || '站内检索'}）`,
    )
  }

  if (toolName === 'save_inquiry_ai_triage') {
    return clamp(`已写入询盘 ${asStr(output.inquiryNo)} AI 预审与回复草稿`)
  }

  if (toolName === 'create_quote_draft_from_inquiry') {
    return clamp(`已预建草稿报价单 ${asStr(output.draftQuoteGroupNo) || asStr(output.draftQuoteId)}`)
  }

  if (toolName === 'list_pending_crm_followups') {
    const first = Array.isArray(output.pendingFirstReplies) ? output.pendingFirstReplies.length : 0
    const todos = Array.isArray(output.pendingTodos) ? output.pendingTodos.length : 0
    return clamp(`巡检完成（${first} 条待首复 · ${todos} 项待办）`)
  }

  if (toolName === 'inspect_ai_blueprint_catalog') {
    const workers = Array.isArray(output.existingWorkers) ? output.existingWorkers.length : 0
    const skills = Array.isArray(output.existingSkills) ? output.existingSkills.length : 0
    const tools = Array.isArray(output.availableTools) ? output.availableTools.length : 0
    return clamp(`盘点完成（现有 ${workers} 名员工 · ${skills} 个技能 · ${tools} 项可用工具）`)
  }

  if (toolName === 'upsert_ai_skill_package') {
    const sk = asObj(output.skill)
    return clamp(`技能「${asStr(sk?.title) || asStr(sk?.name)}」已${output.action === 'updated' ? '更新' : '创建'}`)
  }

  if (toolName === 'provision_ai_worker') {
    const w = asObj(output.worker)
    const sks = Array.isArray(output.skills) ? output.skills.length : 0
    return clamp(`AI 员工「${asStr(w?.name)}」已铸造就绪并装载 ${sks} 项技能`)
  }

  return '查证完成'
}
