/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 按站点工作日历扣除休息时段与节假日的 SLA 期限及工作时长计算纯工具
 */
import type { WorkCalendarConfig, WorkShiftWindow } from '../crm.constants'

interface NormalizedShift {
  startMin: number
  endMin: number
}

interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  isoWeekday: number
}

const DEFAULT_CALENDAR: WorkCalendarConfig = {
  timezone: 'UTC',
  workDays: [1, 2, 3, 4, 5],
  workShifts: [{ start: '09:00', end: '18:00' }],
  holidays: [],
}

const WEEKDAY_MAP: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
}

function resolveTimezone(rawTz?: string | null): string {
  const tz = (rawTz ?? '').trim() || 'UTC'
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date())
    return tz
  }
  catch {
    return 'UTC'
  }
}

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })

  const parts = formatter.formatToParts(date)
  const map = new Map<string, string>()
  for (const part of parts) {
    if (part.type !== 'literal')
      map.set(part.type, part.value)
  }

  const year = Number(map.get('year'))
  const month = Number(map.get('month'))
  const day = Number(map.get('day'))
  const rawHour = Number(map.get('hour'))
  const hour = rawHour === 24 ? 0 : rawHour
  const minute = Number(map.get('minute'))
  const second = Number(map.get('second'))
  const weekdayLabel = map.get('weekday') ?? 'Mon'
  const isoWeekday = WEEKDAY_MAP[weekdayLabel] ?? 1

  return { year, month, day, hour, minute, second, isoWeekday }
}

function localDateTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): number {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second)
  let guess = targetAsUtc

  for (let i = 0; i < 2; i++) {
    const actual = getZonedParts(new Date(guess), timeZone)
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
    )
    const diff = actualAsUtc - targetAsUtc
    if (diff === 0)
      break
    guess -= diff
  }

  return guess
}

function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!match)
    return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour < 0 || hour > 24 || minute < 0 || minute > 59)
    return null
  const total = hour * 60 + minute
  return total <= 24 * 60 ? total : null
}

function normalizeShifts(rawShifts?: WorkShiftWindow[]): NormalizedShift[] {
  const source = rawShifts && rawShifts.length > 0 ? rawShifts : DEFAULT_CALENDAR.workShifts
  const parsed: NormalizedShift[] = []

  for (const shift of source) {
    const startMin = parseTimeToMinutes(shift.start)
    const endMin = parseTimeToMinutes(shift.end)
    if (startMin !== null && endMin !== null && endMin > startMin)
      parsed.push({ startMin, endMin })
  }

  if (parsed.length === 0)
    return [{ startMin: 9 * 60, endMin: 18 * 60 }]

  parsed.sort((a, b) => a.startMin - b.startMin)

  const merged: NormalizedShift[] = []
  for (const current of parsed) {
    const prev = merged[merged.length - 1]
    if (!prev || current.startMin > prev.endMin)
      merged.push({ ...current })
    else
      prev.endMin = Math.max(prev.endMin, current.endMin)
  }

  return merged
}

function formatDateYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function prepareCalendar(calendar?: Partial<WorkCalendarConfig> | null) {
  const timezone = resolveTimezone(calendar?.timezone)
  const workDays = new Set(
    calendar?.workDays && calendar.workDays.length > 0
      ? calendar.workDays
      : DEFAULT_CALENDAR.workDays,
  )
  const shifts = normalizeShifts(calendar?.workShifts)
  const holidays = new Set((calendar?.holidays ?? []).map(item => item.trim()).filter(Boolean))

  return { timezone, workDays, shifts, holidays }
}

/**
 * 按站点工作日历计算 SLA 截止时刻（严格扣除非工作日、节假日与非营业休息时段）
 */
