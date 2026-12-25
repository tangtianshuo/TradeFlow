/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（pim）共享常量、状态码枚举与多语言数据结构定义
 */

/** 多语言文本映射（P0 要求并验证 en 与 zh-CN） */
export type I18nText = Record<string, string>

/** 产品级有序技术参数项 */
export interface ProductParameterItem {
  name: I18nText
  value: I18nText
  unit?: string
}

/** 站点商品单品双语 FAQ 项 */
export interface SiteProductFaqItem {
  question: I18nText
  answer: I18nText
}

/** 素材实体关联类型 */
export const PIM_MEDIA_ENTITY_TYPE = {
  PRODUCT: 'product',
  SKU: 'sku',
  SITE_PRODUCT: 'site_product',
  SITE_CATEGORY: 'site_category',
} as const

export type PimMediaEntityType = (typeof PIM_MEDIA_ENTITY_TYPE)[keyof typeof PIM_MEDIA_ENTITY_TYPE]

/** 素材业务角色 */
export const PIM_MEDIA_ROLE = {
  COVER: 'cover',
  GALLERY: 'gallery',
  DOCUMENT: 'document',
} as const

export type PimMediaRole = (typeof PIM_MEDIA_ROLE)[keyof typeof PIM_MEDIA_ROLE]

/** 站点商品外链类型 */
export const PIM_EXTERNAL_LINK_KIND = {
  PRODUCT: 'product',
  STORE: 'store',
} as const

export type PimExternalLinkKind = (typeof PIM_EXTERNAL_LINK_KIND)[keyof typeof PIM_EXTERNAL_LINK_KIND]

/** 站点 SEO 覆写结构 */
export interface SiteSeoI18n {
  title?: I18nText
  description?: I18nText
  keywords?: I18nText
  slug?: I18nText
  [key: string]: unknown
}

/** 类目状态：0=停用，1=启用 */
export const PIM_CATEGORY_STATUS = {
  DISABLED: 0,
  ENABLED: 1,
} as const

export type PimCategoryStatus = (typeof PIM_CATEGORY_STATUS)[keyof typeof PIM_CATEGORY_STATUS]

/** 产品状态：0=草稿，1=在售，2=停用 */
export const PIM_PRODUCT_STATUS = {
  DRAFT: 0,
  ACTIVE: 1,
  DISABLED: 2,
} as const

export type PimProductStatus = (typeof PIM_PRODUCT_STATUS)[keyof typeof PIM_PRODUCT_STATUS]

/** SKU 状态：0=草稿，1=在售，2=停用 */
export const PIM_SKU_STATUS = {
  DRAFT: 0,
  ACTIVE: 1,
  DISABLED: 2,
} as const

export type PimSkuStatus = (typeof PIM_SKU_STATUS)[keyof typeof PIM_SKU_STATUS]

/** SKU 历史编码别名类型：1=历史改码留存，2=人工绑定外部别名 */
export const PIM_ALIAS_TYPE = {
  RENAME_HISTORY: 1,
  EXTERNAL_MAPPING: 2,
} as const

export type PimAliasType = (typeof PIM_ALIAS_TYPE)[keyof typeof PIM_ALIAS_TYPE]

/** 导入批次状态：0=预检中，1=预检完成，2=导入中，3=已完成，4=部分成功，5=失败 */
export const PIM_IMPORT_BATCH_STATUS = {
  PRECHECKING: 0,
  PRECHECKED: 1,
  IMPORTING: 2,
  COMPLETED: 3,
  PARTIAL_SUCCESS: 4,
  FAILED: 5,
} as const

export type PimImportBatchStatus
  = (typeof PIM_IMPORT_BATCH_STATUS)[keyof typeof PIM_IMPORT_BATCH_STATUS]

/** 导入行预检动作：1=CREATE，2=UPDATE，3=SKIP，4=ERROR */
export const PIM_IMPORT_ACTION = {
  CREATE: 1,
  UPDATE: 2,
  SKIP: 3,
  ERROR: 4,
} as const

export type PimImportAction = (typeof PIM_IMPORT_ACTION)[keyof typeof PIM_IMPORT_ACTION]

/** 导入行执行结果状态：0=未执行，1=成功，2=失败 */
export const PIM_IMPORT_RESULT_STATUS = {
  PENDING: 0,
  SUCCEEDED: 1,
  FAILED: 2,
} as const

export type PimImportResultStatus
  = (typeof PIM_IMPORT_RESULT_STATUS)[keyof typeof PIM_IMPORT_RESULT_STATUS]

/** 图片转存任务状态：0=待处理，1=处理中，2=成功，3=失败 */
export const PIM_MEDIA_TASK_STATUS = {
  PENDING: 0,
  PROCESSING: 1,
  SUCCEEDED: 2,
  FAILED: 3,
} as const

export type PimMediaTaskStatus
  = (typeof PIM_MEDIA_TASK_STATUS)[keyof typeof PIM_MEDIA_TASK_STATUS]

/** Outbox 图片拉取任务类型 */
export const PIM_MEDIA_FETCH_TASK_TYPE = 'pim.media.fetch'

/** 私有导入文件存储前缀 */
export const PIM_IMPORTS_STORAGE_PREFIX = 'private/pim/imports'

/** 公开产品图集存储前缀 */
export const PIM_MEDIA_STORAGE_PREFIX = 'public/shared/pim'
