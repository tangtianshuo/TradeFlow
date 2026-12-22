/*
 * 作者: Harley-xk
 * 创建: 2026-09-28
 *
 * 描述: 权限点展示辅助：按权限串的域段分组（角色分配权限弹窗的分组勾选数据整形）
 */
import type { PermissionPointVO } from '@/api/system/permission'

/** 权限分组（无父子级联，组内平铺勾选） */
export interface PermissionGroup {
  /** 域标识（权限串第二段，如 user） */
  domain: string
  /** 域中文名（纯展示映射，未登记的域原样展示） */
  label: string
  /** 域下权限点（保持注册表顺序） */
  points: PermissionPointVO[]
}

/** 域标识 → 中文名（与后端权限注册表的登记顺序对应；新模块接入时在此登记，见新模块接入指南第 7 步） */
const DOMAIN_LABELS: Record<string, string> = {
  user: '用户管理',
  role: '角色管理',
  dict: '字典管理',
  config: '参数设置',
  dept: '部门管理',
  post: '岗位管理',
  'operate-log': '操作日志',
  'login-log': '登录日志',
  storage: '文件存储',
  outbox: '异步任务',
  product: '商品管理',
  category: '产品类目',
  sku: 'SKU 与版本',
  import: '批量导入',
  media: '图片队列',
  'site-product': '站点选品',
  template: '站点模板',
  collection: '产品集合',
  site: '独立站点',
  domain: '域名与证书',
  page: '页面与区块',
  campaign: '推广归因',
  ai: 'AI 文案草稿',
  gsc: 'GSC 监测',
  board: '获客看板',
  account: '客户主档',
  inquiry: '询盘受理',
  opportunity: '采购商机',
  routing: '分单规则',
  sla: '工作日历 SLA',
  handover: '离职交接',
  'after-sales': '售后回访',
  recommendation: '定向推荐',
  mailbox: '物理邮箱',
  route: '收件路由',
  message: '邮件线程',
  channel: '通知渠道',
  inapp: '站内通知',
  quote: '多版本报价',
  order: '销售订单',
  fulfillment: '分批履约',
  document: '外贸单证',
  payment: '应收与回款',
  cost: '订单成本',
  dashboard: '经营看板',
  profit: '毛利查看',
  snapshot: '看板快照',
  worker: 'AI 员工卡',
  task: 'AI 任务',
  approval: 'AI 审批',
  credential: 'AI 凭据',
}

/** 按权限串域段分组（code 形如 system:user:query，第二段为域） */
export function groupPermissions(points: PermissionPointVO[]): PermissionGroup[] {
  const groupMap = new Map<string, PermissionGroup>()
  for (const point of points) {
    const segments = point.code.split(':')
    const domain = segments.length >= 2 ? segments[1] : point.code
    let group = groupMap.get(domain)
    if (!group) {
      group = { domain, label: DOMAIN_LABELS[domain] ?? domain, points: [] }
      groupMap.set(domain, group)
    }
    group.points.push(point)
  }
  return [...groupMap.values()]
}
