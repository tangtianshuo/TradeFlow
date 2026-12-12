/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板（analytics）工具集：时区日切边界、观察窗口解析、比率除零保护与 PG raw 值归一
 */

/** 解析 YYYY-MM-DD 为年月日三元组（调用方保证已通过 DTO 正则校验） */
function splitDate(dateStr: string): [number, number, number] {
  const [year, month, day] = dateStr.split('-').map(part => Number(part))
  return [year, month, day]
}

/** 计算指定时刻在目标时区的 UTC 偏移毫秒数（东区为负，如 +8 区返回 -28800000） */
export function getTimezoneOffsetMs(date: Date, timezone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts: Record<string, string> = {}
  for (const part of formatter.formatToParts(date))
    parts[part.type] = part.value
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  )
  return asUtc - date.getTime()
}

/** 校验 IANA 时区名是否受支持（非法时区构造 Intl 格式化器即抛错） */
export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone })
    return true
  }
  catch {
    return false
  }
}

/** 取指定时区下的「今天」本地日期串（YYYY-MM-DD），供默认观察窗口兜底 */
export function zonedToday(timezone: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return formatter.format(new Date())
}

/**
 * 解析时区本地日起点：YYYY-MM-DD → 该时区当日 0 点对应的 UTC 时刻。
 * 两次收敛修正 DST 切换日的偏移漂移（猜测时刻可能落在边界两侧）。
 */
export function zonedDayStart(dateStr: string, timezone: string): Date {
  const [year, month, day] = splitDate(dateStr)
  const guessUtc = Date.UTC(year, month - 1, day)
  const firstPass = guessUtc - getTimezoneOffsetMs(new Date(guessUtc), timezone)
  const refined = guessUtc - getTimezoneOffsetMs(new Date(firstPass), timezone)
  return new Date(refined)
}

/** 日期串加 N 天（跨月由 Date.UTC 归一），返回 YYYY-MM-DD */
export function addDays(dateStr: string, days: number): string {
  const [year, month, day] = splitDate(dateStr)
  const shifted = new Date(Date.UTC(year, month - 1, day + days))
  return shifted.toISOString().slice(0, 10)
}

/** 闭区间日期串枚举（含首尾）；调用方保证 start <= end 且跨度受控 */
export function enumerateDates(startStr: string, endStr: string): string[] {
  const dates: string[] = []
  let cursor = startStr
  while (cursor <= endStr) {
    dates.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return dates
}

/** 统计区间（天数）：按 UTC 日历日差计算 */
export function countRangeDays(startStr: string, endStr: string): number {
  const [startYear, startMonth, startDay] = splitDate(startStr)
  const [endYear, endMonth, endDay] = splitDate(endStr)
  const startUtc = Date.UTC(startYear, startMonth - 1, startDay)
  const endUtc = Date.UTC(endYear, endMonth - 1, endDay)
  return Math.round((endUtc - startUtc) / (24 * 60 * 60 * 1000)) + 1
}

/** 看板观察窗口：时区本地日切后的 [startAt, endAt) UTC 区间与日期串清单 */
export interface AnalyticsWindow {
  timezone: string
  startDate: string
  endDate: string
  /** 窗口起点（该时区首日 0 点） */
  startAt: Date
  /** 窗口终点（该时区末日次日 0 点，左闭右开） */
  endAt: Date
  /** 窗口内日期串清单（含首尾） */
  dates: string[]
}

/** 比率计算：分母为 0（除零保护）返回 0，结果保留 4 位小数 */
export function safeRatio(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0)
    return 0
  return Math.round((numerator / denominator) * 10000) / 10000
}

/** PG raw 值 → 数值（numeric 驱动读出为 string；空值/非法值归 0） */
export function toNumber(value: unknown): number {
  if (value === null || value === undefined)
    return 0
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

/** PG raw 值 → 文本（uuid/varchar 驱动读出为 string；空值归空串，不落对象默认序列化） */
export function toText(value: unknown): string {
  if (value === null || value === undefined)
    return ''
  const primitive = value as string | number | boolean
  return String(primitive)
}

/** PG raw 值 → 可空数值（比率中位数等 null 语义场景） */
export function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined)
    return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

/** PG raw 值 → 毫秒时间戳（timestamptz 驱动读出为 Date/string；空值归 null） */
export function toTimestampMs(value: unknown): number | null {
  if (value === null || value === undefined)
    return null
  const time = new Date(value as string | Date).getTime()
  return Number.isNaN(time) ? null : time
}