export function calcSlaDeadline(
  startAt: Date,
  durationMinutes: number,
  calendar?: Partial<WorkCalendarConfig> | null,
): Date {
  if (durationMinutes <= 0)
    return new Date(startAt.getTime())

  const { timezone, workDays, shifts, holidays } = prepareCalendar(calendar)
  let remainingMs = Math.round(durationMinutes * 60_000)
  const startParts = getZonedParts(startAt, timezone)
  let cursorMs = startAt.getTime()

  for (let dayOffset = 0; dayOffset <= 365; dayOffset++) {
    const anchor = new Date(Date.UTC(startParts.year, startParts.month - 1, startParts.day + dayOffset, 12, 0, 0))
    const year = anchor.getUTCFullYear()
    const month = anchor.getUTCMonth() + 1
    const day = anchor.getUTCDate()
    const rawDow = anchor.getUTCDay()
    const isoWeekday = rawDow === 0 ? 7 : rawDow
    const dateStr = formatDateYmd(year, month, day)

    if (!workDays.has(isoWeekday) || holidays.has(dateStr))
      continue

    for (const shift of shifts) {
      const shiftStartMs = localDateTimeToUtcMs(
        year,
        month,
        day,
        Math.floor(shift.startMin / 60),
        shift.startMin % 60,
        0,
        timezone,
      )
      const shiftEndMs = localDateTimeToUtcMs(
        year,
        month,
        day,
        Math.floor(shift.endMin / 60),
        shift.endMin % 60,
        0,
        timezone,
      )

      const windowStart = Math.max(cursorMs, shiftStartMs)
      if (windowStart >= shiftEndMs)
        continue

      const availMs = shiftEndMs - windowStart
      if (remainingMs <= availMs)
        return new Date(windowStart + remainingMs)

      remainingMs -= availMs
      cursorMs = shiftEndMs
    }
  }

  return new Date(startAt.getTime() + Math.round(durationMinutes * 60_000))
}

/**
 * 按站点工作日历统计两个时刻之间的有效工作秒数（用于可核实首复耗时计算）
 */
export function calcWorkDurationSeconds(
  startAt: Date,
  endAt: Date,
  calendar?: Partial<WorkCalendarConfig> | null,
): number {
  const endMs = endAt.getTime()
  const startMs = startAt.getTime()
  if (endMs <= startMs)
    return 0

  const { timezone, workDays, shifts, holidays } = prepareCalendar(calendar)
  const startParts = getZonedParts(startAt, timezone)
  let totalWorkMs = 0

  for (let dayOffset = 0; dayOffset <= 365; dayOffset++) {
    const anchor = new Date(Date.UTC(startParts.year, startParts.month - 1, startParts.day + dayOffset, 12, 0, 0))
    const year = anchor.getUTCFullYear()
    const month = anchor.getUTCMonth() + 1
    const day = anchor.getUTCDate()
    const rawDow = anchor.getUTCDay()
    const isoWeekday = rawDow === 0 ? 7 : rawDow
    const dateStr = formatDateYmd(year, month, day)

    const dayMidnightMs = localDateTimeToUtcMs(year, month, day, 0, 0, 0, timezone)
    if (dayMidnightMs >= endMs)
      break

    if (!workDays.has(isoWeekday) || holidays.has(dateStr))
      continue

    for (const shift of shifts) {
      const shiftStartMs = localDateTimeToUtcMs(
        year,
        month,
        day,
        Math.floor(shift.startMin / 60),
        shift.startMin % 60,
        0,
        timezone,
      )
      const shiftEndMs = localDateTimeToUtcMs(
        year,
        month,
        day,
        Math.floor(shift.endMin / 60),
        shift.endMin % 60,
        0,
        timezone,
      )

      const overlapStart = Math.max(startMs, shiftStartMs)
      const overlapEnd = Math.min(endMs, shiftEndMs)
      if (overlapEnd > overlapStart)
        totalWorkMs += overlapEnd - overlapStart
    }
  }

  return Math.floor(totalWorkMs / 1000)
}
