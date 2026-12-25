/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 商品中心（PIM）统一素材资产与有序绑定接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'
import type { I18nTextMap } from '@/api/pim/category'

export interface PimMediaAssetVO {
  id: string
  siteId: string | null
  storageKey: string
  sha256: string
  mimeType: string
  fileSize: string
  originalFilename: string | null
  legacyPublicPath: string | null
  altI18n: I18nTextMap
  isPublic: boolean
  locale: string | null
  version: string | null
  createTime: number
}

export interface QueryMediaAssetParam extends Partial<PageParam> {
  siteId?: string
  isPublic?: boolean
}

export interface CreateMediaAssetData {
  siteId?: string | null
  storageKey: string
  sha256: string
  mimeType: string
  fileSize?: string
  originalFilename?: string | null
  legacyPublicPath?: string | null
  altI18n?: I18nTextMap
  isPublic?: boolean
  locale?: string | null
  version?: string | null
}

/** 分页查询素材资产 */
export async function getMediaAssetPageApi(
  params: QueryMediaAssetParam,
): Promise<PageResult<PimMediaAssetVO>> {
  const { data } = await http.get<PageResult<PimMediaAssetVO>>('/pim/media-assets', { params })
  return data
}

/** 登记素材资产 */
export async function createMediaAssetApi(
  payload: CreateMediaAssetData,
): Promise<PimMediaAssetVO> {
  const { data } = await http.post<PimMediaAssetVO>('/pim/media-assets', payload)
  return data!
}

export interface UploadMediaAssetOptions {
  siteId?: string | null
  isPublic?: boolean
  altEn?: string
  altZh?: string
  locale?: string
  version?: string
}

/** 浏览器直传图片/PDF 至 S3 并按 SHA-256 幂等登记素材资产 */
export async function uploadMediaAssetApi(
  file: File,
  options: UploadMediaAssetOptions = {},
): Promise<PimMediaAssetVO> {
  const formData = new FormData()
  formData.append('file', file)
  if (options.siteId) {
    formData.append('siteId', options.siteId)
  }
  formData.append('isPublic', String(options.isPublic ?? true))
  if (options.altEn?.trim()) {
    formData.append('altEn', options.altEn.trim())
  }
  if (options.altZh?.trim()) {
    formData.append('altZh', options.altZh.trim())
  }
  if (options.locale?.trim()) {
    formData.append('locale', options.locale.trim())
  }
  if (options.version?.trim()) {
    formData.append('version', options.version.trim())
  }
  const { data } = await http.post<PimMediaAssetVO>('/pim/media-assets/upload', formData)
  return data!
}

export type PimMediaEntityType = 'product' | 'sku' | 'site_product'
export type PimMediaRole = 'cover' | 'gallery' | 'document'

/** 查询实体已绑定的有序素材列表 */
export async function listEntityMediaApi(params: {
  entityType: PimMediaEntityType
  entityId: string
  mediaRole: PimMediaRole
  siteId?: string
}): Promise<PimMediaAssetVO[]> {
  const { data } = await http.get<PimMediaAssetVO[]>('/pim/media-assets/bindings', { params })
  return data ?? []
}

/** 绑定并排序实体图集 / 封面 / PDF 文档 */
export async function bindEntityMediaApi(payload: {
  entityType: PimMediaEntityType
  entityId: string
  mediaRole: PimMediaRole
  assetIds: string[]
  siteId?: string
}): Promise<void> {
  await http.put<unknown>('/pim/media-assets/bindings', payload)
}

/** 获取已公开授权素材在管理后台与前台通用的预览/访问相对路径 */
export function getMediaAssetPublicUrl(asset: Pick<PimMediaAssetVO, 'id' | 'isPublic'>): string | null {
  if (!asset.isPublic) {
    return null
  }
  return `/api/public/storefront/assets/${asset.id}`
}

export function formatMediaFileSize(rawBytes: string | number | null | undefined): string {
  const bytes = Number(rawBytes ?? 0)
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '-'
  }
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
