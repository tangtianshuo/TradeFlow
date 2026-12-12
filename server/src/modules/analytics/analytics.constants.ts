/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板（analytics）共享常量：口径参数、观察窗口上限、零哨兵维度键与快照任务契约
 */

/** 经营看板本位币（order 模块接入前仅作展示口径占位，金额指标以成交与成本源数据落地为准） */
export const ANALYTICS_BASE_CURRENCY = 'CNY'

/** 默认统计时区（企业看板基准时区，与前端 ANALYTICS_TIMEZONE_OPTIONS 首选项一致） */
export const ANALYTICS_DEFAULT_TIMEZONE = 'Asia/Shanghai'

/** 看板查询区间跨度上限（天）：实时聚合保护阈值，超出直接拒绝 */
export const ANALYTICS_MAX_QUERY_RANGE_DAYS = 366

/** 快照重算区间跨度上限（天）：手工触发重算的单次覆盖窗口 */
export const ANALYTICS_MAX_REBUILD_RANGE_DAYS = 92

/** 未指定日期时的默认观察窗口（天，含首尾） */
export const ANALYTICS_DEFAULT_WINDOW_DAYS = 30

/** TLS 证书「即将到期」判定窗口（天），与 cms 模块 14 天临期口径互补的健康面板观测窗口 */
export const ANALYTICS_CERT_EXPIRING_WINDOW_DAYS = 30

/** GSC 页面聚合右栏单次返回条数上限（按曝光倒序截取） */
export const ANALYTICS_GSC_PAGE_LIMIT = 20

/** 快照维度零哨兵键：owner 维度无归属（未分配/站级汇总）时统一落零哨兵，保证唯一索引简洁跨平台 */
export const ANALYTICS_SNAPSHOT_OWNER_SENTINEL = '00000000-0000-0000-0000-000000000000'

/** 未归因询盘的显式未知渠道键（左栏来源分布含显式「未知」分组，分母口径不漂移） */
export const ANALYTICS_CHANNEL_UNKNOWN = 'unknown'

/** 快照渠道默认值（快照表 source_channel 列默认，与未知渠道键同义） */
export const ANALYTICS_SNAPSHOT_DEFAULT_CHANNEL = 'unknown'

/**
 * Outbox 异步任务契约（设计 §7）：
 * Worker 侧处理器需在 worker 模块登记（本模块不改 worker.module.ts，处理器接入由后续编排统一落位）；
 * 重算接口当前为同步聚合落表，此契约供后续定时快照任务复用。
 */
export const ANALYTICS_OUTBOX_TASKS = {
  SNAPSHOT_DAILY: 'analytics.snapshot.daily',
} as const

/** 快照任务连接键：同一时刻仅允许一条快照任务占用 */
export const ANALYTICS_SNAPSHOT_CONNECTION_KEY = 'analytics:snapshot'

/** 快照任务幂等键前缀：analytics:snap:{statDate}:{batchTag} */
export const ANALYTICS_SNAPSHOT_IDEMPOTENCY_PREFIX = 'analytics:snap'

/** 买家询盘可核实主来源的兜底渠道键（询盘 source_type 无 UTM 快照时的归组键 → 中文标签） */
export const ANALYTICS_BUYER_SOURCE_LABELS: Record<string, string> = {
  site_form: '独立站表单',
  mail: '站点邮箱',
  manual: '销售手工登记',
  [ANALYTICS_CHANNEL_UNKNOWN]: '未知来源',
}
