<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站询价清单与 OEM/ODM 定制表单组件 1:1 移植（EnquiryForm.tsx），直连上海 TradeFlow CRM 公开询盘接口
-->
<script setup lang="ts">
import { computed, onMounted, reactive, ref, useRoute, useRouter, watch } from '#imports'
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'
import { useAttribution } from '~/composables/useAttribution'
import { useStorefrontApiBase } from '~/composables/useStorefrontContext'
import type { ApiEnvelope, PublicInquiryPayload, PublicInquiryResult, StorefrontLocale } from '~/types/storefront'
import { extractApiErrorMessage, unwrapApiResponse } from '~/utils/api'
import { COMMON_TRADING_COUNTRIES } from '~/utils/countries'
import { maxEstimatedQuantity } from '~/utils/legacy/brand-and-catalog'
import type { LegacyProjectedProduct } from '~/utils/legacy/brand-and-catalog'
import { readLegacyCart, writeLegacyCart } from '~/utils/legacy/cart'
import type { LegacyCartItem } from '~/utils/legacy/cart'
import { legacyDictionary } from '~/utils/legacy/dictionary'

const props = withDefaults(defineProps<{
  siteId: string
  locale: string
  products: LegacyProjectedProduct[]
  oem?: boolean
  drinkware?: boolean
}>(), {
  oem: false,
  drinkware: false,
})

const route = useRoute()
const router = useRouter()
const { firstTouch, submitTouch, captureAttribution } = useAttribution()

const t = computed(() => legacyDictionary(props.locale))
const draftKey = computed(() => `sentra-inquiry-${props.siteId}${props.oem ? '-oem' : ''}`)

const form = reactive({
  name: '',
  email: '',
  company: '',
  country: '',
  phone: '',
  message: '',
  consent: false,
  customizationType: '',
  estimatedQuantity: '',
})

