<!--
  作者: Void
  创建: 2026-12-11

  描述: 站点发布预检与冻结发布弹窗：执行 Pre-Publish 联检清单并在校验通过后生成不可变发布快照
-->
<template>
  <el-dialog
    v-model="visible"
    :title="`发布前联检与发布 — ${site?.name ?? ''}`"
    width="660px"
    :close-on-click-modal="false"
    @closed="resetState"
  >
    <div v-loading="checking" class="publish-body">
      <div class="precheck-toolbar">
        <el-checkbox v-model="skipMailRouteCheck" @change="runPrecheck">
          Stage 1 预发布模式（跳过外部邮箱/CRM 强联检）
        </el-checkbox>
        <el-button size="small" @click="runPrecheck">
          重新联检
        </el-button>
      </div>

      <el-alert
        v-if="precheckResult"
        :type="canPublish ? 'success' : 'error'"
        :closable="false"
        show-icon
        :title="
          canPublish
            ? `联检通过（警告 ${precheckResult.warnings?.length ?? 0} 项），可执行发布`
            : `存在 ${precheckResult.blockingFailures?.length ?? 0} 项阻断问题，请先修复后再发布`
        "
      />

      <div v-if="precheckResult" class="checklist">
        <div
          v-for="item in precheckResult.items"
          :key="item.key"
          class="check-item"
        >
          <div class="check-head">
            <el-tag
              :type="item.passed ? 'success' : item.blocking ? 'danger' : 'warning'"
              size="small"
            >
              {{ item.passed ? '通过' : item.blocking ? '阻断' : '警告' }}
            </el-tag>
            <span class="check-label">{{ item.label }}</span>
          </div>
          <div class="check-msg">
            {{ item.message }}
          </div>
        </div>
      </div>

      <el-form label-width="90px">
        <el-form-item label="发布说明">
          <el-input
            v-model="releaseNote"
            placeholder="记录本次发布变更内容（可选）"
            maxlength="255"
          />
        </el-form-item>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="publishing"
        :disabled="!canPublish"
        @click="handlePublish"
      >
        冻结快照并发布
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'

import type { CmsPublishPrecheckResultVO, CmsSiteVO } from '@/api/cms/site'
import {
  isPublishPrecheckReady,
  precheckPublishSiteApi,
  publishSiteApi,
} from '@/api/cms/site'

const emit = defineEmits<{ published: [] }>()

const visible = ref(false)
const checking = ref(false)
const publishing = ref(false)
const skipMailRouteCheck = ref(false)
const releaseNote = ref('')
const site = ref<CmsSiteVO | null>(null)
const precheckResult = ref<CmsPublishPrecheckResultVO | null>(null)

const canPublish = computed(() => isPublishPrecheckReady(precheckResult.value))

async function open(targetSite: CmsSiteVO): Promise<void> {
  site.value = targetSite
  releaseNote.value = ''
  skipMailRouteCheck.value = false
  precheckResult.value = null
  visible.value = true
  await runPrecheck()
}

function resetState(): void {
  site.value = null
  precheckResult.value = null
  releaseNote.value = ''
  skipMailRouteCheck.value = false
}

async function runPrecheck(): Promise<void> {
  if (!site.value) {
    return
  }
  checking.value = true
  try {
    precheckResult.value = await precheckPublishSiteApi(site.value.id, {
      skipMailRouteCheck: skipMailRouteCheck.value,
    })
  }
  finally {
    checking.value = false
  }
}

async function handlePublish(): Promise<void> {
  if (!site.value || !canPublish.value) {
    return
  }
  publishing.value = true
  try {
    const res = await publishSiteApi(site.value.id, {
      releaseNote: releaseNote.value.trim() || undefined,
      skipMailRouteCheck: skipMailRouteCheck.value,
    })
    ElMessage.success(`发布成功（v${res.release.versionNo}）`)
    visible.value = false
    emit('published')
  }
  finally {
    publishing.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.publish-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.precheck-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.checklist {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.check-item {
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.check-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.check-label {
  font-weight: 600;
  color: var(--n1-text-1);
}

.check-msg {
  font-size: 13px;
  color: var(--n1-text-2);
}
</style>
