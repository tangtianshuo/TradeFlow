/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 全链路归因采集与引导点击事件（WhatsApp / Mailto）上报 Composable
 */

import { computed, useCookie, useRoute, useState } from '#imports'
import { useStorefrontApiBase, useStorefrontContext } from '~/composables/useStorefrontContext'
import type { AttributionState } from '~/types/storefront'
import {
  ATTRIBUTION_COOKIE_NAME,
  ATTRIBUTION_STORAGE_KEY,
  ATTRIBUTION_TTL_DAYS,
  mergeAttributionState,
  parseAttributionState,
  serializeAttributionState,
} from '~/utils/attribution'

const VISITOR_COOKIE_NAME = 'tf_visitor_id'

function generateVisitorId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `vf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

export function useAttribution() {
  const attributionState = useState<AttributionState | null>('storefront-attribution', () => null)
  const route = useRoute()
  const { site } = useStorefrontContext()

  const attributionCookie = useCookie<string | null>(ATTRIBUTION_COOKIE_NAME, {
    maxAge: ATTRIBUTION_TTL_DAYS * 24 * 60 * 60,
    sameSite: 'lax',
    path: '/',
  })

  const visitorCookie = useCookie<string | null>(VISITOR_COOKIE_NAME, {
    maxAge: 365 * 24 * 60 * 60,
    sameSite: 'lax',
    path: '/',
  })

  function readStoredState(): AttributionState | null {
    const fromCookie = parseAttributionState(attributionCookie.value)
    if (import.meta.client) {
      try {
        const rawStorage = window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY)
        const fromStorage = parseAttributionState(rawStorage)
        if (fromCookie && fromStorage) {
          return {
            firstTouch: fromCookie.firstTouch ?? fromStorage.firstTouch,
            submitTouch: fromStorage.submitTouch ?? fromCookie.submitTouch,
          }
        }
        return fromCookie ?? fromStorage
      }
      catch {
        return fromCookie
      }
    }
    return fromCookie
  }

  function persistState(next: AttributionState) {
    attributionState.value = next
    const serialized = serializeAttributionState(next)
    attributionCookie.value = serialized
    if (import.meta.client) {
      try {
        window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, serialized)
      }
      catch {
        // 隐私模式禁用 localStorage 时保留 Cookie 持久化即可
      }
    }
  }

  /** 捕获当前落地页或路由变更中的归因参数（firstTouch 不覆盖，submitTouch 最新覆盖） */
  function captureAttribution() {
    const existing = attributionState.value ?? readStoredState()
    const currentUrl = import.meta.client
      ? window.location.href
      : route.fullPath
    const referrer = import.meta.client ? document.referrer : ''

    const next = mergeAttributionState(existing, {
      url: currentUrl,
      query: route.query as Record<string, string | string[] | undefined>,
      referrer,
    })

    persistState(next)
    return next
  }

  function getOrCreateVisitorHash(): string {
    if (visitorCookie.value)
      return visitorCookie.value
    const nextId = generateVisitorId()
    visitorCookie.value = nextId
    return nextId
  }

  /** 异步上报 WhatsApp / Mailto 引导入口点击（不阻断跳转） */
  function trackLeadClick(channelType: 'whatsapp' | 'mailto' | 'wechat_qr') {
    if (!import.meta.client || !site.value?.id)
      return

    const state = attributionState.value ?? readStoredState()
    const apiBase = useStorefrontApiBase()
    const endpoint = `${apiBase}/public/growth/lead-clicks`
    const payload = {
      siteId: site.value.id,
      channelType,
      pageUrl: window.location.href,
      tfCid: state?.submitTouch?.tf_cid ?? state?.firstTouch?.tf_cid ?? undefined,
      utmSnapshot: {
        firstTouch: state?.firstTouch ?? null,
        submitTouch: state?.submitTouch ?? null,
      },
      visitorHash: getOrCreateVisitorHash(),
    }

    try {
      void fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => undefined)
    }
    catch {
      // 埋点上报异常静默降级，避免影响买家发起联系
    }
  }

  const firstTouch = computed(() => attributionState.value?.firstTouch ?? null)
  const submitTouch = computed(() => attributionState.value?.submitTouch ?? null)

  return {
    attributionState,
    firstTouch,
    submitTouch,
    captureAttribution,
    trackLeadClick,
  }
}
