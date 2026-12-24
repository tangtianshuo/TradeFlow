/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（cms）权限点代码注册表（共 14 项，接入方式见 docs/指南/新模块接入指南.md）
 */
import type { PermissionPoint } from '../system/permissions'

/**
 * cms 模块权限点常量：Controller 与业务校验统一引用常量而非裸字符串。
 */
export const CMS_PERMISSION_CODES = {
  TEMPLATE_QUERY: 'cms:template:query',
  TEMPLATE_CREATE: 'cms:template:create',
  TEMPLATE_UPDATE: 'cms:template:update',
  COLLECTION_QUERY: 'cms:collection:query',
  COLLECTION_CREATE: 'cms:collection:create',
  COLLECTION_UPDATE: 'cms:collection:update',
  SITE_QUERY: 'cms:site:query',
  SITE_CREATE: 'cms:site:create',
  SITE_UPDATE: 'cms:site:update',
  SITE_PREVIEW: 'cms:site:preview',
  SITE_PUBLISH: 'cms:site:publish',
  DOMAIN_MANAGE: 'cms:domain:manage',
  PAGE_QUERY: 'cms:page:query',
  PAGE_UPDATE: 'cms:page:update',
  CATEGORY_QUERY: 'cms:category:query',
  CATEGORY_MANAGE: 'cms:category:manage',
} as const

/** cms 模块注册名（权限串首段须与之相等，注册表启动期校验） */
export const CMS_MODULE_NAME = 'cms'

/** cms 模块全量权限点清单（16 项） */
export const CMS_PERMISSIONS: readonly PermissionPoint[] = [
  { code: CMS_PERMISSION_CODES.TEMPLATE_QUERY, label: '模板查询' },
  { code: CMS_PERMISSION_CODES.TEMPLATE_CREATE, label: '模板新增' },
  { code: CMS_PERMISSION_CODES.TEMPLATE_UPDATE, label: '模板修改与同步' },
  { code: CMS_PERMISSION_CODES.COLLECTION_QUERY, label: '产品集合查询' },
  { code: CMS_PERMISSION_CODES.COLLECTION_CREATE, label: '产品集合新增' },
  { code: CMS_PERMISSION_CODES.COLLECTION_UPDATE, label: '产品集合修改' },
  { code: CMS_PERMISSION_CODES.SITE_QUERY, label: '站点查询' },
  { code: CMS_PERMISSION_CODES.SITE_CREATE, label: '站点新增与批量建站' },
  { code: CMS_PERMISSION_CODES.SITE_UPDATE, label: '站点配置与启停' },
  { code: CMS_PERMISSION_CODES.SITE_PREVIEW, label: '站点草稿预览' },
  { code: CMS_PERMISSION_CODES.SITE_PUBLISH, label: '站点发布与回滚' },
  { code: CMS_PERMISSION_CODES.DOMAIN_MANAGE, label: '域名与证书探测管理' },
  { code: CMS_PERMISSION_CODES.PAGE_QUERY, label: '页面与区块查询' },
  { code: CMS_PERMISSION_CODES.PAGE_UPDATE, label: '页面与区块编辑' },
  { code: CMS_PERMISSION_CODES.CATEGORY_QUERY, label: '站点分类树查询' },
  { code: CMS_PERMISSION_CODES.CATEGORY_MANAGE, label: '站点分类树与商品分类维护' },
]
