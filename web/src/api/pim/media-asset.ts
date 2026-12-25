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
