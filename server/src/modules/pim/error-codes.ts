/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（pim）错误码常量表（模块段 003，300100000 ~ 300500001）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * pim 模块（模块段 003）分域错误码。
 *
 * 子域划分：001 类目 / 002 产品 / 003 SKU 与版本 / 004 导入与图片 / 005 站点上架。
 */
export const PimErrorCode = {
  // ===== 子域 001：类目 =====
  /** 产品类目不存在 */
  CATEGORY_NOT_EXISTS: new ErrorCode(300100000, '产品类目不存在'),
  /** 类目编码已存在 */
  CATEGORY_CODE_DUPLICATE: new ErrorCode(300100001, '类目编码已存在'),
  /** 上级类目设置不正确（含成环） */
  CATEGORY_PARENT_INVALID: new ErrorCode(300100002, '上级类目设置不正确（含成环）'),
  /** 类目下存在子类目或商品，不允许删除 */
  CATEGORY_IN_USE: new ErrorCode(300100003, '类目下存在子类目或商品，不允许删除'),

  // ===== 子域 002：产品 =====
  /** 产品不存在 */
  PRODUCT_NOT_EXISTS: new ErrorCode(300200000, '产品不存在'),
  /** 产品编码已存在 */
  PRODUCT_SPU_DUPLICATE: new ErrorCode(300200001, '产品编码已存在'),

  // ===== 子域 003：SKU 与版本 =====
  /** SKU 不存在 */
  SKU_NOT_EXISTS: new ErrorCode(300300000, 'SKU 不存在'),
  /** SKU 编码或历史别名已存在 */
  SKU_CODE_DUPLICATE: new ErrorCode(300300001, 'SKU 编码或历史别名已存在'),
  /** SKU 版本快照不存在 */
  SKU_VERSION_NOT_EXISTS: new ErrorCode(300300002, 'SKU 版本快照不存在'),
  /** 已停用 SKU 不允许加入新选品 */
  SKU_DISABLED_FORBIDDEN: new ErrorCode(300300003, '已停用 SKU 不允许加入新选品'),

  // ===== 子域 004：导入与图片 =====
  /** 导入批次不存在 */
  IMPORT_BATCH_NOT_EXISTS: new ErrorCode(300400000, '导入批次不存在'),
  /** 当前导入批次状态不允许执行 */
  IMPORT_BATCH_STATUS_INVALID: new ErrorCode(300400001, '当前导入批次状态不允许执行'),
  /** 导入文件格式不受支持或内容为空 */
  IMPORT_FILE_INVALID: new ErrorCode(300400002, '导入文件格式不受支持或内容为空'),
  /** 图片转存任务不存在 */
  MEDIA_TASK_NOT_EXISTS: new ErrorCode(300400003, '图片转存任务不存在'),
  /** 仅失败状态的图片任务允许手动重试 */
  MEDIA_TASK_RETRY_INVALID: new ErrorCode(300400004, '仅失败状态的图片任务允许手动重试'),
  /** 素材资产不存在 */
  MEDIA_ASSET_NOT_EXISTS: new ErrorCode(300400005, '素材资产不存在'),

  // ===== 子域 005：站点上架 =====
  /** 站点上架记录不存在 */
  SITE_PRODUCT_NOT_EXISTS: new ErrorCode(300500000, '站点上架记录不存在'),
  /** 该站点下商品 URL 标识已存在 */
  SITE_PRODUCT_SLUG_DUPLICATE: new ErrorCode(300500001, '该站点下商品 URL 标识已存在'),
  /** 白名单 SKU 不属于当前产品或已停用 */
  SITE_PRODUCT_SKU_INVALID: new ErrorCode(300500002, '白名单 SKU 不属于当前产品或已停用'),
  /** 外链域名未在站点信任白名单中 */
  EXTERNAL_LINK_DOMAIN_UNTRUSTED: new ErrorCode(300500003, '外链域名未在站点信任白名单中'),
  /** 未授权或跨站素材禁止公开引用 */
  MEDIA_ASSET_PUBLIC_FORBIDDEN: new ErrorCode(300500004, '未授权或跨站素材禁止公开引用'),
  /** 站点商品外链不存在 */
  EXTERNAL_LINK_NOT_EXISTS: new ErrorCode(300500005, '站点商品外链不存在'),
} as const
