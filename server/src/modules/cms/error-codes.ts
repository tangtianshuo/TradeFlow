/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（cms）错误码常量表（模块段 004，400100000 ~ 400400003）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * cms 模块（模块段 004）分域错误码。
 *
 * 子域划分：001 模板与集合 / 002 站点与域名 / 003 批建与页面 / 004 预览与发布。
 */
export const CmsErrorCode = {
  // ===== 子域 001：模板与集合 =====
  /** 站点模板不存在 */
  TEMPLATE_NOT_EXISTS: new ErrorCode(400100000, '站点模板不存在'),
  /** 模板编码已存在 */
  TEMPLATE_CODE_DUPLICATE: new ErrorCode(400100001, '模板编码已存在'),
  /** 产品集合不存在 */
  COLLECTION_NOT_EXISTS: new ErrorCode(400100002, '产品集合不存在'),

  // ===== 子域 002：站点与域名 =====
  /** 站点不存在 */
  SITE_NOT_EXISTS: new ErrorCode(400200000, '站点不存在'),
  /** 站点编码已存在 */
  SITE_CODE_DUPLICATE: new ErrorCode(400200001, '站点编码已存在'),
  /** 该域名已被其他站点占用 */
  DOMAIN_HOST_DUPLICATE: new ErrorCode(400200002, '该域名已被其他站点占用'),
  /** 站点仅允许配置一个主域 */
  DOMAIN_PRIMARY_CONFLICT: new ErrorCode(400200003, '站点仅允许配置一个主域'),
  /** 站点发布前必须配置有效主域 */
  DOMAIN_PRIMARY_REQUIRED: new ErrorCode(400200004, '站点发布前必须配置有效主域'),

  // ===== 子域 003：批建与页面 =====
  /** 批量建站批次不存在 */
  PROVISION_BATCH_NOT_EXISTS: new ErrorCode(400300000, '批量建站批次不存在'),
  /** 站点页面不存在 */
  PAGE_NOT_EXISTS: new ErrorCode(400300001, '站点页面不存在'),
  /** 该站点下页面路径已存在 */
  PAGE_SLUG_DUPLICATE: new ErrorCode(400300002, '该站点下页面路径已存在'),
  /** 站点分类不存在 */
  SITE_CATEGORY_NOT_EXISTS: new ErrorCode(400300003, '站点分类不存在'),
  /** 该站点下分类路径标识已存在 */
  SITE_CATEGORY_SLUG_DUPLICATE: new ErrorCode(400300004, '该站点下分类路径标识已存在'),
  /** 站点分类上级设置不正确（跨站或成环） */
  SITE_CATEGORY_PARENT_INVALID: new ErrorCode(400300005, '站点分类上级设置不正确（跨站或成环）'),
  /** 站点分类仍被子分类或商品引用，禁止删除或停用 */
  SITE_CATEGORY_IN_USE: new ErrorCode(400300006, '站点分类仍被子分类或商品引用，禁止删除或停用'),

  // ===== 子域 004：预览与发布 =====
  /** 预览令牌无效或已过期 */
  PREVIEW_TOKEN_INVALID: new ErrorCode(400400000, '预览令牌无效或已过期'),
  /** 发布前联检未通过 */
  PUBLISH_PRECHECK_FAILED: new ErrorCode(400400001, '发布前联检未通过'),
  /** 发布版本快照不存在 */
  RELEASE_NOT_EXISTS: new ErrorCode(400400002, '发布版本快照不存在'),
  /** 站点已停用，禁止公开发布或预览 */
  SITE_DISABLED_FORBIDDEN: new ErrorCode(400400003, '站点已停用，禁止公开发布或预览'),
  /** 请求站点标识与受控域名不匹配 */
  STOREFRONT_HOST_MISMATCH: new ErrorCode(400400004, '请求站点标识与受控域名不匹配'),
} as const
