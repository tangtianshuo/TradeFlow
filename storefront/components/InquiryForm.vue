<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多 SKU 询盘表单组件：支持单/多 SKU 与数量选择、幂等 submissionKey 与双触点归因透传，提交至 POST /api/public/crm/inquiries
-->
<script setup lang="ts">
import { reactive, ref, watch } from '#imports'
import { useAttribution } from '~/composables/useAttribution'
import { useInquiryCart } from '~/composables/useInquiryCart'
import { useStorefrontApiBase, useStorefrontContext } from '~/composables/useStorefrontContext'
import type { ApiEnvelope, PublicInquiryPayload, PublicInquiryResult } from '~/types/storefront'
import { extractApiErrorMessage, unwrapApiResponse } from '~/utils/api'
import { COMMON_TRADING_COUNTRIES } from '~/utils/countries'
import { getUiText } from '~/utils/i18n'

withDefaults(defineProps<{
  compact?: boolean
  title?: string
  description?: string
}>(), {
  compact: false,
  title: '',
  description: '',
})

const emit = defineEmits<{
  submitted: [result: PublicInquiryResult]
}>()

const { site, locale, resolveLink } = useStorefrontContext()
const { firstTouch, submitTouch, captureAttribution } = useAttribution()
const { items, updateQuantity, updateRequirement, removeItem, clearCart } = useInquiryCart()

function createSubmissionKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

const form = reactive({
  fullName: '',
  companyName: '',
  email: '',
  phone: '',
  countryCode: '',
  messageBody: '',
})

const submissionKey = ref(createSubmissionKey())
const lastSubmittedFingerprint = ref('')
const submitting = ref(false)
const errorMessage = ref('')
const receipt = ref<PublicInquiryResult | null>(null)

function buildPayloadFingerprint(): string {
  return JSON.stringify({
    ...form,
    items: items.value.map((item) => ({
      skuId: item.skuId,
      quantity: item.quantity,
      customRequirement: item.customRequirement ?? '',
    })),
  })
}

// 载荷发生变化且与上次失败提交不同时轮换幂等键，保证同键同载荷幂等重试、改内容不撞冲突
watch(
  [() => ({ ...form }), items],
  () => {
    const current = buildPayloadFingerprint()
    if (lastSubmittedFingerprint.value && current !== lastSubmittedFingerprint.value) {
      submissionKey.value = createSubmissionKey()
      lastSubmittedFingerprint.value = ''
    }
  },
  { deep: true },
)

async function handleSubmit() {
  errorMessage.value = ''

  if (!form.fullName.trim()) {
    errorMessage.value = getUiText(locale.value, 'requiredField')
    return
  }

  const trimmedEmail = form.email.trim()
  const trimmedPhone = form.phone.trim()
  if (!trimmedEmail && !trimmedPhone) {
    errorMessage.value = getUiText(locale.value, 'needContactMethod')
    return
  }

  if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    errorMessage.value = getUiText(locale.value, 'invalidEmail')
    return
  }

  if (items.value.length === 0 && !form.messageBody.trim()) {
    errorMessage.value = getUiText(locale.value, 'needMessageOrSku')
    return
  }

  if (!site.value?.id) {
    errorMessage.value = 'Site context is not ready.'
    return
  }

  const latestAttribution = captureAttribution()
  const payload: PublicInquiryPayload = {
    siteId: site.value.id,
    submissionKey: submissionKey.value,
    locale: locale.value,
    fullName: form.fullName.trim(),
    companyName: form.companyName.trim() || undefined,
    email: trimmedEmail || undefined,
    phone: trimmedPhone || undefined,
    countryCode: form.countryCode.trim() || undefined,
    messageBody: form.messageBody.trim() || undefined,
    items: items.value.map((item) => ({
      productId: item.productId || undefined,
      skuId: item.skuId || undefined,
      skuCode: item.skuCode || undefined,
      productName: item.productName || undefined,
      quantity: item.quantity,
      unit: item.unit || undefined,
      customRequirement: item.customRequirement?.trim() || undefined,
    })),
    firstTouch: latestAttribution.firstTouch ?? firstTouch.value,
    submitTouch: latestAttribution.submitTouch ?? submitTouch.value,
  }

  lastSubmittedFingerprint.value = buildPayloadFingerprint()
  submitting.value = true

  try {
    const apiBase = useStorefrontApiBase()
    const raw = await $fetch<ApiEnvelope<PublicInquiryResult> | PublicInquiryResult>(
      `${apiBase}/public/crm/inquiries`,
      {
        method: 'POST',
        body: payload,
      },
    )
    const result = unwrapApiResponse(raw)
    const inquiryNo = result?.inquiryNo || (result as { inquiry?: { inquiryNo?: string } })?.inquiry?.inquiryNo || ''
    const normalizedResult: PublicInquiryResult = {
      inquiryNo,
      id: result?.id,
    }
    receipt.value = normalizedResult
    clearCart()
    emit('submitted', normalizedResult)
  }
  catch (err) {
    errorMessage.value = extractApiErrorMessage(err, 'Failed to submit inquiry.')
  }
  finally {
    submitting.value = false
  }
}

