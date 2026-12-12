import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { http } from '@/api/http'
import { formatI18nText } from '@/api/pim/category'
import {
  PIM_IMPORT_BATCH_STATUS,
  PIM_MEDIA_TASK_STATUS,
  buildAutoColumnMapping,
  canCommitImportBatch,
  canRetryMediaTask,
  commitImportApi,
  getImportRowActionMeta,
  retryMediaTaskApi,
} from '@/api/pim/import'
import {
  PIM_ITEM_STATUS,
  formatReferencePrice,
  getPimItemStatusMeta,
  getSkuVersionsApi,
  isSkuSelectableForSite,
  renameSkuCodeApi,
} from '@/api/pim/product'
import { batchAssignSiteProductsApi } from '@/api/pim/site-product'

vi.mock('element-plus', () => ({ ElMessage: { error: vi.fn() } }))

function mockOkAdapter(payload: unknown = { ok: true }) {
  const calls: InternalAxiosRequestConfig[] = []
  http.defaults.adapter = async (config) => {
    calls.push(config)
    return {
      data: { code: 0, data: payload },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  return calls
}

describe('PIM 商品中心业务规则与工具函数', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('多语言文本应按优先语种与兜底规则返回', () => {
    expect(formatI18nText({ en: 'CNC Lathe', 'zh-CN': '数控车床' }, 'zh-CN')).toBe('数控车床')
    expect(formatI18nText({ en: 'CNC Lathe' }, 'zh-CN')).toBe('CNC Lathe')
    expect(formatI18nText(null)).toBe('-')
  })

  it('停用态 SKU 禁止加入站点新选品，参考价格式化保留两位小数', () => {
    expect(isSkuSelectableForSite(PIM_ITEM_STATUS.ACTIVE)).toBe(true)
    expect(isSkuSelectableForSite(PIM_ITEM_STATUS.DRAFT)).toBe(true)
    expect(isSkuSelectableForSite(PIM_ITEM_STATUS.DISABLED)).toBe(false)

    expect(formatReferencePrice('1299.5', 'USD')).toBe('USD 1299.50')
    expect(formatReferencePrice(null)).toBe('-')
    expect(getPimItemStatusMeta(PIM_ITEM_STATUS.ACTIVE).label).toBe('在售')
    expect(getPimItemStatusMeta(99).label).toBe('未知(99)')
  })

  it('表格导入自动列映射支持常见中英文表头并校验执行条件', () => {
    const mapping = buildAutoColumnMapping(['SKU编码', 'English Name', '产品名称', '单价', '图片链接'])
    expect(mapping).toEqual({
      skuCode: 'SKU编码',
      nameEn: 'English Name',
      nameZh: '产品名称',
      referencePrice: '单价',
      imageUrls: '图片链接',
    })

    expect(
      canCommitImportBatch(
        { status: PIM_IMPORT_BATCH_STATUS.PRECHECKED, errorCount: 2, createCount: 3, updateCount: 0 },
        false,
      ),
    ).toBe(false)
    expect(
      canCommitImportBatch(
        { status: PIM_IMPORT_BATCH_STATUS.PRECHECKED, errorCount: 2, createCount: 3, updateCount: 0 },
        true,
      ),
    ).toBe(true)
    expect(
      canCommitImportBatch(
        { status: PIM_IMPORT_BATCH_STATUS.PRECHECKED, errorCount: 0, createCount: 0, updateCount: 0 },
        false,
      ),
    ).toBe(false)
  })

  it('仅失败状态图片任务允许人工重试，预检行动作元数据准确', () => {
    expect(canRetryMediaTask(PIM_MEDIA_TASK_STATUS.FAILED)).toBe(true)
    expect(canRetryMediaTask(PIM_MEDIA_TASK_STATUS.PENDING)).toBe(false)
    expect(canRetryMediaTask(PIM_MEDIA_TASK_STATUS.SUCCEEDED)).toBe(false)
    expect(getImportRowActionMeta(4).tagType).toBe('danger')
  })

  it('SKU 改码、版本查询、导入确认、图片重试与站点分配请求契约正确', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter([])

    await renameSkuCodeApi('sku-1', { newSkuCode: 'SKU-NEW', reason: '规范编码' })
    await getSkuVersionsApi('sku-1')
    await commitImportApi('batch-1', { skipErrors: true })
    await retryMediaTaskApi('media-1')
    await batchAssignSiteProductsApi({ siteId: 'site-1', productIds: ['p-1', 'p-2'], isPublished: true })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'POST /pim/skus/sku-1/rename-code',
      'GET /pim/skus/sku-1/versions',
      'POST /pim/imports/batch-1/commit',
      'POST /pim/media-tasks/media-1/retry',
      'POST /pim/site-products/batch-assign',
    ])
  })
})
