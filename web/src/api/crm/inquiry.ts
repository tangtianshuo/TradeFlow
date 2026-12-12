/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（CRM）询盘管理、认领改派、有效性判定与三层匹配裁决接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

export interface CrmInquiryStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

/** 询盘来源：1=独立站表单，2=站点邮箱，3=销售手工登记 */
export const CRM_INQUIRY_SOURCE_TYPE = {
  FORM: 1,
  MAIL: 2,
  MANUAL: 3,
} as const

export type CrmInquirySourceType =
  (typeof CRM_INQUIRY_SOURCE_TYPE)[keyof typeof CRM_INQUIRY_SOURCE_TYPE]

export const CRM_INQUIRY_SOURCE_OPTIONS: readonly { value: CrmInquirySourceType, label: string }[] = [
  { value: CRM_INQUIRY_SOURCE_TYPE.FORM, label: '独立站表单' },
  { value: CRM_INQUIRY_SOURCE_TYPE.MAIL, label: '站点邮箱' },
  { value: CRM_INQUIRY_SOURCE_TYPE.MANUAL, label: '手工登记' },
]

export function getInquirySourceMeta(sourceType: number | undefined): CrmInquiryStatusMeta {
  switch (sourceType) {
    case CRM_INQUIRY_SOURCE_TYPE.FORM:
      return { label: '独立站表单', tagType: 'primary' }
    case CRM_INQUIRY_SOURCE_TYPE.MAIL:
      return { label: '站点邮箱', tagType: 'success' }
    case CRM_INQUIRY_SOURCE_TYPE.MANUAL:
      return { label: '手工登记', tagType: 'info' }
    default:
      return { label: sourceType === undefined ? '-' : `未知(${sourceType})`, tagType: 'info' }
  }
}

/** 分配状态：0=待分配，1=待接单，2=已接单，3=待裁决 */
export const CRM_INQUIRY_ASSIGNMENT_STATUS = {
  UNASSIGNED: 0,
  PENDING_ACCEPT: 1,
  ACCEPTED: 2,
  DISPUTED: 3,
} as const

export type CrmInquiryAssignmentStatus =
  (typeof CRM_INQUIRY_ASSIGNMENT_STATUS)[keyof typeof CRM_INQUIRY_ASSIGNMENT_STATUS]

export const CRM_INQUIRY_ASSIGNMENT_OPTIONS: readonly {
  value: CrmInquiryAssignmentStatus
  label: string
}[] = [
  { value: CRM_INQUIRY_ASSIGNMENT_STATUS.UNASSIGNED, label: '待分配/公海' },
  { value: CRM_INQUIRY_ASSIGNMENT_STATUS.PENDING_ACCEPT, label: '待接单' },
  { value: CRM_INQUIRY_ASSIGNMENT_STATUS.ACCEPTED, label: '已接单' },
  { value: CRM_INQUIRY_ASSIGNMENT_STATUS.DISPUTED, label: '待裁决' },
]

