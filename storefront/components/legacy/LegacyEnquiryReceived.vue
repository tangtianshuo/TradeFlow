<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站询盘提交成功回执页组件 1:1 移植（EnquiryForm.tsx Received）
-->
<script setup lang="ts">
import { computed, onMounted, ref } from '#imports'
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'
import { legacyDictionary } from '~/utils/legacy/dictionary'

const props = defineProps<{
  locale: string
  siteId: string
}>()

const t = computed(() => legacyDictionary(props.locale))
const result = ref<{ reference: string, mailStatus?: string } | null>(null)

onMounted(() => {
  try {
    result.value = JSON.parse(window.sessionStorage.getItem(`sentra-received-${props.siteId}`) || 'null')
  }
  catch {
    result.value = null
  }
})
</script>

<template>
  <div class="wrap section">
    <div class="received">
      <LegacyIcon name="check" :size="50" />
      <h1>{{ result ? t.accepted : (locale === 'zh-CN' ? '询盘受理结果' : 'Enquiry receipt') }}</h1>
      <template v-if="result">
        <p class="reference">
          {{ result.reference }}
        </p>
        <p>{{ result.mailStatus === 'not-configured' ? 'Your enquiry has been saved.' : t.queued }}</p>
      </template>
      <p v-else>
        {{ locale === 'zh-CN' ? '请先提交询盘，受理后将在此显示编号。' : 'Submit an enquiry to receive a reference number.' }}
      </p>
      <NuxtLink class="btn" :to="`/${locale}/products`">
        {{ t.browse }}<LegacyIcon />
      </NuxtLink>
    </div>
  </div>
</template>
