/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板共享常量：数据源准入清单（唯一权威）、拉取纪律阈值、占位实体名单与维度枚举
 */

/** 看板数据源准入清单配置项 */
export interface BoardSourceConfig {
  /** 平台 dataset code，查询前解析为来源 UUID */
  sourceCode: string
  /** 国别码（市场维度由来源映射推导，不信任平台 country 字段——审计实测 buyer_country 三源全空） */
  countryLabel: string
  /** 国别中文展示名 */
  countryName: string
  /** 准入前人工审定的许可（页脚展示兜底；逐页 meta.license 为准） */
  license: string
  /** 拉取开关；false 仅在 sources 健康接口展示 */
  enabled: boolean
  /** 试点标注（美源预留） */
  pilot?: boolean
}

/**
 * 看板数据源准入清单（唯一权威；getDatasets() 仅用于运行时健康校验与来源健康接口展示）。
 *
 * code 实测回填（2026-12-20 平台冒烟，getDatasets() 共 4 个 dataset）：
 * ocp-de-bmi / ocp-gb-cf / ocp-gb-fts / us-usaspending。
 * 希腊（Diavgis）与荷兰源平台暂未入库，无对应 code，先置 enabled:false 待平台入库后实测回填放行。
 */
export const BOARD_SOURCES: readonly BoardSourceConfig[] = [
  { sourceCode: 'ocp-gb-fts', countryLabel: 'GB', countryName: '英国', license: 'OGL 3.0', enabled: true },
  { sourceCode: 'ocp-gb-cf', countryLabel: 'GB', countryName: '英国', license: 'OGL', enabled: true },
  { sourceCode: 'ocp-de-bmi', countryLabel: 'DE', countryName: '德国', license: 'CC0 1.0', enabled: true },
  { sourceCode: 'gr-diavgis', countryLabel: 'GR', countryName: '希腊', license: 'CC BY 4.0', enabled: false }, // 平台暂无对应 dataset，code 待实测回填
  { sourceCode: 'nl-tender', countryLabel: 'NL', countryName: '荷兰', license: 'CC0', enabled: false }, // 平台暂无对应 dataset，code 待实测回填
  { sourceCode: 'us-usaspending', countryLabel: 'US', countryName: '美国', license: '公有领域', enabled: false, pilot: true }, // 实测仅 144 行，进图必误导，V1 不拉取
]

/** 授标环来源码哨兵：searchAwards 契约无 sourceId，授标拉取恒全源进行，落库行 source_code 恒 'ALL' */
export const BOARD_AWARDS_SOURCE_CODE = 'ALL'

/** 授标环 connectionKey（与流程环 board-sync:{sourceCode} 分键，跨键并行互不阻塞） */
export const BOARD_AWARDS_CONNECTION_KEY = 'board-sync:awards'

/** 同步窗口缺省跨度：滚动 12 自然月 */
export const BOARD_SYNC_WINDOW_MONTHS = 12

/** 每月片拉取上限（防御死循环；德源单月峰值约 500 页，800 留余量） */
export const MAX_PAGES_PER_SLICE = 800

/** 429 等待上限：resetAt 超过此时长放弃本片（交 cron 次日自愈） */
export const RATE_LIMIT_MAX_WAIT_MS = 10 * 60_000

/** 同片内 429 短等待重试上限（resetAt 缺失时按等待上限休眠，防死循环兜底） */
export const RATE_LIMIT_MAX_WAITS_PER_SLICE = 3

/** 同任务内月片并发度缺省（控制瞬时配额压力，env BOARD_SYNC_SLICE_CONCURRENCY 可覆盖） */
export const SLICE_CONCURRENCY = 3

/** 月片并发度可配置上限（防御误配大并发击穿平台配额） */
export const SLICE_CONCURRENCY_MAX = 8

/** 分页大小（平台硬上限 100） */
export const BOARD_FETCH_PAGE_SIZE = 100

/** 健康判定滞后阈值：最近同步距今超过 48h 视为滞后 */
export const BOARD_HEALTH_STALE_MS = 48 * 60 * 60 * 1000

/**
 * 占位实体名单（不区分大小写等值匹配）；trim 后空串与纯符号（无任何字母数字）一律视为占位。
 * 审计实测：natural person 33,694 行（19.6%）+ '---' 77 + 空串 33，不过滤则希腊源污染 1/5 榜单。
 */
export const BOARD_PLACEHOLDER_SUPPLIER_NAMES = ['natural person', '---'] as const

/** 买方 / 供应商聚合榜单每聚合器截尾上限（查询出参再按 limit ≤ 100 截） */
export const BOARD_TOP_ENTITY_LIMIT = 500

/** 品类每桶保留的完整原码样本数（钻取代表码与悬浮清单用） */
export const BOARD_CATEGORY_SAMPLE_LIMIT = 5

/** 来源缺省币种映射（金额币种缺失时按源标注，绝不跨币种累加） */
export const BOARD_SOURCE_DEFAULT_CURRENCY: Record<string, string> = {
  GB: 'GBP',
  DE: 'EUR',
  GR: 'EUR',
  NL: 'EUR',
  US: 'USD',
}

/** 看板维度类型六值（与迁移 CHECK 约束对齐） */
export const GROWTH_BOARD_DIM_TYPES = [
  'month',
  'country_month',
  'category_month',
  'buyer',
  'supplier',
  'award_month',
] as const

export type GrowthBoardDimType = (typeof GROWTH_BOARD_DIM_TYPES)[number]

/** 看板同步任务载荷形态（Outbox payload） */
export interface BoardSyncTaskPayload {
  /** 同步环类型：process = 流程环（逐来源）/ awards = 授标环（全源） */
  syncKind?: 'process' | 'awards'
  /** 流程环来源码 */
  sourceCode?: string
  /** 同步窗口起点（ISO 日期，缺省滚动 12 自然月） */
  windowStart?: string
  /** 同步窗口终点（ISO 日期，含当日） */
  windowEnd?: string
  /** 触发方式：手动触发入队携带 manual，周期调度缺省 cron（sync_log.trigger_kind 落库依据） */
  triggerKind?: 'cron' | 'manual'
}
