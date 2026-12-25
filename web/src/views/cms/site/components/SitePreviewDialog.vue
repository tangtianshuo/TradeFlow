<!--
  作者: Void
  创建: 2026-12-11

  描述: 草稿预览令牌生成与撤销弹窗：生成短期高熵预览链接并自动标记 noindex 隔离公开缓存
-->
<template>
  <el-dialog
    v-model="visible"
    :title="`草稿预览令牌 — ${site?.name ?? ''}`"
    width="560px"
    @closed="resetState"
  >
    <el-alert
      type="info"
      :closable="false"
      show-icon
      class="preview-alert"
      title="受控草稿预览"
      description="预览请求绕过公开 SSR 缓存并强制注入 noindex, nofollow，默认有效期 30 分钟（最长 120 分钟），可随时手动撤销。"
    />

    <div class="ttl-row">
      <span>有效期（分钟）：</span>
      <el-input-number v-model="ttlMinutes" :min="5" :max="120" :step="15" />
      <el-button type="primary" :loading="generating" @click="handleGenerate">
        生成新预览令牌
      </el-button>
    </div>

    <div v-if="tokenInfo" class="token-result">
      <div class="token-line">
        <span class="label">预览链接：</span>
        <el-input :model-value="computedPreviewUrl" readonly>
          <template #append>
            <el-button @click="copyUrl">
              复制链接
            </el-button>
          </template>
        </el-input>
      </div>
      <div class="token-meta">
        <span>到期时间：{{ formatDateTime(tokenInfo.expiresAt) }}</span>
        <el-button
          link
          type="danger"
          :loading="revoking"
          @click="handleRevoke"
        >
          立即撤销令牌
        </el-button>
      </div>
    </div>

    <template #footer>
      <el-button @click="visible = false">
        关闭
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'

import type { CmsPreviewTokenVO, CmsSiteVO } from '@/api/cms/site'
import {
  createPreviewTokenApi,
  resolveSitePrimaryDomain,
  revokePreviewTokenApi,
} from '@/api/cms/site'
import { formatDateTime } from '@/utils/format'

const visible = ref(false)
const generating = ref(false)
const revoking = ref(false)
const ttlMinutes = ref(30)
const site = ref<CmsSiteVO | null>(null)
const tokenInfo = ref<CmsPreviewTokenVO | null>(null)

const computedPreviewUrl = computed(() => {
  if (!tokenInfo.value) {
    return ''
  }
  if (tokenInfo.value.previewUrl) {
    return tokenInfo.value.previewUrl
  }
  const primaryHost =
    resolveSitePrimaryDomain(site.value)?.host
    || site.value?.primaryHost
    || `${site.value?.code ?? 'site'}.local`
  const protocol = primaryHost.endsWith('.local') || primaryHost === 'localhost' || primaryHost === '127.0.0.1'
    ? 'http'
    : 'https'
  return `${protocol}://${primaryHost}/?preview_token=${encodeURIComponent(tokenInfo.value.token)}`
})

function open(targetSite: CmsSiteVO): void {
  site.value = targetSite
  tokenInfo.value = null
  ttlMinutes.value = 30
  visible.value = true
}

function resetState(): void {
  site.value = null
  tokenInfo.value = null
}

async function handleGenerate(): Promise<void> {
  if (!site.value) {
    return
  }
  generating.value = true
  try {
    tokenInfo.value = await createPreviewTokenApi(site.value.id, ttlMinutes.value)
    ElMessage.success('草稿预览令牌已生成')
  }
  finally {
    generating.value = false
  }
}

async function copyUrl(): Promise<void> {
  if (!computedPreviewUrl.value) {
    return
  }
  await navigator.clipboard?.writeText(computedPreviewUrl.value).catch(() => undefined)
  ElMessage.success('已复制预览链接')
}

async function handleRevoke(): Promise<void> {
  if (!tokenInfo.value) {
    return
  }
  revoking.value = true
  try {
    await revokePreviewTokenApi(tokenInfo.value.id)
    ElMessage.success('预览令牌已撤销')
    tokenInfo.value = null
  }
  finally {
    revoking.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.preview-alert {
  margin-bottom: 14px;
}

.ttl-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}

.token-result {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.token-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.token-line .label {
  flex-shrink: 0;
  color: var(--n1-text-2);
}

.token-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: var(--n1-text-2);
}
</style>
