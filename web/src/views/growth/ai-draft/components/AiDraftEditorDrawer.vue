<!--
  作者: Void
  创建: 2026-12-11

  描述: AI 文案草稿审校、失败降级人工编辑与确认采纳应用抽屉
-->
<template>
  <el-drawer
    v-model="visible"
    :title="`文案草稿审校 — ${draft?.locale ?? ''}`"
    size="780px"
  >
    <div v-if="draft" v-loading="loading" class="draft-drawer-body">
      <el-alert
        v-if="draft.status === GROWTH_AI_DRAFT_STATUS.FAILED"
        type="warning"
        :closable="false"
        show-icon
        :title="`AI 生成失败（已触发人工降级通道）：${draft.lastError || '模型服务异常'}`"
        description="您可以直接下方人工编写并保存正文，保存后同样可执行「采纳并应用」，不会阻塞站点商品或页面发布。"
      />

      <div class="meta-bar">
        <el-tag :type="getAiDraftStatusMeta(draft.status).tagType" size="small">
          {{ getAiDraftStatusMeta(draft.status).label }}
        </el-tag>
        <span>类型：{{ getAiDraftTypeLabel(draft.draftType) }}</span>
        <span>来源：{{ getAiSourceTypeLabel(draft.sourceType) }}</span>
        <span v-if="draft.appliedTarget">已应用至：{{ draft.appliedTarget }}</span>
      </div>

      <el-form label-width="105px" class="editor-form">
        <el-form-item label="主标题">
          <el-input v-model="contentForm.title" :disabled="!editable" placeholder="标题" />
        </el-form-item>
        <el-form-item label="卖点摘要">
          <el-input
            v-model="contentForm.summary"
            type="textarea"
            :rows="2"
            :disabled="!editable"
            placeholder="核心卖点摘要"
          />
        </el-form-item>
        <el-form-item label="详情正文">
          <el-input
            v-model="contentForm.body"
            type="textarea"
            :rows="5"
            :disabled="!editable"
            placeholder="详情正文内容"
          />
        </el-form-item>
        <el-form-item label="SEO Title">
          <el-input v-model="contentForm.seoTitle" :disabled="!editable" placeholder="SEO Meta Title" />
        </el-form-item>
        <el-form-item label="SEO Desc">
          <el-input
            v-model="contentForm.seoDescription"
            type="textarea"
            :rows="2"
            :disabled="!editable"
            placeholder="SEO Meta Description"
          />
        </el-form-item>
        <el-form-item label="SEO Keywords">
          <el-input v-model="contentForm.seoKeywords" :disabled="!editable" placeholder="关键词" />
        </el-form-item>
      </el-form>

      <div class="drawer-actions">
        <el-button
          v-if="canRetryAiDraft(draft.status)"
          v-hasPermi="'growth:ai:generate'"
          type="warning"
          :loading="retrying"
          @click="handleRetry"
        >
          重试 AI 生成
        </el-button>
        <el-button
          v-if="editable"
          v-hasPermi="'growth:ai:edit'"
          type="primary"
          :loading="saving"
          @click="handleSave"
        >
          保存审校 / 人工撰写内容
        </el-button>
      </div>

      <el-divider>人工确认采纳并应用（严禁 AI 自动跳过审校发布）</el-divider>

      <el-form inline class="apply-bar" @submit.prevent>
        <el-form-item label="应用目标">
          <el-select v-model="applyForm.targetType" style="width: 180px">
            <el-option label="站点商品覆写 (pim_site_product)" value="pim_site_product" />
            <el-option label="站点页面区块 (cms_page_block)" value="cms_page_block" />
          </el-select>
        </el-form-item>
        <el-form-item label="目标记录 ID">
          <el-input v-model="applyForm.targetId" placeholder="输入目标记录 UUID" style="width: 240px" />
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'growth:ai:apply'"
            type="success"
            :loading="applying"
            :disabled="!canApply"
            @click="handleApply"
          >
            确认采纳并应用
          </el-button>
        </el-form-item>
      </el-form>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { GrowthAiDraftVO } from '@/api/growth/ai-draft'