const items = ref<LegacyCartItem[]>([])
const loaded = ref(false)
const saving = ref(false)
const errors = ref<Record<string, string>>({})
const errorText = ref('')
const summaryEl = ref<HTMLDivElement | null>(null)
const requestKey = ref<{ payload: string, key: string } | null>(null)
const accepted = ref<{ reference: string } | null>(null)

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return crypto.randomUUID()
  return `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

onMounted(() => {
  try {
    const draft = JSON.parse(window.localStorage.getItem(draftKey.value) || 'null')
    if (draft?.form) {
      Object.assign(form, draft.form)
      requestKey.value = draft.requestKey ?? null
    }
  }
  catch {
    // ignore storage errors
  }

  const cart = props.oem ? [] : readLegacyCart(props.siteId)
  const initialSku = typeof route.query.sku === 'string' ? route.query.sku.trim() : ''
  if (initialSku) {
    const prod = props.products.find(p => p.skus.some(s => s.id === initialSku || s.code === initialSku))
    const sku = prod?.skus.find(s => s.id === initialSku || s.code === initialSku)
    if (prod && sku && !cart.some(i => i.skuId === sku.id) && cart.length < 20) {
      cart.push({
        skuId: sku.id,
        quantity: 1,
        title: prod.title,
        code: sku.code,
      })
      if (!props.oem)
        writeLegacyCart(props.siteId, cart)
    }
  }

  items.value = cart
  loaded.value = true
})

watch(
  () => ({ ...form }),
  () => {
    if (!loaded.value || typeof window === 'undefined')
      return
    try {
      window.localStorage.setItem(draftKey.value, JSON.stringify({ form: { ...form }, requestKey: requestKey.value }))
    }
    catch {
      // ignore
    }
  },
  { deep: true },
)

function updateItems(next: LegacyCartItem[]) {
  items.value = next
  if (!props.oem) {
    try {
      writeLegacyCart(props.siteId, next)
    }
    catch {
      // ignore
    }
  }
}

function findProductBySku(skuId: string) {
  const product = props.products.find(p => p.skus.some(s => s.id === skuId))
  const sku = product?.skus.find(s => s.id === skuId)
  return { product, sku }
}

const unavailable = computed(() => (
  items.value.filter(item => !props.products.some(p => p.skus.some(s => s.id === item.skuId)))
))

const showSelection = computed(() => !props.oem || !loaded.value || items.value.length > 0)
const layoutClass = computed(() => (
  props.oem && !showSelection.value
    ? 'contact-layout enquiry-layout poeny-oem-standalone'
    : 'contact-layout enquiry-layout'
))

function validateForm(): boolean {
  const fieldErrors: Record<string, string> = {}
  const zh = props.locale === 'zh-CN'

  if (!form.name.trim())
    fieldErrors.name = zh ? '请填写姓名' : 'Please enter your name.'

  const trimmedEmail = form.email.trim()
  const trimmedPhone = form.phone.trim()
  if (!trimmedEmail && !trimmedPhone) {
    fieldErrors.email = zh ? '请至少填写电子邮箱或联系电话之一' : 'Please provide an email address or phone number.'
  }
  else if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    fieldErrors.email = zh ? '请填写有效的电子邮箱' : 'Please enter a valid email address.'
  }

  if (form.message.trim().length < 5)
    fieldErrors.message = zh ? '请至少填写 5 个字符的需求说明' : 'Please enter at least 5 characters.'
  if (!form.consent)
    fieldErrors.consent = zh ? '提交前请勾选隐私说明' : 'Please agree to the privacy notice.'

  if (props.oem) {
    if (!['oem', 'odm', 'undecided'].includes(form.customizationType))
      fieldErrors.customizationType = 'Please select a customization type.'
    const qty = Number(form.estimatedQuantity)
    if (!Number.isInteger(qty) || qty < 1 || qty > maxEstimatedQuantity)
      fieldErrors.estimatedQuantity = `Enter a whole number between 1 and ${maxEstimatedQuantity}.`
  }

  errors.value = fieldErrors
  if (Object.keys(fieldErrors).length > 0) {
    errorText.value = zh ? '请检查表单中的必填项。' : 'Please check the highlighted fields.'
    return false
  }
  return true
}

async function handleSubmit() {
  errorText.value = ''
  errors.value = {}
  if (!validateForm()) {
    setTimeout(() => summaryEl.value?.focus(), 0)
    return
  }

  saving.value = true
  const qty = Number(form.estimatedQuantity)
  const latestAttribution = captureAttribution()

  const messagePrefix = props.oem
    ? `[OEM/ODM: ${form.customizationType.toUpperCase()} | Est. Quantity: ${qty}]\n`
    : ''

  const serializedFingerprint = JSON.stringify({
    form: { ...form },
    items: items.value.map(i => ({ skuId: i.skuId, quantity: props.oem ? qty : i.quantity })),
  })
  if (requestKey.value?.payload !== serializedFingerprint) {
    requestKey.value = { payload: serializedFingerprint, key: generateUuid() }
  }

  const normalizedLocale: StorefrontLocale = props.locale === 'zh-CN' ? 'zh-CN' : 'en'
  const payload: PublicInquiryPayload = {
    siteId: props.siteId,
    submissionKey: requestKey.value.key,
    locale: normalizedLocale,
    fullName: form.name.trim(),
    email: form.email.trim() || undefined,
    companyName: form.company.trim() || undefined,
    countryCode: form.country.trim() || undefined,
    phone: form.phone.trim() || undefined,
    messageBody: `${messagePrefix}${form.message.trim()}`,
    items: items.value.map((item) => {
      const { product, sku } = findProductBySku(item.skuId)
      return {
        productId: product?.productId || undefined,
        skuId: sku?.id || item.skuId,
        skuCode: sku?.code || item.code,
        productName: product?.title || item.title,
        quantity: props.oem ? qty : item.quantity,
        unit: 'PCS',
        ...(props.oem ? { customRequirement: `Customization: ${form.customizationType}` } : {}),
      }
    }),
    firstTouch: latestAttribution.firstTouch ?? firstTouch.value,
    submitTouch: latestAttribution.submitTouch ?? submitTouch.value,
  }

  try {
    try {
      window.localStorage.setItem(draftKey.value, JSON.stringify({ form: { ...form }, requestKey: requestKey.value }))
    }
    catch {
      // ignore
    }

    const apiBase = useStorefrontApiBase()
    const raw = await $fetch<ApiEnvelope<PublicInquiryResult> | PublicInquiryResult>(
      `${apiBase}/public/crm/inquiries`,
      {
        method: 'POST',
        body: payload,
      },
    )
    const unwrapped = unwrapApiResponse(raw)
    const inquiryNo = unwrapped?.inquiryNo
      || (unwrapped as { inquiry?: { inquiryNo?: string } })?.inquiry?.inquiryNo
      || ''
    const receipt = { reference: inquiryNo }

    try {
      window.sessionStorage.setItem(`sentra-received-${props.siteId}`, JSON.stringify(receipt))
      window.localStorage.removeItem(draftKey.value)
      if (!props.oem)
        writeLegacyCart(props.siteId, [])
      await router.push(`/${props.locale}/enquiry/received`)
    }
    catch {
      accepted.value = receipt
    }
  }
  catch (err) {
    const fallback = props.locale === 'zh-CN'
      ? '询盘暂时无法提交，请稍后重试。'
      : 'Enquiries are temporarily unavailable. Please try again shortly.'
    errorText.value = extractApiErrorMessage(err, fallback)
    setTimeout(() => summaryEl.value?.focus(), 0)
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div v-if="accepted" class="received">
    <LegacyIcon name="check" :size="50" />
    <h1>{{ t.accepted }}</h1>
    <p class="reference">
      {{ accepted.reference }}
    </p>
    <p>{{ t.queued }}</p>
    <NuxtLink class="btn" :to="`/${locale}/products`">
      {{ t.browse }}
    </NuxtLink>
  </div>

  <div v-else :class="layoutClass">
    <section v-if="showSelection">
      <div v-if="!oem" class="eyebrow">
        {{ t.quote }}
      </div>
      <h2>
        {{ oem
          ? 'Reference product'
          : drinkware
            ? 'Your drinkware selection'
            : locale === 'zh-CN'
              ? '为项目找到合适的产品。'
              : 'The right equipment for your project.' }}
      </h2>
      <p v-if="!oem">
        {{ locale === 'zh-CN'
          ? '选择型号与数量，告诉我们您的需求。无需注册，也不涉及在线支付。'
          : 'Choose your models and quantities, and tell us what you need. No registration required.' }}
      </p>

      <p v-if="!loaded" role="status">
        {{ locale === 'zh-CN' ? '正在核对清单…' : 'Checking selected products…' }}
      </p>
      <div v-else-if="items.length === 0" class="empty-state">
        <p>{{ oem ? 'A reference product is optional.' : t.empty }}</p>
        <NuxtLink class="text-link" :to="`/${locale}/products`">
          {{ t.browse }} →
        </NuxtLink>
      </div>
      <div v-else class="quote-items">
        <div
          v-for="item in items"
          :key="item.skuId"
          class="quote-item"
          :class="{
            'quote-item--reference': oem,
            'is-unavailable': !findProductBySku(item.skuId).product,
          }"
        >
          <img
            v-if="findProductBySku(item.skuId).product?.images[0]"
            :src="findProductBySku(item.skuId).product!.images[0]!.url"
            alt=""
          >
          <div>
            <h3>{{ findProductBySku(item.skuId).product?.title || item.title }}</h3>
            <small>{{ findProductBySku(item.skuId).sku?.code || item.code }}</small>
            <p v-if="!findProductBySku(item.skuId).product" class="field-error">
              {{ locale === 'zh-CN' ? '已下架或当前语言不可用，请移除。' : 'Unavailable in this language. Please remove.' }}
            </p>
          </div>
          <label v-if="!oem" class="quantity-label">
            {{ t.quantity }}
            <input
              type="number"
              :aria-label="`${t.quantity} ${item.code}`"
              min="1"
              max="9999"
              :value="item.quantity"
              @input="updateItems(items.map(i => i.skuId === item.skuId ? { ...i, quantity: Math.max(1, Number(($event.target as HTMLInputElement).value) || 1) } : i))"
            >
          </label>
          <button
            type="button"
            class="icon-btn"
            :aria-label="`${t.remove} ${item.code}`"
            @click="updateItems(items.filter(i => i.skuId !== item.skuId))"
          >
            <LegacyIcon name="close" :size="16" />
          </button>
        </div>
      </div>

      <div v-if="!oem" class="notice">
        <strong>{{ locale === 'zh-CN' ? '您的信息只用于本次询盘' : 'Your details are used for this enquiry' }}</strong>
        <p>{{ locale === 'zh-CN' ? '发送后会生成受理编号。邮件通知异常时，已保存的需求不会丢失。' : 'A reference number confirms your request was saved. Email delays do not remove your enquiry.' }}</p>
        <NuxtLink class="text-link" :to="`/${locale}/privacy`">
          {{ t.privacy }} →
        </NuxtLink>
      </div>
    </section>

    <form class="info-card enquiry-form" novalidate @submit.prevent="handleSubmit">
      <h2>{{ oem ? 'Project details' : t.send }}</h2>

      <div
        v-if="errorText"
        ref="summaryEl"
        class="form-error"
        role="alert"
        tabindex="-1"
      >
        <strong>{{ locale === 'zh-CN' ? '提交未完成，您的输入已保留。' : 'Submission was not completed. Your input has been preserved.' }}</strong>
        <p>{{ errorText }}</p>
        <a
          v-for="[key, text] in Object.entries(errors)"
          :key="key"
          :href="`#inquiry-${key}`"
        >
          {{ (t as Record<string, string>)[key] || key }}: {{ text }}
        </a>
      </div>

      <div class="field-row">
        <div class="field">
          <label for="inquiry-name">{{ t.name }} *</label>
          <input
            id="inquiry-name"
            v-model="form.name"
            name="name"
            type="text"
            autocomplete="name"
            required
            maxlength="120"
            :aria-invalid="Boolean(errors.name)"
            :aria-describedby="errors.name ? 'error-name' : undefined"
          >
          <span v-if="errors.name" id="error-name" class="field-error">{{ errors.name }}</span>
        </div>

        <div class="field">
          <label for="inquiry-email">{{ t.email }} *</label>
          <input
            id="inquiry-email"
            v-model="form.email"
            name="email"
            type="email"
            autocomplete="email"
            maxlength="160"
            :aria-invalid="Boolean(errors.email)"
            :aria-describedby="errors.email ? 'error-email' : undefined"
          >
          <span v-if="errors.email" id="error-email" class="field-error">{{ errors.email }}</span>
        </div>
      </div>

      <div class="field-row">
        <div class="field">
          <label for="inquiry-company">{{ t.company }}</label>
          <input
            id="inquiry-company"
            v-model="form.company"
            name="company"
            type="text"
            autocomplete="organization"
            maxlength="180"
          >
        </div>

        <div class="field">
          <label for="inquiry-country">{{ t.country }}</label>
          <input
            id="inquiry-country"
            v-model="form.country"
            name="country"
            type="text"
            list="legacy-inquiry-country-list"
            autocomplete="country-name"
            maxlength="80"
          >
          <datalist id="legacy-inquiry-country-list">
            <option
              v-for="country in COMMON_TRADING_COUNTRIES"
              :key="country"
              :value="country"
            />
          </datalist>
        </div>
      </div>

      <div class="field">
        <label for="inquiry-phone">{{ t.phone }}</label>
        <input
          id="inquiry-phone"
          v-model="form.phone"
          name="phone"
          type="tel"
          autocomplete="tel"
          maxlength="40"
        >
      </div>

      <div v-if="oem" class="field-row">
        <div class="field">
          <label for="inquiry-customizationType">Customization type *</label>
          <select
            id="inquiry-customizationType"
            v-model="form.customizationType"
            :aria-invalid="Boolean(errors.customizationType)"
          >
            <option value="">
              Select an option
            </option>
            <option value="oem">
              OEM
            </option>
            <option value="odm">
              ODM
            </option>
            <option value="undecided">
              Help me choose
            </option>
          </select>
          <span v-if="errors.customizationType" class="field-error">{{ errors.customizationType }}</span>
        </div>

        <div class="field">
          <label for="inquiry-estimatedQuantity">Estimated quantity *</label>
          <input
            id="inquiry-estimatedQuantity"
            v-model="form.estimatedQuantity"
            type="number"
            min="1"
            :max="maxEstimatedQuantity"
            step="1"
            :aria-invalid="Boolean(errors.estimatedQuantity)"
          >
          <span v-if="errors.estimatedQuantity" class="field-error">{{ errors.estimatedQuantity }}</span>
        </div>
      </div>

      <div class="field">
        <label for="inquiry-message">{{ t.message }} *</label>
        <textarea
          id="inquiry-message"
          v-model="form.message"
          required
          minlength="5"
          maxlength="10000"
          rows="6"
          :aria-invalid="Boolean(errors.message)"
          :aria-describedby="errors.message ? 'error-message' : undefined"
        />
        <span v-if="errors.message" id="error-message" class="field-error">{{ errors.message }}</span>
        <small>{{ form.message.length }} / 10000</small>
      </div>

      <label class="consent" for="inquiry-consent">
        <input id="inquiry-consent" v-model="form.consent" type="checkbox">
        <span>
          {{ t.consent }}
          <NuxtLink :to="`/${locale}/privacy`">{{ t.privacy }}</NuxtLink>
        </span>
      </label>
      <p v-if="errors.consent" class="field-error">
        {{ errors.consent }}
      </p>

      <button
        class="btn btn-red"
        type="submit"
        :disabled="saving || !loaded || unavailable.length > 0"
      >
        {{ saving ? t.submitting : t.submit }}
        <LegacyIcon name="mail" :size="18" />
      </button>
    </form>
  </div>
</template>
