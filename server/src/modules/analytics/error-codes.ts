/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板（analytics）错误码常量表（模块段 010，覆盖子域 001 看板查询）
 */
import { ErrorCode } from '../../common/errors/error-code'

/**
 * analytics 模块（模块段 010）分域错误码。
 *
 * 子域划分：
 * - 001 看板查询与下钻
 */
export const AnalyticsErrorCode = {
  // ===== 子域 001：看板查询与下钻 =====
  /** 统计时间区间不合法或跨度超出上限 */
  ANALYTICS_DATE_RANGE_INVALID: new ErrorCode(1000100000, '统计时间区间不合法或跨度超出上限'),
  /** 不支持的下钻指标标识 */
  ANALYTICS_DRILLDOWN_METRIC_UNKNOWN: new ErrorCode(1000100001, '不支持的下钻指标标识'),
  /** 无权查询所选站点的经营数据 */
  ANALYTICS_SITE_SCOPE_DENIED: new ErrorCode(1000100002, '无权查询所选站点的经营数据'),
} as const
