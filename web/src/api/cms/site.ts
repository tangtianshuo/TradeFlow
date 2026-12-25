/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（CMS）站点运维总览、域名与 DNS/TLS 探测、批量建站续跑、草稿预览与发布回滚接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** 站点状态：0=草稿，1=启用已发布，2=已停用 */
export const CMS_SITE_STATUS = {
  DRAFT: 0,
  ACTIVE: 1,
  DISABLED: 2,
} as const

export type CmsSiteStatus = (typeof CMS_SITE_STATUS)[keyof typeof CMS_SITE_STATUS]

export interface CmsStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

export const CMS_SITE_STATUS_OPTIONS: readonly { value: CmsSiteStatus; label: string }[] = [
  { value: CMS_SITE_STATUS.DRAFT, label: '草稿' },
  { value: CMS_SITE_STATUS.ACTIVE, label: '已启用' },
  { value: CMS_SITE_STATUS.DISABLED, label: '已停用' },
]

export function getCmsSiteStatusMeta(status: number | undefined): CmsStatusMeta {
  switch (status) {
    case CMS_SITE_STATUS.DRAFT:
      return { label: '草稿', tagType: 'info' }
    case CMS_SITE_STATUS.ACTIVE:
      return { label: '已启用', tagType: 'success' }
    case CMS_SITE_STATUS.DISABLED:
      return { label: '已停用', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** DNS 解析状态：0=待验证，1=已验证，2=解析异常 */
export const CMS_DNS_STATUS = {
  PENDING: 0,
  VERIFIED: 1,
  ERROR: 2,
} as const

export function getCmsDnsStatusMeta(status: number | undefined): CmsStatusMeta {
  switch (status) {
    case CMS_DNS_STATUS.PENDING:
      return { label: '待验证', tagType: 'info' }
    case CMS_DNS_STATUS.VERIFIED:
      return { label: '已验证', tagType: 'success' }
    case CMS_DNS_STATUS.ERROR:
      return { label: '解析异常', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** TLS 证书状态：0=未签发，1=有效，2=即将到期，3=异常 */
export const CMS_TLS_STATUS = {
  UNISSUED: 0,
  VALID: 1,
  EXPIRING: 2,
  ERROR: 3,
} as const

export function getCmsTlsStatusMeta(status: number | undefined): CmsStatusMeta {
  switch (status) {
    case CMS_TLS_STATUS.UNISSUED:
      return { label: '未签发', tagType: 'info' }
    case CMS_TLS_STATUS.VALID:
      return { label: '证书有效', tagType: 'success' }
    case CMS_TLS_STATUS.EXPIRING:
      return { label: '即将到期', tagType: 'warning' }
    case CMS_TLS_STATUS.ERROR:
      return { label: '证书异常', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 批量建站批次状态：0=处理中，1=全部成功，2=部分成功，3=全部失败 */
export const CMS_PROVISION_BATCH_STATUS = {
  PROCESSING: 0,
  SUCCEEDED: 1,
  PARTIAL: 2,
  FAILED: 3,
} as const

export function getProvisionBatchStatusMeta(status: number | undefined): CmsStatusMeta {
  switch (status) {
    case CMS_PROVISION_BATCH_STATUS.PROCESSING:
      return { label: '处理中', tagType: 'primary' }
    case CMS_PROVISION_BATCH_STATUS.SUCCEEDED:
      return { label: '全部成功', tagType: 'success' }
    case CMS_PROVISION_BATCH_STATUS.PARTIAL:
      return { label: '部分成功', tagType: 'warning' }
    case CMS_PROVISION_BATCH_STATUS.FAILED:
      return { label: '全部失败', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 批量建站子项状态：0=待执行，1=成功，2=失败 */
export const CMS_PROVISION_ITEM_STATUS = {
  PENDING: 0,
  SUCCEEDED: 1,
  FAILED: 2,
} as const

export function getProvisionItemStatusMeta(status: number | undefined): CmsStatusMeta {
  switch (status) {
    case CMS_PROVISION_ITEM_STATUS.PENDING:
      return { label: '待执行', tagType: 'info' }
    case CMS_PROVISION_ITEM_STATUS.SUCCEEDED:
      return { label: '已成功', tagType: 'success' }
    case CMS_PROVISION_ITEM_STATUS.FAILED:
      return { label: '失败', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 发布版本状态：0=发布中，1=已生效，2=已被新版替代，3=发布失败 */
export const CMS_RELEASE_STATUS = {
  PUBLISHING: 0,
  ACTIVE: 1,
  REPLACED: 2,
  FAILED: 3,
} as const

export function getReleaseStatusMeta(status: number | undefined): CmsStatusMeta {
  switch (status) {
    case CMS_RELEASE_STATUS.PUBLISHING:
      return { label: '发布中', tagType: 'primary' }
    case CMS_RELEASE_STATUS.ACTIVE:
      return { label: '当前生效', tagType: 'success' }
    case CMS_RELEASE_STATUS.REPLACED:
      return { label: '历史快照', tagType: 'info' }
    case CMS_RELEASE_STATUS.FAILED:
      return { label: '发布失败', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 归一化域名（去除首尾空格、协议头与端口并转小写） */
export function normalizeDomainHost(rawHost: string): string {
  const trimmed = rawHost.trim().toLowerCase()
  const withoutProtocol = trimmed.replace(/^https?:\/\//, '').split('/')[0] ?? ''
  return withoutProtocol.replace(/:\d+$/, '')
}

/** 判断发布前联检是否允许执行发布（无阻断项） */
export function isPublishPrecheckReady(
  result: CmsPublishPrecheckResultVO | null | undefined,
): boolean {
  return Boolean(result && result.passed && (result.blockingFailures?.length ?? 0) === 0)
}

/** 解析站点已绑定的主域（优先 primaryDomain，其次从 domains 中查找 isPrimary） */
export function resolveSitePrimaryDomain(
  site: Pick<CmsSiteVO, 'primaryDomain' | 'domains'> | null | undefined,
): CmsSiteDomainVO | null {
  if (!site) {
    return null
  }
  return site.primaryDomain ?? site.domains?.find(d => d.isPrimary) ?? null
}

/** 生成幂等批量建站客户端批次键 */
export function generateClientBatchKey(prefix = 'batch'): string {
  const now = new Date()
  const ts = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('')
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}-${ts}-${rand}`
}

export interface CmsSiteDomainVO {
  id: string
  siteId: string
  host: string
  isPrimary: boolean
  dnsStatus: number
  tlsStatus: number
  tlsExpiresAt: number | null
  lastCheckedAt: number | null
  lastCheckError: string | null
  createTime: number
}

export interface CmsSiteHeroSlideConfig {
  enabled: boolean
  imageUrl: string | null
  imageFilename?: string | null
  imageWidth?: number | null
  imageHeight?: number | null
  imageAltI18n?: Record<string, string>
  categorySlug?: string | null
  categoryNameI18n?: Record<string, string>
  titleI18n: Record<string, string>
  descriptionI18n: Record<string, string>
}

export interface CmsSiteVO {
  id: string
  code: string
  name: string
  templateId: string | null
  syncedTemplateVersion: number
  defaultCollectionId: string | null
  locales: string[]
  defaultLocale: string
  urlLocaleMode?: 'prefix' | 'query'
  siteConfig?: {
    trustedDomains?: string[]
    autoReceipt?: boolean
    heroSlides?: CmsSiteHeroSlideConfig[]
    shopConfig?: { enabled?: boolean; label?: string; url?: string }
    oemConfig?: { label?: string; details?: string }
    [key: string]: unknown
  }
  themeConfig: Record<string, unknown>
  contactConfig: Record<string, unknown>
  navigationI18n: Record<string, unknown>
  seoDefaultsI18n: Record<string, unknown>
  publishedReleaseId: string | null
  publishedAt: number | null
  status: CmsSiteStatus
  primaryHost?: string | null
  primaryDomain?: CmsSiteDomainVO | null
  domains?: CmsSiteDomainVO[]
  hasAlert?: boolean
  alertReasons?: string[]
  createTime: number
  updateTime?: number
}

export interface CmsSiteOverviewSummaryVO {
  totalSites: number
  activeSites: number
  draftSites: number
  disabledSites: number
  dnsAbnormalSites: number
  tlsAlertSites: number
  missingPrimarySites: number
}

export interface CmsSiteOverviewItemVO {
  site: CmsSiteVO
  primaryDomain: CmsSiteDomainVO | null
  domains: CmsSiteDomainVO[]
  hasPrimaryDomain: boolean
  hasDnsAlert: boolean
  hasTlsAlert: boolean
  isAbnormal: boolean
}

export interface CmsSiteOverviewVO {
  summary: CmsSiteOverviewSummaryVO
  list: CmsSiteOverviewItemVO[]
  total: number
}

export interface CmsSitePageParam extends Partial<PageParam> {
  keyword?: string
  status?: CmsSiteStatus
}

export interface CmsSiteOverviewQueryParam extends CmsSitePageParam {
  dnsStatus?: number
  tlsStatus?: number
  abnormalOnly?: boolean
}

export interface CmsSiteCreateData {
  code: string
  name: string
  templateId?: string | null
  defaultCollectionId?: string | null
  locales: string[]
  defaultLocale: string
  urlLocaleMode?: 'prefix' | 'query'
  siteConfig?: Record<string, unknown>
  primaryHost?: string
  themeConfig?: Record<string, unknown>
  contactConfig?: Record<string, unknown>
  navigationI18n?: Record<string, unknown>
  seoDefaultsI18n?: Record<string, unknown>
}

export interface CmsSiteUpdateData {
  name?: string
  templateId?: string | null
  defaultCollectionId?: string | null
  locales?: string[]
  defaultLocale?: string
  urlLocaleMode?: 'prefix' | 'query'
  siteConfig?: Record<string, unknown>
  themeConfig?: Record<string, unknown>
  contactConfig?: Record<string, unknown>
  navigationI18n?: Record<string, unknown>
  seoDefaultsI18n?: Record<string, unknown>
}

export interface CmsSiteDomainAddData {
  host: string
  isPrimary: boolean
}

export interface CmsProvisionSiteInput {
  siteCode: string
  siteName: string
  primaryHost: string
  defaultLocale?: string
}

export interface CmsProvisionBatchCreateData {
  clientBatchKey: string
  templateId: string
  collectionId?: string | null
  locales: string[]
  sites: CmsProvisionSiteInput[]
}

export interface CmsProvisionItemVO {
  id: string
  batchId: string
  siteCode: string
  primaryHost: string
  inputPayload: Record<string, unknown>
  createdSiteId: string | null
  status: number
  errorMessage: string | null
}

export interface CmsProvisionBatchVO {
  id: string
  clientBatchKey: string
  templateId: string
  collectionId: string | null
  locales: string[]
  status: number
  totalCount: number
  successCount: number
  failedCount: number
  items: CmsProvisionItemVO[]
  createTime: number
}

export interface CmsProvisionRetryData {
  overrides?: {
    itemId: string
    siteCode?: string
    primaryHost?: string
  }[]
}

export interface CmsPreviewTokenVO {
  id: string
  siteId: string
  token: string
  previewUrl?: string
  expiresAt: number
  revokedAt: number | null
  createTime: number
}

export interface CmsPublishPrecheckItemVO {
  key: string
  label: string
  passed: boolean
  blocking: boolean
  message: string
  details?: Record<string, unknown>
}

export interface CmsPublishPrecheckResultVO {
  siteId: string
  passed: boolean
  blockingFailures: CmsPublishPrecheckItemVO[]
  warnings: CmsPublishPrecheckItemVO[]
  items: CmsPublishPrecheckItemVO[]
}

export interface CmsPublishPrecheckData {
  skipMailRouteCheck?: boolean
}

export interface CmsPublishSiteData {
  releaseNote?: string
  skipMailRouteCheck?: boolean
}

export interface CmsPublishReleaseVO {
  id: string
  siteId: string
  versionNo: number
  releaseNote: string | null
  rollbackFromReleaseId: string | null
  status: number
  errorMessage: string | null
  publishedAt: number | null
  createTime: number
}

export interface CmsPublishTriggerResultVO {
  release: CmsPublishReleaseVO
  outboxTaskId: string
  idempotencyKey: string
}

/** 分页查询站点列表 */
export async function getSitePageApi(
  params: CmsSitePageParam,
): Promise<PageResult<CmsSiteVO>> {
  const { data } = await http.get<PageResult<CmsSiteVO>>('/cms/sites', { params })
  return data
}

/** 获取站群运维总览 */
export async function getSiteOverviewApi(
  params?: CmsSiteOverviewQueryParam,
): Promise<CmsSiteOverviewVO> {
  const { data } = await http.get<CmsSiteOverviewVO>('/cms/sites/overview', { params })
  return data!
}

/** 获取单站详情（含域名与证书状态） */
export async function getSiteDetailApi(id: string): Promise<CmsSiteVO> {
  const { data } = await http.get<CmsSiteVO>(`/cms/sites/${id}`)
  return data!
}

/** 创建单站 */
export async function createSiteApi(payload: CmsSiteCreateData): Promise<string> {
  const { data } = await http.post<string>('/cms/sites', payload)
  return data!
}

/** 更新站点配置 */
export async function updateSiteApi(
  id: string,
  payload: CmsSiteUpdateData,
): Promise<void> {
  await http.put<null>(`/cms/sites/${id}`, payload)
}

/** 启用 / 停用站点 */
export async function updateSiteStatusApi(
  id: string,
  status: CmsSiteStatus,
): Promise<void> {
  await http.put<null>(`/cms/sites/${id}/status`, { status })
}

/** 绑定主域或别名域 */
export async function addSiteDomainApi(
  siteId: string,
  payload: CmsSiteDomainAddData,
): Promise<CmsSiteDomainVO> {
  const { data } = await http.post<CmsSiteDomainVO>(`/cms/sites/${siteId}/domains`, payload)
  return data!
}

/** 解绑域名 */
export async function deleteSiteDomainApi(
  siteId: string,
  domainId: string,
): Promise<void> {
  await http.delete<null>(`/cms/sites/${siteId}/domains/${domainId}`)
}

/** 手动触发 DNS 与 TLS 状态探测 */
export async function verifySiteDomainApi(
  siteId: string,
  domainId: string,
): Promise<CmsSiteDomainVO> {
  const { data } = await http.post<CmsSiteDomainVO>(
    `/cms/sites/${siteId}/domains/${domainId}/verify`,
  )
  return data!
}

/** 幂等批量建站（相同 clientBatchKey 幂等返回） */
export async function createProvisionBatchApi(
  payload: CmsProvisionBatchCreateData,
): Promise<CmsProvisionBatchVO> {
  const { data } = await http.post<CmsProvisionBatchVO>('/cms/provision-batches', payload)
  return data!
}

/** 查询批量建站批次明细 */
export async function getProvisionBatchApi(id: string): Promise<CmsProvisionBatchVO> {
  const { data } = await http.get<CmsProvisionBatchVO>(`/cms/provision-batches/${id}`)
  return data!
}

/** 仅续跑失败站点子项（支持修正失败参数后重放） */
export async function retryProvisionBatchFailedApi(
  id: string,
  payload: CmsProvisionRetryData = {},
): Promise<CmsProvisionBatchVO> {
  const { data } = await http.post<CmsProvisionBatchVO>(
    `/cms/provision-batches/${id}/retry-failed`,
    payload,
  )
  return data!
}

/** 生成短期草稿预览令牌 */
export async function createPreviewTokenApi(
  siteId: string,
  ttlMinutes = 30,
): Promise<CmsPreviewTokenVO> {
  const { data } = await http.post<CmsPreviewTokenVO>(
    `/cms/sites/${siteId}/preview-tokens`,
    { ttlMinutes },
  )
  return data!
}

/** 手动撤销预览令牌 */
export async function revokePreviewTokenApi(tokenId: string): Promise<void> {
  await http.delete<null>(`/cms/preview-tokens/${tokenId}`)
}

/** 执行发布前联检并返回逐项检查结果 */
export async function precheckPublishSiteApi(
  siteId: string,
  payload: CmsPublishPrecheckData = {},
): Promise<CmsPublishPrecheckResultVO> {
  const { data } = await http.post<CmsPublishPrecheckResultVO>(
    `/cms/sites/${siteId}/publish/precheck`,
    payload,
  )
  return data!
}

/** 冻结不可变快照并发布站点 */
export async function publishSiteApi(
  siteId: string,
  payload: CmsPublishSiteData = {},
): Promise<CmsPublishTriggerResultVO> {
  const { data } = await http.post<CmsPublishTriggerResultVO>(
    `/cms/sites/${siteId}/publish`,
    payload,
  )
  return data!
}

/** 查看站点发布历史列表 */
export async function getSiteReleasesApi(siteId: string): Promise<CmsPublishReleaseVO[]> {
  const { data } = await http.get<CmsPublishReleaseVO[]>(`/cms/sites/${siteId}/releases`)
  return data!
}

/** 一键回滚至历史发布版本 */
export async function rollbackSiteReleaseApi(
  siteId: string,
  releaseId: string,
  releaseNote?: string,
): Promise<CmsPublishTriggerResultVO> {
  const { data } = await http.post<CmsPublishTriggerResultVO>(
    `/cms/sites/${siteId}/releases/${releaseId}/rollback`,
    releaseNote ? { releaseNote } : undefined,
  )
  return data!
}
