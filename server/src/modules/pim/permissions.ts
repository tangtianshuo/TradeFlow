/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（pim）权限点代码注册表（共 17 项，接入方式见 docs/指南/新模块接入指南.md）
 */
import type { PermissionPoint } from '../system/permissions'

/**
 * pim 模块权限点常量：Controller 与业务校验统一引用常量而非裸字符串。
 */
export const PIM_PERMISSION_CODES = {
  CATEGORY_QUERY: 'pim:category:query',
  CATEGORY_CREATE: 'pim:category:create',
  CATEGORY_UPDATE: 'pim:category:update',
  CATEGORY_DELETE: 'pim:category:delete',
  PRODUCT_QUERY: 'pim:product:query',
  PRODUCT_CREATE: 'pim:product:create',
  PRODUCT_UPDATE: 'pim:product:update',
  PRODUCT_DELETE: 'pim:product:delete',
  SKU_QUERY: 'pim:sku:query',
  SKU_CREATE: 'pim:sku:create',
  SKU_UPDATE: 'pim:sku:update',
  IMPORT_QUERY: 'pim:import:query',
  IMPORT_EXECUTE: 'pim:import:execute',
  MEDIA_QUERY: 'pim:media:query',
  MEDIA_RETRY: 'pim:media:retry',
  MEDIA_MANAGE: 'pim:media:manage',
  SITE_PRODUCT_QUERY: 'pim:site-product:query',
  SITE_PRODUCT_UPDATE: 'pim:site-product:update',
  EXTERNAL_LINK_MANAGE: 'pim:external-link:manage',
} as const

/** pim 模块注册名（权限串首段须与之相等，注册表启动期校验） */
export const PIM_MODULE_NAME = 'pim'

/** pim 模块全量权限点清单（19 项） */
export const PIM_PERMISSIONS: readonly PermissionPoint[] = [
  { code: PIM_PERMISSION_CODES.CATEGORY_QUERY, label: '类目查询' },
  { code: PIM_PERMISSION_CODES.CATEGORY_CREATE, label: '类目新增' },
  { code: PIM_PERMISSION_CODES.CATEGORY_UPDATE, label: '类目修改' },
  { code: PIM_PERMISSION_CODES.CATEGORY_DELETE, label: '类目删除' },
  { code: PIM_PERMISSION_CODES.PRODUCT_QUERY, label: '产品查询' },
  { code: PIM_PERMISSION_CODES.PRODUCT_CREATE, label: '产品新增' },
  { code: PIM_PERMISSION_CODES.PRODUCT_UPDATE, label: '产品修改' },
  { code: PIM_PERMISSION_CODES.PRODUCT_DELETE, label: '产品删除' },
  { code: PIM_PERMISSION_CODES.SKU_QUERY, label: 'SKU 查询' },
  { code: PIM_PERMISSION_CODES.SKU_CREATE, label: 'SKU 新增' },
  { code: PIM_PERMISSION_CODES.SKU_UPDATE, label: 'SKU 修改' },
  { code: PIM_PERMISSION_CODES.IMPORT_QUERY, label: '导入记录查询' },
  { code: PIM_PERMISSION_CODES.IMPORT_EXECUTE, label: '表格导入执行' },
  { code: PIM_PERMISSION_CODES.MEDIA_QUERY, label: '图片任务查询' },
  { code: PIM_PERMISSION_CODES.MEDIA_RETRY, label: '图片任务重试' },
  { code: PIM_PERMISSION_CODES.MEDIA_MANAGE, label: '素材资产与公开授权维护' },
  { code: PIM_PERMISSION_CODES.SITE_PRODUCT_QUERY, label: '站点商品查询' },
  { code: PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE, label: '站点商品上下架与覆写' },
  { code: PIM_PERMISSION_CODES.EXTERNAL_LINK_MANAGE, label: '站点商品外链维护' },
]
