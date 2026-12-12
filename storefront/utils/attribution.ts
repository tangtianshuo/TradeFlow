/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 全链路广告归因白名单提取与 First-Touch / Submit-Touch 双触点持久化工具
 */

import type { AttributionState, TouchSnapshot } from '~/types/storefront'

export const ATTRIBUTION_PARAM_WHITELIST = [
  'gclid',
  'fbclid',
  'ttclid',
  'li_fat_id',
  'msclkid',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'tf_cid',
] as const

export type AttributionParamKey = (typeof ATTRIBUTION_PARAM_WHITELIST)[number]

export const ATTRIBUTION_COOKIE_NAME = 'tf_attribution'
export const ATTRIBUTION_STORAGE_KEY = 'tf_attribution_v1'
export const ATTRIBUTION_TTL_DAYS = 30
export const ATTRIBUTION_TTL_MS = ATTRIBUTION_TTL_DAYS * 24 * 60 * 60 * 1000

/** 从 URL Query 中按白名单采集归因参数，过滤未知参数与空值 */
export function extractWhitelistedAttributionParams(
  query: Record<string, string | string[] | undefined | null>,
): Partial<Record<AttributionParamKey, string>> {
  const result: Partial<Record<AttributionParamKey, string>> = {}

  for (const key of ATTRIBUTION_PARAM_WHITELIST) {
    const raw = query[key]
    const value = Array.isArray(raw) ? raw[0] : raw
    if (typeof value !== 'string')
      continue
    const trimmed = value.trim()
    if (trimmed) {
      result[key] = trimmed.slice(0, 255)
    }
  }

  return result
}

/** 清理不该进入归因快照的敏感查询参数（如 preview_token） */
export function sanitizeAttributionUrl(rawUrl: string): string {
  if (!rawUrl)
    return ''
  try {
    const isAbsolute = /^https?:\/\//i.test(rawUrl)
    const parsed = new URL(rawUrl, isAbsolute ? undefined : 'https://storefront.local')
    parsed.searchParams.delete('preview_token')
    parsed.searchParams.delete('previewToken')
    return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}`
  }
  catch {
    return rawUrl.slice(0, 500)
  }
}

/**
 * 合并双触点归因状态：
 * - firstTouch：仅在尚无记录时写入，后续访问绝不覆盖
 * - submitTouch：在首次访问或携带任意白名单来源参数访问时更新为最新触点，站内无参跳转保留最近来源
 */
export function mergeAttributionState(
  existing: AttributionState | null | undefined,
  visit: {
    url: string
    query: Record<string, string | string[] | undefined | null>
    referrer?: string
    now?: number
  },
): AttributionState {
  const now = visit.now ?? Date.now()
  const extracted = extractWhitelistedAttributionParams(visit.query)
  const hasSourceParams = Object.keys(extracted).length > 0
  const cleanUrl = sanitizeAttributionUrl(visit.url)
  const cleanReferrer = visit.referrer?.trim() ? visit.referrer.trim().slice(0, 500) : undefined

  const baseSnapshot: TouchSnapshot = {
    ...extracted,
    landing_url: cleanUrl || undefined,
    referrer: cleanReferrer,
    captured_at: now,
  }

  const firstTouch: TouchSnapshot = existing?.firstTouch
    ? existing.firstTouch
    : {
      ...baseSnapshot,
      first_landing_url: cleanUrl || undefined,
    }

  const existingSubmit = existing?.submitTouch ?? null
  const shouldUpdateSubmit = !existingSubmit || hasSourceParams
  const submitTouch: TouchSnapshot = shouldUpdateSubmit
    ? {
      ...baseSnapshot,
      first_landing_url: firstTouch.first_landing_url ?? (cleanUrl || undefined),
    }
    : existingSubmit

  return {
    firstTouch,
    submitTouch,
  }
}

/** 序列化归因状态用于 Cookie / LocalStorage 存储 */
export function serializeAttributionState(state: AttributionState): string {
  return JSON.stringify(state)
}

/** 反序列化归因状态，损坏或过期（超过 30 天）时安全降级返回 null */
export function parseAttributionState(
  raw: string | null | undefined,
  now = Date.now(),
): AttributionState | null {
  if (!raw)
    return null

  try {
    const parsed = JSON.parse(raw) as Partial<AttributionState>
    if (!parsed || typeof parsed !== 'object')
      return null

    const firstTouch = isValidTouch(parsed.firstTouch, now) ? parsed.firstTouch : null
    const submitTouch = isValidTouch(parsed.submitTouch, now) ? parsed.submitTouch : null
    if (!firstTouch && !submitTouch)
      return null

    return { firstTouch, submitTouch }
  }
  catch {
    return null
  }
}

function isValidTouch(touch: unknown, now: number): touch is TouchSnapshot {
  if (!touch || typeof touch !== 'object')
    return false
  const record = touch as Partial<TouchSnapshot>
  if (typeof record.captured_at !== 'number' || !Number.isFinite(record.captured_at))
    return false
  return now - record.captured_at <= ATTRIBUTION_TTL_MS
}