import {
  GROWTH_AI_DRAFT_STATUS,
  applyAiDraftApi,
  canApplyAiDraft,
  canEditAiDraft,
  canRetryAiDraft,
  getAiDraftDetailApi,
  getAiDraftStatusMeta,
  getAiDraftTypeLabel,
  getAiSourceTypeLabel,
  retryAiDraftApi,
  updateAiDraftApi,
} from '@/api/growth/ai-draft'

const emit = defineEmits<{ updated: [] }>()

const visible = ref(false)
const loading = ref(false)
const saving = ref(false)
const retrying = ref(false)
const applying = ref(false)
const draft = ref<GrowthAiDraftVO | null>(null)

const contentForm = reactive({
  title: '',
  summary: '',
  body: '',
  seoTitle: '',
  seoDescription: '',
  seoKeywords: '',
})

const applyForm = reactive({
  targetType: 'pim_site_product' as 'pim_site_product' | 'cms_page_block',
  targetId: '',
})

const editable = computed(() => (draft.value ? canEditAiDraft(draft.value.status) : false))
const canApply = computed(() => {
  if (!draft.value || !applyForm.targetId.trim()) {
    return false
  }
  return canApplyAiDraft({
    status: draft.value.status,
    finalContent: { ...contentForm },
  })
})

function syncFormFromDraft(item: GrowthAiDraftVO): void {
  const source = item.finalContent ?? item.aiOutput ?? {}
  contentForm.title = source.title ?? ''
  contentForm.summary = source.summary ?? ''
  contentForm.body = source.body ?? ''
  contentForm.seoTitle = source.seoTitle ?? ''
  contentForm.seoDescription = source.seoDescription ?? ''
  contentForm.seoKeywords = source.seoKeywords ?? ''
}

async function open(row: GrowthAiDraftVO): Promise<void> {
  draft.value = row
  syncFormFromDraft(row)
  visible.value = true
  loading.value = true
  try {
    const detail = await getAiDraftDetailApi(row.id)
    draft.value = detail
    syncFormFromDraft(detail)
  }
  catch {
    // 兜底保留列表行数据
  }
  finally {
    loading.value = false
  }
}

async function handleSave(): Promise<void> {
  if (!draft.value) {
    return
  }
  saving.value = true
  try {
    await updateAiDraftApi(draft.value.id, {
      finalContent: {
        title: contentForm.title.trim(),
        summary: contentForm.summary.trim(),
        body: contentForm.body.trim(),
        seoTitle: contentForm.seoTitle.trim(),
        seoDescription: contentForm.seoDescription.trim(),
        seoKeywords: contentForm.seoKeywords.trim(),
      },
    })
    ElMessage.success('草稿内容已保存')
    const updated = await getAiDraftDetailApi(draft.value.id).catch(() => null)
    if (updated) {
      draft.value = updated
      syncFormFromDraft(updated)
    }
    emit('updated')
  }
  finally {
    saving.value = false
  }
}

async function handleRetry(): Promise<void> {
  if (!draft.value) {
    return
  }
  retrying.value = true
  try {
    await retryAiDraftApi(draft.value.id)
    ElMessage.success('已重新入队 AI 生成')
    visible.value = false
    emit('updated')
  }
  finally {
    retrying.value = false
  }
}

async function handleApply(): Promise<void> {
  if (!draft.value || !applyForm.targetId.trim()) {
    return
  }
  applying.value = true
  try {
    await applyAiDraftApi(draft.value.id, {
      targetType: applyForm.targetType,
      targetId: applyForm.targetId.trim(),
    })
    ElMessage.success('已采纳并应用到目标站点内容')
    visible.value = false
    emit('updated')
  }
  finally {
    applying.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.draft-drawer-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.meta-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 13px;
  color: var(--n1-text-2);
}

.drawer-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