function resetForNewInquiry() {
  receipt.value = null
  errorMessage.value = ''
  form.messageBody = ''
  submissionKey.value = createSubmissionKey()
  lastSubmittedFingerprint.value = ''
}
</script>

<template>
  <div id="inquiry-form" class="n1-card n1-inquiry" :class="{ 'is-compact': compact }">
    <div v-if="title || description" class="n1-inquiry__header">
      <h2 v-if="title" class="n1-inquiry__title">
        {{ title }}
      </h2>
      <p v-if="description" class="n1-inquiry__desc">
        {{ description }}
      </p>
    </div>

    <div v-if="receipt" class="n1-inquiry__success" role="status">
      <h3 class="n1-inquiry__success-title">
        {{ getUiText(locale, 'inquirySuccessTitle') }}
      </h3>
      <p class="n1-inquiry__success-desc">
        {{ getUiText(locale, 'inquirySuccessDesc') }}
        <strong class="n1-inquiry__no">{{ receipt.inquiryNo }}</strong>
      </p>
      <button type="button" class="n1-btn n1-btn--outline" @click="resetForNewInquiry">
        {{ getUiText(locale, 'sendAnotherInquiry') }}
      </button>
    </div>

    <form v-else class="n1-inquiry__form" @submit.prevent="handleSubmit">
      <div class="n1-inquiry__section">
        <div class="n1-inquiry__section-head">
          <h3 class="n1-inquiry__sub">
            {{ getUiText(locale, 'selectedSkus') }}
          </h3>
          <NuxtLink :to="resolveLink('/products')" class="n1-inquiry__browse">
            {{ getUiText(locale, 'browseProducts') }}
          </NuxtLink>
        </div>

        <div v-if="items.length === 0" class="n1-inquiry__empty">
          {{ getUiText(locale, 'noSkusSelected') }}
        </div>

        <div v-else class="n1-sku-list">
          <div v-for="item in items" :key="item.skuId" class="n1-sku-item">
            <div class="n1-sku-item__info">
              <div class="n1-sku-item__name">
                {{ item.productName }}
              </div>
              <div class="n1-sku-item__meta">
                <span>{{ item.skuCode }}</span>
                <span v-if="item.specSummary">· {{ item.specSummary }}</span>
              </div>
            </div>

            <div class="n1-sku-item__controls">
              <label class="n1-sku-item__qty-label">
                <span>{{ getUiText(locale, 'quantity') }}</span>
                <input
                  :value="item.quantity"
                  type="number"
                  min="1"
                  class="n1-input n1-input--qty"
                  @input="updateQuantity(item.skuId, Number(($event.target as HTMLInputElement).value))"
                >
                <span class="n1-sku-item__unit">{{ item.unit }}</span>
              </label>

              <input
                :value="item.customRequirement || ''"
                type="text"
                :placeholder="getUiText(locale, 'customRequirement')"
                class="n1-input n1-input--note"
                @input="updateRequirement(item.skuId, ($event.target as HTMLInputElement).value)"
              >

              <button type="button" class="n1-link-danger" @click="removeItem(item.skuId)">
                {{ getUiText(locale, 'remove') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="n1-inquiry__section">
        <h3 class="n1-inquiry__sub">
          {{ getUiText(locale, 'buyerInfo') }}
        </h3>
        <div class="n1-form-grid">
          <label class="n1-field">
            <span class="n1-field__label">{{ getUiText(locale, 'fullName') }} *</span>
            <input
              v-model="form.fullName"
              type="text"
              required
              maxlength="120"
              class="n1-input"
            >
          </label>

          <label class="n1-field">
            <span class="n1-field__label">{{ getUiText(locale, 'email') }} *</span>
            <input
              v-model="form.email"
              type="email"
              maxlength="160"
              class="n1-input"
            >
          </label>

          <label class="n1-field">
            <span class="n1-field__label">{{ getUiText(locale, 'companyName') }}</span>
            <input
              v-model="form.companyName"
              type="text"
              maxlength="180"
              class="n1-input"
            >
          </label>

          <label class="n1-field">
            <span class="n1-field__label">{{ getUiText(locale, 'phone') }}</span>
            <input
              v-model="form.phone"
              type="tel"
              maxlength="40"
              class="n1-input"
            >
          </label>

          <label class="n1-field n1-field--full">
            <span class="n1-field__label">{{ getUiText(locale, 'country') }}</span>
            <input
              v-model="form.countryCode"
              type="text"
              list="n1-inquiry-country-list"
              autocomplete="country-name"
              maxlength="80"
              class="n1-input"
            >
            <datalist id="n1-inquiry-country-list">
              <option
                v-for="country in COMMON_TRADING_COUNTRIES"
                :key="country"
                :value="country"
              />
            </datalist>
          </label>

          <label class="n1-field n1-field--full">
            <span class="n1-field__label">{{ getUiText(locale, 'messageBody') }}</span>
            <textarea
              v-model="form.messageBody"
              rows="4"
              maxlength="10000"
              class="n1-input n1-textarea"
            />
          </label>
        </div>
      </div>

      <p v-if="errorMessage" class="n1-inquiry__error" role="alert">
        {{ errorMessage }}
      </p>

      <div class="n1-inquiry__actions">
        <button type="submit" class="n1-btn n1-btn--primary" :disabled="submitting">
          {{ submitting ? getUiText(locale, 'submitting') : getUiText(locale, 'submitInquiry') }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.n1-inquiry {
  padding: 28px;
}

.n1-inquiry.is-compact {
  padding: 20px;
}

.n1-inquiry__header {
  margin-bottom: 20px;
}

.n1-inquiry__title {
  margin: 0 0 6px;
  font-size: 24px;
}

.n1-inquiry__desc {
  margin: 0;
  color: var(--n1-color-text-muted);
  font-size: 14px;
}

.n1-inquiry__form {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.n1-inquiry__section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.n1-inquiry__sub {
  margin: 0 0 10px;
  font-size: 16px;
}

.n1-inquiry__section-head .n1-inquiry__sub {
  margin-bottom: 0;
}

.n1-inquiry__browse {
  font-size: 13px;
  color: var(--n1-color-primary);
  font-weight: 600;
}

.n1-inquiry__empty {
  padding: 14px;
  border-radius: var(--n1-radius-sm);
  background-color: var(--n1-color-surface-alt);
  color: var(--n1-color-text-muted);
  font-size: 13px;
}

.n1-sku-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.n1-sku-item {
  border: 1px solid var(--n1-color-border);
  border-radius: var(--n1-radius-sm);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.n1-sku-item__name {
  font-weight: 600;
  font-size: 14px;
}

.n1-sku-item__meta {
  font-size: 12px;
  color: var(--n1-color-text-muted);
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.n1-sku-item__controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.n1-sku-item__qty-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.n1-sku-item__unit {
  color: var(--n1-color-text-muted);
  font-size: 12px;
}

.n1-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

@media (max-width: 640px) {
  .n1-form-grid {
    grid-template-columns: 1fr;
  }
}

.n1-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.n1-field--full {
  grid-column: 1 / -1;
}

.n1-field__label {
  font-size: 13px;
  font-weight: 600;
}

.n1-input {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--n1-color-border);
  border-radius: var(--n1-radius-sm);
  background-color: var(--n1-color-surface);
  color: var(--n1-color-text);
  font-size: 14px;
}

.n1-input--qty {
  width: 84px;
}

.n1-input--note {
  flex: 1;
  min-width: 160px;
}

.n1-textarea {
  resize: vertical;
  font-family: inherit;
}

.n1-link-danger {
  border: none;
  background: transparent;
  color: var(--n1-color-danger);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.n1-inquiry__error {
  margin: 0;
  padding: 10px 14px;
  border-radius: var(--n1-radius-sm);
  background-color: var(--n1-color-danger-soft);
  color: var(--n1-color-danger);
  font-size: 13px;
}

.n1-inquiry__actions {
  display: flex;
  justify-content: flex-end;
}

.n1-inquiry__success {
  padding: 20px;
  border-radius: var(--n1-radius-md);
  background-color: var(--n1-color-success-soft);
  color: var(--n1-color-success);
}

.n1-inquiry__success-title {
  margin: 0 0 8px;
}

.n1-inquiry__success-desc {
  margin: 0 0 16px;
}

.n1-inquiry__no {
  font-family: monospace;
  font-size: 16px;
}
</style>
