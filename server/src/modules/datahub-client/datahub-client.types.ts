/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: NovaDataHub 开放网关公开契约类型镜像（跨仓库不共享代码，随平台 C3/B2 契约同步维护）。
 *       日期时间字段经平台 TransformInterceptor 统一序列化为 epoch 毫秒数字，镜像一律用 number
 */

/** 统一响应信封：code !== 0 为业务错误 */
export interface DatahubEnvelope<T> {
  code: number
  message?: string
  data: T
}

/** 凭证换发出参（POST /auth/token） */
export interface DatahubTokenVo {
  /** Bearer token（平台独立密钥 2h JWT） */
  token: string
  /** 有效期原文（如 '2h'），调用方据此按秒缓存换发 */
  expiresIn: string
}

/** meta 署名（许可硬义务）：快照版本 + 逐来源许可 + 组合署名句 */
export interface DatahubResponseMeta {
  snapshotVersion: string | null
  license: { name: string, url: string | null, publisher: string | null }[]
  attribution: string
}

/** 游标分页出参：list + pagination（cursor null = 末页）+ meta 署名 */
export interface DatahubCursorPageVo<T> {
  list: T[]
  pagination: {
    cursor: string | null
    hasMore: boolean
    pageSize: number
  }
  meta: DatahubResponseMeta
}

/** 采购流程列表出参 */
export interface DatahubProcessVo {
  id: string
  ocid: string
  title: string | null
  buyerName: string | null
  stage: string | null
  /** epoch 毫秒 */
  processDate: number | null
  budgetAmount: number | null
  budgetCurrency: string | null
  mainScheme: string | null
  mainCode: string | null
  sourceUrl: string | null
  lineNo: number | null
}

/** 流程详情出参：主记录 + 子表聚合（联系方式仅 hasContact，不回原文） */
export interface DatahubProcessDetailVo extends DatahubProcessVo {
  language: string | null
  buyerCountry: string | null
  snapshotId: string
  sourceId: string
  awards: {
    id: string
    awardId: string
    title: string | null
    status: string | null
    /** epoch 毫秒 */
    awardDate: number | null
    amount: number | null
    currency: string | null
    supplierNames: string[]
  }[]
  contracts: {
    id: string
    contractId: string
    awardIdRef: string | null
    /** epoch 毫秒 */
    dateSigned: number | null
    amount: number | null
    currency: string | null
  }[]
  items: {
    id: string
    itemId: string | null
    relatedLot: string | null
    scheme: string | null
    code: string | null
    description: string | null
    quantity: number | null
    unit: string | null
  }[]
  parties: {
    id: string
    partyId: string
    roles: string[]
    name: string | null
    identifierScheme: string | null
    identifierValue: string | null
    isAwarded: boolean
    hasContact: boolean
  }[]
}

/** 授标列表出参（开放端白名单：含流程回溯键 ocid / processId） */
export interface DatahubAwardVo {
  id: string
  awardId: string | null
  title: string | null
  status: string | null
  /** epoch 毫秒 */
  awardDate: number | null
  amount: number | null
  currency: string | null
  supplierNames: string[]
  processId: string
  ocid: string
}

/** 企业列表出参（跨源归并主数据） */
export interface DatahubCompanyVo {
  id: string
  country: string | null
  identifierScheme: string | null
  identifierValue: string | null
  name: string
  legalName: string | null
  rolesSeen: Record<string, number>
  /** epoch 毫秒 */
  firstSeenAt: number
  /** epoch 毫秒 */
  lastSeenAt: number
  observationCount: number
  mergeConfidence: 'exact_tax_id' | 'name_only'
}

/** 企业详情出参：企业 + 最近参与流程 */
export interface DatahubCompanyDetailVo {
  company: DatahubCompanyVo
  recentProcesses: DatahubProcessVo[]
}

/** 数据集健康出参：来源公开元数据 + 最新快照规模 */
export interface DatahubDatasetVo {
  /** 部分平台版本仅公开 code，须由部署侧配置对应来源 UUID */
  sourceId?: string
  id?: string
  code: string
  name: string
  country: string
  status: string
  /** epoch 毫秒 */
  coverageEnd: number | null
  latestSnapshot: {
    rows: number | null
    bytes: number | null
    /** epoch 毫秒 */
    publishedAt: number | null
  } | null
}

/** 流程检索入参（keyset 游标 + 排序参数化；翻页必须原样重复 sort/order/keyword——平台游标不携带排序键） */
export interface DatahubProcessQuery {
  keyword?: string
  sourceId?: string
  country?: string
  /** CPV/NAICS 分类码（8 位精确等值，平台不支持前缀族检索） */
  categoryCode?: string
  /** ISO 日期（如 2024-01-01） */
  dateFrom?: string
  dateTo?: string
  minAmount?: number
  maxAmount?: number
  sort?: 'relevance' | 'date' | 'amount'
  order?: 'asc' | 'desc'
  cursor?: string
  pageSize?: number
}

/** 授标检索入参（供应商视角过滤 + keyset 游标） */
export interface DatahubAwardQuery {
  supplierName?: string
  supplierIdentifier?: string
  status?: string
  /** ISO 日期 */
  dateFrom?: string
  dateTo?: string
  sort?: 'relevance' | 'date' | 'amount'
  order?: 'asc' | 'desc'
  cursor?: string
  pageSize?: number
}

/** 企业检索入参（offset 分页，参数名对齐平台 pageNo/pageSize） */
export interface DatahubCompanyQuery {
  name?: string
  identifierScheme?: string
  identifierValue?: string
  country?: string
  pageNo?: number
  pageSize?: number
}
