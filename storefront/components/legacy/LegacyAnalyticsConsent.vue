<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: Cookie 统计授权条与设置弹窗提供器（AnalyticsConsent.tsx 1:1 移植）
-->
<script setup lang="ts">
import { computed, onMounted, provide, ref, useCookie, useRoute } from '#imports'
import { classifyLegacyPage, CONSENT_COOKIE, CONSENT_SECONDS } from '~/utils/legacy/brand-and-catalog'

const props = defineProps<{
  locale: string
}>()

type Choice = 'yes' | 'no' | null

const copyMap = {
  'zh-CN': {
    settings: 'Cookie 设置',
    title: '是否允许访问统计？',
    notice: '可选择使用 Cookie 统计访问和外链点击。',
    description: '允许后，本站会用 Cookie 识别同一浏览器，并统计页面类型、访问来源类别、语言和外链点击。选择拒绝仍可正常浏览和提交询盘。',
    privacy: '隐私政策',
    reject: '拒绝统计',
    accept: '允许统计',
    close: '关闭',
    error: '设置未保存，请确认浏览器允许本站使用 Cookie 后重试。',
    yes: '当前已允许访问统计。',
    no: '当前已拒绝访问统计。',
  },
  en: {
    settings: 'Cookie settings',
    title: 'Allow website analytics?',
    notice: 'Optional cookies measure visits and link clicks.',
    description: 'If you allow analytics, this site uses a cookie to recognise this browser and count page types, referral categories, languages and outbound link clicks. Browsing and enquiries are available either way.',
    privacy: 'Privacy policy',
    reject: 'Decline analytics',
    accept: 'Allow analytics',
    close: 'Close',
    error: 'Your choice could not be saved. Check that cookies for this site are enabled and try again.',
    yes: 'Analytics is currently allowed.',
    no: 'Analytics is currently declined.',
  },
}

const route = useRoute()
const consentCookie = useCookie<string | null>(CONSENT_COOKIE, {
  maxAge: CONSENT_SECONDS,
  sameSite: 'lax',
  path: '/',
})

const choice = ref<Choice>(
  consentCookie.value === 'yes' || consentCookie.value === 'no' ? consentCookie.value : null,
)
const settingsOpen = ref(false)
const saving = ref(false)
const error = ref(false)
const triggerEl = ref<HTMLButtonElement | null>(null)
const dialogEl = ref<HTMLDialogElement | null>(null)
const headingEl = ref<HTMLHeadingElement | null>(null)

const labels = computed(() => copyMap[props.locale as keyof typeof copyMap] ?? copyMap.en)
const isHomePage = computed(() => classifyLegacyPage(route.path) === 'home')

function readBrowserChoice(): Choice {
  if (typeof document === 'undefined')
    return choice.value
  const val = document.cookie
    .split(';')
    .map(item => item.trim())
    .find(item => item.startsWith(`${CONSENT_COOKIE}=`))
    ?.split('=')[1]
  return val === 'yes' || val === 'no' ? val : null
}

onMounted(() => {
  choice.value = readBrowserChoice()
})

function openSettings(button: HTMLButtonElement) {
  triggerEl.value = button
  error.value = false
  dialogEl.value?.showModal()
  settingsOpen.value = true
  headingEl.value?.focus()
}

function restoreFocus() {
  settingsOpen.value = false
  error.value = false
  triggerEl.value?.focus({ preventScroll: true })
}

function saveChoice(accepted: boolean) {
  if (saving.value)
    return
  saving.value = true
  error.value = false
  try {
    const expected: Choice = accepted ? 'yes' : 'no'
    consentCookie.value = expected
    if (typeof document !== 'undefined') {
      document.cookie = `${CONSENT_COOKIE}=${expected}; Max-Age=${CONSENT_SECONDS}; Path=/; SameSite=Lax`
    }
    choice.value = expected
    if (dialogEl.value?.open) {
      dialogEl.value.close()
    }
    else if (typeof document !== 'undefined') {
      document.getElementById('main')?.focus({ preventScroll: true })
    }
  }
  catch {
    error.value = true
  }
  finally {
    saving.value = false
  }
}

provide('legacy-analytics-consent', {
  choice,
  labels,
  saving,
  error,
  settingsOpen,
  locale: computed(() => props.locale),
  openSettings,
  saveChoice,
})
</script>

<template>
  <slot name="header" />
  <section
    v-if="!isHomePage && choice === null"
    id="analytics-cookie-panel"
    class="analytics-cookie-panel"
    :aria-label="labels.title"
  >
    <div class="wrap analytics-cookie-layout">
      <p>
        {{ labels.notice }}
        <NuxtLink :to="`/${locale}/privacy`">
          {{ labels.privacy }}
        </NuxtLink>
      </p>
      <div class="analytics-cookie-actions" :aria-busy="saving">
        <button type="button" :disabled="saving" @click="saveChoice(false)">
          {{ labels.reject }}
        </button>
        <button type="button" :disabled="saving" @click="saveChoice(true)">
          {{ labels.accept }}
        </button>
      </div>
      <p v-if="error && !settingsOpen" class="analytics-cookie-error" role="alert">
        {{ labels.error }}
      </p>
    </div>
  </section>
  <slot />
  <dialog
    id="analytics-cookie-settings"
    ref="dialogEl"
    class="analytics-cookie-dialog"
    aria-labelledby="analytics-cookie-title"
    @close="restoreFocus"
    @cancel="(ev) => { if (saving) ev.preventDefault() }"
  >
    <div class="analytics-cookie-heading">
      <h2 id="analytics-cookie-title" ref="headingEl" tabindex="-1">
        {{ labels.title }}
      </h2>
      <button type="button" :disabled="saving" :aria-label="labels.close" @click="dialogEl?.close()">
        ×
      </button>
    </div>
    <p>{{ labels.description }}</p>
    <NuxtLink :to="`/${locale}/privacy`">
      {{ labels.privacy }}
    </NuxtLink>
    <p v-if="choice">
      {{ choice === 'yes' ? labels.yes : labels.no }}
    </p>
    <p v-if="error" role="alert">
      {{ labels.error }}
    </p>
    <div class="analytics-cookie-actions" :aria-busy="saving">
      <button type="button" :disabled="saving" @click="saveChoice(false)">
        {{ labels.reject }}
      </button>
      <button type="button" :disabled="saving" @click="saveChoice(true)">
        {{ labels.accept }}
      </button>
    </div>
  </dialog>
</template>