export function getAssignmentStatusMeta(status: number | undefined): CrmInquiryStatusMeta {
  switch (status) {
    case CRM_INQUIRY_ASSIGNMENT_STATUS.UNASSIGNED:
      return { label: '待分配/公海', tagType: 'info' }
    case CRM_INQUIRY_ASSIGNMENT_STATUS.PENDING_ACCEPT:
      return { label: '待接单', tagType: 'warning' }
    case CRM_INQUIRY_ASSIGNMENT_STATUS.ACCEPTED:
      return { label: '已接单', tagType: 'success' }
    case CRM_INQUIRY_ASSIGNMENT_STATUS.DISPUTED:
      return { label: '待裁决', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 有效性状态：0=待判定，1=有效，2=无效，3=重复 */
export const CRM_INQUIRY_VALIDITY_STATUS = {
  PENDING: 0,
  VALID: 1,
  INVALID: 2,
  DUPLICATE: 3,
} as const

export type CrmInquiryValidityStatus =
  (typeof CRM_INQUIRY_VALIDITY_STATUS)[keyof typeof CRM_INQUIRY_VALIDITY_STATUS]

export const CRM_INQUIRY_VALIDITY_OPTIONS: readonly {
  value: CrmInquiryValidityStatus
  label: string
}[] = [
  { value: CRM_INQUIRY_VALIDITY_STATUS.PENDING, label: '待判定' },
  { value: CRM_INQUIRY_VALIDITY_STATUS.VALID, label: '有效' },
  { value: CRM_INQUIRY_VALIDITY_STATUS.INVALID, label: '无效垃圾' },
  { value: CRM_INQUIRY_VALIDITY_STATUS.DUPLICATE, label: '重复' },
]

export function getValidityStatusMeta(status: number | undefined): CrmInquiryStatusMeta {
  switch (status) {
    case CRM_INQUIRY_VALIDITY_STATUS.PENDING:
      return { label: '待判定', tagType: 'info' }
    case CRM_INQUIRY_VALIDITY_STATUS.VALID:
      return { label: '有效', tagType: 'success' }
    case CRM_INQUIRY_VALIDITY_STATUS.INVALID:
      return { label: '无效垃圾', tagType: 'danger' }
    case CRM_INQUIRY_VALIDITY_STATUS.DUPLICATE:
      return { label: '重复', tagType: 'warning' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 附件扫描状态：0=待扫描，1=安全，2=隔离 */
export const CRM_ATTACHMENT_SCAN_STATUS = {
  PENDING: 0,
  SAFE: 1,
  QUARANTINED: 2,
} as const

export type CrmAttachmentScanStatus =
  (typeof CRM_ATTACHMENT_SCAN_STATUS)[keyof typeof CRM_ATTACHMENT_SCAN_STATUS]

export function getAttachmentScanStatusMeta(status: number | undefined): CrmInquiryStatusMeta {
  switch (status) {
    case CRM_ATTACHMENT_SCAN_STATUS.PENDING:
      return { label: '待扫描', tagType: 'warning' }
    case CRM_ATTACHMENT_SCAN_STATUS.SAFE:
      return { label: '安全', tagType: 'success' }
    case CRM_ATTACHMENT_SCAN_STATUS.QUARANTINED:
      return { label: '已隔离', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 匹配审核类型：1=共享邮箱/身份歧义，2=跨站撞单争议 */
export const CRM_MATCH_REVIEW_TYPE = {
  IDENTITY_AMBIGUITY: 1,
  CROSS_SITE_CONFLICT: 2,
} as const

export type CrmMatchReviewType =
  (typeof CRM_MATCH_REVIEW_TYPE)[keyof typeof CRM_MATCH_REVIEW_TYPE]

export function getMatchReviewTypeMeta(reviewType: number | undefined): CrmInquiryStatusMeta {
  switch (reviewType) {
    case CRM_MATCH_REVIEW_TYPE.IDENTITY_AMBIGUITY:
      return { label: '身份歧义', tagType: 'warning' }
    case CRM_MATCH_REVIEW_TYPE.CROSS_SITE_CONFLICT:
      return { label: '跨站撞单争议', tagType: 'danger' }
    default:
      return { label: reviewType === undefined ? '-' : `未知(${reviewType})`, tagType: 'info' }
  }
}

/** 匹配审核状态：0=待裁决，1=已归并，2=已建新 */
export const CRM_MATCH_REVIEW_STATUS = {
  PENDING: 0,
  MERGED: 1,
  CREATED_NEW: 2,
} as const

export type CrmMatchReviewStatus =
  (typeof CRM_MATCH_REVIEW_STATUS)[keyof typeof CRM_MATCH_REVIEW_STATUS]

export function getMatchReviewStatusMeta(status: number | undefined): CrmInquiryStatusMeta {
  switch (status) {
    case CRM_MATCH_REVIEW_STATUS.PENDING:
      return { label: '待裁决', tagType: 'warning' }
    case CRM_MATCH_REVIEW_STATUS.MERGED:
      return { label: '已归并', tagType: 'success' }
    case CRM_MATCH_REVIEW_STATUS.CREATED_NEW:
      return { label: '已建新', tagType: 'primary' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 判断询盘是否可认领（待分配或待接单） */
export function canClaimInquiry(assignmentStatus: number): boolean {
  return (
    assignmentStatus === CRM_INQUIRY_ASSIGNMENT_STATUS.UNASSIGNED
    || assignmentStatus === CRM_INQUIRY_ASSIGNMENT_STATUS.PENDING_ACCEPT
  )
}

/** 判断附件是否允许下载（仅安全扫描通过允许下载） */
export function canDownloadInquiryAttachment(scanStatus: number): boolean {
  return scanStatus === CRM_ATTACHMENT_SCAN_STATUS.SAFE
}

/** 拼装私有附件受控下载链接 */
export function buildPrivateStorageDownloadUrl(storageKey: string, filename?: string): string {
  const params = new URLSearchParams({ key: storageKey })
  if (filename?.trim()) {
    params.set('filename', filename.trim())
  }
  return `/api/system/storage/download?${params.toString()}`
}

export interface CrmInquiryItemVO {
  id: string
  inquiryId: string
  productId: string | null
  skuId: string | null
  skuVersionId: string | null
  skuCodeSnapshot: string | null
  productNameSnapshot: string
  specSnapshot: Record<string, unknown> | null
  quantity: number | string | null
  unit: string | null
  customRequirement: string | null
}

export interface CrmInquiryAttachmentVO {
  id: string
  inquiryId: string
  siteId: string
  fileName: string
  storageKey: string
  mimeType: string | null
  fileSize: number | null
  scanStatus: CrmAttachmentScanStatus
}

export interface CrmInquiryVO {
  id: string
  inquiryNo: string
  siteId: string
  siteName?: string | null
  sourceType: CrmInquirySourceType
  submissionKey: string | null
  accountId: string | null
  accountName?: string | null
  contactId: string | null
  contactName?: string | null
  contactEmail?: string | null
  opportunityId: string | null
  oppNo?: string | null
  ownerId: string | null
  ownerName?: string | null
  assignmentStatus: CrmInquiryAssignmentStatus
  validityStatus: CrmInquiryValidityStatus
  invalidReason: string | null
  locale: string
  messageBody: string | null
  sourceSnapshot: Record<string, unknown>
  sourceMailMessageId: string | null
  acceptDeadlineAt: number | null
  firstReplyDeadlineAt: number | null
  acceptedAt: number | null
  receivedAt: number
  items?: CrmInquiryItemVO[]
  attachments?: CrmInquiryAttachmentVO[]
  matchReviewId?: string | null
  crossSiteConflictNotice?: string | null
  createTime: number
}

export interface CrmInquiryPageParam extends Partial<PageParam> {
  keyword?: string
  siteId?: string
  sourceType?: CrmInquirySourceType
  assignmentStatus?: CrmInquiryAssignmentStatus
  validityStatus?: CrmInquiryValidityStatus
  ownerId?: string
}

export interface CrmInquiryManualItemInput {
  skuCode?: string
  productName: string
  quantity?: number
  unit?: string
  customRequirement?: string
}

export interface CrmInquiryCreateData {
  siteId: string
  companyName?: string
  contactName: string
  contactEmail?: string
  contactPhone?: string
  countryCode?: string
  locale?: string
  title?: string
  messageBody: string
  items?: CrmInquiryManualItemInput[]
}

export interface CrmInquiryReassignData {
  ownerId: string
  reason?: string
}

export interface CrmInquiryValidityData {
  validityStatus: CrmInquiryValidityStatus
  invalidReason?: string
}

export interface CrmMatchReviewCandidateVO {
  accountId: string | null
  accountNo?: string | null
  companyName: string | null
  ownerId?: string | null
  ownerName?: string | null
  siteId?: string | null
  siteName?: string | null
  contactId?: string | null
  contactName?: string | null
  contactEmail?: string | null
  isMasked?: boolean
}

export interface CrmMatchReviewVO {
  id: string
  inquiryId: string
  inquiryNo?: string | null
  siteId?: string | null
  siteName?: string | null
  reviewType: CrmMatchReviewType
  candidateAccountIds: string[]
  candidateContactIds: string[]
  candidates?: CrmMatchReviewCandidateVO[]
  status: CrmMatchReviewStatus
  resolvedBy: string | null
  resolvedAt: number | null
  decisionNote: string | null
  createTime: number
}

export interface CrmMatchReviewPageParam extends Partial<PageParam> {
  status?: CrmMatchReviewStatus
  reviewType?: CrmMatchReviewType
  siteId?: string
}

export interface CrmMatchReviewResolveData {
  action: 'MERGE' | 'CREATE_NEW'
  targetAccountId?: string
  targetContactId?: string
  targetOpportunityId?: string
  ownerId?: string
  decisionNote: string
}

/** 分页查询询盘列表 */
export async function getInquiryPageApi(
  params: CrmInquiryPageParam,
): Promise<PageResult<CrmInquiryVO>> {
  const { data } = await http.get<PageResult<CrmInquiryVO>>('/crm/inquiries', { params })
  return data
}

/** 获取询盘详情 */
export async function getInquiryDetailApi(id: string): Promise<CrmInquiryVO> {
  const { data } = await http.get<CrmInquiryVO>(`/crm/inquiries/${id}`)
  return data!
}

/** 手工登记线下真实询盘 */
export async function createManualInquiryApi(
  payload: CrmInquiryCreateData,
): Promise<CrmInquiryVO> {
  const { data } = await http.post<CrmInquiryVO>('/crm/inquiries', payload)
  return data!
}

/** 原子认领公海/待接单询盘 */
export async function claimInquiryApi(id: string): Promise<void> {
  await http.post<null>(`/crm/inquiries/${id}/claim`)
}

/** 主管改派询盘与开放待办 */
export async function reassignInquiryApi(
  id: string,
  payload: CrmInquiryReassignData,
): Promise<void> {
  await http.post<null>(`/crm/inquiries/${id}/reassign`, payload)
}

/** 标记询盘有效性（有效/无效/重复） */
export async function updateInquiryValidityApi(
  id: string,
  payload: CrmInquiryValidityData,
): Promise<void> {
  await http.put<null>(`/crm/inquiries/${id}/validity`, payload)
}

/** 分页查询去重匹配与跨站争议审核队列 */
export async function getMatchReviewPageApi(
  params: CrmMatchReviewPageParam,
): Promise<PageResult<CrmMatchReviewVO>> {
  const { data } = await http.get<PageResult<CrmMatchReviewVO>>('/crm/match-reviews', { params })
  return data
}

/** 裁决身份歧义/跨站撞单 */
export async function resolveMatchReviewApi(
  id: string,
  payload: CrmMatchReviewResolveData,
): Promise<void> {
  await http.post<null>(`/crm/match-reviews/${id}/resolve`, payload)
}

/** 携带鉴权头流式下载私有询盘附件 */
export async function downloadPrivateAttachmentApi(
  storageKey: string,
  filename?: string,
): Promise<Blob> {
  const response = await http.get<Blob>('/system/storage/download', {
    params: {
      key: storageKey,
      ...(filename ? { filename } : {}),
    },
    responseType: 'blob',
  })
  return response.data
}
